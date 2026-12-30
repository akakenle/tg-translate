/** Web K：直接跳到某条消息（点通知、链接、引用、搜索结果都一样）之后，译文陆续到了，画面停在哪里。 */
import {checker, launch, settingsFor, shown} from './lib/browser.mjs';
import {sleep, startModel} from './lib/model.mjs';

const LIST = '.chat.active .bubbles-scrollable';

export default async function() {
  const t = checker('K 跳转');
  const model = await startModel();
  const s = await launch({client: 'k'});
  try {
    const settings = settingsFor(model);
    await s.configure(settings);
    const page = await s.open();
    await page.waitForSelector('a.chatlist-chat[data-peer-id="777"]', {timeout: 20_000});

    /** 屏幕上的消息：编号、上沿、下沿，以及译文从哪里开始。离已加载部分的末尾多远，加载到哪条。顶栏和置顶消息盖到哪里。 */
    const view = () => page.evaluate((LIST) => {
      const el = document.querySelector(LIST), box = el.getBoundingClientRect(), y = (n) => Math.round(n - box.top);
      const all = [...el.querySelectorAll('.bubble[data-mid]:not(.is-date)')].map((b) => {
        const {top, bottom} = b.getBoundingClientRect(), block = b.querySelector('[data-tg-translate]')?.getBoundingClientRect();
        return {id: +b.dataset.mid, top: y(top), bottom: y(bottom), original: y(block?.top ?? bottom)};
      });
      const bars = document.querySelectorAll('.chat.active > .topbar, .chat.active > .topbar .pinned-container');
      return {
        last: all.at(-1).id, gap: Math.round(el.scrollHeight - el.clientHeight - el.scrollTop), height: el.clientHeight,
        cover: y(Math.max(...[...bars].map((bar) => bar.getBoundingClientRect().bottom))),
        seen: all.filter(({top, bottom}) => bottom > 0 && top < el.clientHeight)
      };
    }, LIST);
    const at = async(id) => (await view()).seen.find((m) => m.id === id) ?? null;
    /** 看得到原文的第一条。 */
    const reading = async() => {
      const {seen, cover} = await view();
      return seen.find((m) => m.original > cover + 12);
    };
    const settled = async() => {
      const map = await shown(page);
      return Object.keys(map).length > 3 && !Object.values(map).includes('…') || map;
    };
    const add = (peer, text) => page.evaluate((data) => window.__push(data), {peer, add: text});
    const wheel = async(by, times) => {
      for(let i = 0; i < times; i++) {
        await page.mouse.wheel(0, by);
        await sleep(16);
      }
    };
    const languages = ['fr', 'de', 'es', 'it', 'pt', 'nl', 'sv'];
    /** 换一种目标语言，之前的译文就都不算数了，再跳到「Lists」里的某一条，等它标亮。 */
    const jump = async(id) => {
      await page.locator('a.chatlist-chat[data-peer-id="777"]').click();
      await page.waitForSelector(`${LIST} .bubble[data-mid="114"]`);
      await s.configure({...settings, targetLang: languages.shift()});
      await sleep(600);
      await page.evaluate((hash) => (location.hash = hash), `#803?message=${id}`);
      await page.waitForSelector(`${LIST} .bubble.is-highlighted[data-mid="${id}"]`);
      await page.mouse.move(700, 400);
    };

    // 别处开着的时候来了三条，点通知打开第一条：它本来就在末尾那一屏，三条都要看得到
    model.suffix = ' and please let me know as soon as you have had a chance to check it'.repeat(2);
    model.headerDelay = 800;
    await page.locator('a.chatlist-chat[data-peer-id="777"]').click();
    await page.waitForSelector(`${LIST} .bubble[data-mid="114"]`);
    for(const text of ['상자가 창고에 도착했어요', '색상은 두 가지예요', '편하실 때 답장 주세요']) await add(803, text);
    await sleep(500);
    await jump(1081);
    await sleep(1500);
    await t.until('（准备）跳到新来的第一条，译文到了', settled);
    await sleep(500);
    let now = await view();
    // 译文要是在客户端摆位置之前就到了，它会把跳到的那条放在正中间，离底部差几个像素
    t.ok('跳到新来的第一条：它和后面两条，连同译文，都看得到', now.gap <= 12 && now.last === 1083 && now.seen.find((m) => m.id === 1081)?.top > now.cover, now);

    // 还标亮着，对方又发来两条：客户端会滚到最新一条，译文到了以后仍然停在最底部
    await jump(1083);
    await sleep(300);
    await add(803, '아, 그리고 하나 더 있어요');
    await sleep(600);
    await add(803, '사진은 내일 보내 드릴게요');
    await sleep(2500);
    await t.until('（准备）标亮时又来了两条，译文到了', settled);
    await sleep(500);
    now = await view();
    t.ok('标亮时又来了两条：最新一条没有被输入框挡住', now.gap <= 1 && now.last === 1085, now);

    // 跳到以前的消息，马上往上翻去看前文，还标亮着，译文这时才到
    model.headerDelay = 0;
    let release = model.hold();
    await jump(1040);
    await page.mouse.wheel(0, -300);
    await sleep(200);
    // 多个浏览器同时跑时，200 毫秒后第一批请求可能还没有发出。仍须在目标取消标亮前看到等待状态。
    await t.until('（对照）翻上去的时候还标亮着，译文还没到', async() => {
      const map = await shown(page);
      const highlighted = await page.locator(`${LIST} .is-highlighted[data-mid="1040"]`).count();
      return highlighted && Object.values(map).includes('…') || {highlighted, map};
    }, 1500);
    let before = await reading();
    release();
    await sleep(500);
    await t.until('（准备）往上翻了一段，译文到了', settled);
    await sleep(300);
    let after = await at(before.id);
    t.ok('跳过去马上往上翻，译文到了，正在看的那条不动', Math.abs(after?.top - before.top) <= 3, [before, after]);

    // 标亮过后译文才到
    release = model.hold();
    await jump(1040);
    await sleep(500);
    before = await at(1040);
    await page.waitForSelector(`${LIST} .is-highlighted`, {state: 'detached'});
    t.ok('（对照）已经不标亮了，译文还没到', Object.values(await shown(page)).includes('…'), await shown(page));
    release();
    await sleep(500);
    await t.until('（准备）译文到了', settled);
    await sleep(300);
    after = await at(1040);
    t.ok('标亮过后译文才到，跳到的那条也不动', Math.abs(after?.top - before.top) <= 3, [before, after]);

    // 对话很长，只加载了这条前后的一段。关掉翻译后内容变矮，画面正好落在这一段的末尾上，Web K 就不再加载了
    model.headerDelay = 100;
    model.suffix = ' and please let me know as soon as you have had a chance to check it'.repeat(4);
    await jump(1022);
    await sleep(2500);
    await t.until('（准备）跳到以前的消息，译文到了', settled);
    await t.until('（准备）滚到离已加载部分的末尾 400 像素', async() => {
      now = await view();
      await page.evaluate(([LIST, by]) => void (document.querySelector(LIST).scrollTop += by), [LIST, now.gap - 400]);
      await sleep(400);
      return now.gap === 400 && now.last < 1080 && await settled() === true || now;
    });
    before = await reading();
    const button = page.locator('.chat.active .topbar [data-tg-translate] button'), toggle = page.locator('.panel[role="dialog"] #on');
    await button.click();
    await toggle.click();
    await t.until('关掉翻译后，客户端接着加载后面的消息', async() => (await view()).last > now.last || view());
    await sleep(500);
    after = await at(before.id);
    t.ok('正在看的那条还在屏幕上', after?.top > 0 && after.bottom < now.height, [before, after]);
    await toggle.click();
    await sleep(500);
    await t.until('（准备）再打开翻译', settled);
    await sleep(500);
    after = await at(before.id);
    t.ok('再打开翻译，它回到原处', Math.abs(after?.top - before.top) <= 3, [before, after]);
  } finally {
    await s.close();
    await model.close();
  }
  return t.done();
}
