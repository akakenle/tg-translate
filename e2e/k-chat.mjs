/** Web K：识别消息、插入译文、滚动、编辑、删除、切换对话。 */
import {checker, launch, settingsFor, shown} from './lib/browser.mjs';
import {sleep, startModel} from './lib/model.mjs';

export default async function(shots) {
  const t = checker('K 聊天');
  const model = await startModel();
  const s = await launch({client: 'k'});
  try {
    await s.configure(settingsFor(model));
    const page = await s.open();
    const chat = (id) => page.locator(`a.chatlist-chat[data-peer-id="${id}"]`).click();
    const atBottom = () => page.evaluate(() => {
      const el = document.querySelector('.chat.active .bubbles-scrollable');
      return Math.round(el.scrollHeight - el.clientHeight - el.scrollTop);
    });
    await page.waitForSelector('a.chatlist-chat[data-peer-id="777"]', {timeout: 20_000});
    await chat(777);

    await t.until('最新的韩语消息下面出现译文', async() => (await shown(page))[114] === 'See you tomorrow at 3, then' || shown(page));
    await t.until('屏幕上的都翻完了，没有停在等待状态', async() => {
      const map = await shown(page);
      return Object.keys(map).length >= 7 && !Object.values(map).includes('…') || map;
    });
    let map = await shown(page);
    t.ok('自己发的不翻译', !(101 in map) && !(104 in map), map);
    t.ok('看得懂的英语不翻译', !(108 in map), map[108]);
    t.ok('单独的表情不翻译', !(110 in map), map[110]);
    t.ok('多行译文保留换行', map[107] === "This is the first line\nSecond line\n\nThat's the last line", map[107]);
    t.ok('插入译文后仍停在最底部', await atBottom() <= 1, await atBottom());

    const requests = () => model.requests.flatMap((r) => r.asked);
    const link = requests().find((m) => m.text.includes('seller_kim'))?.text;
    t.ok('链接、代码、剧透内容完整读出', link === '혹시 이 링크 맞나요? https://example.com/item/42 그리고 @seller_kim 한테도 물어봤는데 코드는 AB-1029 래요. 비밀인데 할인 돼요', link);
    const code = requests().find((m) => m.text.includes('console.log'))?.text;
    t.ok('代码块前后分行，不带「JavaScript」字样', code === '이거 돌려보세요\nconsole.log("안녕")\n그럼 돼요', code);
    const quoted = requests().find((m) => m.text.startsWith('파란색'));
    t.ok('回复带上被引用的原文', quoted?.quote === 'Sorry about that. Which one is broken?', quoted);
    t.ok('上下文里有自己说过的话', model.requests.some((r) => r.user.includes('<m from="me">Sorry about that. Which one is broken?</m>')));
    t.ok('同一条消息没有重复请求', new Set(requests().map((m) => m.text)).size === requests().length, requests().map((m) => m.text));

    const layout = await page.evaluate(() => [...document.querySelectorAll('.chat.active [data-tg-translate]')].filter((el) => el.closest('.bubble') && el.shadowRoot.querySelector('.text')).map((el) => {
      const box = el.closest('.message').getBoundingClientRect(), own = el.getBoundingClientRect();
      const time = el.closest('.bubble').querySelector('.time-inner').getBoundingClientRect();
      const text = el.shadowRoot.querySelector('.text').getBoundingClientRect();
      const overlap = time.left < text.right && time.right > text.left && time.top < text.bottom - 2 && time.bottom > text.top + 2;
      return {
        mid: el.closest('.bubble').dataset.mid, prev: el.previousElementSibling?.matches('[data-message-text-source]'),
        inside: own.left >= box.left - 1 && own.right <= box.right + 1, overlap, height: Math.round(own.height)
      };
    }));
    t.ok('译文都紧跟在原文后面', layout.every((l) => l.prev), layout);
    t.ok('译文都在气泡里，不压住时间', layout.every((l) => l.inside && !l.overlap && l.height > 20), layout);
    const veiled = await page.evaluate(() => [...document.querySelectorAll('[data-tg-translate]')].filter((el) => el.shadowRoot?.querySelector('.veiled')).map((el) => el.closest('[data-mid]').dataset.mid));
    t.ok('只有带剧透的那条译文被遮住', JSON.stringify(veiled) === '["106"]', veiled);
    await page.screenshot({path: `${shots}/k-light.png`});

    // 新消息
    let before = model.requests.length;
    await page.evaluate(() => window.__push({peer: 777, add: '아 그리고 배송비는 저희가 낼게요!'}));
    await t.until('新消息自动翻译', async() => (await shown(page))[115] === '[EN] 아 그리고 배송비는 저희가 낼게요!' || shown(page));
    t.ok('一条新消息只发一次请求，且带着前文', model.requests.length === before + 1 && model.requests.at(-1).user.includes('그럼 내일 3시에 봬요'), model.requests.length - before);
    await t.until('新消息翻译后仍停在最底部', async() => await atBottom() <= 1 || atBottom());

    // 编辑
    await page.evaluate(() => window.__push({peer: 777, edit: {id: 115, text: '아 그리고 배송비는 반반으로 해요!'}}));
    await t.until('消息编辑后换成新译文', async() => (await shown(page))[115] === '[EN] 아 그리고 배송비는 반반으로 해요!' || shown(page));

    // 表情回应
    before = model.requests.length;
    await page.evaluate(() => window.__push({peer: 777, react: 115}));
    await page.waitForSelector('.bubble[data-mid="115"] reactions-element', {timeout: 5000}).catch(() => {});
    await sleep(400);
    map = await shown(page);
    t.ok('加上表情回应后译文还在，且不重新请求', map[115]?.startsWith('[EN]') && model.requests.length === before, map[115]);
    t.ok('表情回应在译文下面', await page.evaluate(() => {
      const own = document.querySelector('.bubble[data-mid="115"] [data-tg-translate]');
      const reactions = document.querySelector('.bubble[data-mid="115"] reactions-element');
      return !!reactions && own.getBoundingClientRect().bottom <= reactions.getBoundingClientRect().top + 4;
    }));

    // 删除
    await page.evaluate(() => window.__push({peer: 777, remove: 115}));
    await t.until('删除消息后不留下译文', async() => !(115 in await shown(page)) || shown(page), 5000);

    // 机器人边生成边改同一条消息
    before = model.requests.length;
    await page.evaluate(() => window.__push({peer: 777, add: '생성 중'}));
    for(let i = 1; i <= 8; i++) {
      await sleep(250);
      await page.evaluate((text) => window.__push({peer: 777, edit: {id: 115, text}}), '생성 중' + '.'.repeat(i));
    }
    await t.until('改了又改的消息，停下来后翻译最后一版', async() => (await shown(page))[115] === '[EN] 생성 중........' || shown(page), 5000);
    t.ok('不会每改一次就请求一次', model.requests.length - before <= 3, model.requests.slice(before).flatMap((r) => r.asked.map((m) => m.text)));
    await page.evaluate(() => window.__push({peer: 777, remove: 115}));
    await t.until('再次删除', async() => !(115 in await shown(page)), 5000);

    await sleep(500); // 等删除动画播完

    // 往回翻：屏幕中间那条消息，在译文插入前后不应该跳动
    const middle = () => page.evaluate(() => {
      const el = document.querySelector('.chat.active .bubbles-scrollable'), box = el.getBoundingClientRect();
      const target = window.__target?.isConnected ? window.__target : [...el.querySelectorAll('.bubble[data-mid]')].find((b) => b.getBoundingClientRect().top > box.top + box.height / 2);
      window.__target = target;
      return Math.round(target.getBoundingClientRect().top * 10) / 10;
    });
    const jumps = [];
    await page.mouse.move(700, 400);
    for(let step = 0; step < 6; step++) {
      await page.mouse.wheel(0, -500);
      await sleep(60);
      await page.evaluate(() => (window.__target = null));
      const top = await middle();
      await sleep(600);
      jumps.push(Math.round((await middle() - top) * 10) / 10);
    }
    t.ok('往回翻时，插入译文不会让画面跳动', jumps.every((m) => Math.abs(m) <= 1), jumps);
    t.ok('往上翻一点点，不会被拉回底部', await atBottom() > 1000, await atBottom());
    const older = Object.entries(await shown(page)).filter(([id]) => Number(id) <= 60);
    t.ok('更早的消息也翻译了', older.length > 5 && older.some(([, v]) => v.startsWith('I sent sample')), older.length);

    // 切换到群
    await chat(-5000);
    await t.until('群里的日语、韩语都翻译了', async() => {
      const m = await shown(page);
      return m[201] === "What time does tomorrow's meeting start again?" && m[202] === 'Got it' && m[203] === 'I think it was 2:00' && m[205] === 'No problem' && m[206] === 'Great, thank you!' || m;
    });
    const group = model.requests.at(-1).user;
    t.ok('群里按人编号，我是 me', /from="S1"[^>]*>明日の/.test(group) && /from="S2"[^>]*>저는/.test(group) && /from="me">Yes, 2pm/.test(group) && /from="S1"[^>]*>大丈夫/.test(group), group);
    await page.screenshot({path: `${shots}/k-group.png`});

    // 切回来：直接用已有译文（客户端会回到离开时的位置）
    before = model.requests.length;
    const known = new Set(requests().map((m) => m.text));
    await chat(777);
    await page.waitForSelector('.chat.active .bubble[data-mid="40"]');
    map = await shown(page);
    t.ok('切回原来的对话，译文马上出现', Object.keys(map).length > 5 && !Object.values(map).includes('…'), map);
    await sleep(700);
    t.ok('切回来不重复请求看过的消息', model.requests.slice(before).flatMap((r) => r.asked).every((m) => !known.has(m.text)), model.requests.slice(before).flatMap((r) => r.asked.map((m) => m.text)));

    // 图片、文件、相册、链接预览
    await chat(778);
    await t.until('图片、文件、相册、转发的文字都翻译了', async() => {
      const m = await shown(page);
      return ['303', '305', '306', '307', '308'].every((id) => m[id] && m[id] !== '…') || m;
    });
    const media = await page.evaluate(() => [...document.querySelectorAll('.chat.active [data-tg-translate]')].filter((el) => el.closest('.bubble') && el.shadowRoot.querySelector('.text')).map((el) => {
      const text = el.shadowRoot.querySelector('.text').getBoundingClientRect();
      const bubble = el.closest('.bubble');
      const time = bubble.querySelector('.time-inner').getBoundingClientRect();
      const overlap = time.left < text.right && time.right > text.left && time.top < text.bottom - 2 && time.bottom > text.top + 2;
      const content = bubble.querySelector('.bubble-content').getBoundingClientRect();
      return {id: el.closest('[data-mid]').dataset.mid, overlap, inside: text.right <= content.right + 1 && text.bottom <= content.bottom + 1};
    }));
    t.ok('带附件的消息里译文也不压住时间、不超出气泡', media.length >= 5 && media.every((m) => m.inside && !m.overlap), media);
    await page.screenshot({path: `${shots}/k-media.png`});
    await page.evaluate(() => (document.querySelector('.chat.active .bubbles-scrollable').scrollTop = 0));
    await sleep(900);
    await page.screenshot({path: `${shots}/k-media-top.png`});

    // 官方通知
    before = model.requests.length;
    await chat(777000);
    await page.waitForSelector('.chat.active .bubble[data-mid="401"]');
    await sleep(800);
    t.ok('Telegram 官方通知（登录验证码）不读取、不发送', model.requests.slice(before).every((r) => !r.user.includes('Login code')) && !Object.keys(await shown(page)).length);
    t.ok('官方通知的顶栏没有翻译按钮', !await page.evaluate(() => document.querySelector('.chat.active .topbar [data-tg-translate]')));
    t.ok('没有误发任何消息', !(await page.evaluate(() => window.__sent)).length);
  } finally {
    await s.close();
    await model.close();
  }
  return t.done();
}
