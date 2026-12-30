/**
 * 在真实浏览器里加载扩展，打开真实的 Telegram 网页版（官方代码、假数据、不联网）。
 * Web K：官方源码，只把请求服务器的那个函数换成返回假数据（见 e2e/telegram-k）。
 * Web A：官方仓库里的正式构建，假聊天写进它自己的本地缓存。
 */
import {existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';
import {stateForA} from './state-a.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const CLIENTS = {
  k: {
    dirs: [process.env.TG_K_DIST ?? `${ROOT}e2e/clients/k-dist`, process.env.TG_K_PUBLIC ?? `${ROOT}e2e/clients/tweb/public`],
    url: 'https://web.telegram.org/k/?noSharedWorker=1'
  },
  a: {dirs: [process.env.TG_A_DIST ?? `${ROOT}e2e/clients/telegram-tt/dist`], url: 'https://web.telegram.org/a/'}
};
const TYPES = {
  html: 'text/html', js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml', png: 'image/png', wasm: 'application/wasm',
  json: 'application/json', woff2: 'font/woff2', jpg: 'image/jpeg', ico: 'image/x-icon'
};

export const hasClient = (name) => existsSync(join(CLIENTS[name].dirs[0], 'index.html'));

/** 让页面里总是中午前后。假聊天记录的时间是按现在往回算的，跨了零点就多出一条日期分隔线，画面的高度也跟着变。 */
const HOURS = 12 - new Date().getUTCHours();
const TIMEZONE = HOURS ? `Etc/GMT${HOURS > 0 ? '-' : '+'}${Math.abs(HOURS)}` : 'Etc/UTC';

/** @param closed 用影子 DOM 封闭的那份，和正式版一样；测试看不到界面里面 */
export async function launch({client, scheme = 'light', viewport = {width: 1200, height: 800}, closed = false} = {}) {
  const extension = `${ROOT}${closed ? 'dist-test-closed' : 'dist-test'}`;
  const profile = mkdtempSync(join(tmpdir(), 'tg-translate-'));
  // 打开开发者模式，否则「重新加载」之后扩展会被停用
  mkdirSync(join(profile, 'Default'));
  writeFileSync(join(profile, 'Default', 'Preferences'), JSON.stringify({extensions: {ui: {developer_mode: true}}}));
  const context = await chromium.launchPersistentContext(profile, {
    channel: 'chromium',
    viewport,
    colorScheme: scheme,
    timezoneId: TIMEZONE,
    permissions: ['clipboard-read', 'clipboard-write'],
    args: [
      `--disable-extensions-except=${extension}`,
      `--load-extension=${extension}`,
      // 除了本机的假接口，任何域名都解析不了，保证不会连到真实服务器
      '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'
    ]
  });
  await context.route('https://web.telegram.org/**', serve);
  await context.addInitScript(prepare, client === 'a' ? stateForA() : null);

  const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker');
  const id = new URL(worker.url()).host;
  const session = {
    context,
    id,
    /** 后台可能被浏览器停掉再启动，每次都取当前的。 */
    worker: async() => context.serviceWorkers().findLast((w) => w.url().startsWith('chrome-extension:')) ?? context.waitForEvent('serviceworker'),
    async configure(settings) {
      await (await session.worker()).evaluate((s) => chrome.storage.local.set({settings: s}), settings);
    },
    /** 相当于在扩展管理页点「重新加载」。 */
    async reloadExtension() {
      await (await session.worker()).evaluate(() => void setTimeout(() => chrome.runtime.reload(), 50));
      await new Promise((r) => setTimeout(r, 1500));
    },
    stored: async(key) => (await (await session.worker()).evaluate((k) => chrome.storage.local.get(k), key))[key],
    open: async(name = client, hash = '') => {
      const page = context.pages().find((p) => p.url() === 'about:blank') ?? await context.newPage();
      await page.goto(CLIENTS[name].url + hash);
      return page;
    },
    close: async() => {
      await context.close();
      rmSync(profile, {recursive: true, force: true});
    }
  };
  // 首次安装会自动打开设置页
  await context.waitForEvent('page', {timeout: 3000}).catch(() => {});
  for(const page of context.pages()) if(page.url().startsWith('chrome-extension:')) await page.close();
  return session;
}

function serve(route) {
  const {pathname} = new URL(route.request().url());
  const [, name, rest] = /^\/([ka])\/(.*)$/.exec(pathname) ?? [];
  for(const dir of CLIENTS[name]?.dirs ?? []) {
    const file = join(dir, rest || 'index.html');
    if(!file.startsWith(dir) || !existsSync(file) || !statSync(file).isFile()) continue;
    return route.fulfill({status: 200, contentType: TYPES[file.split('.').pop()] ?? 'application/octet-stream', body: readFileSync(file)});
  }
  return route.fulfill({status: 404, body: ''});
}

/** 在页面自己的脚本之前运行：伪造登录状态，留一个口子推送「服务器更新」。 */
function prepare(state) {
  if(location.origin !== 'https://web.telegram.org') return;
  localStorage.setItem('account1', JSON.stringify({dcId: 2, userId: state ? '1' : 1, dc2_auth_key: '0'.repeat(512), dc2_server_salt: '0'.repeat(16), firstName: 'Me'}));
  window.__sent = [];
  if(state) {
    if(!sessionStorage.seeded) {
      sessionStorage.seeded = '1';
      localStorage.setItem('tt-global-state', state);
    }
    const Original = Worker;
    window.Worker = class extends Original {
      constructor(...args) {
        super(...args);
        if(/worker/i.test(String(args[0]))) (window.__workers ??= []).push(this);
      }
    };
    // Web A 的接口线程通过 message 事件交付服务器更新
    window.__push = (updates) => window.__workers.forEach((w) => w.dispatchEvent(new MessageEvent('message', {data: {payloads: [{type: 'updates', updates}]}})));
  } else {
    const channel = new BroadcastChannel('tg-mock');
    channel.onmessage = ({data}) => data.sent !== undefined && window.__sent.push(data.sent);
    window.__push = (data) => channel.postMessage(data);
  }
}

export const settingsFor = (model, patch = {}) => ({
  connections: [{id: 'c1', name: '', baseUrl: model.url, apiKey: 'sk-test-key', authMode: 'auto', model: 'mock-fast', thinking: 'auto', extraBody: '', extraHeaders: ''}],
  activeId: 'c1', targetLang: 'en', readLangs: ['zh', 'en'], autoTranslate: {private: true, group: true, channel: false},
  contextSize: 15, autoSummary: false, instructions: '', glossary: '', concurrency: 3, ...patch
});

/* ---------- 断言 ---------- */

export function checker(suite) {
  const failures = [];
  let passed = 0;
  return {
    ok(name, condition, detail = '') {
      if(condition) passed++;
      else failures.push(name);
      console.log(`${condition ? '  ✓' : '  ✗'} [${suite}] ${name}${condition || detail === '' ? '' : `\n      实际：${typeof detail === 'string' ? detail : JSON.stringify(detail)}`}`);
    },
    /** 等到条件成立，超时算失败。 */
    async until(name, probe, timeout = 6000) {
      const end = Date.now() + timeout;
      let last;
      do {
        last = await probe().catch((err) => String(err));
        if(last === true) return this.ok(name, true);
        await new Promise((r) => setTimeout(r, 50));
      } while(Date.now() < end);
      this.ok(name, false, last);
    },
    done() {
      console.log(`[${suite}] 通过 ${passed} 项${failures.length ? `，失败 ${failures.length} 项：${failures.join('；')}` : ''}`);
      return failures.length;
    }
  };
}

/** 页面上每条译文：消息 id → 显示的文字。已经发出请求的是「…」，出错的以「!」开头，屏幕外还没轮到的不列。 */
export const shown = (page) => page.evaluate(() => {
  const out = {};
  for(const el of document.querySelectorAll('[data-tg-translate]')) {
    const message = el.closest('[data-mid], [data-message-id]');
    if(!message || !el.shadowRoot || el.shadowRoot.querySelector('.dots:not(.live)')) continue;
    const {shadowRoot: root} = el;
    out[message.dataset.mid ?? message.dataset.messageId] = root.querySelector('.dots') ? '…' :
      root.querySelector('.error') ? '!' + root.textContent : root.textContent;
  }
  return out;
});
