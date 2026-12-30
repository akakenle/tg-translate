/**
 * 设置的读写。全部放在 chrome.storage.local，并限制为只有扩展自己的页面能读
 * （见 worker/index.ts 的 setAccessLevel），所以网页里的脚本拿不到 key。
 */
import type {ChatPrefs, Connection, PublicSettings, Settings} from './types';

export const SETTINGS_KEY = 'settings';
export const CHAT_PREFIX = 'chat:';

export const DEFAULT_SETTINGS: Settings = {
  connections: [],
  activeId: null,
  targetLang: 'en',
  readLangs: ['zh', 'en'],
  autoTranslate: {private: true, group: true, channel: false},
  contextSize: 15,
  autoSummary: true,
  instructions: '',
  glossary: '',
  concurrency: 3
};

const clamp = (n: unknown, min: number, max: number, fallback: number): number => {
  const v = Math.round(Number(n));
  return Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback;
};

export function newConnection(patch: Partial<Connection> = {}): Connection {
  return {
    id: crypto.randomUUID(),
    name: '',
    baseUrl: '',
    apiKey: '',
    authMode: 'auto',
    model: '',
    thinking: 'auto',
    extraBody: '',
    extraHeaders: '',
    ...patch
  };
}

/** 补全缺少的字段、纠正不合理的值，让其余代码不用再判断。 */
export function cleanSettings(raw: unknown): Settings {
  const s = (raw && typeof raw === 'object' ? raw : {}) as Partial<Settings>;
  const connections = (Array.isArray(s.connections) ? s.connections : [])
  .filter((c): c is Connection => !!c && typeof c === 'object' && typeof c.id === 'string')
  .map((c) => newConnection(c));
  const active = connections.find((c) => c.id === s.activeId) ?? connections[0];
  return {
    connections,
    activeId: active?.id ?? null,
    targetLang: s.targetLang?.trim() || DEFAULT_SETTINGS.targetLang,
    readLangs: Array.isArray(s.readLangs) ? s.readLangs : [...DEFAULT_SETTINGS.readLangs],
    autoTranslate: {...DEFAULT_SETTINGS.autoTranslate, ...s.autoTranslate},
    contextSize: clamp(s.contextSize, 0, 40, DEFAULT_SETTINGS.contextSize),
    autoSummary: s.autoSummary ?? DEFAULT_SETTINGS.autoSummary,
    instructions: s.instructions ?? '',
    glossary: s.glossary ?? '',
    concurrency: clamp(s.concurrency, 1, 8, DEFAULT_SETTINGS.concurrency)
  };
}

export async function loadSettings(): Promise<Settings> {
  const got = await chrome.storage.local.get(SETTINGS_KEY);
  return cleanSettings(got[SETTINGS_KEY]);
}

export async function saveSettings(settings: Settings): Promise<void> {
  await chrome.storage.local.set({[SETTINGS_KEY]: settings});
}

export function activeConnection(settings: Settings): Connection | null {
  return settings.connections.find((c) => c.id === settings.activeId) ?? null;
}

/** 名字留空时用模型名代替。 */
export const connectionLabel = (c: Pick<Connection, 'name' | 'model'>): string => c.name.trim() || c.model.trim() || '未命名';

export function toPublic(settings: Settings): PublicSettings {
  const {connections, instructions: _i, glossary: _g, ...rest} = settings;
  return {...rest, connections: connections.map(({id, name, model}) => ({id, name, model}))};
}

export async function loadChatPrefs(chatId: string): Promise<ChatPrefs> {
  const key = CHAT_PREFIX + chatId;
  const got = await chrome.storage.local.get(key);
  return (got[key] as ChatPrefs | undefined) ?? {};
}

let writing: Promise<unknown> = Promise.resolve();

/** 值为 undefined 的字段会被删掉，即恢复为跟随全局设置。排队写入，免得两次修改互相覆盖。 */
export function patchChatPrefs(chatId: string, patch: ChatPrefs): Promise<ChatPrefs> {
  const next = writing.then(() => writeChatPrefs(chatId, patch));
  writing = next.catch(() => {});
  return next;
}

async function writeChatPrefs(chatId: string, patch: ChatPrefs): Promise<ChatPrefs> {
  const next: ChatPrefs = {...await loadChatPrefs(chatId), ...patch};
  for(const k of Object.keys(next) as (keyof ChatPrefs)[]) {
    if(next[k] === undefined) delete next[k];
  }
  await chrome.storage.local.set({[CHAT_PREFIX + chatId]: next});
  return next;
}

export async function clearChatPrefs(): Promise<number> {
  const all = await chrome.storage.local.get(null);
  const keys = Object.keys(all).filter((k) => k.startsWith(CHAT_PREFIX));
  if(keys.length) await chrome.storage.local.remove(keys);
  return keys.length;
}

/** 用户写的 JSON 对象；空字符串算空对象。 */
export function parseJsonObject(text: string): Record<string, unknown> {
  if(!text.trim()) return {};
  const value: unknown = JSON.parse(text);
  if(!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('需要是 JSON 对象，例如 {"temperature": 0.3}');
  return value as Record<string, unknown>;
}
