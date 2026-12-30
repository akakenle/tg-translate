/** 扩展后台。用扩展自己的页面模拟两个标签页，控制两次请求谁先拿到唯一的并发名额。 */
import {checker, launch, settingsFor} from './lib/browser.mjs';
import {sleep, startModel} from './lib/model.mjs';

export default async function() {
  const t = checker('后台任务');
  const model = await startModel();
  const s = await launch();
  try {
    const settings = settingsFor(model, {concurrency: 1, autoSummary: true});
    await s.configure(settings);
    const page = await s.context.newPage();
    await page.goto(`chrome-extension://${s.id}/options.html`);
    const send = (method, params) => page.evaluate((request) => chrome.runtime.sendMessage(request), {method, params});
    const enable = (chatId, enabled) => send('setChat', {chatId, patch: {enabled}});
    const translate = (chatId) => send('translate', {
      chatId, kind: 'private', jobId: chatId, target: 'en', force: true,
      lines: [{key: '1', who: 'them', text: '안녕하세요 ' + chatId}]
    });
    const summarize = (chatId) => send('summarize', {chatId, kind: 'private', lines: [{who: 'them', text: '안녕하세요 ' + chatId}]});
    const sent = () => model.requests.map((r) => r.user);

    const release = model.hold();
    const busy = translate('101');
    await t.until('（准备）别的对话正占着唯一的名额', async() => model.requests.length === 1);
    const queued = [summarize('102'), translate('102')];
    await sleep(200);
    await enable('102', false);
    await sleep(100);
    release();
    await Promise.all([busy, ...queued]);
    t.ok('关掉对话后，排队的翻译和背景都不会再发', model.requests.length === 1 && !(await s.stored('chat:102')).summary, sent());
    await Promise.all([summarize('102'), translate('102')]);
    t.ok('关掉之后才送到后台的请求也不会发', model.requests.length === 1, sent());

    const before = model.requests.length;
    await enable('103', true);
    const globalOff = {...settings, autoTranslate: {...settings.autoTranslate, private: false}};
    await s.configure(globalOff);
    await Promise.all([translate('103'), translate('104'), summarize('104')]);
    t.ok('关掉私聊默认翻译，只有单独打开的对话会发请求', model.requests.length === before + 1 && model.requests[before]?.user.includes('103'), sent());

    model.itemDelay = 2200;
    const writing = summarize('103');
    await t.until('（准备）正在整理背景', async() => model.requests.at(-1)?.isSummary && model.requests.at(-1).user.includes('103'));
    const pending = model.requests.at(-1);
    await sleep(200);
    await s.configure({...globalOff, autoSummary: false});
    await t.until('关闭自动整理，停止正在做的背景请求', async() => pending.closed, 1200);
    await writing;
    t.ok('关闭后不再写入背景', !(await s.stored('chat:103')).summary);
  } finally {
    await s.close();
    await model.close();
  }
  return t.done();
}
