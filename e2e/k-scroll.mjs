/** Web K：译文比原文长、来得又慢时，画面停在哪里；没等到就切走会怎样。 */
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {checker, launch, settingsFor, shown} from './lib/browser.mjs';
import {sleep, startModel} from './lib/model.mjs';

export default async function() {
  const t = checker('K 滚动');
  const model = await startModel();
  model.headerDelay = 1900;
  model.itemDelay = 200;
  model.suffix = ' and please let me know as soon as you have had a chance to check it';
  const s = await launch({client: 'k'});
  try {
    await s.configure(settingsFor(model));
    const page = await s.open();
    await page.waitForSelector('a.chatlist-chat[data-peer-id="777"]', {timeout: 20_000});
    await page.locator('a.chatlist-chat[data-peer-id="777"]').click();
    const gap = () => page.evaluate(() => {
      const el = document.querySelector('.chat.active .bubbles-scrollable');
      return Math.round(el.scrollHeight - el.clientHeight - el.scrollTop);
    });
    const chat = (id) => page.locator(`a.chatlist-chat[data-peer-id="${id}"]`).click();
    const settled = async() => {
      const map = await shown(page);
      return Object.keys(map).length >= 7 && !Object.values(map).includes('…') || map;
    };
    const add = (text) => page.evaluate((add) => window.__push({peer: 777, add}), text);
    const toEnd = () => page.evaluate(() => (document.querySelector('.chat.active .bubbles-scrollable').scrollTop = 1e6));
    /** 看得到的第一条是哪条、离顶部多远。最上面 72 像素被顶栏盖住了，再往下至少露出 12 像素才算看得到。 */
    const view = () => page.evaluate(() => {
      const el = document.querySelector('.chat.active .bubbles-scrollable'), edge = el.getBoundingClientRect().top;
      const first = [...el.querySelectorAll('.bubble[data-mid]')].find((b) => b.getBoundingClientRect().bottom > edge + 84);
      return {
        first: first.dataset.mid, top: Math.round(first.getBoundingClientRect().top - edge),
        gap: Math.round(el.scrollHeight - el.clientHeight - el.scrollTop), blocks: el.querySelectorAll('[data-tg-translate]').length
      };
    });
    const same = (a, b) => a.first === b.first && Math.abs(a.top - b.top) <= 3;
    const leaveAndReturn = async() => {
      const before = await view();
      await chat(-5000);
      await page.waitForSelector('.chat.active .bubble[data-mid="202"]');
      await sleep(800);
      await chat(777);
      await page.waitForSelector(`.chat.active .bubble[data-mid="${before.first}"]`);
      await sleep(1000);
      return [before, await view()];
    };
    await t.until('打开对话，请求已经发出', async() => (await shown(page))[114] === '…' || shown(page));

    // 接口还没回应时，往上滑一点点就停手
    await page.mouse.move(700, 400);
    await page.mouse.wheel(0, -40);
    await sleep(300);
    const start = await gap();
    let nearest = start;
    const end = Date.now() + 9000;
    while(Date.now() < end && await settled() !== true) nearest = Math.min(nearest, await gap());
    await sleep(600);
    t.ok('离底部只有一点点时停住，译文到来不会把人拽到底', start === 40 && Math.min(nearest, await gap()) >= 40, [start, nearest, await gap()]);

    // 没等到译文就切走，马上又切回来
    model.requests.length = 0;
    await chat(-5000);
    await t.until('换个对话，请求已经发出', async() => (await shown(page))[202] === '…' || shown(page));
    await chat(777);
    await page.waitForSelector('.chat.active .bubble[data-mid="114"]');
    await chat(-5000);
    await t.until('切回来接着等原来的请求', async() => (await shown(page))[202]?.startsWith('Got it') || shown(page));
    const asked = model.requests.flatMap((r) => r.asked.map((m) => m.text));
    t.ok('切来切去不重复请求', new Set(asked).size === asked.length, asked);
    await chat(777);
    await page.waitForSelector('.chat.active .bubble[data-mid="114"]');

    // 回到底部，来新消息：客户端用动画滚到底，译文在这之后才到
    await toEnd();
    await sleep(1200);
    model.headerDelay = 100;
    for(const text of ['배송비는 저희가 낼게요!', '내일 오전에 보내드릴게요']) {
      await add(text);
      await sleep(1500);
    }
    await t.until('新消息翻译后停在最底部', async() => await settled() === true && await gap() <= 1 || [await gap(), await shown(page)]);

    // 连着来很多条：动画一段接一段，译文在途中陆续插进来
    model.itemDelay = 5;
    model.headerDelay = 400;
    for(let i = 1; i <= 10; i++) {
      await add(`${i}번째 소식이에요. 확인해 주세요`);
      await sleep(150);
    }
    await t.until('连着来了 10 条，都翻译好', async() => await settled() === true && (await shown(page))[126]?.startsWith('[EN] 10번째') || shown(page));
    await sleep(1800);
    t.ok('仍然停在最底部', await gap() <= 1, await gap());

    // 接口很快、译文又比原文高得多：动画才放到一半，下面就长出一大截
    const {suffix} = model;
    model.suffix = '\nplease check it again'.repeat(5);
    const gaps = [];
    for(const [i, delay] of [30, 70, 110, 150, 190, 230].entries()) {
      model.headerDelay = delay;
      await add(`${i + 1}번 상자가 도착했어요`);
      const id = 127 + i, end = Date.now() + 3000;
      while(Date.now() < end && !(await shown(page))[id]?.startsWith('[EN]')) await sleep(30);
      await sleep(900);
      gaps.push((await shown(page))[id]?.startsWith('[EN]') ? await gap() : 'x');
    }
    t.ok('动画放到一半插进很长的译文，每次都停在最底部', gaps.every((g) => g <= 1), gaps);
    model.suffix = suffix;

    // 正在往上翻的时候来新消息
    await page.mouse.move(700, 400);
    await page.mouse.wheel(0, -500);
    await sleep(700);
    let before = await view();
    for(const text of ['이것도 봐 주세요', '급한 건 아니에요', '내일 봐요']) {
      await add(text);
      await sleep(250);
    }
    await sleep(1200);
    let after = await view();
    t.ok('往上翻着看，来了新消息，画面不动', same(before, after), [before, after]);

    // 离底部不远就切走；窗口变了大小再切走（这时 Web K 会不声不响地滚动）
    await toEnd();
    await sleep(800);
    await page.mouse.wheel(0, -90);
    await sleep(700);
    [before, after] = await leaveAndReturn();
    t.ok('离底部不远时切走再切回来，停在原处', same(before, after) && after.gap > 50, [before, after]);
    await page.mouse.wheel(0, -600);
    await sleep(700);
    await page.setViewportSize({width: 1200, height: 640});
    await sleep(700);
    [before, after] = await leaveAndReturn();
    t.ok('窗口变了大小，切走再切回来，停在原处', same(before, after), [before, after]);
    await page.setViewportSize({width: 1200, height: 800});
    await sleep(700);

    // 最难的情况：最上面那条只露出译文，原文已经滚出去了
    await page.mouse.move(700, 400);
    for(let i = 0; i < 4; i++) {
      await page.mouse.wheel(0, -300);
      await sleep(250);
    }
    await t.until('往上翻，译文都到了', settled);
    await sleep(300);
    await page.evaluate(() => {
      const el = document.querySelector('.chat.active .bubbles-scrollable'), edge = el.getBoundingClientRect().top;
      const ours = [...el.querySelectorAll('.bubble:not(.is-out) [data-tg-translate]')].find((b) => b.getBoundingClientRect().top > edge + 150);
      const {top, height} = ours.getBoundingClientRect();
      el.scrollTop += top + height / 2 - edge;
    });
    await sleep(800);
    [before, after] = await leaveAndReturn();
    t.ok('切走再切回来，停在原处', same(before, after) && after.blocks > 10, [before, after]);

    // 没打开的对话里来了 11 条：原文一屏放得下，加上译文就放不下了
    for(let i = 1; i <= 11; i++) await page.evaluate((i) => window.__push({peer: 778, add: `${i}번 상자는 어제 창고에서 나갔어요. 도착하면 알려 주세요!`}), i);
    await sleep(800);
    await chat(778);
    await page.waitForSelector('.chat.active .bubble.is-first-unread');
    await t.until('打开有未读消息的对话，译文出现', settled);
    await sleep(500);
    const unread = await page.evaluate(() => {
      const el = document.querySelector('.chat.active .bubbles-scrollable'), edge = el.getBoundingClientRect().top;
      return {top: Math.round(el.querySelector('.is-first-unread').getBoundingClientRect().top - edge), gap: Math.round(el.scrollHeight - el.clientHeight - el.scrollTop)};
    });
    t.ok('停在第一条未读，没有被译文顶出去', unread.top > 50 && unread.top < 300 && unread.gap > 100, unread);
    await chat(777);
    await page.waitForSelector(`.chat.active .bubble[data-mid="${before.first}"]`);
    await sleep(800);

    // 关掉翻译、往上翻、再打开
    const button = page.locator('.chat.active .topbar [data-tg-translate] button');
    const toggle = page.locator('.panel[role="dialog"] #on');
    await button.click();
    await toggle.click();
    await sleep(500);
    await page.keyboard.press('Escape');
    await page.mouse.move(700, 400);
    await page.mouse.wheel(0, -700);
    await sleep(700);
    before = await view();
    t.ok('（对照）翻译关掉了，往上翻了一段', !before.blocks && before.gap > 200, before);
    await button.click();
    await toggle.click();
    await t.until('打开翻译', settled);
    await sleep(500);
    after = await view();
    t.ok('往上翻了再打开翻译，画面不动', same(before, after) && after.blocks > 10, [before, after]);

    // 重新翻译。最上面那条只露出译文的最后一行：等的时候要是缩成和原文一样高，它就整条缩出屏幕了
    const again = page.locator('.panel[role="dialog"] button', {hasText: '重新翻译'});
    model.suffix = '\nplease check it again'.repeat(6);
    await again.click();
    await sleep(200);
    await t.until('（准备）译文都比原文长很多', settled);
    await page.evaluate(() => {
      const el = document.querySelector('.chat.active .bubbles-scrollable'), edge = el.getBoundingClientRect().top;
      const block = [...el.querySelectorAll('[data-tg-translate]')].find((b) => b.getBoundingClientRect().bottom > edge + 30);
      el.scrollTop += block.getBoundingClientRect().bottom - 20 - edge;
    });
    await sleep(800);
    before = await view();
    model.headerDelay = 1500;
    await again.click();
    await sleep(700);
    const waiting = await shown(page), during = await view();
    await sleep(1200);
    await t.until('重新翻译', settled);
    await sleep(500);
    after = await view();
    t.ok('点「重新翻译」，等的时候和译文回来以后，画面都不动', Object.values(waiting).includes('…') && same(before, during) && same(before, after) && before.gap > 200, [before, during, after]);

    // 最上面那条的原文滚出去了，只露出一截译文：看的是它下面那条，译文没了、变短，都不该推动下面那条
    const below = await page.evaluate(() => {
      const el = document.querySelector('.chat.active .bubbles-scrollable'), blocks = [...el.querySelectorAll('[data-tg-translate]')];
      el.scrollTop += blocks.at(-14).getBoundingClientRect().bottom - 132 - el.getBoundingClientRect().top;
      return blocks.at(-13).closest('.bubble').dataset.mid;
    });
    const place = () => page.evaluate((id) => {
      const el = document.querySelector('.chat.active .bubbles-scrollable');
      return Math.round(el.querySelector(`.bubble[data-mid="${id}"]`).getBoundingClientRect().top - el.getBoundingClientRect().top);
    }, below);
    await sleep(800);
    const places = [await place()];
    await toggle.click();
    await sleep(600);
    places.push(await place());
    await toggle.click();
    await t.until('关掉翻译再打开', settled);
    await sleep(500);
    places.push(await place());
    t.ok('关掉翻译再打开，正在看的那条不动', places[0] > 100 && places[0] < 300 && places.every((y) => Math.abs(y - places[0]) <= 3), places);
    model.suffix = '';
    await again.click();
    await sleep(2200);
    await t.until('译文变短', settled);
    await sleep(500);
    places.push(await place());
    t.ok('上面那条的译文变短，正在看的那条不动', Math.abs(places[3] - places[2]) <= 3, places);

    // 离底部不远：译文一没，下面不够长了，画面被挤到最底部。不能当成在看最新消息，再打开还要回到原处
    await page.keyboard.press('Escape');
    await page.mouse.move(700, 400);
    await t.until('（准备）滚到离底部 150 像素', async() => {
      // 后面的消息是分批加载的，滚到头才算到底
      await page.mouse.wheel(0, 3000);
      await sleep(500);
      if((await view()).gap > 1) return false;
      await page.mouse.wheel(0, -150);
      await sleep(800);
      before = await view();
      return before.gap === 150 && await settled() === true || before;
    });
    await button.click();
    await toggle.click();
    await sleep(800);
    const squeezed = await view();
    await toggle.click();
    await t.until('在离底部不远的地方关掉翻译再打开', settled);
    await sleep(500);
    after = await view();
    t.ok('关掉时被挤到了最底部，打开后回到原处', before.gap === 150 && squeezed.gap <= 1 && same(before, after), [before, squeezed, after]);
    // 被挤到最底部以后，自己往上翻过，又翻回最底部：这就是在看最新消息了
    await toggle.click();
    await page.keyboard.press('Escape');
    await sleep(800);
    await page.mouse.move(700, 400);
    await page.mouse.wheel(0, -200);
    await sleep(500);
    const up = await view();
    await page.mouse.wheel(0, 1000);
    await sleep(800);
    await button.click();
    await toggle.click();
    await t.until('翻回最底部后再打开翻译', settled);
    await sleep(500);
    after = await view();
    t.ok('关掉以后自己翻回了最底部，打开后就停在最底部', up.gap === 200 && after.gap <= 1, [up, after]);

    // 下面几种情况要卡准时机，在空白页上模拟
    const {outputFiles: [bundle]} = await build({
      stdin: {contents: `export * from './scroll'; export {countLines} from './text';`, resolveDir: fileURLToPath(new URL('../src/content', import.meta.url))},
      bundle: true, write: false, format: 'iife', globalName: 'keeper'
    });
    /** @param anchor 浏览器自带的滚动锚定开不开 */
    const simulate = async(anchor, steps) => {
      const blank = await s.context.newPage();
      await blank.goto('about:blank');
      const result = await blank.evaluate(`(async() => {
        ${bundle.text}
        const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
        const scroller = document.body.appendChild(document.createElement('div'));
        scroller.style.cssText = 'width: 300px; height: 600px; overflow-y: auto; overflow-anchor: ${anchor}';
        const messages = [];
        const add = () => {
          const box = scroller.appendChild(document.createElement('div'));
          box.style.height = '50px';
          messages.push({key: 'm' + messages.length, box});
          return messages.at(-1);
        };
        for(let i = 0; i < 40; i++) add();
        const chat = {id: 'x', list: 'x', scroller, items: () => messages.map(({key, box}) => [key, box]), restores: 'item', follows: (gap) => gap < 300, waits: false, firstUnread: () => null, covered: () => 0, focused: () => null};
        const k = new keeper.ScrollKeeper(() => messages);
        k.attach(chat);
        ${steps}
      })()`);
      await blank.close();
      return result;
    };

    // Web K 里有消息被编辑、被加上表情回应时，上面的消息会花四分之一秒挪过去。译文正好这时到，浏览器的滚动锚定不管用
    const moved = await simulate('auto', `
      scroller.scrollTop = 900;
      await sleep(300);
      const seen = messages[20].box, moves = [];
      for(const moving of [false, true]) {
        for(const {box} of messages.slice(18, 24)) if(moving) box.animate([{transform: 'translateY(20px)'}, {transform: 'none'}], 250);
        await sleep(80);
        const top = seen.getBoundingClientRect().top;
        k.change(() => {
          messages[moving ? 10 : 9].box.style.height = '180px';
          return true;
        });
        moves.push(Math.round(seen.getBoundingClientRect().top - top));
        await sleep(400);
      }
      return moves;
    `);
    t.ok('上面插入译文时，消息正在做移动动画，画面也不跳', moved.every((n) => n === 0), moved);

    // 关掉翻译，内容变矮了，Web K 趁机在上面加载了更早的历史，再打开翻译。这期间没有人滚动过
    const back = await simulate('none', `
      const blocks = messages.map(({box}) => {
        box.style.height = '';
        box.appendChild(document.createElement('div')).style.height = '50px';
        const block = document.createElement('div');
        block.setAttribute('data-tg-translate', '');
        block.style.height = '40px';
        return block;
      });
      const old = [...messages], show = (on) => k.change(() => {
        old.forEach(({box}, i) => on ? box.append(blocks[i]) : blocks[i].remove());
        return true;
      });
      show(true);
      // 第 20 条只露出译文
      scroller.scrollTop = 20 * 90 + 60;
      await sleep(300);
      const top = () => Math.round(old[21].box.getBoundingClientRect().top), tops = [top()];
      show(false);
      tops.push(top());
      for(let i = 0; i < 10; i++) {
        scroller.prepend(add().box);
        messages.unshift(messages.pop());
      }
      scroller.scrollTop += 500;
      await sleep(300);
      show(true);
      return [...tops, top()];
    `);
    t.ok('关掉翻译后客户端加载了历史，再打开，画面也不动', back[0] > 0 && back.every((y) => y === back[0]), back);

    // 只有零星几条外文的对话：最上面那条只露出译文，浏览器的滚动锚定却锚在它身上，译文一没，下面的都跟着上移
    const few = await simulate('auto', `
      const blocks = [19, 20].map((i) => {
        const {box} = messages[i], block = document.createElement('div');
        box.style.height = '';
        box.appendChild(document.createElement('div')).style.height = '50px';
        block.setAttribute('data-tg-translate', '');
        block.style.height = '40px';
        return [box, block];
      });
      const show = (on) => k.change(() => {
        for(const [box, block] of blocks) on ? box.append(block) : block.remove();
        return true;
      });
      show(true);
      scroller.scrollTop = 20 * 50 + 40 + 60;
      await sleep(300);
      const top = () => Math.round(messages[21].box.getBoundingClientRect().top), tops = [top()];
      for(const on of [false, true]) {
        show(on);
        tops.push(top());
        await sleep(300);
      }
      return tops;
    `);
    t.ok('只有零星几条译文，关掉翻译再打开，正在看的那条也不动', few[0] > 0 && few.every((y) => y === few[0]), few);

    // 翻到很早以前，后面的还没加载，网速又慢：译文到了，不能把这一段的末尾当成最新消息跟过去
    const middle = await simulate('none', `
      chat.follows = () => false;
      scroller.scrollTop = 1e6;
      await sleep(300);
      const seen = messages[30].box, top = seen.getBoundingClientRect().top;
      k.change(() => {
        messages[33].box.style.height = '150px';
        return true;
      });
      await sleep(300);
      return [Math.round(seen.getBoundingClientRect().top - top), Math.round(scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop)];
    `);
    t.ok('停在已加载部分的末尾，后面其实还有，译文到了，画面不动', middle[0] === 0 && middle[1] === 100, middle);

    // Web K 新加载的消息从小放大，这时量行数会量少，等译文时留的地方就不够
    const counted = await simulate('auto', `
      const {box} = messages.at(-1), text = box.appendChild(document.createElement('span'));
      box.style.cssText = 'font: 16px/21px sans-serif; width: 200px';
      text.textContent = 'word '.repeat(80);
      const counts = [keeper.countLines(text)];
      for(const scale of [0.8, 0.9]) {
        box.style.transform = 'scale(' + scale + ')';
        counts.push(keeper.countLines(text));
      }
      return [...counts, box.offsetHeight / 21];
    `);
    t.ok('消息正在放大时，也能量准有几行', counted[0] > 5 && counted.every((n) => n === counted[0]), counted);

    // 新消息刚到就切到别的标签页：Web K 的动画停在半路，译文在看不见时到了，回来后它又补放最后一帧，退回按旧高度算好的终点。
    // Playwright 里的页面永远算「看得见」
    const returned = await simulate('none', `
      let hidden = false;
      Object.defineProperty(document, 'hidden', {get: () => hidden});
      const show = (on) => {
        hidden = !on;
        document.dispatchEvent(new Event('visibilitychange'));
      };
      scroller.scrollTop = 1e6;
      await sleep(400);
      const message = add(), end = scroller.scrollHeight - scroller.clientHeight;
      k.arrive(message, true);
      scroller.scrollTop = end - 30;
      await sleep(100);
      show(false);
      await sleep(700);
      k.change(() => {
        message.box.style.height = '150px';
        return true;
      });
      await sleep(1800);
      show(true);
      scroller.scrollTop = end;
      await sleep(1000);
      return Math.round(scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop);
    `);
    t.ok('新消息刚到就切走标签页，回来仍然在最底部', returned <= 1, returned);
  } finally {
    await s.close();
    await model.close();
  }
  return t.done();
}
