import {vi} from 'vitest';

/** 重试前的等待只记录、不真的等，免得测试变慢。返回记录下来的时长；用 vi.restoreAllMocks() 还原。 */
export function skipWaits(ours: readonly number[] = [600, 1500, 2500, 5000]): number[] {
  const waits: number[] = [];
  const real = globalThis.setTimeout;
  vi.spyOn(globalThis, 'setTimeout').mockImplementation(((run: (...args: unknown[]) => void, ms = 0, ...args: unknown[]) => {
    // Node 自己的网络模块也用 setTimeout，只动我们的
    const isOurs = ours.includes(ms) && !args.length;
    if(isOurs) waits.push(ms);
    return real(run, isOurs ? 1 : ms, ...args);
  }) as typeof setTimeout);
  return waits;
}
