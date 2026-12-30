/** Web K：没填接口、没有许可、key 不对、限流时的表现；顺便用深色主题截图。 */
import {checker, launch, settingsFor, shown} from './lib/browser.mjs';
import {sleep, startModel} from './lib/model.mjs';

export default async function(shots) {
  const t = checker('K 出错');
  const model = await startModel();
  const s = await launch({client: 'k', scheme: 'dark'});
  try {
    const page = await s.open();
    const button = page.locator('.chat.active .topbar [data-tg-translate] button');
    const panel = page.locator('.panel[role="dialog"]');
    const errors = async() => Object.entries(await shown(page)).filter(([, v]) => v.startsWith('!'));
    const pending = async() => Object.values(await shown(page)).filter((v) => v === '…').length;

    // 没填接口
    await page.waitForSelector('a.chatlist-chat[data-peer-id="777"]', {timeout: 20_000});
    await page.locator('a.chatlist-chat[data-peer-id="777"]').click();
    await t.until('没填接口时按钮有提示', async() => await button.getAttribute('title') === '翻译：还没有填写接口' || button.getAttribute('title'));
    t.ok('没填接口时消息下面不显示任何东西', !Object.keys(await shown(page)).length, await shown(page));
    await button.click();
    const opened = s.context.waitForEvent('page', {timeout: 5000}).catch(() => null);
    await panel.getByText('去设置').click();
    const options = await opened;
    t.ok('「去设置」打开设置页', options?.url().endsWith('/options.html'), options?.url());
    await options?.close();
    await page.bringToFront();
    await page.keyboard.press('Escape');

    // 没有访问许可
    const [conn] = settingsFor(model).connections;
    await s.configure(settingsFor(model, {connections: [{...conn, baseUrl: 'https://api.example.com'}]}));
    await t.until('没有许可时只在最新一条下面说明原因', async() => {
      const list = await errors();
      return list.length === 1 && list[0][0] === '114' && list[0][1].includes('允许') && !await pending() || shown(page);
    });

    // 在设置页补点了「允许访问」。浏览器的授权提示没法自动点，所以让后台以为已经允许，再派发授权事件
    await (await s.worker()).evaluate(() => {
      const {contains} = chrome.permissions;
      chrome.permissions.contains = async() => true;
      setTimeout(() => (chrome.permissions.contains = contains), 500);
      chrome.permissions.onAdded.dispatch({origins: ['https://api.example.com/*'], permissions: []});
    });
    await t.until('补上许可后自动再试一次', async() => await pending() > 0 || shown(page), 3000);

    // key 不对
    model.mode = 'auth';
    await s.configure(settingsFor(model));
    await t.until('key 不对时只在最新一条下面说明原因', async() => {
      const list = await errors();
      return list.length === 1 && list[0][0] === '114' && /key/.test(list[0][1]) && !await pending() || shown(page);
    });
    t.ok('按钮变成出错状态', /error/.test(await button.getAttribute('class')), await button.getAttribute('class'));
    await page.screenshot({path: `${shots}/k-error-dark.png`});
    await sleep(500);
    let count = model.requests.length;
    await sleep(1500);
    t.ok('出错后停下来，不反复请求', model.requests.length === count && count <= 6, [count, model.requests.length]);
    const composer = page.locator('.chat.active .input-message-input[contenteditable="true"]').first();
    await composer.click();
    await page.keyboard.type('half draft');
    await button.click();
    t.ok('面板里也写明原因', (await panel.locator('.error').innerText()).includes('invalid api key'), await panel.locator('.error').innerText());
    // 按过「重试」，按钮就消失了，焦点没有着落；这时再按键也不能传给聊天输入框
    await panel.locator('.error button').click();
    await page.keyboard.type('x');
    await page.keyboard.press('Enter');
    await sleep(300);
    t.ok('点了面板里的「重试」再按回车，草稿没有发出去', await composer.innerText() === 'half draft' && !(await page.evaluate(() => window.__sent)).length, [await composer.innerText(), await page.evaluate(() => window.__sent)]);
    await t.until('仍然不对，再次说明原因', async() => (await errors()).length === 1 || shown(page));
    await page.keyboard.press('Escape');

    // 改好 key 之后
    model.mode = 'ok';
    await s.configure(settingsFor(model, {connections: [{...conn, apiKey: 'sk-fixed'}]}));
    await t.until('改好设置后自动继续翻译', async() => {
      const map = await shown(page);
      return map[114] === 'See you tomorrow at 3, then' && !(await errors()).length && !await pending() || map;
    });
    t.ok('用的是新 key', model.requests.at(-1).headers.authorization === 'Bearer sk-fixed', model.requests.at(-1).headers.authorization);

    // 限流
    model.mode = 'rate';
    await page.evaluate(() => window.__push({peer: 777, add: '지금 통화 가능하세요?'}));
    await t.until('限流时说明原因', async() => {
      const list = await errors();
      return list.length === 1 && list[0][0] === '115' || shown(page);
    });
    model.mode = 'ok';
    count = model.requests.length;
    await t.until('过几秒自动重试并成功', async() => (await shown(page))[115] === '[EN] 지금 통화 가능하세요?' || shown(page), 9000);

    // 手动重试
    model.mode = 'rate';
    await page.evaluate(() => window.__push({peer: 777, add: '바쁘시면 문자 주세요'}));
    await t.until('再次限流', async() => (await errors()).length === 1 || shown(page));
    model.mode = 'ok';
    await page.locator('.chat.active .bubble[data-mid="116"] [data-tg-translate] button').click();
    await t.until('点「重试」马上重新翻译', async() => (await shown(page))[116] === '[EN] 바쁘시면 문자 주세요' || shown(page), 2500);

    // 内容审核没放行其中一条
    model.banned = '금지어';
    await page.evaluate(() => window.__push({peer: 777, add: '금지어 들어간 메시지'}));
    await t.until('内容审核没放行：说明原因', async() => /拒绝/.test((await shown(page))[117]) || shown(page));
    await page.evaluate(() => window.__push({peer: 777, add: '이건 괜찮은 메시지'}));
    await t.until('不影响后面的消息，也不会全部停下来', async() => {
      const map = await shown(page);
      return map[118] === '[EN] 이건 괜찮은 메시지' && (await errors()).length === 1 || map;
    });
    t.ok('之后的请求不再带上那一条', !model.requests.at(-1).user.includes('금지어') && model.requests.at(-1).user.includes('바쁘시면'), model.requests.at(-1).user);
    count = model.requests.length;
    await page.locator('a.chatlist-chat[data-peer-id="-5000"]').click();
    await t.until('换到别的对话', async() => (await shown(page))[202] === 'Got it' || shown(page));
    count = model.requests.length;
    await page.locator('a.chatlist-chat[data-peer-id="777"]').click();
    await t.until('切回来直接说明那一条被拒绝', async() => /拒绝/.test((await shown(page))[117]) && (await shown(page))[118]?.startsWith('[EN]') || shown(page));
    await sleep(500);
    t.ok('不再重复请求被拒绝的消息', model.requests.length === count, model.requests.slice(count).flatMap((r) => r.asked.map((m) => m.text)));

    // 同样是被拦下，但接口只说「请求有问题」，看不出和哪条消息有关
    model.banned = '모호어';
    model.refusal = [400, {error: {message: 'Provider returned error', code: 400}}];
    await page.evaluate(() => window.__push({peer: 777, add: '모호어 들어간 메시지'}));
    await t.until('接口说不清原因：只当作这一条被拒绝', async() => /拒绝/.test((await shown(page))[119]) || shown(page));
    await page.evaluate(() => window.__push({peer: 777, add: '이것도 괜찮은 메시지'}));
    await t.until('后面的消息照常翻译', async() => (await shown(page))[120] === '[EN] 이것도 괜찮은 메시지' || shown(page));
    await page.locator('a.chatlist-chat[data-peer-id="778"]').click();
    await t.until('别的对话也照常', async() => Object.values(await shown(page)).some((v) => v.startsWith('[EN]') || v === 'First file') || shown(page));
    await page.locator('a.chatlist-chat[data-peer-id="777"]').click();
    await t.until('（准备）切回来', async() => (await shown(page))[120]?.startsWith('[EN]') || shown(page));

    // 关掉这个对话的翻译：还在做的要停掉，不占着名额。
    // 要等接口开始回应：在那之前取消，Chromium 不会替扩展断开连接，这边看不出来
    model.banned = '';
    await s.configure(settingsFor(model, {concurrency: 1}));
    await sleep(600);
    model.itemDelay = 8000;
    await page.evaluate(() => window.__push({peer: 777, add: '지금 바쁘세요?'}));
    await t.until('（准备）请求发出去了，接口半天写不出一个字', async() => (await shown(page))[121] === '…' && model.requests.at(-1).user.includes('지금 바쁘세요?') || shown(page));
    const waiting = model.requests.at(-1);
    await sleep(300);
    await button.click();
    await panel.locator('#on').click();
    await t.until('关掉翻译：请求马上断开，译文都收起来，不报错', async() => waiting.closed && !Object.keys(await shown(page)).length || [waiting.closed, await shown(page)], 1500);
    model.itemDelay = 30;
    await panel.locator('#on').click();
    await t.until('再打开：马上重新翻译，不用等旧的请求', async() => (await shown(page))[121] === '[EN] 지금 바쁘세요?' || shown(page), 2500);
    await page.keyboard.press('Escape');

    // 一家卡住，换另一家
    model.banned = '';
    model.stuck = 'mock-stuck';
    const both = [{...conn, model: 'mock-stuck'}, {...conn, id: 'c2', model: 'mock-smart'}];
    await s.configure(settingsFor(model, {connections: both, concurrency: 1}));
    await page.evaluate(() => window.__push({peer: 777, add: '듣고 계세요?'}));
    await t.until('接口没有回应时一直等着', async() => await pending() > 0 || shown(page));
    await s.configure(settingsFor(model, {connections: both, activeId: 'c2', concurrency: 1}));
    await t.until('换到另一个接口后马上重新翻译，不用等旧的', async() => (await shown(page))[122] === '[EN] 듣고 계세요?' || shown(page), 3000);

    // 接口断了一阵，连着失败两次，下一次自动重试要等 20 秒
    const add = (text) => page.evaluate((add) => window.__push({peer: 777, add}), text);
    const textOf = (map, text) => Object.values(map).includes(`[EN] ${text}`);
    model.mode = 'down';
    count = model.requests.length;
    await add('서버가 멈췄을 때 온 메시지');
    await t.until('接口出错：说明原因，过几秒自动再试', async() => model.requests.length === count + 4 && (await errors()).length === 1 || shown(page), 9000);
    model.mode = 'ok';
    await sleep(5500);
    t.ok('还没到再试的时候', (await errors()).length === 1 && model.requests.length === count + 4, [await errors(), model.requests.length - count]);
    await add('서버가 돌아온 뒤에 온 메시지');
    await t.until('恢复后来了新消息：马上翻译，前面没翻成的也一起补上', async() => {
      const map = await shown(page);
      return textOf(map, '서버가 멈췄을 때 온 메시지') && textOf(map, '서버가 돌아온 뒤에 온 메시지') || map;
    }, 2500);

    await button.click();
    await page.screenshot({path: `${shots}/k-panel-dark.png`});
    t.ok('没有误发任何消息', !(await page.evaluate(() => window.__sent)).length);

    // 同一个接口卡住：改它的模型名、或者刷新页面，都要马上见效，不能让旧请求一直占着唯一的名额
    const only = (name, targetLang) => settingsFor(model, {concurrency: 1, connections: [{...conn, id: 'c3', model: name}], activeId: 'c3', targetLang});
    const finished = async() => {
      const map = await shown(page);
      return Object.keys(map).length >= 7 && Object.values(map).every((v) => v !== '…' && !v.startsWith('!')) || map;
    };
    await page.keyboard.press('Escape');
    await s.configure(only('mock-stuck', 'de'));
    await t.until('接口又卡住了', async() => await pending() > 0 && model.requests.at(-1).model === 'mock-stuck' || shown(page));
    await sleep(300);
    await s.configure(only('mock-fast', 'de'));
    await t.until('改了模型名，马上重新翻译', finished, 3000);
    model.mode = 'hang';
    await s.configure(only('mock-fast', 'fr'));
    await t.until('第三次卡住', async() => await pending() > 0 || shown(page));
    await sleep(300);
    model.mode = 'ok';
    await page.reload();
    await page.waitForSelector('a.chatlist-chat[data-peer-id="777"]', {timeout: 20_000});
    await page.locator('a.chatlist-chat[data-peer-id="777"]').click();
    await t.until('刷新页面后马上能翻译', finished);
  } finally {
    await s.close();
    await model.close();
  }
  return t.done();
}
