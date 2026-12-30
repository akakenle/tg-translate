/** 一次翻译任务：查缓存 → 拼提示词 → 请求 → 边收边交回译文 → 补翻漏掉的。 */
import type {ApiErrorInfo, ChatPrefs, Connection, Settings, SummaryLine, ChatKind, TranscriptLine, TranslateJob, TranslateResult} from '../shared/types';
import {cacheGet, cacheKey, cachePut} from './cache';
import {complete, noteTags, writesTags, type ModelReply} from './client';
import {cleanDetail, makeError, toTranslateError, type TranslateError} from './errors';
import {isExcuse, noteIn, onlyAnswer, TagParser} from './parser';
import {buildSummaryPrompt, buildTranslationPrompt, NO_NOTE, SUMMARY_SYSTEM, type PromptInput} from './prompt';

/** 会思考的模型，思考也算在 max_tokens 里，给小了会只思考不出字。 */
export const BASE_TOKENS = 8192;
const MAX_TOKENS = 32_000;
/** 特别长的消息要多留一些：译文每个原文字最多占这么多。 */
const TOKENS_PER_CHAR = 2;

/** 限制同时进行的请求数。先到先得。 */
export class Gate {
  private running = 0;
  private readonly waiting: (() => void)[] = [];

  constructor(public limit: number) {}

  async run<T>(work: () => Promise<T>): Promise<T> {
    while(this.running >= this.limit) await new Promise<void>((resolve) => this.waiting.push(resolve));
    this.running++;
    try {
      return await work();
    } finally {
      this.running--;
      this.waiting.shift()?.();
    }
  }
}

/**
 * 请求一次，译文边到边交回。
 *
 * @param onItem 同一条可能交回两次，以后一次为准
 */
export async function ask(
  conn: Connection, input: PromptInput, maxTokens: number, onItem: (key: string, text: string) => void, signal?: AbortSignal
): Promise<ModelReply> {
  const {system, user, keys} = buildTranslationPrompt(input);
  const parser = new TagParser(new Set(keys.keys()), (id, text) => onItem(keys.get(id)!, text));
  const reply = await complete(conn, {system, user, maxTokens}, {signal, onText: (piece) => parser.push(piece)});
  const whole = !reply.cut && !reply.refused;
  const found = parser.end(whole);
  if(found.size) await noteTags(conn);
  if(!whole || found.size || keys.size !== 1) return reply;

  const {key, text: original} = input.lines.find((l) => l.key !== undefined)!;
  const text = onlyAnswer(reply.text, original);
  if(isExcuse(text)) return {...reply, refused: true};
  // 平时都写标签，偏偏这条没写：多半是没认出来的推辞，或者解释，不是译文
  if(text && !await writesTags(conn)) onItem(key!, text);
  return reply;
}

/** 请求成功了，却没有得到译文。 */
export function whyEmpty(reply: ModelReply, conn: Connection): TranslateError {
  if(reply.refused) return makeError('refusal');
  if(reply.cut) return makeError('bad_output', '没说完就停了：到了长度上限，或者连接中途断了');
  return makeError('bad_output', reply.text.trim() ? `模型的回答：${cleanDetail(reply.text, conn)}` : '模型什么都没有回答');
}

export interface TranslateContext {
  settings: Settings;
  prefs: ChatPrefs;
  conn: Connection;
  gate: Gate;
  signal?: AbortSignal;
  /** 每得到一条译文就调用，不等整批结束。 */
  onItem: (key: string, text: string, cached: boolean) => void;
}

export async function translate(job: TranslateJob, ctx: TranslateContext): Promise<TranslateResult> {
  const {target} = job;
  const wanted = job.lines.filter((l): l is TranscriptLine & {key: string} => l.key !== undefined);
  const cacheKeys = new Map(wanted.map((l) => [l.key, cacheKey(job.chatId, l.key, l.text, target)]));
  const result: TranslateResult = {items: {}, failed: {}};

  const deliver = (key: string, text: string, cached: boolean) => {
    result.items[key] = text;
    ctx.onItem(key, text, cached);
  };

  if(!job.force) {
    const cached = await cacheGet([...cacheKeys.values()]);
    for(const [key, ck] of cacheKeys) {
      const text = cached.get(ck);
      if(text !== undefined) deliver(key, text, true);
    }
  }

  const missing = wanted.filter((l) => !(l.key in result.items));
  if(!missing.length) return result;

  const chars = missing.reduce((sum, l) => sum + l.text.length, 0);
  const maxTokens = Math.min(Math.max(BASE_TOKENS, chars * TOKENS_PER_CHAR), MAX_TOKENS);
  const fresh = new Map<string, string>();
  const copied = new Set<string>();
  try {
    await run(missing.map((l) => l.key), {maxTokens, context: true, mayRetry: true});
  } finally {
    await cachePut(fresh);
  }
  return result;

  /** 翻译指定的几条，其余行只作上下文。没翻成的再试一次。 */
  async function run(keys: readonly string[], {maxTokens, context, mayRetry}: Attempt): Promise<void> {
    let error: TranslateError;
    let budget = maxTokens;
    try {
      const reply = await ctx.gate.run(() => request(keys, maxTokens, context));
      error = whyEmpty(reply, ctx.conn);
      if(reply.cut) budget = Math.min(maxTokens * 2, MAX_TOKENS);
    } catch(err) {
      if(ctx.signal?.aborted) throw err;
      error = toTranslateError(err, ctx.conn);
    }

    const left = keys.filter((key) => !(key in result.items));
    if(!left.length) return;
    const {kind} = error.info;
    if(mayRetry && (kind === 'bad_output' || kind === 'refusal')) {
      // 一批里有一条太长、被拒绝或格式出错，不该连累其他条，所以拆开逐条重试。
      // 被拒绝也可能是因为前文或背景，一条都没翻出来可能是被前文弄糊涂了，这两种重试时就都不带
      const lost = kind === 'refusal' || (budget === maxTokens && left.length === keys.length);
      const again = {maxTokens: budget, context: !lost, mayRetry: false};
      await Promise.all(left.map((key) => run([key], again)));
      return;
    }
    if(mayRetry && error.midway) {
      // 说到一半断了：已经收到的留下，剩下的接着来
      return run(left, {maxTokens, context, mayRetry: false});
    }
    for(const key of left) result.failed[key] = kind === 'bad_output' && copied.has(key) ? COPIED : error.info;
  }

  async function request(keys: readonly string[], maxTokens: number, context: boolean): Promise<ModelReply> {
    const now = new Set(keys);
    const lines = context ?
      job.lines.map((l) => l.key !== undefined && !now.has(l.key) ? {who: l.who, text: l.text, quote: l.quote} : l) :
      wanted.filter((l) => now.has(l.key)).map(({who, text, key}) => ({who, text, key}));
    return ask(ctx.conn, {
      target,
      kind: job.kind,
      lines,
      notes: context ? ctx.prefs.notes ?? '' : '',
      summary: context ? ctx.prefs.summary ?? '' : '',
      instructions: ctx.settings.instructions,
      glossary: ctx.settings.glossary
    }, maxTokens, (key, text) => {
      if(result.items[key] === text) return;
      // 留给上面单独再问一次
      if(isCopied(wanted.find((l) => l.key === key)!.text, text, target)) {
        copied.add(key);
        return;
      }
      fresh.set(cacheKeys.get(key)!, text);
      deliver(key, text, false);
    }, ctx.signal);
  }
}

export const COPIED: ApiErrorInfo = {kind: 'bad_output', message: '模型把原文照抄了一遍，没有翻译'};
const squash = (s: string): string => s.replace(/\s+/g, '');
/** 有韩语或日语。单独一个假名不算：颜文字「(・∀・)ノ」、中文里的「の」。「行く」这样跟在汉字后面的算。 */
const KOREAN_OR_JAPANESE = /[가-힣]|[ぁ-んァ-ヶ]{2}|\p{Script=Han}[ぁ-ねは-ん]/u;
/** 韩语、日语原样抄回来等于没翻，小模型有时会这样。目标是自己写的说法时不管：「やさしい日本語」本来就可能一样。 */
export const isCopied = (original: string, text: string, target: string): boolean =>
  KOREAN_OR_JAPANESE.test(original) && /^(?!ja|ko)[a-z]{2}(?:-|$)/.test(target) && squash(original) === squash(text) && !isQuoting(original);
/** 英文、中文的句子里少不了的词。韩语、日语里只夹着几个名字（「Google Meet のリンク送ります」「小红书 봤어?」）就没有。 */
const LITTLE_WORDS = new RegExp([
  /\b(?:the|an?|is|are|was|were|do|does|did|can|could|should|what|how|which|who|why|where|when|this|that|it|in|on|at|to|of|for|from|into|with|and|or|my|your|you|i|we|he|she|they)\b/,
  /[的了是在不我你他她有和到去要能可就都也什把那哪跟这這们們吗嗎么麼请請给給没沒来來过過会會说說还還]/
].map((re) => re.source).join('|'), 'gi');
/** 英文、中文里引用了几个韩语词、日语词（「What does 눈치 mean?」、抄给司机的地址），照抄是对的。有假名时，汉字也算日语。 */
function isQuoting(text: string): boolean {
  const quoted = /[ぁ-んァ-ヶ]/.test(text) ? /[ぁ-んァ-ヶー\p{Script=Han}]+/gu : /\p{Script=Hangul}+/gu;
  const rest = text.replace(quoted, ' '), words = rest.match(/\p{Script=Han}{1,2}|[^\P{L}\p{Script=Han}]+/gu) ?? [];
  return words.length > text.match(quoted)!.length && (rest.match(LITTLE_WORDS)?.length ?? 0) > 1;
}

interface Attempt {
  maxTokens: number;
  /** 带上前文和背景。 */
  context: boolean;
  mayRetry: boolean;
}

/** 整段只是一句「没有变化」「暂无新信息」。 */
const NOTHING_NEW = new RegExp([
  /^[（(]?(?:目前|当前|现有|暂时|本次|这次|原有?|的|背景|内容|对话|[里中])*/,
  /(?:暂无|还?没有?(?:什么|任何)?(?:新的?(?:信息|内容|消息|情况|变化)|新增|变化|变动|改动|改变|更新|需要|值得|可|背景|信息|内容)|无(?:新|变|更新|改|[。.）)]*$)|(?:无需|不需要|不用|不必)(?:更新|修改|改动|补充|调整)|(?:保持|维持)?(?:不变|原样)|no (?:change|new|update)|nothing|unchanged)/,
  /[^\n=]{0,20}$/
].map((re) => re.source).join(''), 'i');

/** 整理一个对话的背景。返回 null 表示没有变化或没有得到可用的内容。 */
export async function summarize(
  conn: Connection, gate: Gate, current: string, lines: readonly SummaryLine[], kind: ChatKind, signal?: AbortSignal
): Promise<string | null> {
  const reply = await gate.run(() => complete(conn, {
    system: SUMMARY_SYSTEM,
    user: buildSummaryPrompt(current, lines, kind),
    maxTokens: BASE_TOKENS
  }, {signal}));
  if(reply.cut || reply.refused) return null;
  // 没写标签的多半是推辞，或者一句「没有新的信息」，不能拿它换掉原来的
  const old = current.trim(), text = noteIn(reply.text).slice(0, 1500);
  // 忽然只剩一句话的，多半也是在说「没有变化」。原来的可能是使用者自己写的，不能丢。整理得短了一些则是正常的
  const lost = NOTHING_NEW.test(text) || (old.length > 60 && text.length < Math.min(old.length / 3, 40));
  return text && text !== NO_NOTE && !isExcuse(text) && text !== old && !lost ? text : null;
}
