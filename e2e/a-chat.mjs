/** Web A：识别消息、插入译文、滚动、编辑、删除、切换对话、面板与键盘隔离。 */
import {checker, launch, settingsFor, shown} from './lib/browser.mjs';
import {sleep, startModel} from './lib/model.mjs';

export default async function(shots) {
  const t = checker('A 聊天');
  const model = await startModel();
  const s = await launch({client: 'a'});
  try {
    await s.configure(settingsFor(model));
    const page = await s.open('a', '#777');
    const list = '#MiddleColumn .Transition_slide-active > .MessageList';
    const chat = (id) => page.locator(`#LeftColumn a.ListItem-button[href="#${id}"]`).click();
    const button = page.locator('#MiddleColumn .MiddleHeader [data-tg-translate] button');
    const panel = page.locator('.panel[role="dialog"]');
    const composer = page.locator('#editable-message-text');
    const requests = () => model.requests.flatMap((r) => r.asked);
    const atBottom = () => page.evaluate((sel) => {
      const el = document.querySelector(sel);
      return Math.round(el.scrollHeight - el.clientHeight - el.scrollTop);
    }, list);
    const now = () => Math.floor(Date.now() / 1000);
    const push = (...updates) => page.evaluate((u) => window.__push(u), updates);

    await page.waitForSelector(`${list} .Message[data-message-id="114"]`, {timeout: 20_000});
    await t.until('最新的韩语消息下面出现译文', async() => (await shown(page))[114] === 'See you tomorrow at 3, then' || shown(page));
    await t.until('屏幕上的都翻完了，没有停在等待状态', async() => {
      const map = await shown(page);
      return Object.keys(map).length >= 7 && !Object.values(map).includes('…') || map;
    });
    let map = await shown(page);
    t.ok('自己发的不翻译', !(101 in map) && !(104 in map), map);
    t.ok('看得懂的英语不翻译', !(108 in map), map[108]);
    t.ok('多行译文保留换行', map[107] === "This is the first line\nSecond line\n\nThat's the last line", map[107]);
    t.ok('插入译文后仍停在最底部', await atBottom() <= 1, await atBottom());

    const link = requests().find((m) => m.text.includes('seller_kim'))?.text;
    t.ok('链接、代码、剧透内容完整读出', link === '혹시 이 링크 맞나요? https://example.com/item/42 그리고 @seller_kim 한테도 물어봤는데 코드는 AB-1029 래요. 비밀인데 할인 돼요', link);
    const code = requests().find((m) => m.text.includes('console.log'))?.text;
    t.ok('代码块前后分行', code === '이거 돌려보세요\nconsole.log("안녕")\n그럼 돼요', code);
    const quoted = requests().find((m) => m.text.startsWith('파란색'));
    t.ok('回复带上被引用的原文', quoted?.quote === 'Sorry about that. Which one is broken?', quoted);
    t.ok('上下文里有自己说过的话', model.requests.some((r) => r.user.includes('<m from="me">Sorry about that. Which one is broken?</m>')));
    t.ok('同一条消息没有重复请求', new Set(requests().map((m) => m.text)).size === requests().length, requests().map((m) => m.text));

    const measure = () => page.evaluate((sel) => [...document.querySelectorAll(`${sel} [data-tg-translate]`)].filter((el) => el.shadowRoot.querySelector('.text')).map((el) => {
      const message = el.closest('.Message');
      const own = el.getBoundingClientRect(), box = message.querySelector('.message-content').getBoundingClientRect();
      const time = message.querySelector('.MessageMeta').getBoundingClientRect();
      const text = el.shadowRoot.querySelector('.text').getBoundingClientRect();
      const overlap = time.left < text.right && time.right > text.left && time.top < text.bottom - 2 && time.bottom > text.top + 2;
      return {id: message.dataset.messageId, inside: own.left >= box.left - 1 && own.right <= box.right + 1 && own.bottom <= box.bottom + 1, overlap, height: Math.round(own.height)};
    }), list);
    const layout = await measure();
    t.ok('译文都在气泡里，不压住时间', layout.length >= 7 && layout.every((l) => l.inside && !l.overlap && l.height > 20), layout);
    const veiled = await page.evaluate(() => [...document.querySelectorAll('[data-tg-translate]')].filter((el) => el.shadowRoot?.querySelector('.veiled')).map((el) => el.closest('.Message').dataset.messageId));
    t.ok('只有带剧透的那条译文被遮住', JSON.stringify(veiled) === '["106"]', veiled);
    await page.screenshot({path: `${shots}/a-light.png`});

    // 新消息
    let before = model.requests.length;
    const fresh = (text, extra = {}) => ({id: 115, chatId: '777', date: now(), isOutgoing: false, senderId: '777', content: {text: {text}}, ...extra});
    await push({'@type': 'newMessage', chatId: '777', id: 115, message: fresh('아 그리고 배송비는 저희가 낼게요!')});
    await t.until('新消息自动翻译', async() => (await shown(page))[115] === '[EN] 아 그리고 배송비는 저희가 낼게요!' || shown(page));
    t.ok('一条新消息只发一次请求，且带着前文', model.requests.length === before + 1 && model.requests.at(-1).user.includes('그럼 내일 3시에 봬요'), model.requests.length - before);
    await t.until('新消息翻译后仍停在最底部', async() => await atBottom() <= 1 || atBottom());

    // 编辑、删除
    await push({'@type': 'updateMessage', chatId: '777', id: 115, isFull: true, message: fresh('아 그리고 배송비는 반반으로 해요!', {isEdited: true, editDate: now()})});
    await t.until('消息编辑后换成新译文', async() => (await shown(page))[115] === '[EN] 아 그리고 배송비는 반반으로 해요!' || shown(page));
    t.ok('编辑后只有一个译文块', await page.locator(`${list} .Message[data-message-id="115"] [data-tg-translate]`).count() === 1);
    await push({'@type': 'deleteMessages', ids: [115], chatId: '777'});
    await t.until('删除消息后不留下译文', async() => !(115 in await shown(page)) || shown(page), 5000);
    await sleep(600); // 等删除动画播完

    // 面板与键盘
    await composer.click();
    await page.keyboard.type('draft 보내지 마세요');
    await button.click();
    await t.until('点按钮打开面板', () => panel.isVisible());
    t.ok('点按钮不会打开对方的资料页', !await page.evaluate(() => document.querySelector('#RightColumn.is-open, body.right-column-open, #Main.right-column-open')));
    await panel.locator('#notes').click();
    await page.keyboard.type('韩国供应商');
    await page.keyboard.press('Enter');
    await page.keyboard.type('지수 = Jisoo');
    await panel.locator('#on').focus();
    await page.keyboard.press('Enter');
    await page.keyboard.type('abc');
    // 点一下面板的空白处再打字：焦点不能落到页面上，否则字会进草稿、回车会把草稿发出去
    await panel.locator('.hint').first().click();
    await page.keyboard.type('abc');
    await page.keyboard.press('Enter');
    await sleep(200);
    const draft = async() => (await composer.innerText()).trim();
    t.ok('面板里按键、按回车，草稿原样不动', await draft() === 'draft 보내지 마세요' && !await page.locator(`${list} .Message.own:has-text("draft")`).count(), await draft());
    await page.screenshot({path: `${shots}/a-panel.png`});
    await page.keyboard.press('Escape');
    t.ok('Esc 只关面板，对话还开着', !await panel.isVisible() && await page.evaluate(() => location.hash) === '#777');
    await t.until('背景说明已保存', async() => (await s.stored('chat:777'))?.notes === '韩国供应商\n지수 = Jisoo' || s.stored('chat:777'));

    // 复制译文
    const text = page.locator(`${list} .Message[data-message-id="107"] [data-tg-translate] .text`);
    await text.click({clickCount: 3, position: {x: 20, y: 10}});
    await page.keyboard.press('Control+C');
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    t.ok('能选中并复制译文', copied.includes('This is the first line'), copied);
    t.ok('连点译文不会变成回复', !await page.locator('.ComposerEmbeddedMessage').count());
    const menuItems = () => page.locator('.MenuItem:visible').count();
    await text.click({button: 'right', position: {x: 20, y: 10}});
    await sleep(500);
    t.ok('选中译文后按右键，不弹 Telegram 的菜单（它只会复制原文）', !await menuItems(), await menuItems());
    await page.evaluate(() => navigator.clipboard.writeText(''));
    await page.keyboard.press('Control+C');
    const again = await page.evaluate(() => navigator.clipboard.readText());
    t.ok('按过右键后仍能复制选中的译文', again === copied, again);
    // 菜单刚出现的十几毫秒里按 Esc，Telegram 会直接关掉对话，所以先等一等
    const closeMenu = async() => {
      await sleep(400);
      await page.keyboard.press('Escape');
      await t.until('菜单已关', async() => !await menuItems(), 3000);
      await sleep(300);
    };
    await text.click({position: {x: 20, y: 10}});
    await text.click({button: 'right', position: {x: 20, y: 10}});
    await t.until('没有选中时按右键，仍是 Telegram 的菜单', async() => await menuItems() > 0, 3000);
    await closeMenu();
    await page.locator(`${list} .Message[data-message-id="107"] .text-content`).first().click({clickCount: 3, position: {x: 20, y: 10}});
    const elsewhere = await page.evaluate(() => String(getSelection()));
    await text.click({button: 'right', position: {x: 20, y: 10}});
    await t.until('选中的是别处时，在译文上按右键仍是 Telegram 的菜单', async() => elsewhere && await menuItems() > 0 || elsewhere, 3000);
    await closeMenu();

    // 用鼠标关掉面板后接着打字
    await button.click();
    await button.click();
    await page.keyboard.type('!');
    await sleep(200);
    t.ok('关上面板后直接打字，仍然进入草稿', (await draft()).includes('!') && (await draft()).replace('!', '') === 'draft 보내지 마세요', await draft());
    await page.keyboard.press('Backspace');

    // 往回翻
    const jumps = [];
    await page.mouse.move(700, 400);
    for(let step = 0; step < 6; step++) {
      await page.mouse.wheel(0, -500);
      await sleep(120);
      const top = await page.evaluate((sel) => {
        const el = document.querySelector(sel), box = el.getBoundingClientRect();
        window.__target = [...el.querySelectorAll('.Message')].find((m) => m.getBoundingClientRect().top > box.top + box.height / 2);
        return window.__target.getBoundingClientRect().top;
      }, list);
      await sleep(600);
      const moved = await page.evaluate(() => window.__target.isConnected ? window.__target.getBoundingClientRect().top : null);
      if(moved !== null) jumps.push(Math.round((moved - top) * 10) / 10);
    }
    t.ok('往回翻时，插入译文不会让画面跳动', jumps.length >= 4 && jumps.every((m) => Math.abs(m) <= 1), jumps);
    const older = Object.entries(await shown(page)).filter(([id]) => Number(id) <= 70);
    t.ok('更早的消息也翻译了', older.length > 5 && older.some(([, v]) => v.startsWith('I sent sample')), older.length);

    // 切换到群
    await chat(-5000);
    await t.until('群里的日语、韩语都翻译了', async() => {
      const m = await shown(page);
      return m[201] === "What time does tomorrow's meeting start again?" && m[202] === 'Got it' && m[203] === 'I think it was 2:00' && m[205] === 'No problem' && m[206] === 'Great, thank you!' || m;
    });
    const group = model.requests.at(-1).user;
    t.ok('群里按人编号，我是 me', /from="S1"[^>]*>明日の/.test(group) && /from="S2"[^>]*>저는/.test(group) && /from="me">Yes, 2pm/.test(group) && /from="S1"[^>]*>大丈夫/.test(group), group);
    await sleep(500);
    await page.screenshot({path: `${shots}/a-group.png`});

    // 切回来
    before = model.requests.length;
    const known = new Set(requests().map((m) => m.text));
    await chat(777);
    await t.until('切回原来的对话，译文马上出现', async() => {
      const m = await shown(page);
      return Object.keys(m).length > 5 && !Object.values(m).includes('…') && !(201 in m) || m;
    });
    await sleep(700);
    t.ok('切回来不重复请求看过的消息', model.requests.slice(before).flatMap((r) => r.asked).every((m) => !known.has(m.text)), model.requests.slice(before).flatMap((r) => r.asked.map((m) => m.text)));

    // 频道默认不翻译，显示作者头像的也算频道
    before = model.requests.length;
    await chat(-1000000006000);
    await page.waitForSelector(`${list} .Message[data-message-id="602"]`);
    await sleep(800);
    t.ok('（对照）这个频道显示作者头像，页面上没有频道的标记', !await page.locator(`${list}.no-avatars`).count() && await page.locator(`${list} .message-views`).count() === 2);
    const sent = model.requests.slice(before).map((r) => r.user).join('\n');
    t.ok('显示作者头像的频道不自动翻译', !/新商品|本日19時/.test(sent) && !Object.keys(await shown(page)).length, [sent, await shown(page)]);
    await button.click();
    await panel.locator('#on').click();
    await page.keyboard.press('Escape');
    await t.until('单独打开后可以翻译', async() => (await shown(page))[602]?.startsWith('[EN]') || shown(page));

    // 官方通知
    before = model.requests.length;
    await chat(777000);
    await page.waitForSelector(`${list} .Message[data-message-id="401"]`);
    await sleep(800);
    t.ok('Telegram 官方通知（登录验证码）不读取、不发送', model.requests.slice(before).every((r) => !r.user.includes('Login code')) && !(401 in await shown(page)), model.requests.slice(before).map((r) => r.user));
  } finally {
    await s.close();
    await model.close();
  }
  return t.done();
}
