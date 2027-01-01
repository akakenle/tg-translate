import {strict as assert} from 'node:assert';
import {launch} from './lib/browser.mjs';
import {startModel} from './lib/model.mjs';

export default async function() {
  const s = await launch({viewport:{width:320,height:900}});
  const model = await startModel();
  try {
    const p = await s.context.newPage();
    await p.goto(`chrome-extension://${s.id}/options.html`);
    const free = p.locator('[data-provider=openrouter]'), paid = p.locator('[data-provider=aihubmix]');
    const key = p.locator('#f-key'), consent = p.locator('#f-consent'), single = p.locator('#f-single');
    const keyUrl = () => p.locator('#create-key').getAttribute('href');
    assert.equal(await keyUrl(), null);
    assert.equal(await single.isChecked(), false);
    await free.click();
    assert.equal(await p.inputValue('#f-url'), 'https://openrouter.ai/api');
    assert.equal(await p.inputValue('#f-model'), 'openrouter/free');
    assert.equal(await keyUrl(), 'https://openrouter.ai/settings/keys');
    await key.fill('free-user-key');
    await consent.check();
    await p.locator('#f-more summary').click();
    await p.fill('#f-body','{"model":"paid-override"}');
    assert.equal(await free.getAttribute('aria-pressed'), 'false');
    await paid.click();
    assert.equal(await p.inputValue('#f-url'), 'https://aihubmix.com');
    assert.equal(await p.inputValue('#f-model'), 'deepseek-v4.1-flash-1214');
    assert.equal(await keyUrl(),'https://console.aihubmix.com/workspaces/default/keys');
    assert.equal(await key.inputValue(),'');
    assert.equal(await consent.isChecked(),false);
    await key.fill('paid-user-key');
    await free.click();
    assert.equal(await key.inputValue(),'free-user-key');
    assert.equal(await p.inputValue('#f-body'),'');
    assert.equal(await free.getAttribute('aria-pressed'), 'true');
    assert(!await s.stored('settings'));
    await p.locator('#estimate summary').click();
    for(const lang of await p.locator('#ui-language option').evaluateAll(opts=>opts.map(o=>o.value).filter(Boolean))) {
      await p.selectOption('#ui-language',lang);
      await p.waitForFunction(l=>document.documentElement.lang===l,lang);
      assert(await p.evaluate(()=>document.documentElement.scrollWidth <= innerWidth),lang);
      assert.equal(await key.inputValue(),'free-user-key');
    }
    await p.fill('#f-url',model.url);
    assert.equal(await keyUrl(),null);
    await key.fill('fake-local-only');
    await single.check();
    await consent.check();
    await p.locator('#editor button[type=submit]').click();
    await p.locator('.result .ok').waitFor({timeout:8000});
    const settings = await s.stored('settings');
    assert.deepEqual(settings.autoTranslate,{private:false,group:false,channel:false});
    assert.equal(settings.contextSize,0);
    assert.equal(settings.autoSummary,false);
    assert.equal(model.requests[0].model,'openrouter/free');
    await p.click('#add');
    assert(!await single.isVisible());
    console.log('[starters] URLs, credentials, models, 24 locales, consent and one-chat settings passed');
    return 0;
  } finally {
    await s.close();
    await model.close();
  }
}
