/** 单元测试用的 chrome.storage.local 替身，只实现用到的部分。 */
import {vi} from 'vitest';

export function installChrome(): Map<string, unknown> {
  const data = new Map<string, unknown>();
  const local = {
    get: async(keys: string | string[] | null) => {
      const list = keys === null ? [...data.keys()] : Array.isArray(keys) ? keys : [keys];
      return structuredClone(Object.fromEntries(list.filter((k) => data.has(k)).map((k) => [k, data.get(k)])));
    },
    set: async(items: Record<string, unknown>) => {
      for(const [k, v] of Object.entries(items)) data.set(k, structuredClone(v));
    },
    remove: async(keys: string[]) => keys.forEach((k) => data.delete(k))
  };
  vi.stubGlobal('chrome', {storage: {local}, runtime: {id: 'test'}});
  return data;
}
