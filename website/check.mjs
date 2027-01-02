import {chromium} from 'playwright';
import {readFileSync} from 'node:fs';
import {strict as assert} from 'node:assert';
import {fileURLToPath} from 'node:url';
import {budget} from '../src/options/budget.ts';
import starters from '../src/options/starters.json' with {type: 'json'};

const root = new URL('./dist/',import.meta.url);
const site = 'https://tgtranslate.app';
const audit = process.env.SEO_ONLY === '1';
const live = audit || process.env.LIVE === '1';
const urls = [...readFileSync(new URL('sitemap.xml',root),'utf8').matchAll(/<loc>(.*?)<\/loc>/g)].map(m=>m[1]);
assert(urls.length>1 && new Set(urls).size===urls.length);
for(const url of urls) assert.equal(new URL(url).origin,site);
if(live){
  async function get(path,status=200){
    const response = await fetch(site+path,{redirect:'manual',signal:AbortSignal.timeout(15000)});
    assert.equal(response.status,status,path);
    return response;
  }
  for(const file of ['robots.txt','sitemap.xml']){
    const response = await get('/'+file);
    assert.equal((await response.text()).trim(),readFileSync(new URL(file,root),'utf8').trim(),file);
  }
  const redirects=readFileSync(new URL('_redirects',root),'utf8').trim().split(/\r?\n/);
  for(const rule of redirects){
    const [path,destination,status]=rule.split(/\s+/);
    const r=await get(path,Number(status));
    assert.equal(new URL(r.headers.get('location'),site).href,site+destination,path);
    await r.body?.cancel();
  }
  const image=await get('/assets/logo.png');
  assert.match(image.headers.get('content-type'),/^image\/png/);
  await image.body.cancel();
}
const store = 'https://chromewebstore.google.com/detail/hgcijmahkmnohdcfaobkdkfacilbjgcg';
const errors = [];
const b=await chromium.launch();
try {
 const p=await b.newPage({locale:'zh-CN',javaScriptEnabled:!audit});
 p.on('pageerror',e=>errors.push(String(e)));
 p.on('console',msg=>{if(msg.type()==='error')errors.push(msg.text().slice(0,120))});
 if(audit) await p.route('**/*',route=>route.request().resourceType()==='document'?route.continue():route.fulfill({status:204}));
 if(!live) await p.route('**/*', async route=>{
   const {origin,pathname}=new URL(route.request().url());
   if(origin!=='https://tgtranslate.app')return route.abort();
   const file=new URL('.'+pathname+(pathname.endsWith('/')?'index.html':''),root);
   if(!file.href.startsWith(root.href)) return route.abort();
   await route.fulfill({path:fileURLToPath(file)});
 });
 const titles=new Set();
 const descriptions=new Set();
 const expectedAlternates=Object.fromEntries(urls.map(url=>[
   Intl.getCanonicalLocales(new URL(url).pathname.slice(1,-1)||'en')[0],url
 ]));
 expectedAlternates['x-default']=site+'/';
 for(const url of urls){
  const response=await p.goto(url);
  assert.equal(response.status(),200,url);
  assert.equal(response.url(),url);
  assert.doesNotMatch(response.headers()['x-robots-tag']||'',/noindex|none/i,url);
  const result = await p.evaluate(()=>({
    title:document.title,lang:document.documentElement.lang,
    description:document.querySelector('meta[name=description]').content,
    robots:document.querySelector('meta[name=robots]').content,
    icon:document.querySelector('link[rel=icon]').href,
    canonical:document.querySelector('link[rel=canonical]').href,
    alternates:Object.fromEntries(Array.from(document.querySelectorAll('link[hreflang]'),n=>[n.hreflang,n.href])),
    schema:JSON.parse(document.querySelector('script[type="application/ld+json"]').textContent),
    links:[...document.querySelectorAll('a[hreflang]')].map(n=>n.href),
    headings:document.querySelectorAll('h1').length
  }));
  titles.add(result.title);
  assert(result.title.trim() && result.description.trim(),url);
  descriptions.add(result.description);
  assert.doesNotMatch(result.robots,/noindex|none/i,url);
  assert.equal(result.icon,site+'/assets/logo.png');
  assert.deepEqual(result.alternates,expectedAlternates,url);
  assert.equal(result.canonical,url);
  assert.equal(result.headings,1);
  const app=result.schema['@graph'].find(entry=>entry['@type']==='SoftwareApplication');
  assert.equal(app.url,url);
  assert.equal(app.installUrl,store);
  assert.equal(app.offers.url,store);
  for (const area of ['.hero','#setup']) {
    const cta=p.locator(area+' a.primary');
    assert.equal(await cta.count(),1);
    assert.equal(await cta.getAttribute('href'),store);
    assert.equal(await cta.getAttribute('target'),'_blank');
    assert(await cta.isVisible());
  }
  assert.doesNotMatch(await response.text(),/chrome:\/\/extensions|releases\/download|\.zip\b|\bdownloadUrl\b/i);
  assert.equal(result.alternates[result.lang],url);
  assert.equal(await p.locator('.hero .meta a[href="#providers"]').count(),1);
  const cards=p.locator('#providers article');
  for(const [index,provider] of Object.values(starters).entries()){
   const card=cards.nth(index);
   assert.deepEqual(await card.locator('code').allTextContents(),[provider.baseUrl,provider.model]);
   assert.equal(await card.locator('.model-hint bdi').textContent(),provider.model);
   assert.match(await card.locator('.model-hint').innerText(),/1\.3\.0/);
   assert.deepEqual(await card.locator('a').evaluateAll(as=>as.map(a=>a.href)),[provider.keys,provider.rates]);
  }
  assert.equal(await p.locator('#providers input').count(),0);
  const estimate=budget(result.lang);
  assert.equal(await p.locator('.estimate b').innerText(),estimate.summary);
  assert.equal(await p.locator('.estimate .offer').innerText(),estimate.promo);
  if(!audit){
   if(!live && result.lang==='en'){
    await p.evaluate(()=>Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{window.copiedId=text}}}));
    for(const [index,provider] of Object.values(starters).entries()){
     await cards.nth(index).locator('button').click();
     assert.equal(await p.evaluate(()=>window.copiedId),provider.model);
    }
   }
  }
  for(const u of urls) assert(result.links.includes(u));
  const faqCount=readFileSync(new URL('../locales/'+result.lang.toLowerCase()+'.txt',root),'utf8').split('\n')[6].split('|').length;
  assert.equal(await p.locator('#faq details').count(),(faqCount-1)/2,url);
  if(audit) continue;
  if(result.lang==='en') assert.equal(await p.locator('#suggest').getAttribute('href'),'https://tgtranslate.app/zh-hans/');
  for(const width of [1440,1024,768,390,320]) {
   await p.setViewportSize({width,height:830});
   const problem=await p.evaluate(async()=>{
    await document.fonts.ready;
    // The background halo extends beyond the clipped hero. Check the viewport and content boxes.
    return [document.documentElement,...document.querySelectorAll('.bar,.copy,h1,.chat,.thread,.draft,.reply,.bubble,.vendors,li,.questions')].filter(el=>el.scrollWidth>el.clientWidth+2).map(el=>[el.tagName,el.className,el.scrollWidth-el.clientWidth]);
   });
   if(problem.length)errors.push([result.lang,width,problem]);
  }
  const guide = ['en','es','pt','ru'].includes(result.lang);
  assert.equal(await p.locator('#settings').count(), guide ? 1 : 0);
  if(guide){
   await p.locator('#settings summary').click();
   assert.equal(await p.locator('#settings dt').count(),4);
   assert(await p.locator('#settings dd').first().isVisible());
   assert.equal(await p.locator('.help a').getAttribute('href'),'/assets/draft-'+result.lang+'.mp4');
   for(const width of [320,768,1440]){
    await p.setViewportSize({width,height:830});
    assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),url);
   }
   await p.locator('#settings summary').click();
   await p.goto(url+'#settings');
   await p.locator('#settings[open]').waitFor({timeout:3000});
  }
  await p.locator('#languages summary').click();
  await p.keyboard.press('Escape');
  assert(!await p.locator('.menu').isVisible());
  await p.locator('#source').selectOption({index:1});
  const next=p.locator('.hint a[href="#providers"]');
  assert(!await next.isVisible(),url);
  await p.locator('#play').click();
  await p.locator('.ready #reset').waitFor({timeout:2000});
  assert(await next.isVisible(),url);
  assert(await next.evaluate(a=>a.getBoundingClientRect().bottom<=a.closest('.intro').getBoundingClientRect().bottom+1),url);
  if(result.lang==='en'){
   await next.click();
   assert.equal(new URL(p.url()).hash,'#providers');
  }
  await p.locator('#reset').click();
  assert(!await next.isVisible(),url);
  await p.locator('[data-slide="03-panel"]').click();
  await p.locator('#preview').click();
  await p.waitForFunction(()=>document.querySelector('dialog img').naturalWidth===1280,null,{timeout:10000});
  await p.keyboard.press('Escape');
  await p.locator('#faq summary').last().click();
  assert(await p.locator('#faq details p').last().isVisible());
  assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),url);
 }
 assert.equal(titles.size,urls.length);
 assert.equal(descriptions.size,urls.length);
 console.log('Pages checked:',urls.length,'Errors:',JSON.stringify(errors));
 assert.equal(errors.length,0);
}finally{await b.close()}
