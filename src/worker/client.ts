/**
 * 调用 Messages 协议的接口。
 *
 * 官方接口和各家兼容接口在三件事上不一致：key 放在哪个请求头、怎么关闭思考、
 * 流式返回的细节。这里先按最好的方式发，被拒绝后换一种，并记住这个「地址 + 模型」
 * 能用的方式，之后不再重复试错。
 */
import Anthropic from '@anthropic-ai/sdk';
import {Stream} from '@anthropic-ai/sdk/streaming';
import {parseJsonObject} from '../shared/settings';
import type {ApiErrorInfo, AuthMode, Connection} from '../shared/types';
import {isLocalHost} from '../shared/url';
import {fromStatus, makeError, NOTHING, toTranslateError, TranslateError} from './errors';

export interface ModelRequest {
  system: string;
  user: string;
  maxTokens: number;
}

export interface ModelReply {
  text: string;
  /** 没说完：到了长度上限，或者连接中途断了。 */
  cut: boolean;
  refused: boolean;
  inputTokens: number;
  outputTokens: number;
  /** 从发出到收完。 */
  ms: number;
}

export interface CallOptions {
  signal?: AbortSignal;
  /** 每收到一段文字调用一次。 */
  onText?: (piece: string) => void;
}

type FixedAuth = Exclude<AuthMode, 'auto'>;

/** 某个「地址 + 模型」试出来的可用方式。 */
export interface Quirks {
  auth?: FixedAuth;
  /** {@link THINKING_PLANS} 的下标。 */
  plan?: number;
  /** 接口允许的 max_tokens 上限。 */
  maxTokens?: number;
  /** 记住的写法接连几次「不接受」又不说原因。 */
  doubts?: number;
  /** 这个模型会按要求写标签。 */
  tagged?: boolean;
  /** 哪天试出来的。中转站会换上游，过几天重新试一遍。 */
  at?: number;
}
const QUIRKS_LAST = 7 * 24 * 3600_000;

/**
 * 聊天翻译不需要长时间思考，关掉能快很多，但各家的开关不同，有的模型还不许关。
 * 从最省时的开始试，最后一种什么都不发，所有接口都接受。
 */
const THINKING_PLANS = [
  {thinking: {type: 'disabled'}, output_config: {effort: 'low'}},
  {thinking: {type: 'disabled'}},
  {output_config: {effort: 'low'}},
  {}
] as const satisfies readonly Partial<Anthropic.MessageCreateParams>[];
const NO_PLAN = THINKING_PLANS.length - 1;

const API_VERSION = '2023-06-01';
/** 模型迟迟不开口、或说到一半没了下文，都按超时处理。本机模型第一次要加载，多等一会。 */
const REMOTE_TIMEOUT = 60_000;
const LOCAL_TIMEOUT = 240_000;
/** 有的中转服务在上游卡死后仍不停发心跳。只有心跳、没有内容，最多等这么久。 */
const HEARTBEAT_TIMEOUT = 180_000;
/**
 * 限流、断线、服务出错，先悄悄再试两次。SDK 自带的重试会照着接口的要求一直等
 * （套餐用完时可能是几小时），所以关掉它：要等很久的直接报错，由页面说明原因、稍后再试。
 */
const HICCUPS = [600, 2500];
const LONGEST_WAIT = 8_000;
/**
 * Chrome 自己会替扩展退避：同一网址连着几次 500、503 之后，过一会才肯再发，这期间直接报「连不上」
 * （https://dev.chromium.org/throttling，本机地址除外）。所以这两种少试一次；被它拦下的不会到达接口，多等等再试也无妨。
 */
const HELD_WAIT = 1500;
const HELD_TRIES = 6;
/** 它最多拦这么久。 */
const HELD_LONGEST = 15 * 60_000;
/** 每个地址最近一次回 500、503 是什么时候，怎么说的。 */
const broken = new Map<string, {at: number, info: ApiErrorInfo}>();
/** 接连这么多次说不清原因的「不接受」，就像是接口变了。 */
const DOUBTS = 8;

const QUIRKS_KEY = 'quirks';
let quirksCache: Record<string, Quirks> | null = null;

async function allQuirks(): Promise<Record<string, Quirks>> {
  if(!quirksCache) {
    const got = await chrome.storage.local.get(QUIRKS_KEY);
    quirksCache = (got[QUIRKS_KEY] as Record<string, Quirks> | undefined) ?? {};
  }
  return quirksCache;
}

const saveQuirks = (): Promise<void> => chrome.storage.local.set({[QUIRKS_KEY]: quirksCache});

const quirksId = (conn: Connection): string => `${conn.baseUrl} ${conn.model}`;

async function rememberQuirks(conn: Connection, quirks: Quirks): Promise<void> {
  const all = await allQuirks();
  if(JSON.stringify(all[quirksId(conn)]) === JSON.stringify(quirks)) return;
  all[quirksId(conn)] = quirks;
  await saveQuirks();
}

export const writesTags = async(conn: Connection): Promise<boolean> => !!(await allQuirks())[quirksId(conn)]?.tagged;
export async function noteTags(conn: Connection): Promise<void> {
  const known = (await allQuirks())[quirksId(conn)];
  if(!known || known.tagged) return;
  known.tagged = true;
  await saveQuirks();
}

/** 又一次说不清原因的「不接受」，返回这是接连第几次。直接改记录：几批同时出错时，各自手里的副本都是旧的。 */
async function addDoubt(conn: Connection): Promise<number> {
  const known = (await allQuirks())[quirksId(conn)];
  if(!known) return 1;
  const doubts = known.doubts = (known.doubts ?? 0) + 1;
  await saveQuirks();
  return doubts;
}

/** 「测试」按钮会先忘掉旧结果，重新试一遍。 */
export async function forgetQuirks(conn: Connection): Promise<void> {
  delete (await allQuirks())[quirksId(conn)];
  await saveQuirks();
}

/** 接口要跳转到别的网址时不跟过去：key 和聊天内容只发给用户填的那个地址。 */
const fetchHere: typeof fetch = async(url, init) => {
  const response = await fetch(url, {...init, redirect: 'manual'});
  // 浏览器不肯透露跳转的状态码，只给一个类型
  if(response.type === 'opaqueredirect' || isRedirect(response.status)) {
    throw makeError('not_found', '这个地址会跳转到别的网址，请直接填写最终的地址', 302);
  }
  return response;
};
const isRedirect = (status: number | undefined): boolean => status !== undefined && status >= 300 && status < 400;

export function makeClient(conn: Connection, auth: FixedAuth): Anthropic {
  const extra = parseJsonObject(conn.extraHeaders);
  return new Anthropic({
    apiKey: conn.apiKey,
    baseURL: conn.baseUrl,
    // 请求从扩展后台发出，key 只存在用户自己的浏览器里
    dangerouslyAllowBrowser: true,
    fetch: fetchHere,
    maxRetries: 0,
    timeout: isLocalHost(new URL(conn.baseUrl).hostname) ? LOCAL_TIMEOUT : REMOTE_TIMEOUT,
    // SDK 出错时会把收到的内容打到控制台，里面有聊天内容
    logLevel: 'off',
    defaultHeaders: {
      'anthropic-version': API_VERSION,
      ...(auth === 'x-api-key' && {'x-api-key': conn.apiKey, authorization: null}),
      ...Object.fromEntries(Object.entries(extra).map(([k, v]) => [k, v === null ? null : String(v)]))
    }
  });
}

/** 从「max_tokens: 8192 > 4096」这类报错里读出上限。 */
export function readTokenLimit(detail: string, asked: number): number | null {
  if(!/max_?(?:output_?|completion_?|new_?)?tokens?|maximum.{0,20}tokens/i.test(detail)) return null;
  const numbers = (detail.replace(/^\d{3}：/, '').match(/\d[\d,]*/g) ?? []).map((n) => Number(n.replaceAll(',', '')));
  const limits = numbers.filter((n) => n >= 256 && n < asked);
  return limits.length ? Math.max(...limits) : null;
}

export async function complete(conn: Connection, request: ModelRequest, options: CallOptions = {}): Promise<ModelReply> {
  const known = (await allQuirks())[quirksId(conn)];
  const quirks: Quirks = known && Date.now() - (known.at ?? 0) < QUIRKS_LAST ? {...known} : {auth: known?.auth};
  let auth: FixedAuth = conn.authMode === 'auto' ? quirks.auth ?? 'bearer' : conn.authMode;
  let plan = conn.thinking === 'auto' ? Math.min(quirks.plan ?? 0, NO_PLAN) : NO_PLAN;
  let authError: TranslateError | null = null;
  let hiccups = 0, held = 0;
  /** 临时去掉了可有可无的字段。 */
  let bare = false;
  let started = false;
  const onText = (piece: string) => {
    started = true;
    options.onText?.(piece);
  };

  for(;;) {
    // 排队或等重试的过程中可能已经关掉翻译
    options.signal?.throwIfAborted();
    const maxTokens = Math.min(request.maxTokens, quirks.maxTokens ?? Infinity);
    try {
      const reply = await attempt(conn, auth, plan, {...request, maxTokens}, {...options, onText});
      // 临时去掉字段才成的，不算数
      if(!bare) {
        if(conn.authMode === 'auto') quirks.auth = auth;
        if(conn.thinking === 'auto') quirks.plan = plan;
        delete quirks.doubts;
        quirks.at ??= Date.now();
        await rememberQuirks(conn, quirks);
      }
      broken.delete(conn.baseUrl);
      return reply;
    } catch(err) {
      if(options.signal?.aborted) throw err;
      const error = toTranslateError(err, conn);
      const {kind} = error.info, busy = error.status === 500 || error.status === 503;
      if(busy) broken.set(conn.baseUrl, {at: Date.now(), info: error.info});
      // 已经交出去一部分了，不能从头再来，由调用方接着处理
      if(started) {
        error.midway = true;
        throw error;
      }

      const last = kind === 'network' ? broken.get(conn.baseUrl) : undefined;
      if(last && Date.now() - last.at < HELD_LONGEST && !isLocalHost(new URL(conn.baseUrl).hostname)) {
        if(held++ < HELD_TRIES) {
          await sleep(HELD_WAIT, options.signal);
          continue;
        }
        const {message, detail = message} = last.info;
        throw new TranslateError({kind, message: '接口刚才连着出错，浏览器要过一会才肯再发请求', detail: `接口之前的报错：${detail}`});
      }

      if(kind === 'auth' && conn.authMode === 'auto') {
        if(authError) throw authError;
        authError = error;
        auth = auth === 'bearer' ? 'x-api-key' : 'bearer';
        continue;
      }

      const limit = error.fixable ? readTokenLimit(error.info.detail ?? '', maxTokens) : null;
      if(limit) {
        quirks.maxTokens = limit;
        continue;
      }

      // 同样的写法之前翻成过，忽然不接受、又没说是哪个字段：多半是这段话被拦了，也可能是中转站这次换了个上游。
      // 可有可无的字段都去掉再试一次，成了就用，但不记住；还不行就当作这段话被拦。接连太多次，才像是接口变了，重新试各种写法
      const blocked = () => makeError('refusal', error.info.detail, error.status);
      if(error.vague && quirks.at && (bare || await addDoubt(conn) <= DOUBTS)) {
        if(plan === NO_PLAN) throw blocked();
        bare = true;
        plan = NO_PLAN;
        continue;
      }

      if(error.fixable && plan < NO_PLAN) {
        plan++;
        continue;
      }
      // 记录过期了，重新试了一遍各种写法，全都不行：以前翻成过，多半还是这段话被拦了
      if(error.vague && known?.at && !quirks.at && await addDoubt(conn) <= DOUBTS) throw blocked();

      const tries = busy ? 1 : HICCUPS.length;
      if((kind === 'rate_limit' || kind === 'server' || kind === 'network') && hiccups < tries && error.retryAfter <= LONGEST_WAIT) {
        await sleep(Math.max(error.retryAfter, HICCUPS[hiccups++]!), options.signal);
        continue;
      }
      throw error;
    }
  }
}

const sleep = (ms: number, signal?: AbortSignal): Promise<void> => new Promise((resolve, reject) => {
  const timer = setTimeout(resolve, ms);
  signal?.addEventListener('abort', () => {
    clearTimeout(timer);
    reject(signal.reason);
  }, {once: true});
});

async function attempt(conn: Connection, auth: FixedAuth, plan: number, request: ModelRequest, options: CallOptions): Promise<ModelReply> {
  const startedAt = Date.now();
  const abort = new AbortController();
  const signal = options.signal ? AbortSignal.any([options.signal, abort.signal]) : abort.signal;
  const client = makeClient(conn, auth);
  const params = {
    model: conn.model,
    max_tokens: request.maxTokens,
    // 消息里可能有半个表情符号（被截断的），有的接口遇到这种坏字符会拒绝整个请求
    system: request.system.toWellFormed(),
    messages: [{role: 'user' as const, content: request.user.toWellFormed()}],
    ...THINKING_PLANS[plan],
    ...parseJsonObject(conn.extraBody),
    stream: true as const
  } as Anthropic.MessageCreateParamsStreaming;

  const response = await client.messages.create(params, {signal}).asResponse();
  const collector = new Collector(conn, options.onText);

  // 响应头写的格式不一定对：有的不理会 stream: true，直接返回整段 JSON；有的说是流，发完心跳却接着一段 JSON 报错。
  // 所以一律先当成流来读，读不出事件，再看原文
  const decoder = new TextDecoder();
  let raw = '', heardAt = Date.now();
  const listen = new TransformStream<Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>>({
    transform(chunk, out) {
      heardAt = Date.now();
      if(!collector.started) raw += decoder.decode(chunk, {stream: true});
      out.enqueue(chunk);
    }
  });
  const longest = Math.max(client.timeout, HEARTBEAT_TIMEOUT);
  const patience = () => Math.min(heardAt + client.timeout, collector.progressAt + longest) - Date.now();

  const events = Stream.rawEvents(new Response(response.body?.pipeThrough(listen) ?? ''), abort)[Symbol.asyncIterator]();
  try {
    for(;;) {
      const next = await withPatience(events.next(), patience, signal);
      if(next.done || collector.sse(next.value.data)) break;
    }
  } finally {
    abort.abort();
    void Promise.resolve(events.return?.(undefined)).catch(() => {});
  }
  if(!collector.started) collector.whole(raw);
  return collector.finish(Date.now() - startedAt);
}

/** @param patience 还能再等多久（毫秒） */
async function withPatience<T>(work: Promise<T>, patience: () => number, signal: AbortSignal): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let onAbort: (() => void) | undefined;
  try {
    return await Promise.race([
      work,
      new Promise<never>((_, reject) => {
        const check = () => {
          const ms = patience();
          if(ms > 0) timer = setTimeout(check, ms);
          else reject(makeError('timeout'));
        };
        check();
        onAbort = () => reject(signal.reason);
        signal.addEventListener('abort', onAbort, {once: true});
      })
    ]);
  } finally {
    clearTimeout(timer);
    if(onAbort) signal.removeEventListener('abort', onAbort);
  }
}

/** 停下的原因，各家另有自己的说法：小米的 content_filter、repetition_truncation，智谱的 sensitive、network_error…… */
const REFUSED = /refus|filter|sensitive|moderat/i;
const CUT = /max_tokens|length|exceed|trunc|error/i;

/** 从流式事件或整段 JSON 里收集正文、停止原因和用量；思考内容一律忽略。 */
class Collector {
  private text = '';
  private stopReason = '';
  /** 收到了明确的结束标志。没有的话，可能是中途断了。 */
  private ended = false;
  private inputTokens = 0;
  private outputTokens = 0;
  /** 收到了事件或整段回复，不只是心跳。 */
  started = false;
  /** 上次收到内容的时间。思考也算内容，心跳不算。 */
  progressAt = Date.now();

  constructor(private readonly conn: Connection, private readonly onText?: (piece: string) => void) {}

  /** @returns 是否已经收完 */
  sse(data: string): boolean {
    if(!data) return false;
    if(data.trim() === '[DONE]') return this.ended = true;
    let event: any;
    try {
      event = JSON.parse(data);
    } catch{
      // 个别网关会混进不是 JSON 的行，跳过即可；如果整段都解析不了，finish() 会报错
      return false;
    }
    if(event?.type !== 'ping') this.progressAt = Date.now();
    switch(event?.type) {
      case 'message_start':
        this.started = true;
        this.usage(event.message?.usage);
        return false;
      case 'content_block_start':
        this.started = true;
        if(event.content_block?.type === 'text') this.add(event.content_block.text);
        return false;
      case 'content_block_delta':
        this.started = true;
        if(event.delta?.type === 'text_delta') this.add(event.delta.text);
        return false;
      case 'message_delta':
        this.started = true;
        this.stopReason = event.delta?.stop_reason ?? this.stopReason;
        this.ended ||= !!this.stopReason;
        this.usage(event.usage);
        return false;
      case 'message_stop':
        return this.ended = true;
      case 'error':
        throw this.broken(event);
      default:
        if(event?.error) throw this.broken(event);
        return false;
    }
  }

  /** 已经开始回答了，说明请求、地址和模型名都没问题：这时再报「请求不合法」，其实是服务那边断了。 */
  private broken(event: any): TranslateError {
    const error = fromStatus(undefined, event, event.error?.type, this.conn), {kind, detail} = error.info;
    return this.started && (kind === 'bad_request' || kind === 'not_found') ? makeError('server', detail) : error;
  }

  /** 不是流：整段 JSON 的回复，或者把报错包在 200 里。 */
  whole(raw: string): void {
    // 前面可能有几行心跳
    const text = raw.replace(/^:.*$/gm, '').trim();
    let body: any;
    try {
      body = JSON.parse(text);
    } catch{
      throw fromStatus(200, text, null, this.conn);
    }
    if(!Array.isArray(body?.content)) throw fromStatus(200, body, body?.error?.type, this.conn);
    this.started = this.ended = true;
    for(const block of body.content) {
      if(block?.type === 'text') this.add(block.text);
    }
    this.stopReason = body.stop_reason ?? '';
    this.usage(body.usage);
  }

  finish(ms: number): ModelReply {
    if(!this.started) throw makeError('server', NOTHING);
    return {
      text: this.text,
      cut: CUT.test(this.stopReason) || !this.ended,
      refused: REFUSED.test(this.stopReason),
      inputTokens: this.inputTokens,
      outputTokens: this.outputTokens,
      ms
    };
  }

  private add(piece: unknown): void {
    if(typeof piece !== 'string' || !piece) return;
    this.text += piece;
    this.onText?.(piece);
  }

  private usage(usage: any): void {
    const input = (usage?.input_tokens ?? 0) + (usage?.cache_read_input_tokens ?? 0) + (usage?.cache_creation_input_tokens ?? 0);
    if(input) this.inputTokens = input;
    if(usage?.output_tokens) this.outputTokens = usage.output_tokens;
  }
}

/** 读模型列表，只用来在设置页里给出候选；很多接口没有，失败就算了。 */
export async function listModels(conn: Connection): Promise<string[]> {
  const order: FixedAuth[] = conn.authMode === 'auto' ? ['bearer', 'x-api-key'] : [conn.authMode];
  let first: unknown;
  for(const auth of order) {
    const read = async(limit?: number): Promise<ModelPage> => {
      const response = await makeClient(conn, auth).models.list({limit}, {timeout: 15_000}).asResponse();
      const raw = await response.text();
      let page: any;
      try {
        page = JSON.parse(raw);
      } catch{
        throw fromStatus(200, raw, null, conn);
      }
      if(!Array.isArray(page?.data)) throw fromStatus(200, page, null, conn);
      return page;
    };
    try {
      let page = await read();
      // 官方接口默认一页 20 个
      if(page.has_more) page = await read(1000);
      const ids = page.data.map((m) => m.id ?? m.model_id).filter((id): id is string => typeof id === 'string' && !!id);
      return [...new Set(ids)].sort();
    } catch(err) {
      // 换一种方式也不行，说明问题不在这里：以第一次的说法为准
      first ??= err;
    }
  }
  throw toTranslateError(first, conn);
}

interface ModelPage {
  data: {id?: unknown, model_id?: unknown}[];
  has_more?: boolean;
}
