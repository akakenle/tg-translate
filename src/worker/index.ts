/** 扩展后台：保管 key，替页面脚本请求接口。 */
import {OPTIONS_ONLY, type Method, type Methods, type Push, type Reply, type Request} from '../shared/rpc';
import {
  activeConnection, CHAT_PREFIX, cleanSettings, DEFAULT_SETTINGS, loadChatPrefs, loadSettings, patchChatPrefs, saveSettings, SETTINGS_KEY, toPublic
} from '../shared/settings';
import type {ChatKind, ChatPrefs, Connection, SummaryLine, TranscriptLine, TranslateJob} from '../shared/types';
import {normalizeBaseUrl} from '../shared/url';
import {cacheClear, cachePrune} from './cache';
import {forgetQuirks, listModels} from './client';
import {makeError, toTranslateError, TranslateError} from './errors';
import {ask, BASE_TOKENS, COPIED, Gate, isCopied, summarize, translate, whyEmpty, type TranslateContext} from './translate';

const TELEGRAM = 'https://web.telegram.org/';
/** 每个接口各自限制并发：一家卡住时，换到另一家马上能用。 */
const gates = new Map<string, Gate>();
function gateFor(conn: Connection, limit: number): Gate {
  let gate = gates.get(conn.id);
  if(!gate) gates.set(conn.id, gate = new Gate(limit));
  gate.limit = limit;
  return gate;
}

// 网页脚本与页面共处一个标签页，不该接触到 key：存储只对扩展自己的页面开放
void chrome.storage.local.setAccessLevel({accessLevel: 'TRUSTED_CONTEXTS'});

chrome.runtime.onInstalled.addListener(({reason}) => {
  if(reason === 'install') void chrome.runtime.openOptionsPage();
  void cachePrune().catch(() => {});
});
chrome.runtime.onStartup.addListener(() => void cachePrune().catch(() => {}));
chrome.action.onClicked.addListener(() => void chrome.runtime.openOptionsPage());

chrome.storage.onChanged.addListener((changes, area) => {
  if(area !== 'local') return;
  for(const [key, change] of Object.entries(changes)) {
    if(key === SETTINGS_KEY) {
      const settings = cleanSettings(change.newValue);
      const conn = JSON.stringify(activeConnection(settings));
      // 先拦住队列里的请求，不能等所有标签页收到通知后再停
      cancel((job) => {
        job.defaultOn = settings.autoTranslate[job.kind];
        return JSON.stringify(job.conn) !== conn || !(job.enabled ?? job.defaultOn) || (job.summary && !settings.autoSummary);
      });
      void broadcast({push: 'settings', settings: toPublic(settings)});
    } else if(key.startsWith(CHAT_PREFIX)) {
      const chatId = key.slice(CHAT_PREFIX.length), prefs = (change.newValue as ChatPrefs | undefined) ?? {};
      cancel((job) => {
        if(job.chatId !== chatId) return false;
        job.enabled = prefs.enabled;
        return !(job.enabled ?? job.defaultOn);
      });
      void broadcast({push: 'chat', chatId, prefs});
    }
  }
});

// 在设置页补点了「允许访问」：因为没有许可而停下来的页面接着翻译
chrome.permissions.onAdded.addListener(() => void loadSettings().then((s) => broadcast({push: 'settings', settings: toPublic(s)})));

async function broadcast(message: Push): Promise<void> {
  const tabs = await chrome.tabs.query({url: TELEGRAM + '*'});
  await Promise.all(tabs.map((tab) => tab.id === undefined ? undefined : chrome.tabs.sendMessage(tab.id, message).catch(() => {})));
}

/**
 * Chrome 会在 30 秒没有动静时停掉后台，等模型回应的那段时间也算「没有动静」。
 * 有请求在进行时，每 20 秒碰一下扩展接口。
 */
let busy = 0;
let heartbeat: ReturnType<typeof setInterval> | undefined;
async function keepAlive<T>(work: () => Promise<T>): Promise<T> {
  busy++;
  heartbeat ??= setInterval(() => void chrome.runtime.getPlatformInfo(), 20_000);
  try {
    return await work();
  } finally {
    if(--busy === 0) {
      clearInterval(heartbeat);
      heartbeat = undefined;
    }
  }
}

type Sender = chrome.runtime.MessageSender;
interface Running {
  /** 为哪个页面做的。 */
  sender: Sender;
  conn: Connection;
  chatId: string;
  kind: ChatKind;
  defaultOn: boolean;
  enabled?: boolean;
  summary: boolean;
}
const running = new Map<AbortController, Running>();

function cancel(isStale: (job: Running) => boolean): void {
  for(const [abort, job] of running) if(isStale(job)) abort.abort();
}

/** 翻译和整理背景都要发出聊天内容，共用同一套开关。返回 null 表示任务已取消。 */
function runForChat<T>(
  sender: Sender, chatId: string, kind: ChatKind, summary: boolean,
  work: (ctx: Omit<TranslateContext, 'onItem'> & {signal: AbortSignal}) => Promise<T>
): Promise<T | null> {
  return keepAlive(async() => {
    // 页面可能还没收到开关变更。一次读出两个设置，随后马上登记，连等待权限检查的任务也能取消
    const key = CHAT_PREFIX + chatId;
    const stored = await chrome.storage.local.get([SETTINGS_KEY, key]);
    const settings = cleanSettings(stored[SETTINGS_KEY]), prefs = (stored[key] as ChatPrefs | undefined) ?? {};
    const defaultOn = settings.autoTranslate[kind];
    if(!(prefs.enabled ?? defaultOn) || (summary && !settings.autoSummary)) return null;
    const conn = activeConnection(settings);
    if(!conn?.baseUrl || !conn.model.trim()) throw makeError('no_connection');
    const abort = new AbortController(), {signal} = abort;
    running.set(abort, {sender, conn, chatId, kind, defaultOn, enabled: prefs.enabled, summary});
    try {
      await checkPermission(conn);
      if(signal.aborted) return null;
      return await work({settings, prefs, conn, gate: gateFor(conn, settings.concurrency), signal});
    } catch(err) {
      if(signal.aborted) return null;
      throw err;
    } finally {
      running.delete(abort);
    }
  });
}

type Handlers = {[M in Method]: (params: Methods[M][0], sender: Sender) => Promise<Methods[M][1]>};

const handlers: Handlers = {
  hello: async(_, {tab, documentId}) => {
    // 页面刷新了：旧页面的请求没人等了，停掉，免得占着名额；新页面会重新要
    if(tab) cancel(({sender}) => sender.tab?.id === tab.id && sender.documentId !== documentId);
    return toPublic(await loadSettings());
  },

  getChat: ({chatId}) => loadChatPrefs(text(chatId, 100)),

  setChat: ({chatId, patch}) => {
    const next: ChatPrefs = {};
    if('enabled' in patch) next.enabled = patch.enabled === null ? undefined : !!patch.enabled;
    if('targetLang' in patch) next.targetLang = text(patch.targetLang, 60).trim() || undefined;
    if('draftLang' in patch) next.draftLang = text(patch.draftLang, 60).trim() || undefined;
    if('notes' in patch) next.notes = text(patch.notes, 4000).trim() || undefined;
    if('summary' in patch) next.summary = text(patch.summary, 4000).trim() || undefined;
    return patchChatPrefs(text(chatId, 100), next);
  },

  setActive: async({id}) => {
    const settings = await loadSettings();
    if(settings.connections.some((c) => c.id === id)) await saveSettings({...settings, activeId: id});
    return null;
  },

  openOptions: async() => {
    await chrome.runtime.openOptionsPage();
    return null;
  },

  translate: (raw, sender) => {
    const job = cleanJob(raw);
    return runForChat(sender, job.chatId, job.kind, false, (ctx) => translate(job, {
      ...ctx,
      onItem: (key, value, cached) => {
        const push: Push = {push: 'item', jobId: job.jobId, key, text: value, cached};
        if(sender.tab?.id !== undefined) {
          void chrome.tabs.sendMessage(sender.tab.id, push, {documentId: sender.documentId}).catch(() => {});
        }
      }
    }));
  },

  // 只交回最终结果，不推送中间片段，不把未发出的草稿写进缓存或自动背景。
  draft: (raw, sender) => {
    const id = text(raw.chatId, 100), kind = chatKind(raw.kind);
    return runForChat(sender, id, kind, false, async({conn, gate, settings, prefs, signal}) => {
      if(raw.text.length > 4096) throw makeError('too_large');
      const target = text(raw.target, 60).trim() || prefs.targetLang || settings.targetLang;
      const lines: TranscriptLine[] = settings.contextSize ? raw.context.slice(-settings.contextSize).map((line) => ({
        who: speaker(line.who), text: text(line.text, 601)
      })) : [];
      lines.push({who: 'me', key: 'draft', text: raw.text});
      let translated = '';
      const reply = await gate.run(() => ask(conn, {
        outgoing: true, target, kind, lines, notes: prefs.notes ?? '', summary: prefs.summary ?? '',
        instructions: settings.instructions, glossary: settings.glossary
      }, BASE_TOKENS, (_, value) => (translated = value), signal));
      if(signal.aborted) return null;
      if(reply.cut || reply.refused || !translated) throw whyEmpty(reply, conn);
      if(isCopied(raw.text, translated, target)) throw new TranslateError(COPIED);
      return translated;
    });
  },

  summarize: ({chatId, kind, lines}, sender) => {
    const id = text(chatId, 100), type = chatKind(kind);
    return runForChat(sender, id, type, true, async({conn, gate, prefs, signal}) => {
      const summary = await summarize(conn, gate, prefs.summary ?? '', cleanSummaryLines(lines), type, signal);
      // 请求期间用户自己改过背景，就以用户的为准
      if((await loadChatPrefs(id)).summary !== prefs.summary || signal.aborted) return null;
      return patchChatPrefs(id, {...(summary && {summary}), summaryAt: Date.now()});
    });
  },

  trial: ({conn, target, lines, fresh}) => keepAlive(async() => {
    await checkPermission(conn);
    if(fresh) await forgetQuirks(conn);
    const {instructions, glossary} = await loadSettings();
    const got = new Map<string, string>();
    try {
      const reply = await ask(
        conn, {target, kind: 'private', lines, notes: '', summary: '', instructions, glossary}, BASE_TOKENS, (key, value) => got.set(key, value)
      );
      const {ms, inputTokens, outputTokens} = reply;
      const wanted = lines.filter((l) => l.key !== undefined), texts = wanted.map((l) => got.get(l.key!) ?? '');
      // 和聊天页面一样，照抄原文不算翻译
      const copied = wanted.every((l, i) => isCopied(l.text, texts[i]!, target));
      return {texts, ms, inputTokens, outputTokens, ...(copied ? {error: COPIED} : texts.includes('') && {error: whyEmpty(reply, conn).info})};
    } catch(err) {
      return {texts: [], ms: 0, inputTokens: 0, outputTokens: 0, error: toTranslateError(err, conn).info};
    }
  }),

  models: ({conn}) => keepAlive(async() => {
    await checkPermission(conn);
    return listModels(conn);
  }),

  clearCache: () => cacheClear()
};

chrome.runtime.onMessage.addListener((message: Request, sender, respond: (reply: Reply<unknown>) => void) => {
  const handler = Object.hasOwn(handlers, message?.method) ? handlers[message.method] : undefined;
  if(!handler || sender.id !== chrome.runtime.id || !allowed(message.method, sender)) return false;
  (handler as (params: unknown, sender: Sender) => Promise<unknown>)(message.params, sender).then(
    (value) => respond({ok: true, value}),
    (err: unknown) => respond({
      ok: false,
      error: err instanceof TranslateError ? err.info : makeError('internal', err instanceof Error ? err.message : String(err)).info
    })
  );
  return true;
});

/** 能动用任意地址和 key 的方法只给设置页；其余只给 Telegram 页面和设置页。 */
function allowed(method: Method, sender: Sender): boolean {
  const own = sender.origin === location.origin;
  return own || (!OPTIONS_ONLY.has(method) && !!sender.tab && !!sender.url?.startsWith(TELEGRAM));
}

async function checkPermission(conn: Connection): Promise<void> {
  const url = normalizeBaseUrl(conn.baseUrl);
  if(!url.ok) throw makeError('no_connection', url.error);
  if(!await chrome.permissions.contains({origins: [url.origin]})) throw makeError('permission');
}

const text = (value: unknown, max: number): string => typeof value === 'string' ? value.slice(0, max) : '';
/** 普通消息最多 4096 字，带排版的长文最多 32768 字。要翻译的不能截断，否则看的人不知道后面还有。 */
const LONGEST_MESSAGE = 40_000;
const chatKind = (value: unknown): ChatKind => value === 'group' || value === 'channel' ? value : 'private';

const speaker = (who: string): string => /^(?:me|them|S\d{1,4})$/.test(who) ? who : 'them';

function cleanJob(job: TranslateJob): TranslateJob {
  const lines = (Array.isArray(job.lines) ? job.lines : []).slice(0, 80).map((l): TranscriptLine => ({
    who: speaker(l.who),
    text: text(l.text, LONGEST_MESSAGE),
    ...(l.quote && {quote: text(l.quote, 500)}),
    ...(typeof l.key === 'string' && {key: l.key.slice(0, 60)})
  }));
  return {
    jobId: text(job.jobId, 60),
    chatId: text(job.chatId, 100),
    kind: chatKind(job.kind),
    target: text(job.target, 60).trim() || DEFAULT_SETTINGS.targetLang,
    lines,
    force: !!job.force
  };
}

function cleanSummaryLines(lines: SummaryLine[]): SummaryLine[] {
  return (Array.isArray(lines) ? lines : []).slice(-60).map((l) => ({
    who: speaker(l.who),
    text: text(l.text, 1500),
    ...(l.translation && {translation: text(l.translation, 1500)})
  }));
}
