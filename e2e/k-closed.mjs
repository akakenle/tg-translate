/**
 * Web K：正式版的影子 DOM 是封闭的，页面脚本看不到面板里的背景说明，其他测试也就看不到界面。
 * 这里用同样封闭的构建，借调试协议看界面、按坐标点击，确认主要操作照常。
 */
import {checker, launch, settingsFor} from './lib/browser.mjs';
import {sleep, startModel} from './lib/model.mjs';

export default async function() {
  const t = checker('K 封闭');
  const model = await startModel();
  const s = await launch({client: 'k', closed: true});
  try {
    await s.configure(settingsFor(model));
    const page = await s.open();
    const cdp = await s.context.newCDPSession(page);
    /** 我们插入的每个元素，连同影子 DOM 里的节点。 */
    const ours = async() => {
      const {root} = await cdp.send('DOM.getDocument', {depth: -1, pierce: true});
      const hosts = [];
      const walk = (node, message) => {
        const attrs = Object.fromEntries((node.attributes ?? []).flatMap((v, i, all) => i % 2 ? [] : [[v, all[i + 1]]]));
        if('data-mid' in attrs) message = attrs['data-mid'];
        if('data-tg-translate' in attrs) hosts.push({message, root: node.shadowRoots?.[0]});
        for(const child of node.children ?? []) walk(child, message);
      };
      walk(root);
      return hosts;
    };
    const flat = (node) => [node, ...(node.children ?? []).flatMap(flat)];
    const textOf = (node) => flat(node).filter((n) => n.nodeType === 3).map((n) => n.nodeValue).join('');
    const has = (node, name, value) => {
      const i = (node.attributes ?? []).indexOf(name);
      return i >= 0 && i % 2 === 0 && node.attributes[i + 1].split(' ').includes(value);
    };
    const texts = async() => Object.fromEntries((await ours()).filter((h) => h.message && flat(h.root).some((n) => has(n, 'class', 'text'))).map((h) => [h.message, textOf(h.root)]));
    const find = async(test) => (await ours()).flatMap((h) => flat(h.root)).find(test);
    const box = async(node) => {
      const [x1, y1, , , x2, y2] = (await cdp.send('DOM.getBoxModel', {backendNodeId: node.backendNodeId})).model.border;
      return {x: x1, y: y1, right: x2, bottom: y2};
    };
    const click = async(node, options) => {
      const b = await box(node);
      await page.mouse.click((b.x + b.right) / 2, (b.y + b.bottom) / 2, options);
    };
    const panel = () => find((n) => has(n, 'class', 'panel'));

    await page.waitForSelector('a.chatlist-chat[data-peer-id="777"]', {timeout: 20_000});
    await page.locator('a.chatlist-chat[data-peer-id="777"]').click();
    await t.until('译文照常出现', async() => (await texts())[114] === 'See you tomorrow at 3, then' || texts());

    // 草稿 + 面板
    const composer = page.locator('.chat.active .input-message-input[contenteditable="true"]').first();
    // 翻译输入框在封闭的影子 DOM 里，拦截回车的监听则在外层 window 上
    const source = await find((n) => n.nodeName === 'TEXTAREA' && has(n, 'aria-label', '输入翻译'));
    await click(source);
    await page.keyboard.type('今天可以发货吗？');
    await page.keyboard.press('Enter');
    await t.until('封闭模式下回车也只填草稿', async() => (await composer.innerText()).trim() === '오늘 발송해 주실 수 있나요?' && await composer.evaluate((el) => document.activeElement === el) && !(await page.evaluate(() => window.__sent)).length || composer.innerText());
    await composer.click();
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Backspace');
    await sleep(300);
    await page.keyboard.type('draft 보내지 마세요');
    const toggle = await find((n) => n.nodeName === 'BUTTON' && has(n, 'aria-haspopup', 'dialog'));
    await click(toggle);
    await t.until('点按钮打开面板', async() => !!await panel());
    await click(await find((n) => has(n, 'id', 'notes')));
    await page.keyboard.type('很难缠的客户');
    await page.keyboard.press('Enter');
    await page.keyboard.type('지수 = Jisoo');
    // 面板的空白处：左上角的边距
    const corner = await box(await panel());
    await page.mouse.click(corner.x + 6, corner.y + 6);
    await page.keyboard.type('abc');
    await page.keyboard.press('Enter');
    await sleep(900);
    t.ok('面板里打的字存进背景说明', (await s.stored('chat:777'))?.notes === '很难缠的客户\n지수 = Jisoo', await s.stored('chat:777'));
    t.ok('草稿原样不动、没有发出去', await composer.innerText() === 'draft 보내지 마세요' && !(await page.evaluate(() => window.__sent)).length, await composer.innerText());

    // 页面自己的脚本
    const reach = await page.evaluate(() => {
      const hosts = [...document.querySelectorAll('[data-tg-translate]')];
      return {hosts: hosts.length, open: hosts.filter((el) => el.shadowRoot).length, html: document.documentElement.outerHTML.includes('很难缠的客户')};
    });
    t.ok('页面脚本进不到译文块和面板里面', reach.hosts > 5 && !reach.open && !reach.html, reach);

    // 面板里换目标语言。重新打开时，背景说明要还在
    await page.keyboard.press('Escape');
    await t.until('Esc 关掉面板', async() => !await panel());
    await click(toggle);
    await t.until('再次打开面板', async() => !!await panel());
    await click(await find((n) => has(n, 'id', 'on')));
    await t.until('在面板里关掉翻译', async() => !Object.keys(await texts()).length || texts());
    await click(await find((n) => has(n, 'id', 'on')));
    await t.until('再打开，译文回来', async() => (await texts())[114] === 'See you tomorrow at 3, then' || texts());
    await page.keyboard.press('Escape');

    // 选中、复制、右键
    await page.evaluate(() => document.querySelector('.chat.active .bubble[data-mid="107"]').scrollIntoView({block: 'center'}));
    await sleep(500);
    const at = await box(await find((n) => has(n, 'class', 'text') && textOf(n).startsWith('This is the first line')));
    await page.mouse.click(at.x + 20, at.y + 10, {clickCount: 3});
    await page.keyboard.press('Control+C');
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    t.ok('能选中并复制译文', copied.includes('This is the first line'), copied);
    const menuOpen = () => page.evaluate(() => !!document.querySelector('.btn-menu.active'));
    await page.mouse.click(at.x + 20, at.y + 10, {button: 'right'});
    await sleep(400);
    t.ok('选中译文后按右键，不弹 Telegram 的菜单', !await menuOpen());
    await page.mouse.click(at.x + 20, at.y + 10);
    await page.mouse.click(at.x + 20, at.y + 10, {button: 'right'});
    await t.until('没有选中时按右键，仍是 Telegram 的菜单', menuOpen, 3000);
    await page.keyboard.press('Escape');
    t.ok('没有误发任何消息', !(await page.evaluate(() => window.__sent)).length);
  } finally {
    await s.close();
    await model.close();
  }
  return t.done();
}
