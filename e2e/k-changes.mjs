/** Web K：中途改了设置、换了对话之后，哪些译文该显示、哪些该重新请求；超长的消息；不带上下文。 */
import {checker, launch, settingsFor, shown} from './lib/browser.mjs';
import {sleep, startModel} from './lib/model.mjs';

export default async function() {
  const t = checker('K 变化');
  const model = await startModel();
  const s = await launch({client: 'k'});
  try {
    await s.configure(settingsFor(model));
    const page = await s.open();
    const chat = async(id, mid) => {
      await page.locator(`a.chatlist-chat[data-peer-id="${id}"]`).click();
      await page.waitForSelector(`.chat.active .bubble[data-mid="${mid}"]`, {timeout: 20_000});
    };
    const add = (text) => page.evaluate((add) => window.__push({peer: 777, add}), text);
    const asked = (from = 0) => model.requests.slice(from).flatMap((r) => r.asked.map((m) => m.text));
    const settled = async() => {
      const map = await shown(page);
      return Object.keys(map).length >= 7 && !Object.values(map).includes('…') || map;
    };
    await page.waitForSelector('a.chatlist-chat[data-peer-id="777"]', {timeout: 20_000});
    await chat(777, 114);
    await t.until('打开对话后翻译完成', settled);

    // 用拉丁字母的语言，要靠浏览器识别才知道是什么，比韩语、日语晚一步
    await add('Hola, ¿cómo estás? Quiero confirmar el pedido de mañana');
    await t.until('西班牙语的消息也翻译', async() => (await shown(page))[115]?.startsWith('[EN]') || shown(page));
    await s.configure(settingsFor(model, {readLangs: ['zh', 'en', 'es']}));
    await t.until('勾上西班牙语后收起来', async() => !(115 in await shown(page)) || shown(page));
    await chat(-5000, 206);
    await chat(777, 115);
    await sleep(600);
    t.ok('换个对话再回来，仍然收着', !(115 in await shown(page)) && 114 in await shown(page), await shown(page));

    let before = model.requests.length;
    await s.configure(settingsFor(model, {readLangs: ['zh', 'en', 'es', 'ko']}));
    await t.until('再勾上韩语，全部收起来', async() => !Object.keys(await shown(page)).length || shown(page));
    await page.locator('.chat.active .topbar [data-tg-translate] button').click();
    await page.getByText('重新翻译屏幕上的消息').click();
    await sleep(600);
    t.ok('「重新翻译」不会去翻已经收起来的', model.requests.length === before && !Object.keys(await shown(page)).length, [asked(before), await shown(page)]);
    await page.keyboard.press('Escape');

    // 请求还没结束就换了对话又回来，这次请求后来失败了
    await s.configure(settingsFor(model));
    await t.until('取消勾选后译文都回来', async() => (await shown(page))[115]?.startsWith('[EN]') && await settled() === true || shown(page));
    model.mode = 'rate';
    await add('Perdona, ¿puedes enviarme la factura esta tarde por favor?');
    await t.until('请求已经发出', async() => (await shown(page))[116] === '…' || shown(page));
    await chat(-5000, 206);
    await chat(777, 116);
    await t.until('限流时说明原因', async() => (await shown(page))[116]?.startsWith('!') || shown(page), 9000);
    model.mode = 'ok';
    await t.until('过几秒自动重试并成功', async() => (await shown(page))[116]?.startsWith('[EN]') || shown(page), 9000);

    // 超长的消息
    const long = '이 문단은 아주 긴 공지의 일부입니다. '.repeat(400).trim();
    await add(long);
    await t.until('8000 多字的消息也翻译', async() => (await shown(page))[117]?.startsWith('[EN]') || Object.keys(await shown(page)));
    const got = model.requests.at(-1);
    t.ok('整条都发去翻译，没有悄悄截断，给译文留的长度也够', got.asked[0].text === long && got.maxTokens > long.length, [long.length, got.asked[0].text.length, got.maxTokens]);
    await page.evaluate(() => window.__push({peer: 777, remove: 117}));

    // 上下文设成 0 条
    before = model.requests.length;
    await s.configure(settingsFor(model, {contextSize: 0, targetLang: 'fr'}));
    await chat(-5000, 206);
    await t.until('不带上下文也能翻译', async() => {
      const map = await shown(page);
      return model.requests.length > before && Object.keys(map).length >= 5 && !Object.values(map).includes('…') || map;
    });
    const bare = model.requests.slice(before).map((r) => r.user);
    t.ok('上下文设成 0 条时，只发要翻译的消息', bare.every((user) => !user.includes('from="me"') && !user.includes('</quote>') && !/<m from="\w+">/.test(user)), bare);
    await s.configure(settingsFor(model));

    // 机器人每隔一会改一次同一条消息
    await chat(777, 116);
    await sleep(500);
    before = model.requests.length;
    await add('작성 중');
    for(let i = 1; i <= 5; i++) {
      await sleep(1700);
      await page.evaluate((text) => window.__push({peer: 777, edit: {id: 117, text}}), '작성 중' + '.'.repeat(i));
    }
    await t.until('隔一会改一次的消息，停下来后翻译最后一版', async() => (await shown(page))[117] === '[EN] 작성 중.....' || shown(page), 7000);
    t.ok('不会每改一次就请求一次', asked(before).length <= 4, asked(before));
    t.ok('没有误发任何消息', !(await page.evaluate(() => window.__sent)).length);
  } finally {
    await s.close();
    await model.close();
  }
  return t.done();
}
