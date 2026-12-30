/** Web A：插入译文时，画面停在哪里。它会把「内容变高很多」误认为原来停在底部，见 src/content/scroll.ts。 */
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {checker, launch, settingsFor, shown} from './lib/browser.mjs';
import {sleep, startModel} from './lib/model.mjs';

export default async function(shots) {
  const t = checker('A 滚动');
  const model = await startModel();
  const s = await launch({client: 'a'});
  try {
    const settings = settingsFor(model);
    await s.configure(settings);
    const page = await s.open('a', '#-5000');
    const list = '#MiddleColumn .Transition_slide-active > .MessageList';
    const chat = (id) => page.locator(`#LeftColumn a.ListItem-button[href="#${id}"]`).click();
    const button = page.locator('#MiddleColumn .MiddleHeader [data-tg-translate] button');
    const toggle = page.locator('.panel[role="dialog"] #on');
    /** 看得到的第一条是哪条、离顶部多远；未读分隔线在哪；离底部多远。最上面一截被顶栏和置顶消息盖住了，再往下至少露出 12 像素才算看得到。 */
    const view = () => page.evaluate((sel) => {
      const el = document.querySelector(sel), edge = el.getBoundingClientRect().top;
      const bars = [...document.querySelectorAll('#MiddleColumn .MiddleHeader, #MiddleColumn .MiddleHeaderPanesIsland > *')];
      const cover = Math.max(...bars.map((bar) => bar.getBoundingClientRect().bottom));
      const first = [...el.querySelectorAll('.Message[data-message-id]')].find((m) => m.getBoundingClientRect().bottom > cover + 12);
      const divider = el.querySelector('.unread-divider');
      return {
        first: first.dataset.messageId, top: Math.round(first.getBoundingClientRect().top - edge),
        unread: divider && Math.round(divider.getBoundingClientRect().top - edge),
        gap: Math.round(el.scrollHeight - el.clientHeight - el.scrollTop),
        blocks: el.querySelectorAll('[data-tg-translate]').length
      };
    }, list);
    const same = (a, b) => a.first === b.first && Math.abs(a.top - b.top) <= 3;
    const settled = async() => {
      const map = await shown(page);
      return Object.keys(map).length > 3 && !Object.values(map).includes('…') || map;
    };

    await page.waitForSelector(`${list} .Message[data-message-id="206"]`, {timeout: 20_000});
    await chat(778);
    await page.waitForSelector(`${list} .Message[data-message-id="41"]`);
    await t.until('打开有未读消息的对话，译文出现', settled);
    await sleep(500);
    const unread = await view();
    t.ok('停在第一条未读，没有被拉到底，也没有被顶栏盖住', unread.unread > 60 && unread.unread < 300 && unread.gap > 200, unread);
    await page.screenshot({path: `${shots}/a-unread.png`});

    // 先关掉翻译，往上翻，再打开
    await chat(777);
    await page.waitForSelector(`${list} .Message[data-message-id="114"]`);
    await t.until('换一个对话', settled);
    await button.click();
    await toggle.click();
    await page.keyboard.press('Escape');
    await page.mouse.move(700, 400);
    for(let i = 0; i < 2; i++) {
      await page.mouse.wheel(0, -300);
      await sleep(250);
    }
    await sleep(400);
    let before = await view();
    t.ok('（对照）关着翻译，往上翻了一段', before.gap > 500 && !before.blocks, before);
    await button.click();
    await toggle.click();
    await t.until('打开翻译', settled);
    await sleep(500);
    let after = await view();
    t.ok('往上翻了再打开翻译，画面不动', same(before, after) && after.gap > 500 && after.blocks > 40, [before, after]);
    await page.keyboard.press('Escape');

    // 切走再切回来
    await page.mouse.move(700, 400);
    await page.mouse.wheel(0, -500);
    await sleep(1200);
    before = await view();
    await chat(-5000);
    await page.waitForSelector(`${list} .Message[data-message-id="206"]`);
    await sleep(800);
    await chat(777);
    await page.waitForSelector(`${list} .Message[data-message-id="${before.first}"]`);
    const at = await view();
    t.ok('切回来的第一眼就有译文，而且还在原处', same(before, at) && at.blocks > 40, [before, at]);
    await sleep(1000);
    after = await view();
    t.ok('过一会还在原处', same(before, after), [before, after]);

    // 重新翻译。最上面那条只露出译文的最后一行：等的时候要是缩成和原文一样高，它就整条缩出屏幕了
    const again = async() => {
      await button.click();
      await page.locator('.panel[role="dialog"] button', {hasText: '重新翻译'}).click();
      await page.keyboard.press('Escape');
    };
    model.suffix = '\nplease check it again'.repeat(6);
    await again();
    await sleep(200);
    await t.until('（准备）译文都比原文长很多', settled);
    await page.evaluate((sel) => {
      const el = document.querySelector(sel), edge = el.getBoundingClientRect().top;
      const block = [...el.querySelectorAll('[data-tg-translate]')].find((b) => b.getBoundingClientRect().bottom > edge + 90);
      el.scrollTop += block.getBoundingClientRect().bottom - 20 - edge;
    }, list);
    await sleep(800);
    before = await view();
    model.headerDelay = 1500;
    await again();
    await sleep(700);
    const waiting = await shown(page), during = await view();
    await sleep(1200);
    await t.until('重新翻译', settled);
    await sleep(500);
    after = await view();
    t.ok('点「重新翻译」，等的时候和译文回来以后，画面都不动', Object.values(waiting).includes('…') && same(before, during) && same(before, after) && before.gap > 200, [before, during, after]);

    // 最上面那条的原文滚出去了，只露出一截译文：看的是它下面那条，译文没了、变短，都不该推动下面那条
    const below = await page.evaluate((sel) => {
      const el = document.querySelector(sel), blocks = [...el.querySelectorAll('[data-tg-translate]')];
      el.scrollTop += blocks.at(-14).getBoundingClientRect().bottom - 172 - el.getBoundingClientRect().top;
      return blocks.at(-13).closest('.Message').dataset.messageId;
    }, list);
    const place = () => page.evaluate(([sel, id]) => {
      const el = document.querySelector(sel);
      return Math.round(el.querySelector(`.Message[data-message-id="${id}"]`).getBoundingClientRect().top - el.getBoundingClientRect().top);
    }, [list, below]);
    await sleep(800);
    const places = [await place()];
    await button.click();
    await toggle.click();
    await sleep(600);
    places.push(await place());
    await toggle.click();
    await page.keyboard.press('Escape');
    await t.until('关掉翻译再打开', settled);
    await sleep(500);
    places.push(await place());
    t.ok('关掉翻译再打开，正在看的那条不动', places[0] > 100 && places[0] < 300 && places.every((y) => Math.abs(y - places[0]) <= 3), places);
    model.suffix = '';
    model.headerDelay = 0;
    await again();
    await sleep(700);
    await t.until('译文变短', settled);
    await sleep(500);
    places.push(await place());
    t.ok('上面那条的译文变短，正在看的那条不动', Math.abs(places[3] - places[2]) <= 3, places);

    // 置顶消息的列表叠在原来的列表上面，返回时原来的还在。最上面那条只露出一点点：译文一拿掉，它就整条滚出去了
    const openPinned = async(expected = '20,40,60') => {
      await page.locator('#MiddleColumn .MiddleHeaderPanesIsland button').first().click();
      await t.until('（准备）打开置顶消息的列表', async() => {
        const ids = await page.evaluate((sel) => [...document.querySelectorAll(`${sel} .Message[data-message-id]`)].map((m) => m.dataset.messageId).join(), list);
        return ids === expected || ids;
      });
      await sleep(600);
    };
    await page.evaluate((sel) => {
      const el = document.querySelector(sel), edge = el.getBoundingClientRect().top;
      const block = [...el.querySelectorAll('[data-tg-translate]')].find((b) => b.getBoundingClientRect().top > edge + 100);
      el.scrollTop += block.closest('.message-list-item').getBoundingClientRect().bottom - 4 - edge;
    }, list);
    await t.until('（准备）译文都到了', settled);
    await sleep(800);
    before = await view();
    await openPinned();
    await page.keyboard.press('Escape');
    await sleep(1500);
    after = await view();
    t.ok('看完置顶消息返回，还在原来读到的地方', same(before, after) && after.gap > 500, [before, after]);
    /** 上沿、下沿在屏幕的什么位置（0 到 1）。 */
    const spot = (id) => page.evaluate(([sel, id]) => {
      const el = document.querySelector(sel), {top, height} = el.getBoundingClientRect();
      const box = el.querySelector(`.Message[data-message-id="${id}"]`)?.getBoundingClientRect();
      return [box?.top, box?.bottom].map((y) => Math.round((y - top) / height * 100) / 100);
    }, [list, id]);
    /** 从置顶列表跳过去，过一会看它在哪。 */
    const jumpTo = async(id, wait = 1500) => {
      const pinned = page.locator(`${list} .message-list-item[data-message-id="${id}"]`).first();
      await pinned.hover();
      await pinned.locator('.message-action-button').first().click();
      await sleep(wait);
      await page.waitForSelector(`${list} .Message[data-message-id="${id}"]`);
      return spot(id);
    };
    for(const id of [20, 60]) {
      await openPinned();
      const [top, bottom] = await jumpTo(id);
      t.ok(`从置顶列表跳到第 ${id} 条，它在屏幕中间`, top > 0.3 && top < 0.7, [top, bottom]);
    }

    // 离底部不远：译文一拿掉，内容变矮，画面就被挤到底部，Web A 也会当成本来就停在底部
    const toGap = async(gap) => {
      // 往下滚时可能会再加载一截，所以要反复几次
      await t.until(`（准备）滚到离底部 ${gap} 像素`, async() => {
        const now = (await view()).gap;
        if(now !== gap) {
          await page.evaluate(([sel, by]) => void (document.querySelector(sel).scrollTop += by), [list, now - gap]);
          await sleep(400);
          return now;
        }
        await sleep(900);
        return (await view()).gap === gap && await settled() === true;
      });
    };
    for(const gap of [350, 900]) {
      await toGap(gap);
      before = await view();
      await openPinned();
      await page.keyboard.press('Escape');
      await sleep(1500);
      after = await view();
      t.ok(`离底部 ${gap} 像素时，看完置顶消息返回，还在原处`, same(before, after) && before.gap === gap, [before, after]);
    }
    // 返回时 Web A 会把置顶栏收起、放出好几次，机器忙的时候，画面会停在离底部差一截的地方
    await toGap(350);
    before = await view();
    await openPinned();
    await page.evaluate((sel) => {
      const off = () => {
        const el = document.querySelector(`#MiddleColumn .Transition_slide-to > .MessageList, ${sel}`), back = el?.querySelector('.Message[data-message-id="101"]');
        const done = back && el.querySelector('[data-tg-translate]');
        if(back) el.style.scrollSnapType = done ? '' : 'none';
        if(back && !done) el.scrollTop = el.scrollHeight - el.clientHeight - 48;
        if(!done) requestAnimationFrame(off);
      };
      off();
    }, list);
    await page.keyboard.press('Escape');
    await sleep(1500);
    after = await view();
    t.ok('返回时画面停在离底部差一截的地方，也放得回原处', same(before, after), [before, after]);
    // 同样的地方关掉翻译再打开：关掉时被挤到了最底部，但不能当成在看最新消息，打开后要回到原处
    await toGap(150);
    before = await view();
    await button.click();
    await toggle.click();
    await sleep(800);
    const squeezed = await view();
    await toggle.click();
    await page.keyboard.press('Escape');
    await t.until('在离底部不远的地方关掉翻译再打开', settled);
    await sleep(500);
    after = await view();
    t.ok('关掉时被挤到了最底部，打开后回到原处', squeezed.gap <= 1 && same(before, after), [before, squeezed, after]);
    // 被挤到最底部以后，自己往上翻过，又翻回最底部：这就是在看最新消息了
    await button.click();
    await toggle.click();
    await page.keyboard.press('Escape');
    await sleep(800);
    await page.mouse.move(700, 400);
    await page.mouse.wheel(0, -300);
    await sleep(500);
    const up = await view();
    await page.mouse.wheel(0, 1000);
    await sleep(800);
    await button.click();
    await toggle.click();
    await page.keyboard.press('Escape');
    await t.until('翻回最底部后再打开翻译', settled);
    await sleep(500);
    after = await view();
    t.ok('关掉以后自己翻回了最底部，打开后就停在最底部', up.gap === 300 && after.gap <= 1, [up, after]);
    // 跳到靠近末尾的消息：这时停在底部，但不能跟着译文滚到底，把它顶出去；最后一条要连译文一起看得到
    await page.evaluate((u) => window.__push([u]), {'@type': 'updatePinnedIds', chatId: '777', isPinned: true, messageIds: [106, 114]});
    for(const id of [106, 114]) {
      await toGap(350);
      await openPinned('20,40,60,106,114');
      const [top, bottom] = await jumpTo(id);
      t.ok(`跳到靠近末尾的第 ${id} 条，它整条都看得到`, top > 0.15 && bottom < 0.92, [top, bottom]);
    }

    const toEnd = () => page.evaluate((sel) => (document.querySelector(sel).scrollTop = 1e6), list);
    /** @param quoted 引用了哪条；带上就算自己发的 */
    const send = (chatId, id, text, quoted) => page.evaluate((u) => window.__push([u]), {
      '@type': 'newMessage', chatId, id,
      message: {
        id, chatId, date: Math.floor(Date.now() / 1000), isOutgoing: !!quoted, senderId: quoted ? '1' : chatId.replace('-5000', '801'), content: {text: {text}},
        ...(quoted && {replyInfo: {type: 'message', replyToMsgId: quoted}})
      }
    });
    const clickQuote = (id) => page.locator(`${list} .Message[data-message-id="${id}"] .EmbeddedMessage`).first().click();
    // 点引用跳到同一屏的某条，还标亮着，又来了一条，译文比原文长得多：Web A 滚到最底下，译文到了以后也要停在最底下
    await toEnd();
    await sleep(600);
    await send('777', 115, 'Look at this one again', 111);
    await t.until('（准备）自己发了一条，在最底部', async() => (await view()).gap <= 1 && !!await page.locator(`${list} .Message[data-message-id="115"]`).count());
    await sleep(1200);
    model.suffix = '\nplease check it again'.repeat(4);
    model.headerDelay = 400;
    await clickQuote(115);
    await sleep(300);
    await send('777', 116, '아, 그리고 하나 더 있어요');
    await sleep(2500);
    await t.until('（准备）标亮时又来了一条，译文到了', async() => (await shown(page))[116]?.endsWith('again') || shown(page));
    await sleep(500);
    after = await view();
    t.ok('标亮时又来了一条：它没有被输入框挡住', after.gap <= 1, after);
    // 跳到前面还没翻译的一段，译文等标亮过后才陆续到
    await send('777', 117, 'And this one', 45);
    await sleep(1500);
    await s.configure({...settings, targetLang: 'fr'});
    await sleep(300);
    await t.until('（准备）换一种目标语言，之前的译文不算数了', settled);
    model.suffix = '\nplease check it again'.repeat(6);
    model.headerDelay = 0;
    model.itemDelay = 120;
    const release = model.hold();
    await clickQuote(117);
    await page.waitForSelector(`${list} .Message.focused[data-message-id="45"]`);
    await sleep(600);
    await page.waitForSelector(`${list} .Message.focused`, {state: 'detached'});
    const landed = await spot(45);
    t.ok('（对照）已经不标亮了，译文还没到', Object.values(await shown(page)).includes('…'), await shown(page));
    release();
    await sleep(500);
    await t.until('（准备）译文到了', settled);
    await sleep(500);
    const stayed = await spot(45);
    t.ok('标亮过后译文才到，跳到的那条不动', landed[0] > 0.2 && Math.abs(stayed[0] - landed[0]) <= 0.01, [landed, stayed]);
    model.suffix = '';
    model.itemDelay = 30;

    // 下面换到消息少的对话：加载的消息到了上限（80 条）时，来一条新的 Web A 就裁掉一截，不开翻译也常常跳到底
    let last = 70;
    const add = (text) => send('778', ++last, text);
    await chat(778);
    await page.waitForSelector(`${list} .Message[data-message-id="41"]`);
    await toEnd();
    await sleep(1200);

    // 往上翻着看的时候来了新消息，之后没再滚动就切走：Web A 记的是「离底部多远」，不知道底部又长了
    await page.mouse.move(700, 400);
    await page.mouse.wheel(0, -700);
    await sleep(1000);
    before = await view();
    await add('이것도 봐 주세요');
    await add('급한 건 아니에요');
    await sleep(1200);
    after = await view();
    t.ok('往上翻着看，来了新消息，画面不动', same(before, after) && after.gap > before.gap + 100, [before, after]);
    const leaveAndReturn = async() => {
      const before = await view();
      await chat(-5000);
      await page.waitForSelector(`${list} .Message[data-message-id="206"]`);
      await sleep(800);
      await chat(778);
      await page.waitForSelector(`${list} .Message[data-message-id="${before.first}"]`);
      await sleep(1000);
      return [before, await view()];
    };
    [before, after] = await leaveAndReturn();
    t.ok('这时切走再切回来，还在原处', same(before, after), [before, after]);
    // 停下之后末尾又长了，切走，回来只看了一眼又走：Web A 还没来得及记下新的「离底部多远」，下次恢复的仍是旧的
    const glances = [];
    for(const stay of [90, 130, 170, 210]) {
      await add(`${stay}번 상자는 내일 도착해요`);
      await sleep(1200);
      before = await view();
      await chat(-5000);
      await page.waitForSelector(`${list} .Message[data-message-id="206"]`);
      await sleep(600);
      await chat(778);
      await sleep(stay);
      await chat(-5000);
      await page.waitForSelector(`${list} .Message[data-message-id="206"]`);
      await sleep(600);
      await chat(778);
      await page.waitForSelector(`${list} .Message[data-message-id]`);
      await sleep(1500);
      after = await view();
      glances.push(same(before, after) ? 0 : [stay, before, after]);
    }
    t.ok('回来只看一眼又走，再回来，还在原处', glances.every((moved) => !moved), glances);

    // 关掉翻译再打开：上方一次插入很多译文，末尾会临时垫一段空白，不能算进「离底部多远」
    await button.click();
    await toggle.click();
    await sleep(700);
    await toggle.click();
    await t.until('关掉翻译再打开', settled);
    await page.keyboard.press('Escape');
    await sleep(700);
    [before, after] = await leaveAndReturn();
    t.ok('没再滚动就切走，回来还在原处', same(before, after), [before, after]);

    // 连着来很多条：动画一段接一段，译文在途中陆续插进来
    await toEnd();
    await sleep(1200);
    model.suffix = ' and please let me know as soon as you have had a chance to check it';
    model.headerDelay = 400;
    model.itemDelay = 5;
    for(let i = 1; i <= 10; i++) {
      await add(`${i}번째 소식이에요. 확인해 주세요`);
      await sleep(150);
    }
    await t.until('连着来了 10 条，都翻译好', async() => await settled() === true && (await shown(page))[last]?.startsWith('[EN] 10번째') || shown(page));
    await sleep(1800);
    after = await view();
    t.ok('仍然停在最底部', after.gap <= 1, after);

    // 窗口不在前台时来了很多条：停在第一条新消息上，回来从那里读起
    await page.evaluate(() => window.dispatchEvent(new Event('blur')));
    const first = last + 1;
    for(let i = 1; i <= 14; i++) {
      await add(`${i}번 상자는 창고에서 나갔어요. 도착하면 알려 주세요!`);
      await sleep(60);
    }
    await t.until('窗口不在前台时来了 14 条，看得见的都翻译好', async() => await settled() === true && (await shown(page))[first + 6]?.startsWith('[EN] 7번') || shown(page));
    await sleep(1500);
    const topOf = (id) => page.evaluate(([sel, id]) => {
      const el = document.querySelector(sel);
      return Math.round(el.querySelector(`.Message[data-message-id="${id}"]`).getBoundingClientRect().top - el.getBoundingClientRect().top);
    }, [list, id]);
    let missed = await topOf(first);
    after = await view();
    t.ok('第一条新消息还看得到，没有被译文顶出去', missed > 50 && missed < 200 && after.gap > 100, [missed, after]);
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));

    // 离底部不远也一样。第一条来的时候 Web A 没有滚，后面来了一条很长的，它才滚过去，停在底部，之后又来了很多
    let id = 206;
    const post = (text) => send('-5000', ++id, text);
    await chat(-5000);
    await page.waitForSelector(`${list} .Message[data-message-id="206"]`);
    for(let i = 1; i <= 12; i++) await post(`${i}번 자료는 메일로 보냈어요`);
    await sleep(1500);
    // 从最底部只退 150 像素，会被滚动吸附吸回去
    await page.mouse.move(700, 400);
    await page.mouse.wheel(0, -400);
    await sleep(500);
    await toGap(150);
    await page.evaluate(() => window.dispatchEvent(new Event('blur')));
    await post('네');
    await sleep(300);
    missed = [id, await topOf(id)];
    await post('정리해 봤어요\n'.repeat(9) + '확인해 주세요');
    await sleep(2000);
    const rested = await view();
    for(let i = 1; i <= 10; i++) {
      await post(`${i}번 회의실로 와 주세요`);
      await sleep(60);
    }
    await sleep(2500);
    after = await view();
    missed.push(await topOf(missed[0]));
    t.ok('（对照）第一条来的时候还在屏幕下面，后来才滚到底', missed[1] > 800 && rested.gap <= 1, [missed, rested]);
    t.ok('离底部不远时来了很多条：第一条也还看得到', missed[2] > 50 && missed[2] < 200 && after.gap > 100, [missed, after]);
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));

    // 带话题的群：两个话题是同一个对话，要各记各的位置。末尾又长了一截，Web A 自己恢复的话会偏
    const topic = async(id, message) => {
      await page.locator(`#LeftColumn a[href="#-1000000007000_${id}"]`).first().click();
      await page.waitForSelector(`${list} .Message[data-message-id="${message}"]`);
    };
    await page.locator('#LeftColumn a.ListItem-button[href^="#-1000000007000"]').first().click();
    await topic(11, 1070);
    await t.until('打开一个话题，有译文', settled);
    await sleep(1000);
    await page.mouse.move(700, 400);
    for(let i = 0; i < 4; i++) {
      await page.mouse.wheel(0, -400);
      await sleep(250);
    }
    await t.until('往上翻一段停下来', settled);
    await sleep(800);
    const stopped = await view();
    for(const id of [1201, 1202]) {
      await page.evaluate((u) => window.__push([u]), {
        '@type': 'newMessage', chatId: '-1000000007000', id,
        message: {
          id, chatId: '-1000000007000', date: Math.floor(Date.now() / 1000), isOutgoing: false, senderId: '801', content: {text: {text: '저는 찬성이에요. 이대로 진행해 주세요'}},
          replyInfo: {type: 'message', replyToMsgId: 11, replyToTopId: 11, isForumTopic: true}
        }
      });
    }
    await sleep(1500);
    before = await view();
    await topic(12, 1140);
    await sleep(1500);
    await topic(11, before.first);
    await sleep(1500);
    after = await view();
    t.ok('（对照）停下之后，末尾又来了两条', same(stopped, before) && before.gap > stopped.gap + 80, [stopped, before]);
    t.ok('看了一眼另一个话题再切回来，还在原处', same(before, after), [before, after]);

    // 插入译文时浏览器会自己挪动滚动位置，锚在哪条消息上说不准，页面刚启动时甚至会直接到底。这里把几种结果都模拟一遍
    const {outputFiles: [bundle]} = await build({
      entryPoints: [fileURLToPath(new URL('../src/content/scroll.ts', import.meta.url))], bundle: true, write: false, format: 'iife', globalName: 'keeper'
    });
    const [moves, reserved, late, returned] = await page.evaluate(`(async() => {
      ${bundle.text}
      const open = () => {
        const scroller = document.body.appendChild(document.createElement('div'));
        scroller.style.cssText = 'position: fixed; inset: 0 auto auto 0; width: 300px; height: 600px; overflow-y: auto; overflow-anchor: none';
        const content = scroller.appendChild(document.createElement('div'));
        const message = (key) => {
          const box = document.createElement('div');
          box.style.paddingBottom = '40px';
          return {key, box};
        };
        const messages = Array.from({length: 60}, (_, i) => message('m' + i));
        content.append(...messages.map(({box}) => box));
        const top = (i) => Math.round(messages[i].box.getBoundingClientRect().top);
        const items = () => messages.map(({key, box}) => [key, box]);
        const chat = {id: 'x', list: 'x', scroller, content, items, restores: 'offset', follows: () => true, waits: false, firstUnread: () => messages[50].box, covered: () => 56, focused: () => null};
        const k = new keeper.ScrollKeeper(() => messages);
        k.attach(chat);
        const translate = (list) => {
          for(const {box} of list) box.appendChild(document.createElement('div')).style.height = '50px';
          return true;
        };
        const close = () => {
          k.attach(null);
          scroller.remove();
        };
        return {scroller, content, message, messages, top, k, chat, translate, close};
      };
      const place = (start, move, reserve = 0) => {
        const {scroller, content, messages, top, k, translate, close} = open();
        scroller.scrollTop = start;
        const seen = messages.findIndex((_, i) => top(i) > 0), before = top(seen);
        k.change(() => {
          translate(messages);
          if(move !== null) scroller.scrollTop = move;
          return true;
        });
        // 照 Web A 的做法：在顶上腾出一截，再按「离底部多远」补偿
        const depth = scroller.scrollHeight - scroller.scrollTop;
        content.style.paddingTop = reserve + 'px';
        if(reserve) scroller.scrollTop = scroller.scrollHeight - depth;
        const result = {unread: top(50), moved: top(seen) - before};
        close();
        return result;
      };
      // 照 Web A 的做法：上方补载一段历史，把画面移回原处；画面刷新时再看内容变高了多少，像是原本停在底部就滚到底。
      // 平时它知道自己在补载历史，会跳过这一步，机器忙的时候跳不过
      const history = async() => {
        const {scroller, content, message, messages, top, k, translate, close} = open();
        const frame = () => new Promise((done) => requestAnimationFrame(() => setTimeout(done)));
        let height = 0;
        new ResizeObserver(([{contentRect}]) => {
          const grown = height && contentRect.height - height;
          height = contentRect.height;
          if(grown > 0 && scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop - grown <= 50) scroller.scrollTop = 1e6;
        }).observe(content);
        await frame();
        const before = top(0), older = Array.from({length: 40}, (_, i) => message('h' + i));
        content.prepend(...older.map(({box}) => box));
        messages.unshift(...older);
        k.change(() => translate(older));
        scroller.scrollTop += top(40) - before;
        await frame();
        await frame();
        const result = {moved: top(40) - before, left: scroller.childElementCount};
        close();
        return result;
      };
      // 上方有一条消息被删除，页面没有滚动事件。点开置顶列表时拿掉译文，期间下方又加载了一页历史
      const pinned = async() => {
        const {scroller, content, message, messages, top, k, chat, translate, close} = open();
        scroller.scrollTop = 670;
        k.change(() => translate(messages));
        await new Promise((done) => setTimeout(done, 400));
        messages.splice(3, 1)[0].box.remove();
        const before = top(20);
        document.dispatchEvent(new PointerEvent('pointerdown'));
        k.leave(() => messages.forEach(({box}) => box.replaceChildren()));
        const more = Array.from({length: 40}, (_, i) => message('n' + i));
        messages.push(...more);
        content.append(...more.map(({box}) => box));
        k.attach(chat);
        k.change(() => translate(messages));
        const moved = top(20) - before;
        close();
        return moved;
      };
      return [[null, 0, 2500, 1e6].map((move) => [place(1e6, move).unread, place(1000, move).moved]), place(1000, null, 48).moved, await history(), await pinned()];
    })()`);
    t.ok('不管浏览器把画面锚定到哪，未读都停在顶栏下沿，往上翻时都不动', moves.every(([unread, moved]) => unread === 60 && moved === 0), moves);
    t.ok('刚插完译文，Web A 正好给置顶栏腾出一截，画面也不动', reserved === 0, reserved);
    t.ok('上方消息被删，打开置顶列表期间又补载了历史，回来还在原处', returned === 0, returned);
    t.ok('Web A 补载历史，同时放进缓存里的译文，画面不动，垫的空白也拿掉了', late.moved === 0 && late.left === 1, late);
  } finally {
    await s.close();
    await model.close();
  }
  return t.done();
}
