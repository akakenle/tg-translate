/** 译文缓存（IndexedDB）。往回翻聊天记录、刷新页面时不用重新请求。 */
const DB_NAME = 'tg-translate';
const STORE = 'translations';
const MAX_ENTRIES = 30_000;
const MAX_AGE = 120 * 24 * 3600 * 1000;

interface Entry {
  k: string;
  v: string;
  at: number;
}

let opening: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(STORE, {keyPath: 'k'}).createIndex('at', 'at');
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => db.close();
      db.onclose = () => (opening = null);
      resolve(db);
    };
    request.onerror = () => {
      opening = null;
      reject(request.error);
    };
  });
  return opening;
}

const done = (tx: IDBTransaction): Promise<void> => new Promise((resolve, reject) => {
  tx.oncomplete = () => resolve();
  tx.onabort = tx.onerror = () => reject(tx.error);
});

/** 53 位散列（cyrb53），用来判断消息有没有被编辑过。 */
export function hashText(text: string): string {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for(let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

export const cacheKey = (chatId: string, messageKey: string, text: string, target: string): string =>
  [chatId, messageKey, hashText(text), target].join('|');

/** 缓存坏了不影响翻译，只是多请求几次，所以读写失败都当作没有缓存。 */
export async function cacheGet(keys: readonly string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if(!keys.length) return out;
  try {
    const store = (await open()).transaction(STORE).objectStore(STORE);
    await Promise.all(keys.map((k) => new Promise<void>((resolve, reject) => {
      const request = store.get(k);
      request.onsuccess = () => {
        const entry = request.result as Entry | undefined;
        if(entry) out.set(k, entry.v);
        resolve();
      };
      request.onerror = () => reject(request.error);
    })));
  } catch{ /* 当作没有缓存 */ }
  return out;
}

export async function cachePut(items: ReadonlyMap<string, string>): Promise<void> {
  if(!items.size) return;
  try {
    const tx = (await open()).transaction(STORE, 'readwrite');
    const at = Date.now();
    for(const [k, v] of items) tx.objectStore(STORE).put({k, v, at} satisfies Entry);
    await done(tx);
  } catch{ /* 下次再请求 */ }
}

export async function cacheClear(): Promise<number> {
  const tx = (await open()).transaction(STORE, 'readwrite');
  const store = tx.objectStore(STORE);
  const count = store.count();
  store.clear();
  await done(tx);
  return count.result;
}

/** 删掉太旧的和超出数量的，扩展启动时跑一次。 */
export async function cachePrune(): Promise<void> {
  const tx = (await open()).transaction(STORE, 'readwrite');
  const store = tx.objectStore(STORE);
  const count = store.count();
  count.onsuccess = () => {
    let excess = count.result - MAX_ENTRIES;
    const cutoff = Date.now() - MAX_AGE;
    const cursor = store.index('at').openCursor();
    cursor.onsuccess = () => {
      const at = cursor.result;
      if(!at || (excess <= 0 && (at.value as Entry).at >= cutoff)) return;
      at.delete();
      excess--;
      at.continue();
    };
  };
  await done(tx);
}
