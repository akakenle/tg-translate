/** 设置页：添加、测试、编辑、删除接口，试译对比，通用设置，提示刷新旧页面。 */
import {checker, launch, settingsFor, shown} from './lib/browser.mjs';
import {sleep, startModel} from './lib/model.mjs';

export default async function(shots) {
  const t = checker('设置页');
  const model = await startModel();
  const s = await launch({client: 'k', viewport: {width: 900, height: 1000}});
  try {
    const page = await s.context.newPage();
    await (await s.worker()).evaluate(() => chrome.storage.local.set({uiLanguage: 'zh-Hans'}));
    const dialogs = [];
    let dismiss = false;
    page.on('dialog', (d) => (dialogs.push(d.message()), dismiss ? d.dismiss() : d.accept()));
    await page.goto(`chrome-extension://${s.id}/options.html`);
    const stored = () => s.stored('settings');
    const url = page.locator('#f-url'), urlNote = page.locator('#f-url-note'), modelInput = page.locator('#f-model');

    t.ok('设置页加载品牌图标和布局样式', await page.evaluate(() =>
      document.querySelector('header img').naturalWidth === 48 && getComputedStyle(document.querySelector('main')).display === 'grid'));

    // 填表
    t.ok('第一次打开就显示添加接口的表单', await page.locator('#editor').isVisible() && !await page.locator('#trial').isVisible());
    await page.locator('#f-preset').selectOption({label: 'Anthropic'});
    t.ok('选了服务会填好地址和模型', await url.inputValue() === 'https://api.anthropic.com' && await modelInput.inputValue() === 'claude-haiku-5-5');
    t.ok('写明请求发到哪里', (await urlNote.innerText()).includes('https://api.anthropic.com/v1/messages'), await urlNote.innerText());
    await url.fill('https://api.deepseek.com/v1/chat/completions');
    t.ok('认出 OpenAI 格式的地址，给出正确地址', (await urlNote.innerText()).includes('https://api.deepseek.com/anthropic'), await urlNote.innerText());
    await urlNote.getByRole('button').click();
    const chosen = () => page.locator('#f-preset').evaluate((el) => el.selectedOptions[0].label);
    t.ok('点一下就换成正确地址', await url.inputValue() === 'https://api.deepseek.com/anthropic' && await chosen() === 'DeepSeek', [await url.inputValue(), await chosen()]);
    await url.fill('http://example.com');
    t.ok('没加密的地址会提醒', (await urlNote.innerText()).includes('没有加密'), await urlNote.innerText());
    await page.screenshot({path: `${shots}/options-form.png`, fullPage: true});

    const submit = page.getByRole('button', {name: '保存并测试'});
    const formError = page.locator('#f-error');
    const consent = page.locator('#f-consent');
    await url.fill(`${model.url}/v1/messages`);
    await submit.click();
    t.ok('没填 key 时提示', (await formError.innerText()).includes('key'), await formError.innerText());
    await page.locator('#f-key').fill('sk-中文');
    await submit.click();
    t.ok('key 里有中文时提示', (await formError.innerText()).includes('重新复制'), await formError.innerText());
    await page.locator('#f-key').fill('sk-first-key');
    await modelInput.fill('');
    await submit.click();
    t.ok('没填模型时提示', (await formError.innerText()).includes('模型'), await formError.innerText());

    // 读取模型列表、保存
    await page.locator('#f-models').click();
    await t.until('读取模型列表', async() => (await page.locator('#models option').evaluateAll((list) => list.map((o) => o.value))).join() === 'mock-fast,mock-smart' || page.locator('#f-model-note').innerText());
    await modelInput.fill('mock-fast');
    await submit.click();
    t.ok('未同意前不能保存或试译', (await formError.innerText()).includes('确认聊天数据') && !model.requests.length && !(await stored())?.connections?.length);
    await consent.check();
    await submit.click();
    await t.until('保存后自动测试并显示结果', async() => (await page.locator('#connections .result').innerText()).includes('可以用') || page.locator('#connections').innerText());
    let conn = (await stored()).connections[0];
    t.ok('地址归一化后保存', conn.baseUrl === model.url && conn.apiKey === 'sk-first-key' && conn.model === 'mock-fast', conn);
    t.ok('请求带上自己填的模型和 key', model.requests.at(-1).model === 'mock-fast' && model.requests.at(-1).headers.authorization === 'Bearer sk-first-key');

    // 第二个接口：自定义请求体和请求头
    await page.locator('#add').click();
    await url.fill(model.url);
    await page.locator('#f-key').fill('sk-second');
    await modelInput.fill('mock-smart');
    await page.locator('#f-name').fill('慢一点的');
    await page.locator('#f-more summary').click();
    await page.locator('#f-body').fill('{"top_k": }');
    await submit.click();
    t.ok('附加请求体写错时提示', (await formError.innerText()).includes('附加请求体'), await formError.innerText());
    await page.locator('#f-body').fill('{"top_k": 40}');
    await page.locator('#f-headers').fill('{"X-Title": "tg"}');
    await page.locator('#f-auth').selectOption('x-api-key');
    await consent.check();
    await submit.click();
    await t.until('第二个接口测试通过', async() => await page.locator('#connections .result .ok').count() === 2 || page.locator('#connections').innerText());
    const last = model.requests.at(-1);
    t.ok('附加请求头、x-api-key 都生效', last.headers['x-title'] === 'tg' && last.headers['x-api-key'] === 'sk-second' && !last.headers.authorization, last.headers);
    t.ok('新加的接口自动选中', (await stored()).activeId === (await stored()).connections[1].id);

    // 试译
    await page.locator('#trial-run').click();
    await t.until('试译把两个接口并排对比', async() => {
      const cards = await page.locator('#trial-results .card').allInnerTexts();
      return cards.length === 2 && cards.every((c) => c.includes('[EN] 샘플 받으셨어요?') && c.includes('tokens')) || cards;
    });
    t.ok('「我：」开头的行只当上下文', model.requests.at(-1).user.includes('<m from="me">Not yet, the tracking') && model.requests.at(-1).asked.length === 4, model.requests.at(-1).asked.length);
    await page.screenshot({path: `${shots}/options.png`, fullPage: true});

    // 出错
    model.mode = 'auth';
    await page.locator('#connections li').first().getByRole('button', {name: '测试'}).click();
    await t.until('测试失败时说明原因和接口原话', async() => {
      const text = await page.locator('#connections li').first().locator('.error').innerText();
      return text.includes('key') && text.includes('invalid api key') || text;
    });
    model.mode = 'ok';
    const first = page.locator('#connections li').first(), result = async() => (await first.locator('.result, .error').innerText()).replace(/\n/g, ' ');
    model.copy = true;
    await first.getByRole('button', {name: '测试'}).click();
    await t.until('模型把原文照抄回来：不算可以用', async() => (await result()).includes('照抄') || result());
    model.copy = false;
    model.headerDelay = 1500;
    await first.getByRole('button', {name: '测试'}).click();
    await t.until('（准备）第一次测试半天没有回应', async() => (await result()).includes('正在测试') && model.requests.at(-1).asked.length === 1 || result());
    await sleep(200);
    model.headerDelay = 0;
    await first.getByRole('button', {name: '测试'}).click();
    await t.until('再测一次，马上有结果', async() => (await result()).includes('0.0秒') || result());
    await sleep(1800);
    t.ok('第一次的结果这时才来：不盖住新的', (await result()).includes('0.0秒'), await result());

    // 编辑、切换、删除
    await page.locator('#connections li').first().getByRole('button', {name: '编辑'}).click();
    t.ok('编辑时带出原来的内容', await url.inputValue() === model.url && await modelInput.inputValue() === 'mock-fast' && await page.locator('#f-key').inputValue() === 'sk-first-key');

    // 换一家：旧 key 不能跟着发过去
    const key = page.locator('#f-key'), keyNote = page.locator('#f-key-note'), preset = page.locator('#f-preset');
    const seen = model.requests.length;
    await preset.selectOption({label: 'DeepSeek'});
    t.ok('选了另一家服务：旧 key 清空，并说明要填新的', await key.inputValue() === '' && (await keyNote.innerText()).includes('请填这一家的 key'), [await key.inputValue(), await keyNote.innerText()]);
    await submit.click();
    t.ok('没填新 key 就存不了', (await formError.innerText()).includes('请填写 key') && (await stored()).connections[0].baseUrl === model.url, await formError.innerText());
    await page.locator('#cancel').click();
    await page.locator('#connections li').first().getByRole('button', {name: '编辑'}).click();
    t.ok('取消之后，原来的都还在', await url.inputValue() === model.url && await key.inputValue() === 'sk-first-key' && await keyNote.innerText() === '', [await url.inputValue(), await key.inputValue(), await keyNote.innerText()]);
    await url.fill('https://relay.example.com');
    t.ok('自己改成别家的地址：key 留着，但提醒这是原来那家的', await key.inputValue() === 'sk-first-key' && (await keyNote.innerText()).includes('原来那家的 key'), [await key.inputValue(), await keyNote.innerText()]);
    await url.fill(`${model.url}/v1`);
    t.ok('还是原来那家，只是写法不同：不提醒', await keyNote.innerText() === '', await keyNote.innerText());
    await preset.selectOption({label: 'DeepSeek'});
    await key.fill('sk-deepseek');
    await preset.selectOption({label: 'Kimi'});
    t.ok('刚填的、还没保存的 key，也不会跟到另一家', await key.inputValue() === '' && (await keyNote.innerText()).includes('请填这一家的 key'), [await key.inputValue(), await keyNote.innerText()]);
    await preset.selectOption({label: 'DeepSeek'});
    t.ok('选回来，刚填的还在', await key.inputValue() === 'sk-deepseek' && await keyNote.innerText() === '', [await key.inputValue(), await keyNote.innerText()]);
    await preset.selectOption({label: '自定义'});
    await url.fill(`${model.url}/v1`);
    t.ok('自己把地址写回原来那家：原来的 key 也回来', await key.inputValue() === 'sk-first-key' && await keyNote.innerText() === '', [await key.inputValue(), await keyNote.innerText()]);
    t.ok('换来换去没有发出任何请求', model.requests.length === seen, model.requests.length - seen);
    t.ok('换地址后重新确认授权', !await consent.isChecked());
    await consent.check();
    await modelInput.fill('mock-renamed');
    await submit.click();
    await t.until('改了就生效，不会多出一个', async() => {
      const {connections} = await stored();
      return connections.length === 2 && connections[0].model === 'mock-renamed' || connections.map((c) => c.model);
    });
    await page.locator('#connections li').first().getByRole('radio').click();
    await t.until('切换使用的接口', async() => (await stored()).activeId === conn.id);
    // 高级设置里也可能有凭据。换成同一台机器上另一个端口，已有的浏览器访问许可仍然有效
    await page.locator('#connections li').nth(1).getByRole('button', {name: '编辑'}).click();
    const headers = page.locator('#f-headers'), body = page.locator('#f-body');
    const other = await startModel();
    try {
      await url.fill(other.url);
      await key.fill('sk-new-service');
      await consent.check();
      dismiss = true;
      await page.locator('#f-models').click();
      await submit.click();
      dismiss = false;
      await sleep(300);
      t.ok('手动换地址后，读模型和保存都要先确认是否沿用旧请求头', dialogs.length === 2 && dialogs.every((d) => d.includes('附加请求头') && d.includes(other.url)) && !other.requests.length && (await stored()).connections[1].baseUrl === model.url, dialogs);
      dialogs.length = 0;
    } finally {
      await other.close();
    }
    await preset.selectOption({label: 'DeepSeek'});
    t.ok('改选服务，不带上别家的请求头和请求体', !await headers.inputValue() && !await body.inputValue());
    await preset.selectOption({label: '自定义'});
    await url.fill(model.url);
    t.ok('回到原地址，原来的附加设置和 key 仍在', await headers.inputValue() === '{"X-Title": "tg"}' && await body.inputValue() === '{"top_k": 40}' && await key.inputValue() === 'sk-second');
    await page.locator('#cancel').click();
    await page.locator('#connections li').nth(1).getByRole('button', {name: '删除'}).click();
    await t.until('删除接口', async() => (await stored()).connections.length === 1 && await page.locator('#connections li').count() === 1);
    t.ok('删除前会确认', dialogs.length === 1 && dialogs[0].includes('慢一点的'), dialogs);

    // 通用设置
    await page.locator('#target').selectOption('ja');
    await page.locator('#read-langs label', {hasText: '日语'}).click();
    await page.locator('[data-kind="group"]').uncheck();
    await page.locator('#glossary').fill('견적 = quotation');
    await page.locator('#instructions').click();
    await page.keyboard.type('语气自然');
    await page.locator('#context-size').fill('99');
    await page.locator('#concurrency').fill('2');
    await page.locator('#auto-summary').uncheck();
    await t.until('通用设置改了就存', async() => {
      const v = await stored();
      return v.targetLang === 'ja' && v.readLangs.includes('ja') && !v.autoTranslate.group && v.glossary === '견적 = quotation' &&
        v.instructions === '语气自然' && v.contextSize === 40 && v.concurrency === 2 && !v.autoSummary || v;
    });
    t.ok('超出范围的数字会改回来', await page.locator('#context-size').inputValue() === '40', await page.locator('#context-size').inputValue());
    await page.locator('#target').selectOption('__custom');
    await page.locator('#target-custom').fill('粤语口语');
    await page.keyboard.press('Tab');
    await t.until('默认目标语言可以自己写', async() => (await stored()).targetLang === '粤语口语' || (await stored()).targetLang);
    await page.reload();
    t.ok('重新打开设置页，内容都在', await page.locator('#target-custom').inputValue() === '粤语口语' && await page.locator('#glossary').inputValue() === '견적 = quotation');

    // 清空
    await page.locator('#clear-cache').click();
    await t.until('清空译文后有提示', async() => /已清空 · \d+/.test(await page.locator('#status').innerText()) || page.locator('#status').innerText());

    // 扩展更新后，之前打开的 Telegram 页面要刷新
    await s.configure(settingsFor(model));
    const telegram = await s.context.newPage();
    await telegram.goto('https://web.telegram.org/k/?noSharedWorker=1');
    await telegram.waitForSelector('a.chatlist-chat[data-peer-id="777"]', {timeout: 20_000});
    await telegram.locator('a.chatlist-chat[data-peer-id="777"]').click();
    await t.until('（准备）聊天页面在翻译', async() => (await shown(telegram))[114] === 'See you tomorrow at 3, then' || shown(telegram));
    await page.reload();
    await sleep(300);
    t.ok('脚本正常时不提示刷新', !await page.locator('#stale').isVisible());
    const errors = [];
    telegram.on('pageerror', (e) => errors.push(String(e)));
    await s.reloadExtension();
    await t.until('扩展更新后，旧页面自己清理干净', async() => !await telegram.locator('[data-tg-translate]').count() || telegram.locator('[data-tg-translate]').count());
    t.ok('旧页面没有报错', !errors.length, errors);
    const again = await s.context.newPage();
    await again.goto(`chrome-extension://${s.id}/options.html`);
    await t.until('设置页提示刷新 Telegram', () => again.locator('#stale').isVisible());
    await again.locator('#reload').click();
    await telegram.bringToFront(); // 刷新后 Telegram 会自己回到原来的对话
    await t.until('刷新后恢复翻译', async() => (await shown(telegram))[114] === 'See you tomorrow at 3, then' || shown(telegram), 20_000);
    await again.bringToFront();
    await t.until('提示随之消失', async() => !await again.locator('#stale').isVisible());
  } finally {
    await s.close();
    await model.close();
  }
  return t.done();
}
