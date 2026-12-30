/** Web K：同一个对话的另一份列表（置顶消息、群里的各个话题）各记各的位置；点话题标签搜出来的列表混着别的对话，不翻译；升级过的群，前后的消息算同一个对话。 */
import {checker, launch, settingsFor, shown} from './lib/browser.mjs';
import {sleep, startModel} from './lib/model.mjs';

/** 频道消息的编号，页面上会加上这么多。 */
const OFFSET = 0x100000000;

export default async function(shots) {
  const t = checker('K 列表');
  const model = await startModel();
  model.suffix = ' and please let me know as soon as you have had a chance to check it';
  const s = await launch({client: 'k'});
  try {
    await s.configure(settingsFor(model));
    const page = await s.open();
    await page.waitForSelector('a.chatlist-chat[data-peer-id="803"]', {timeout: 20_000});
    const chat = (id) => page.locator(`a.chatlist-chat[data-peer-id="${id}"]`).first().click();
    const bubble = (id) => page.waitForSelector(`.chat.active .bubble[data-mid="${id}"]`);
    const type = () => page.evaluate(() => document.querySelector('.chat.active').dataset.type);
    const settled = async() => {
      const map = await shown(page);
      return Object.keys(map).length > 0 && !Object.values(map).includes('…') || map;
    };
    /** 最上面露出来的是哪条、离顶部多远；离底部多远。 */
    const view = () => page.evaluate(() => {
      const el = document.querySelector('.chat.active .bubbles-scrollable'), edge = el.getBoundingClientRect().top;
      const first = [...el.querySelectorAll('.bubble[data-mid]')].find((b) => b.getBoundingClientRect().bottom > edge + 1);
      return {
        first: first.dataset.mid, top: Math.round(first.getBoundingClientRect().top - edge),
        gap: Math.round(el.scrollHeight - el.clientHeight - el.scrollTop), blocks: el.querySelectorAll('[data-tg-translate]').length
      };
    });
    const same = (a, b) => a.first === b.first && Math.abs(a.top - b.top) <= 3;
    /** 往上翻一段，停下来读，等译文到齐。 */
    const scrollUp = async(times) => {
      await page.mouse.move(700, 400);
      for(let i = 0; i < times; i++) {
        await page.mouse.wheel(0, -300);
        await sleep(250);
      }
      await t.until('（准备）往上翻一段，译文都到了', settled);
      await sleep(800);
      return view();
    };

    // 置顶消息的列表：和原来的对话是同一个 id
    await chat(803);
    await bubble(1080);
    await t.until('打开对话', settled);
    await sleep(1000);
    for(const [times, inside] of [[1], [4], [4, true]]) {
      let before = await scrollUp(times);
      if(inside) {
        // 最上面那条只露出译文：译文一拿掉，它就整条滚出去了
        await page.evaluate(() => {
          const el = document.querySelector('.chat.active .bubbles-scrollable'), edge = el.getBoundingClientRect().top;
          const block = [...el.querySelectorAll('[data-tg-translate]')].find((b) => b.getBoundingClientRect().top > edge + 100);
          el.scrollTop += block.getBoundingClientRect().top + 6 - edge;
        });
        await t.until('（准备）译文都到了', settled);
        await sleep(800);
        before = await view();
      }
      const pin = await page.locator('.chat.active .topbar .pinned-container:not(.hide)').first().boundingBox();
      await page.mouse.click(pin.x + 24, pin.y + pin.height / 2);
      await page.locator('.btn-menu-item', {hasText: 'Pinned Messages'}).filter({visible: true}).first().click();
      await t.until('打开置顶消息的列表，里面也有译文', async() => await type() === 'pinned' && (await shown(page))[1061]?.startsWith('[EN] 61번') || [await type(), await shown(page)]);
      if(times === 1) await page.screenshot({path: `${shots}/k-pinned.png`});
      await sleep(1000);
      await page.keyboard.press('Escape');
      await t.until('返回对话', async() => await type() === 'chat' || type());
      await sleep(1500);
      const after = await view();
      t.ok(`看完置顶消息返回，还在原来读到的地方（往上翻了 ${times} 次${inside ? '，最上面只露出译文' : ''}）`, same(before, after) && after.gap > 100, [before, after]);
      await page.evaluate(() => (document.querySelector('.chat.active .bubbles-scrollable').scrollTop = 1e6));
      await sleep(800);
    }

    // 点话题标签：「我的消息」会搜出所有对话里的消息，包括官方通知
    await sleep(500);
    const translated = await shown(page);
    t.ok('（准备）带话题标签的消息有译文', translated[1078]?.startsWith('[EN] #견적 보내드렸어요'), translated);
    // 让搜出来的列表里，最后一条属于默认会翻译的群
    await sleep(1100);
    await page.evaluate(() => window.__push({peer: -5000, from: 802, add: '#견적 그룹에 올린 견적입니다'}));
    await sleep(500);
    model.requests.length = 0;
    await page.locator('.chat.active .bubble[data-mid="1078"] a.anchor-hashtag').click();
    const tab = (name) => page.locator('.selector-user[role="tab"]').filter({hasText: name}).first().click();
    const list = () => page.evaluate(() => [...document.querySelectorAll('.chat.active .bubble[data-mid]:not(.service)')].map((b) => b.dataset.peerId));
    const switcher = page.locator('.chat.active .topbar [data-tg-translate] button');
    const button = () => switcher.count();
    // 「公开帖子」搜出来的，这里全是同一个频道的
    for(const [name, mixed] of [['My Messages', true], ['Public Posts', false]]) {
      await tab(name);
      await t.until(`「${name}」里是别的对话的消息`, async() => {
        const ids = new Set(await list());
        return (mixed ? ids.size >= 3 : ids.size === 1 && !ids.has('803')) || [...ids];
      });
      await sleep(1500);
      if(mixed) await page.screenshot({path: `${shots}/k-hashtag.png`});
      t.ok('这个列表里不显示译文，也没有按钮', !Object.keys(await shown(page)).length && !await button(), [await shown(page), await button()]);
      // 再点回「这个对话」，而服务器迟迟不回：列表里还是刚才那些，但搜索的范围已经是这个对话
      await page.evaluate(() => window.__push({delays: {'messages.search': 1500}}));
      await tab('This Chat');
      await sleep(900);
      const waiting = [await list(), await shown(page), await button()];
      t.ok('点回「这个对话」，结果还没来时也不翻译', waiting[0].some((id) => id !== '803') && !Object.keys(waiting[1]).length && !waiting[2], waiting);
      await t.until('结果来了，只剩这个对话的消息，照常翻译', async() => {
        const ids = await list(), map = await shown(page), title = await switcher.getAttribute('title').catch(() => '');
        return ids.length > 0 && ids.every((id) => id === '803') && map[1078] === translated[1078] && title === '正在自动翻译成英语' || [ids, map, title];
      });
      await page.evaluate(() => window.__push({delays: {}}));
    }
    await page.keyboard.press('Escape');
    await sleep(600);
    await page.keyboard.press('Escape');
    await t.until('关掉搜索，译文和按钮都回来', async() => {
      const map = await shown(page);
      return await button() === 1 && map[1078] === translated[1078] && await settled() === true || [await button(), map];
    });
    const asked = model.requests.flatMap((r) => r.asked.map((m) => m.text));
    t.ok('别的对话的消息和官方通知，都没有发给接口', !model.requests.some((r) => /Login code|번 주제|그룹에 올린|채널 소식/.test(r.user)), asked);

    // 从搜索结果里点开发送者，会再叠一个窗口；返回后搜索结果还在，译文和按钮也要在
    await chat(-5000);
    await bubble(207);
    await t.until('（准备）打开群', settled);
    await page.locator('.chat.active .bubble[data-mid="207"] a.anchor-hashtag').click();
    await tab('This Chat');
    const found = async() => (await list()).join() === '-5000' && !!(await shown(page))[207]?.startsWith('[EN]') && await button() === 1 || [await list(), await shown(page), await button()];
    await t.until('群里搜标签，结果有译文', found);
    await page.locator('.chat.active .bubble[data-mid="207"] .name .peer-title').click();
    await t.until('（准备）点开了发送者', async() => !(await list()).length || list());
    await sleep(800);
    await page.keyboard.press('Escape');
    await t.until('返回后，搜索结果仍有译文和按钮', found);
    for(let i = 0; i < 2; i++) {
      await page.keyboard.press('Escape');
      await sleep(600);
    }

    // 由普通群升级来的超级群：升级之前的消息还记在旧群名下，设置要按现在的群
    await (await s.worker()).evaluate(() => chrome.storage.local.set({'chat:-8000': {enabled: false}}));
    await chat(-8000);
    await bubble(31 + OFFSET);
    await sleep(800);
    model.requests.length = 0;
    await page.mouse.move(700, 400);
    await t.until('（准备）往上翻过升级的地方', async() => {
      await page.mouse.wheel(0, -600);
      const ids = new Set(await list());
      return ids.size === 1 && ids.has('-6000') || [...ids];
    }, 15_000);
    await sleep(1500);
    t.ok('这个群关掉了翻译，升级之前的消息也不翻译', !Object.keys(await shown(page)).length && !model.requests.length, [await shown(page), model.requests.length]);
    await switcher.click();
    await page.locator('.panel[role="dialog"] #on').click();
    await t.until('在这里打开翻译，设置记在现在的群名下', async() => {
      const map = await shown(page), saved = [await s.stored('chat:-8000'), await s.stored('chat:-6000')];
      return Object.values(map).some((text) => text.startsWith('[EN]')) && saved[0]?.enabled === true && !saved[1] || [map, saved];
    });

    // 频道帖子的评论区：消息属于放评论的那个群
    await chat(-9000);
    await page.waitForSelector('.chat.active .bubble[data-peer-id="-9000"]');
    await sleep(1200);
    t.ok('频道默认不翻译', !Object.keys(await shown(page)).length && await button() === 1, [await shown(page), await button()]);
    await page.locator('.chat.active .bubble[data-peer-id="-9000"] .replies-footer, .chat.active .bubble[data-peer-id="-9000"] replies-element').first().click();
    await t.until('打开帖子的评论区，评论有译文，也有按钮', async() => {
      const map = await shown(page);
      return await type() === 'discussion' && map[1001 + OFFSET]?.startsWith('[EN] 1번째 소식의') && await button() === 1 || [await type(), map, await button()];
    });
    await page.screenshot({path: `${shots}/k-comments.png`});
    await page.keyboard.press('Escape');
    await t.until('返回频道', async() => await type() === 'chat' || type());

    // 带话题的群：切换话题时，消息列表的容器不变
    const topic = (id) => page.locator([id, id + OFFSET].map((v) => `a.chatlist-chat[data-peer-id="-7000"][data-thread-id="${v}"]`).join()).filter({visible: true}).first().click();
    await chat(-7000);
    await page.waitForSelector(`a.chatlist-chat[data-peer-id="-7000"][data-thread-id]`);
    await topic(11);
    await bubble(2070 + OFFSET);
    await t.until('打开一个话题，有译文', settled);
    await sleep(1000);
    const first = await scrollUp(3);
    await topic(12);
    await bubble(2140 + OFFSET);
    await t.until('换到另一个话题', settled);
    await sleep(1000);
    const second = await scrollUp(1);
    await topic(11);
    await bubble(first.first);
    await sleep(1500);
    let after = await view();
    t.ok('切回第一个话题，还在原来读到的地方', same(first, after) && after.gap > 100, [first, after]);
    await topic(12);
    await bubble(second.first);
    await sleep(1500);
    after = await view();
    t.ok('第二个话题也是', same(second, after) && after.gap > 100, [second, after]);
  } finally {
    await s.close();
    await model.close();
  }
  return t.done();
}
