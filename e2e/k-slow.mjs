/** Web K：接口 40 秒才开始回应。Chrome 默认会在 30 秒时停掉扩展后台，要确认撑得过去。 */
import {checker, launch, settingsFor, shown} from './lib/browser.mjs';
import {startModel} from './lib/model.mjs';

export default async function() {
  const t = checker('K 慢接口');
  const model = await startModel();
  model.headerDelay = 40_000;
  const s = await launch({client: 'k'});
  try {
    await s.configure(settingsFor(model));
    const page = await s.open();
    await page.waitForSelector('a.chatlist-chat[data-peer-id="777"]', {timeout: 20_000});
    await page.locator('a.chatlist-chat[data-peer-id="777"]').click();
    await t.until('等待时显示正在翻译', async() => (await shown(page))[114] === '…' || shown(page));
    // 页面先显示等待状态，接口这时可能还没有收到第一批。用实际请求中的原文检查有没有重发。
    await t.until('等 40 秒后仍能收到译文', async() => (await shown(page))[114] === 'See you tomorrow at 3, then' || shown(page), 48_000);
    const asked = model.requests.flatMap((r) => r.asked.map((m) => m.text));
    t.ok('请求没有中断重来', asked.includes('그럼 내일 3시에 봬요') && new Set(asked).size === asked.length && model.requests.every((r) => !r.closed), [asked, model.requests.map((r) => r.closed)]);
  } finally {
    await s.close();
    await model.close();
  }
  return t.done();
}
