/** 用法：node e2e/run.mjs [测试名…]。各组互不相干，每组一个浏览器，几组同时运行。JOBS=1 改同时运行几组。 */
import {mkdirSync} from 'node:fs';
import {availableParallelism} from 'node:os';
import {fileURLToPath} from 'node:url';
import {hasClient} from './lib/browser.mjs';

/** 慢的排在前面。 */
const SUITES = {'k-slow': 'k', 'k-scroll': 'k', 'k-jump': 'k', 'k-lists': 'k', 'k-errors': 'k', 'a-scroll': 'a', 'k-panel': 'k', 'k-chat': 'k', 'k-changes': 'k', 'a-chat': 'a', 'k-closed': 'k', options: 'k', locale: null, starters: null, jobs: null, 'k-draft': 'k', 'a-draft': 'a'};
const shots = process.env.SHOTS ?? fileURLToPath(new URL('./shots', import.meta.url));
mkdirSync(shots, {recursive: true});

const wanted = process.argv.slice(2);
const names = Object.keys(SUITES).filter((name) => !wanted.length || wanted.includes(name));
const jobs = Number(process.env.JOBS) || Math.max(1, Math.floor(availableParallelism() * 0.75));
let failed = 0;

async function run(name) {
  if(SUITES[name] && !hasClient(SUITES[name])) {
    console.log(`[${name}] 跳过：没有准备 Telegram Web ${SUITES[name].toUpperCase()}，见 e2e/README.md`);
    return;
  }
  try {
    // 几组同时在跑，要先等结果再加：写成 failed += await … 会用等待之前的旧值
    const suite = name.endsWith('-draft') ? 'draft' : name;
    const count = await (await import(`./${suite}.mjs`)).default(shots, SUITES[name]);
    failed += count;
  } catch(err) {
    failed++;
    console.log(`[${name}] 中断：${err.stack}`);
  }
}

await Promise.all(Array.from({length: jobs}, async() => {
  while(names.length) await run(names.shift());
}));
process.exit(failed ? 1 : 0);
