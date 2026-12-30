/** 输入翻译使用真实的 Telegram 富文本编辑器，只把模型和网络换成测试数据。 */
import {checker, launch, settingsFor, shown} from './lib/browser.mjs';
import {sleep, startModel} from './lib/model.mjs';

export default async function(shots, client) {
  const a = client === 'a';
  const t = checker(client.toUpperCase() + ' 输入');
  const model = await startModel(), s = await launch({client});
  try {
    await s.configure(settingsFor(model));
    // Web A 会把发送请求交给接口线程，Web K 的模拟服务器自己记录发送。
    if(a) await s.context.addInitScript(() => {
      const post = Worker.prototype.postMessage;
      Worker.prototype.postMessage = function(data, ...rest) {
        for(const msg of data?.payloads ?? []) {
          // 离线时模拟接口线程就绪，否则 Web A 会一直把发送请求留在队列里。
          if(msg.type === 'initApi') setTimeout(() => this.dispatchEvent(new MessageEvent('message', {
            data: {payloads: [{type: 'methodResponse', messageId: msg.messageId, response: undefined}]}
          })), 50);
          if(msg.type === 'callMethod' && msg.name === 'sendMessage') window.__sent.push(msg.args[0].text);
        }
        return post.call(this, data, ...rest);
      };
    });
    const page = await s.open();
    const chat = (id) => page.locator(a ? `#LeftColumn a.ListItem-button[href="#${id}"]` : `a.chatlist-chat[data-peer-id="${id}"]`).first().click();
    const draft = page.locator('.draft textarea'), language = page.locator('.draft select');
    const button = page.locator('.draft button'), error = page.locator('output[role="alert"]');
    const editor = page.locator(a ? '#MiddleColumn .Transition_slide-active #editable-message-text' : '.chat.active .new-message-wrapper .input-message-input[contenteditable="true"]').first();
    const text = async() => (await editor.innerText()).trim();
    const clear = async() => {
      await editor.click();
      await page.keyboard.press('Control+a');
      await page.keyboard.press('Backspace');
      await sleep(300);
    };
    const jobs = () => model.requests.filter((r) => r.asked.some((m) => m.from === 'me'));
    const sent = () => page.evaluate(() => window.__sent.length);
    await chat(777);
    await draft.waitFor();
    await t.until('（准备）对话已翻译', async() => (await shown(page))[114] === 'See you tomorrow at 3, then');
    await sleep(700);
    const bar = await draft.boundingBox(), native = await editor.boundingBox();
    t.ok('输入翻译在 Telegram 编辑器上面', bar.y + bar.height <= native.y && bar.width > 130, [bar, native]);
    const automatic = () => language.locator('option').first().innerText();
    t.ok('收件译成英文，回复默认按对方的原文译成韩语', await automatic() === '自动 · 韩语' && await language.inputValue() === '', await automatic());
    await draft.click();
    await page.keyboard.type('明天三点见');
    const ime = await draft.evaluate((input) => input.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'Enter', isComposing: true, bubbles: true, composed: true, cancelable: true
    })));
    t.ok('输入法选字的回车不被取消', ime);
    await page.keyboard.press('Shift+Enter');
    await page.keyboard.type('我会带上样品。');
    await sleep(300);
    t.ok('打字和换行都不请求接口，不写入 Telegram', !jobs().length && !await text() && await draft.inputValue() === '明天三点见\n我会带上样品。');
    const release = model.hold();
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    await t.until('（准备）等接口响应', async() => jobs().length === 1);
    const first = jobs()[0];
    t.ok('回车一次只请求一份译文，带上下文并按我的口吻翻译', first.asked.length === 1 && first.asked[0].text === await draft.inputValue() && first.user.includes('그럼 내일 3시에 봬요') && first.system.includes('outgoing') && first.system.includes('Korean'), first.user);
    release();
    await t.until('完整译文进入草稿，保留换行', async() => /^내일 3시에 봬요\.\n+샘플을 가져갈게요\.$/.test(await text()) || text());
    t.ok('没有发出消息，翻译框清空', !await sent() && !await draft.inputValue() && jobs().length === 1);
    const focused = () => editor.evaluate((el) => document.activeElement === el);
    t.ok('译文填入后光标自动进入 Telegram', await focused());
    await page.keyboard.type('!');
    t.ok('无需点击，能在多行译文末尾继续编辑', (await text()).endsWith('샘플을 가져갈게요.!'), await text());
    await draft.fill('不要覆盖');
    await draft.press('Enter');
    await sleep(300);
    t.ok('不覆盖已有草稿，也不重复调用接口', (await text()).startsWith('내일 3시') && (await error.innerText()).includes('已有草稿') && jobs().length === 1 && !await sent());
    await clear();
    await language.selectOption('ko');
    await t.until('该对话单独记住输入语言', async() => (await s.stored('chat:777'))?.draftLang === 'ko');
    await draft.fill('今天可以发货吗？');
    await page.screenshot({path: `${shots}/${client}-draft.png`});
    await button.click();
    await t.until('点翻译按钮也能填入草稿，目标语言与收件翻译互不影响', async() => await text() === '오늘 발송해 주실 수 있나요?' && jobs().at(-1).system.includes('Korean') && (await shown(page))[114] === 'See you tomorrow at 3, then' || text());
    await page.screenshot({path: `${shots}/${client}-filled.png`});
    await clear();
    await s.configure(settingsFor(model, {contextSize: 0}));
    await sleep(300);
    const wait = model.hold();
    await draft.fill('原来的内容');
    await draft.press('Enter');
    await t.until('不带前文时只提交这一句', async() => jobs().length === 3 && !/<m from="\w+">/.test(jobs().at(-1).user));
    await draft.fill('我又改了主意');
    wait();
    await sleep(650);
    t.ok('等待时改过输入，旧结果作废', !await text() && await draft.inputValue() === '我又改了主意');
    const pending = model.hold();
    await draft.press('Enter');
    await t.until('（准备）等待时自己在下方输入', async() => jobs().length === 4);
    await editor.click();
    await page.keyboard.type('Keep this');
    pending();
    await sleep(650);
    t.ok('保留等待期间在 Telegram 写的草稿', await text() === 'Keep this' && await draft.inputValue() === '我又改了主意');
    await clear();
    const stale = model.hold();
    await draft.press('Enter');
    await t.until('（准备）等着的时候切换对话', async() => jobs().length === 5);
    await chat(-5000);
    await sleep(1100);
    stale();
    await sleep(700);
    t.ok('另一个对话没有串入原文、译文或语言设置', !await text() && !await draft.inputValue() && await language.inputValue() === '');
    await chat(777);
    await sleep(1200);
    t.ok('返回原对话仍能接着编辑，不自动插入过期结果', !await text() && await draft.inputValue() === '我又改了主意' && await language.inputValue() === 'ko');
    model.mode = 'auth';
    await draft.press('Enter');
    await t.until('接口报错时保留原文供重试', async() => (await error.innerText()).includes('key') && await draft.inputValue() === '我又改了主意' && !await text());
    t.ok('翻译、切换、重试均没有发送消息', !await sent() && (!a || !await page.locator('.Message.own:has-text("오늘 발송")').count()));
    model.mode = 'ok';
    await s.configure(settingsFor(model, {targetLang: 'zh-Hans', readLangs: ['zh']}));
    const english = 'Will you try again tomorrow?';
    if(a) {
      await page.evaluate((text) => window.__push([{'@type':'newMessage', chatId:'777', id:115,
        message: {id:115, chatId:'777', senderId:'777', date:Math.floor(Date.now()/1000), isOutgoing:false, content:{text:{text}}}}]), english);
    } else {
      await page.evaluate((add) => window.__push({peer:777, add}), english);
    }
    await t.until('（准备）最新英文已译成中文', async() => (await shown(page))[115] === '你明天会再试一次吗？' || shown(page));
    t.ok('手选韩语不会被新来的英文改变', await language.inputValue() === 'ko');
    await language.selectOption('');
    await t.until('回到自动，回复使用对方的英语', async() => await automatic() === '自动 · 英语' && !(await s.stored('chat:777'))?.draftLang || automatic());
    await draft.fill('我们明天可以再试一次。');
    await draft.focus();
    await page.keyboard.down('Enter');
    const expected = 'We can try again tomorrow.';
    await t.until('第一次回车把英文填到 Telegram 并聚焦', async() => await text() === expected && await focused() && jobs().at(-1).system.includes('English') || [await text(), await focused()]);
    await page.keyboard.down('Enter');
    await page.keyboard.up('Enter');
    await sleep(350);
    t.ok('按住回车不放也不会发出消息', !await sent() && await text() === expected);
    await page.screenshot({path: `${shots}/${client}-ready.png`});
    await page.keyboard.press('Enter');
    await t.until('第二次回车由 Telegram 发送，只有一条正确的译文', async() => {
      const got = await page.evaluate(() => window.__sent);
      return got.length === 1 && got[0] === expected && !await text() || [got,await text()];
    });
  } finally {
    await s.close();
    await model.close();
  }
  return t.done();
}
