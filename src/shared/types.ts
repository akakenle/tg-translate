/** 扩展各部分（后台、页面脚本、设置页）共用的数据结构。 */

/** auto：先用 Authorization: Bearer，被拒后换 x-api-key，并记住能用的那种。 */
export type AuthMode = 'auto' | 'x-api-key' | 'bearer';

/** auto：尽量让模型少思考（更快）；default：不发送任何思考相关字段。 */
export type ThinkingMode = 'auto' | 'default';

/** 一个 Messages 协议接口 + 一个模型。 */
export interface Connection {
  id: string;
  name: string;
  /** 归一化后的地址，请求发往 `${baseUrl}/v1/messages`。 */
  baseUrl: string;
  apiKey: string;
  authMode: AuthMode;
  /** 自定义模型名，原样发送。 */
  model: string;
  thinking: ThinkingMode;
  /** 合并进请求体 / 请求头的 JSON 对象（文本），留空表示没有。 */
  extraBody: string;
  extraHeaders: string;
}

export type ChatKind = 'private' | 'group' | 'channel';

export interface Settings {
  connections: Connection[];
  activeId: string | null;
  /** 语言代码（见 languages.ts），或用户自己写的说法，如「粤语口语」。 */
  targetLang: string;
  /** 看得懂、不需要翻译的语言。 */
  readLangs: string[];
  /** 新对话默认是否翻译。 */
  autoTranslate: Record<ChatKind, boolean>;
  /** 每次翻译带上前面多少条消息。 */
  contextSize: number;
  /** 自动整理每个对话的背景。 */
  autoSummary: boolean;
  /** 对所有对话生效的翻译要求。 */
  instructions: string;
  /** 每行一条「原文 = 译法」。 */
  glossary: string;
  /** 同时进行的请求数。 */
  concurrency: number;
}

/** 单个对话自己的设置，没填的沿用全局设置。 */
export interface ChatPrefs {
  enabled?: boolean;
  targetLang?: string;
  /** 发出的消息可以用不同的语言，未设置时从对方的原文判断。 */
  draftLang?: string;
  /** 用户自己写的背景说明。 */
  notes?: string;
  /** 模型整理的背景，用户可以改。 */
  summary?: string;
  summaryAt?: number;
}

/** 页面脚本能看到的设置：不含地址和 key。 */
export interface PublicSettings extends Omit<Settings, 'connections' | 'instructions' | 'glossary'> {
  connections: Pick<Connection, 'id' | 'name' | 'model'>[];
}

/** 对话记录里的一行。带 key 的需要翻译，其余只作上下文。 */
export interface TranscriptLine {
  /** me：我；them：私聊里的对方；S1、S2…：群里的其他人。 */
  who: string;
  text: string;
  quote?: string;
  key?: string;
}

export interface TranslateJob {
  jobId: string;
  chatId: string;
  kind: ChatKind;
  target: string;
  lines: TranscriptLine[];
  /** 忽略已保存的译文，重新翻译。 */
  force?: boolean;
}

export type ErrorKind =
  | 'no_connection'
  | 'permission'
  | 'auth'
  | 'billing'
  | 'not_found'
  | 'bad_request'
  | 'too_large'
  | 'rate_limit'
  | 'server'
  | 'network'
  | 'timeout'
  | 'refusal'
  | 'bad_output'
  | 'internal';

export interface ApiErrorInfo {
  kind: ErrorKind;
  /** 给用户看的中文说明。 */
  message: string;
  /** 接口返回的原话，已去掉 key。 */
  detail?: string;
}

/** 需要用户改设置才能好的错误：自动翻译会暂停，避免一直发注定失败的请求。 */
export const CONFIG_ERRORS: ReadonlySet<ErrorKind> = new Set<ErrorKind>([
  'no_connection', 'permission', 'auth', 'billing', 'not_found', 'bad_request'
]);

export interface TranslateResult {
  /** key → 译文。 */
  items: Record<string, string>;
  /** key → 失败原因。 */
  failed: Record<string, ApiErrorInfo>;
}

export interface SummaryLine {
  who: string;
  text: string;
  translation?: string;
}
