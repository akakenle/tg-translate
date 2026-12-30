/** 页面脚本、设置页与后台之间的消息。 */
import type {
  ApiErrorInfo, ChatKind, ChatPrefs, Connection, PublicSettings, SummaryLine, TranscriptLine, TranslateJob, TranslateResult
} from './types';

export interface TrialResult {
  /** 与传入的需要翻译的行一一对应；失败的为空字符串。 */
  texts: string[];
  ms: number;
  inputTokens: number;
  outputTokens: number;
  error?: ApiErrorInfo;
}

/** 方法名 → [参数, 返回值]。 */
export interface Methods {
  /** 页面脚本启动时取设置（不含 key）。 */
  hello: [null, PublicSettings];
  getChat: [{chatId: string}, ChatPrefs];
  setChat: [{chatId: string, patch: {[K in keyof ChatPrefs]: ChatPrefs[K] | null}}, ChatPrefs];
  setActive: [{id: string}, null];
  /** null 表示已取消。 */
  translate: [TranslateJob, TranslateResult | null];
  draft: [{chatId: string, kind: ChatKind, target: string, text: string, context: TranscriptLine[]}, string | null];
  summarize: [{chatId: string, kind: ChatKind, lines: SummaryLine[]}, ChatPrefs | null];
  openOptions: [null, null];
  /** 以下只有设置页能调用。 */
  trial: [{conn: Connection, target: string, lines: TranscriptLine[], fresh: boolean}, TrialResult];
  models: [{conn: Connection}, string[]];
  clearCache: [null, number];
}

export type Method = keyof Methods;

export const OPTIONS_ONLY: ReadonlySet<Method> = new Set<Method>(['trial', 'models', 'clearCache']);

export interface Request<M extends Method = Method> {
  method: M;
  params: Methods[M][0];
}

export type Reply<T> = {ok: true, value: T} | {ok: false, error: ApiErrorInfo};

/** 后台主动发给页面脚本的消息。 */
export type Push =
  | {push: 'item', jobId: string, key: string, text: string, cached: boolean}
  | {push: 'settings', settings: PublicSettings}
  | {push: 'chat', chatId: string, prefs: ChatPrefs};

export class RpcError extends Error {
  constructor(readonly info: ApiErrorInfo) {
    super(info.message);
    this.name = 'RpcError';
  }
}

/** 扩展被更新或重新加载后，旧页面里的脚本就再也连不上后台了。 */
export const isOrphaned = (): boolean => !chrome.runtime?.id;

export async function call<M extends Method>(method: M, params: Methods[M][0]): Promise<Methods[M][1]> {
  let reply: Reply<Methods[M][1]> | undefined;
  try {
    reply = await chrome.runtime.sendMessage({method, params} satisfies Request<M>);
  } catch(err) {
    const detail = err instanceof Error ? err.message : String(err);
    throw new RpcError({kind: 'internal', message: isOrphaned() ? '扩展已更新，请刷新页面' : '扩展后台中断了，请重试', detail});
  }
  if(!reply) throw new RpcError({kind: 'internal', message: '扩展后台没有回应，请重试'});
  if(!reply.ok) throw new RpcError(reply.error);
  return reply.value;
}
