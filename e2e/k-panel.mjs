/** Web K：顶栏按钮、面板、键盘隔离、每个对话自己的设置、刷新后的缓存。 */
import {checker, launch, settingsFor, shown} from './lib/browser.mjs';
import {sleep, startModel} from './lib/model.mjs';

export default async function(shots) {
  const t = checker('K 面板');
  const model = await startModel();
  const s = await launch({client: 'k'});
  try {
    const [conn] = settingsFor(model).connections;
    await s.configure(settingsFor(model, {autoSummary: true, connections: [conn, {...conn, id: 'c2', name: '慢一点的', model: 'mock-smart'}]}));
    const page = await s.open();
    const chat = (id) => page.locator(`a.chatlist-chat[data-peer-id="${id}"]`).click();
    const button = page.locator('.chat.active .topbar [data-tg-translate] button');
    const panel = page.locator('.panel[role="dialog"]');
    const composer = page.locator('.chat.active .input-message-input[contenteditable="true"]').first();
    const sent = () => page.evaluate(() => window.__sent);
    const profileOpen = () => page.evaluate(() => document.body.classList.contains('is-right-column-shown'));
    const replying = () => page.evaluate(() => !!document.querySelector('.chat.active.is-helper-active'));
    const settled = async() => {
      const map = await shown(page);
      return Object.keys(map).length >= 7 && !Object.values(map).includes('…') || map;
    };

    await page.waitForSelector('a.chatlist-chat[data-peer-id="777"]', {timeout: 20_000});
    await chat(777);
    await t.until('打开对话后翻译完成', settled);
    t.ok('顶栏显示内嵌的双向箭头图标', await button.locator('img').evaluate((img) =>
      img.complete && img.naturalWidth > 0 && img.src.startsWith('data:image/svg+xml')));
    t.ok('按钮提示当前状态', await button.getAttribute('title') === '正在自动翻译成英语', await button.getAttribute('title'));

    // 键盘与草稿
    await composer.click();
    await page.keyboard.type('draft 보내지 마세요');
    await button.click();
    await t.until('点按钮打开面板', () => panel.isVisible());
    t.ok('点按钮不会打开对方的资料页', !await profileOpen());
    await panel.locator('#notes').click();
    await page.keyboard.type('韩国供应商');
    await page.keyboard.press('Enter');
    await page.keyboard.type('지수 = Jisoo');
    t.ok('面板里能打字、能换行', await panel.locator('#notes').inputValue() === '韩国供应商\n지수 = Jisoo', await panel.locator('#notes').inputValue());
    await page.evaluate(() => navigator.clipboard.writeText(' 粘贴的'));
    await page.keyboard.press('Control+V');
    t.ok('面板里能粘贴', (await panel.locator('#notes').inputValue()).endsWith('Jisoo 粘贴的'), await panel.locator('#notes').inputValue());
    await panel.locator('#on').focus();
    await page.keyboard.press('Enter');
    await page.keyboard.type('abc');
    // 点一下面板的空白处再打字：焦点不能落到页面上，否则字会进草稿、回车会把草稿发出去
    await panel.locator('.hint').first().click();
    await page.keyboard.type('abc');
    await page.keyboard.press('Enter');
    await sleep(200);
    t.ok('在面板里按键、按回车，草稿原样不动、没有发出去', await composer.innerText() === 'draft 보내지 마세요' && !(await sent()).length, [await composer.innerText(), await sent()]);
    await page.screenshot({path: `${shots}/k-panel.png`});
    await page.keyboard.press('Escape');
    t.ok('Esc 只关面板，对话还开着、草稿还在', !await panel.isVisible() && await page.locator('.chat.active .bubble[data-mid="114"]').isVisible() && await composer.innerText() === 'draft 보내지 마세요');
    await button.click();
    await button.click();
    t.ok('再点一次按钮，面板关上', !await panel.isVisible());
    await page.keyboard.type('!');
    await sleep(200);
    t.ok('关上面板后直接打字，仍然进入草稿', (await composer.innerText()).replace('!', '') === 'draft 보내지 마세요' && (await composer.innerText()).includes('!'), await composer.innerText());
    await page.keyboard.press('Backspace');
    await t.until('背景说明已保存', async() => (await s.stored('chat:777'))?.notes === '韩国供应商\n지수 = Jisoo 粘贴的' || s.stored('chat:777'));

    await page.evaluate(() => window.__push({peer: 777, add: '배송비는 저희가 낼게요!'}));
    await t.until('之后的翻译会参考背景说明', async() => model.requests.at(-1).user.includes('韩国供应商') || model.requests.at(-1).user);

    // 双击、复制译文
    const text = page.locator('.chat.active .bubble[data-mid="107"] [data-tg-translate] .text');
    await text.scrollIntoViewIfNeeded();
    await text.dblclick({position: {x: 20, y: 10}});
    await sleep(300);
    t.ok('双击译文是选词，不会变成回复', !await replying());
    await text.click({clickCount: 3, position: {x: 20, y: 10}});
    await page.keyboard.press('Control+C');
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    t.ok('能选中并复制译文', copied.includes('This is the first line'), copied);
    const menuOpen = () => page.evaluate(() => !!document.querySelector('.btn-menu.active'));
    await text.click({button: 'right', position: {x: 20, y: 10}});
    await sleep(400);
    t.ok('选中译文后按右键，不弹 Telegram 的菜单（它只会复制原文）', !await menuOpen());
    await page.evaluate(() => navigator.clipboard.writeText(''));
    await page.keyboard.press('Control+C');
    const again = await page.evaluate(() => navigator.clipboard.readText());
    t.ok('按过右键后仍能复制选中的译文', again === copied, again);
    await text.click({position: {x: 20, y: 10}});
    await text.click({button: 'right', position: {x: 20, y: 10}});
    await sleep(400);
    t.ok('没有选中时按右键，仍是 Telegram 的菜单', await menuOpen());
    await page.keyboard.press('Escape');
    await sleep(400);
    // 对照：双击气泡空白处，Telegram 自己是会进入回复的，说明上面的检查有意义
    await page.locator('.chat.active .bubble[data-mid="107"]').dblclick({position: {x: 600, y: 20}});
    await sleep(300);
    const control = await replying();
    t.ok('（对照）双击气泡旁边仍是 Telegram 原来的回复', control);
    await page.keyboard.press('Escape');
    await sleep(300);

    // 目标语言
    let before = model.requests.length;
    await chat(777);
    await button.click();
    await panel.locator('#lang').selectOption('ja');
    await t.until('只改这个对话的目标语言，屏幕上的重新翻译', async() => {
      const asked = model.requests.slice(before);
      return asked.length > 0 && asked.every((r) => `${r.system}${r.user}`.includes('Japanese')) && await settled() === true || asked.length;
    });
    t.ok('目标语言按对话保存', (await s.stored('chat:777')).targetLang === 'ja' && (await s.stored('settings')).targetLang === 'en');
    before = model.requests.length;
    await panel.locator('#lang').selectOption('');
    await t.until('改回默认，直接用之前的译文', async() => (await shown(page))[114] === 'See you tomorrow at 3, then' || shown(page));
    await sleep(400);
    t.ok('改回默认不重新请求', model.requests.length === before, model.requests.length - before);
    await panel.locator('#lang').selectOption('__custom');
    await page.keyboard.type('粤语口语');
    await page.keyboard.press('Enter');
    await t.until('可以自己写目标语言', async() => `${model.requests.at(-1).system}${model.requests.at(-1).user}`.includes('粤语口语') || model.requests.at(-1).user.slice(0, 300));
    t.ok('在自定义语言里按回车不会发出草稿', !(await sent()).length);
    await panel.locator('#lang').selectOption('');

    // 切换模型、重新翻译
    await panel.locator('#conn').selectOption('c2');
    await t.until('在面板里切换模型', async() => (await s.stored('settings')).activeId === 'c2');
    before = model.requests.length;
    await panel.getByText('重新翻译屏幕上的消息').click();
    await t.until('重新翻译用新选的模型', async() => {
      const again = model.requests.slice(before);
      return again.length > 0 && again.every((r) => r.model === 'mock-smart') && again.flatMap((r) => r.asked).some((m) => m.text === '그럼 내일 3시에 봬요') || again.length;
    });
    await t.until('重新翻译完成', settled);

    // 开关
    await panel.locator('#on').click();
    await t.until('关掉后译文全部收起', async() => !Object.keys(await shown(page)).length || shown(page));
    before = model.requests.length;
    await page.evaluate(() => window.__push({peer: 777, add: '끄고 나서 온 메시지'}));
    await sleep(800);
    t.ok('关掉后不再发请求', model.requests.length === before, model.requests.length - before);
    await panel.locator('#on').click();
    await t.until('重新打开后译文回来，并补翻新消息', async() => {
      const map = await shown(page);
      return map[114] === 'See you tomorrow at 3, then' && map[116]?.startsWith('[EN]') || map;
    });
    t.ok('重新打开只请求没翻过的', model.requests.slice(before).flatMap((r) => r.asked).length === 1, model.requests.slice(before).flatMap((r) => r.asked.map((m) => m.text)));

    // 改「看得懂的语言」
    before = model.requests.length;
    const readLangs = async(langs) => s.configure({...await s.stored('settings'), readLangs: langs});
    await readLangs(['zh', 'en', 'ko']);
    await t.until('勾上韩语后，已有的韩语译文也收起来', async() => !Object.keys(await shown(page)).length || shown(page));
    await readLangs(['zh', 'en']);
    await t.until('取消勾选后译文回来', async() => (await shown(page))[114] === 'See you tomorrow at 3, then' && await settled() === true || shown(page));
    t.ok('来回改不重新请求', model.requests.length === before, model.requests.length - before);

    // 没存完的背景说明 + 换对话
    await panel.locator('#notes').fill('只属于 Jisoo');
    await chat(-5000);
    await t.until('换对话时面板自动关上', async() => !await panel.isVisible());
    await t.until('没存完的背景说明存进原来的对话', async() => {
      const [a, b] = [await s.stored('chat:777'), await s.stored('chat:-5000')];
      return a?.notes === '只属于 Jisoo' && !b?.notes || [a, b];
    });

    // 自动整理背景：离开对话时攒够 12 条就整理
    const summaries = () => model.requests.filter((r) => r.isSummary);
    await t.until('离开对话时整理背景', async() => summaries().length === 1 || summaries().length);
    await t.until('整理的背景已保存', async() => (await s.stored('chat:777')).summary === model.summary || s.stored('chat:777'));
    t.ok('整理背景时带上原文和译文', summaries()[0].user.includes('그럼 내일 3시에 봬요') && summaries()[0].user.includes('See you tomorrow at 3, then'), summaries()[0].user.slice(0, 600));
    await chat(777);
    await page.waitForSelector('.chat.active .bubble[data-mid="114"]');
    await button.click();
    await t.until('面板里能看到整理的背景', async() => await panel.locator('#summary').inputValue() === model.summary || panel.locator('#summary').inputValue());
    await page.screenshot({path: `${shots}/k-panel-summary.png`});
    for(const width of [420, 1200]) {
      await page.setViewportSize({width, height: 800});
      await sleep(1200);
      const [b, p] = [await button.boundingBox(), await panel.boundingBox()];
      t.ok(`窗口变成 ${width} 宽，面板仍在按钮下面`, Math.abs(p.x + p.width - Math.max(328, Math.min(b.x + b.width, width - 8))) <= 1 && p.y >= b.y + b.height, [b, p]);
    }
    await page.keyboard.press('Escape');

    // 没攒够就离开，回来接着数
    const add = async(from, to) => {
      for(let i = from; i <= to; i++) await page.evaluate((add) => window.__push({peer: 777, add}), `새로 온 메시지 ${i}번이에요`);
      await t.until(`新来的 ${to - from + 1} 条都翻译了`, async() => {
        const texts = Object.values(await shown(page));
        return texts.filter((v) => /^\[EN\] 새로 온 메시지/.test(v)).length >= to || texts;
      });
    };
    await add(1, 7);
    await chat(-5000);
    await t.until('换到别的对话', async() => (await shown(page))[202] === 'Got it' || shown(page));
    await sleep(300);
    t.ok('没攒够 12 条，先不整理', summaries().length === 1, summaries().length);
    await chat(777);
    await add(8, 12);
    await chat(-5000);
    await t.until('两回加起来攒够了，就整理', async() => summaries().length === 2 || summaries().length);
    t.ok('这次带着上次整理的背景', summaries()[1]?.user.includes(model.summary), summaries()[1]?.user.slice(0, 200));

    // 刷新页面
    before = model.requests.length;
    await page.reload();
    await page.waitForSelector('a.chatlist-chat[data-peer-id="777"]', {timeout: 20_000});
    await chat(777);
    await t.until('刷新页面后译文从本地取回', async() => (await shown(page))[114] === 'See you tomorrow at 3, then' && await settled() === true || shown(page));
    t.ok('刷新后不重新请求', model.requests.length === before, model.requests.slice(before).flatMap((r) => r.asked.map((m) => m.text)));
    t.ok('全程没有误发任何消息', !(await sent()).length, await sent());
  } finally {
    await s.close();
    await model.close();
  }
  return t.done();
}
