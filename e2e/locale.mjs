import {strict as assert} from 'node:assert';
import {readdirSync, readFileSync} from 'node:fs';
import {launch} from './lib/browser.mjs';

export default async function(shots) {
  const s = await launch({viewport:{width:900,height:1050}});
  try {
    const page = await s.context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const previous = {id:'legacy', baseUrl:'https://api.moonshot.cn/anthropic', apiKey:'test-only', model:'old-model',name:''};
    await s.configure({activeId:'legacy', connections:[previous],targetLang:'ja',readLangs:['it']});
    await page.goto(`chrome-extension://${s.id}/options.html`);
    await page.locator('#connections li button').nth(1).click();
    const picker = page.locator('#ui-language'), preset = page.locator('#f-preset');
    assert.equal(await preset.inputValue(), '-1');
    assert.equal(await page.locator('#f-url').inputValue(), previous.baseUrl);
    await preset.selectOption({label:'Kimi'});
    assert.equal(await page.locator('#f-url').inputValue(),'https://api.moonshot.ai/anthropic');
    assert.equal(await page.locator('#f-key').inputValue(),'');
    await preset.selectOption({label:'AIHubMix'});
    await page.fill('#f-key','not-a-real-key');
    await page.fill('#f-model','sample-model');
    await page.locator('#f-more summary').click();
    await page.fill('#f-headers','{"X-Test":"demo"}');
    await page.locator('#editor button[type=submit]').click();
    const codes = await picker.locator('option').evaluateAll(os=>os.map(o=>o.value).filter(Boolean));
    const folder = new URL('../src/options/locales/',import.meta.url);
    assert.equal(codes.length, readdirSync(folder).length);
    for(const code of codes) {
      const strings = JSON.parse(readFileSync(new URL(code.toLowerCase()+'.json',folder)));
      await picker.selectOption(code);
      await page.waitForFunction(tag=>document.documentElement.lang===tag,code);
      await page.waitForFunction(text=>document.querySelector('#connections button').textContent===text,strings.test);
      assert.equal(await page.locator('html').getAttribute('dir'),['ar','he','fa'].includes(code)?'rtl':'ltr');
      assert.equal(await page.locator('#f-error').textContent(),strings.review);
      assert.equal(await page.locator('#f-key').inputValue(),'not-a-real-key');
      assert.equal(await page.locator('#f-headers').inputValue(),'{"X-Test":"demo"}');
      assert.equal(await page.locator('#f-model').inputValue(),'sample-model');
      assert.equal(await page.locator('#target').inputValue(),'ja');
      assert.equal(await page.locator('#read-langs input:checked').inputValue(),'it');
      assert.equal(await page.locator('#f-url').inputValue(),'https://aihubmix.com');
      assert.equal(await page.locator('#f-url').evaluate(el=>getComputedStyle(el).direction),'ltr');
      assert.equal(await page.locator('[data-msg]').evaluateAll(els=>els.filter(el=>!el.textContent.trim()).length),0);
      for(const width of [320,840]) {
        await page.setViewportSize({width,height:1050});
        const overflow=await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth);
        assert(overflow<=1,`${code} width ${width} by ${overflow}`);
      }
      if(['en','es','ar','ru'].includes(code)) {
        // Clear dummy credentials before taking a screenshot.
        await page.fill('#f-key','');
        await page.locator('#f-more summary').click();
        await page.evaluate(()=>window.scrollTo(0,0));
        await page.screenshot({path:`${shots}/settings-${code}.png`});
        await page.locator('#f-more summary').click();
        await page.fill('#f-key','not-a-real-key');
      }
    }
    assert.deepEqual((await s.stored('settings')).connections,[previous]);
    await picker.selectOption('es');
    await page.waitForFunction(()=>document.documentElement.lang==='es');
    await page.reload();
    await page.waitForFunction(()=>document.documentElement.lang==='es');
    await picker.selectOption('');
    await page.waitForFunction(()=>document.querySelector('#ui-language').value==='');
    assert.deepEqual(errors,[]);
    console.log(`[locale] ${codes.length} locales, 2 widths, consent, credentials, legacy URL and persistence passed`);
    return 0;
  } finally { await s.close(); }
}
