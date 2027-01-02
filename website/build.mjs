import {existsSync, readFileSync, writeFileSync, mkdirSync, readdirSync, rmSync, copyFileSync, cpSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import starters from '../src/options/starters.json' with {type: 'json'};
import {budget} from '../src/options/budget.ts';

const root = fileURLToPath(new URL('./', import.meta.url));
const out = join(root, 'dist');
const site = 'https://tgtranslate.app';
const verificationFile = join(root,'.google-site-verification');
const verification = existsSync(verificationFile) ? readFileSync(verificationFile,'utf8').trim() : '';
if(existsSync(verificationFile) && !/^[\w-]{20,100}$/.test(verification)) throw Error('Invalid Google site verification');
const github = 'https://github.com/akakenle/tg-translate';
const version = JSON.parse(readFileSync(join(root, '../package.json'))).version;
const store = 'https://chromewebstore.google.com/detail/hgcijmahkmnohdcfaobkdkfacilbjgcg';
const html = t => t.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const load = file => {
  const rows = readFileSync(join(root,'locales',file),'utf8').trim().split(/\r?\n/).map(s=>s.split('|').map(x=>x.trim()));
  const faqSize = rows[6]?.length;
  if(!faqSize || faqSize<3 || faqSize%2!==1) throw Error(file+' needs a heading and complete FAQ pairs');
  const sizes = [5,1,8,9,7,7,faqSize,7];
  if(rows.length!==sizes.length || rows.some((r,i)=> r.length!==sizes[i] || r.some(x=>!x))) throw Error(file+' '+rows.map(r=>r.length));
  const [tag,native] = rows[0];
  if(Intl.getCanonicalLocales(tag)[0]!==tag) throw Error(tag);
  const path = tag==='en' ? '/' : '/'+tag.toLowerCase()+'/';
  return {rows,tag,native,path,url:site+path};
};
const locales = readdirSync(join(root,'locales')).filter(x=>x.endsWith('.txt')).map(load).sort((a,b)=>a.tag.localeCompare(b.tag));
if(new Set(locales.map(l=>l.path)).size!==locales.length || !locales.find(l=>l.tag==='en')) throw Error('Check locale paths');
const links = locales.map(l=>`<link rel="alternate" hreflang="${l.tag}" href="${l.url}">`).join('\n')+
  '\n<link rel="alternate" hreflang="x-default" href="'+site+'/">';
const draw = {
  globe:'<circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18"/>',
  arrow:'<path d="M6 18 18 6M7 6h11v11"/>',down:'<path d="m6 9 6 6 6-6"/>',
  book:'<path d="M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14"/>',
  code:'<path d="m7 7-5 5 5 5m10-10 5 5-5 5m-3-14-4 18"/>',
  github:'<path fill="currentColor" stroke="none" d="M12 .8a11.4 11.4 0 0 0-3.6 22.2c.57.1.78-.25.78-.55v-2.13c-3.17.69-3.84-1.34-3.84-1.34-.52-1.32-1.27-1.67-1.27-1.67-1.04-.71.08-.7.08-.7 1.14.08 1.75 1.18 1.75 1.18 1.02 1.74 2.67 1.24 3.32.95.1-.74.4-1.24.73-1.52-2.53-.29-5.19-1.27-5.19-5.64 0-1.25.45-2.27 1.18-3.07-.12-.29-.51-1.45.11-3.03 0 0 .96-.3 3.14 1.17a10.9 10.9 0 0 1 5.72 0c2.18-1.47 3.14-1.17 3.14-1.17.62 1.58.23 2.74.11 3.03a4.4 4.4 0 0 1 1.18 3.07c0 4.38-2.67 5.35-5.21 5.63.41.36.78 1.06.78 2.14v3.1c0 .3.21.66.79.55A11.4 11.4 0 0 0 12 .8Z"/>',
  key:'<circle cx="8" cy="15.5" r="5.5"/><path d="M12 12 21 3m-3 3 3 3m-6 0 2 2"/>',
  swap:'<path d="M3 8h18l-5-5M21 16H3l5 5"/>',
  enter:'<path d="M20 5v9H4m5-5-5 5 5 5"/>',
  replay:'<path d="M4 11a8 8 0 1 1 2 6M4 4v7h7"/>',
  check:'<path d="m2 12 5 5L18 6m-7 9 2 2L23 7"/>',plus:'<path d="M4 12h16M12 4v16"/>',
  clip:'<path d="M20 11 11 20A5.7 5.7 0 0 1 3 12L13 2a4 4 0 0 1 6 6L9 18a2.2 2.2 0 0 1-3-3l9-9"/>',
  smile:'<circle cx="12" cy="12" r="9"/><path d="M9 10v.5m6-.5v.5M8.5 14q3.5 4 7 0"/>',
  send:'<path d="M2 11 22 3l-7 19-4-8-9-3zM11 14 22 3"/>',
  chat:'<path d="M2 5q0-2 2-2h16q2 0 2 2v11q0 2-2 2H9l-5 4v-4q-2 0-2-2zM7 8h10M7 13h6"/>',
  tune:'<path d="M3 7h3m6 0h9M3 17h9m6 0h3"/><circle cx="9" cy="7" r="3"/><circle cx="15" cy="17" r="3"/>',
  zoom:'<path d="M14 4h6v6m0-6-7 7M4 14v6h6m-6 0 7-7"/>',
  chrome:'<g stroke="none"><circle fill="#fff" cx="12" cy="12" r="11.5"/><path fill="#e94335" d="M2.5 6.5a11 11 0 0 1 19 0H12a5.5 5.5 0 0 0-4.8 8.25Z"/><path fill="#34a853" d="M2.5 6.5 7.2 14.75a5.5 5.5 0 0 0 9.6 0L12 23A11 11 0 0 1 2.5 6.5"/><path fill="#fbbc04" d="M12 23l4.8-8.25A5.5 5.5 0 0 0 12 6.5h9.5A11 11 0 0 1 12 23"/><circle cx="12" cy="12" r="4.4" fill="#4285f4"/></g>'
};
function icon(name,size=20){return `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round">${draw[name]}</svg>`}
const logo = `<a class="brand" href="#top"><img src="/assets/logo.png?v=${version}" width="37" height="37" alt="">TG Translate</a>`;
const demos = {
 ko:['한국어','내일 시간 있어요?','네, 좋아요!','그럼 3시에 카페에서 만나요!','좋아요, 거기서 봐요!'],
 ja:['日本語','明日、時間ある？','うん、いいよ！','じゃあ、3時にカフェで会おう！','いいね、またそこで！'],
 es:['Español','¿Tienes tiempo mañana?','¡Sí, claro!','¡Nos vemos en el café a las 3!','Genial, ¡nos vemos allí!'],
 en:['English','Are you free tomorrow?','Yes, of course!','Let’s meet at the café at 3!','Great, see you there!'],
 'zh-Hans':['简体中文','你明天有空吗？','有呀！','那我们三点在咖啡馆见吧！','好，到时候见！']
};
const shots=['01-chat','02-reply','03-panel'];
const guides=JSON.parse(readFileSync(join(root,'guides.json'),'utf8'));
const modelHints=JSON.parse(readFileSync(join(root,'model-hints.json'),'utf8'));
function providerGuide(tag, copy) {
 const quote=budget(tag);
 const hint=modelHints[tag.toLowerCase()];
 if(hint?.split('{model}').length!==2) throw Error('Missing model hint for '+tag);
 const link=(url,label)=>`<a href="${url}" target="_blank" rel="noopener noreferrer">${html(label)} ${icon('arrow',16)}</a>`;
 function card(p,free){
  return `<article>
    <div class="provider-title"><h4 dir="ltr">${free?'OpenRouter':'AIHubMix · DeepSeek'}</h4>
      <span>${html(free?copy.freePlan:copy.paidPlan)}</span></div>
    <p>${html(free?copy.freeInfo:copy.paidInfo)}</p>
    <dl>
     <div><dt>${html(copy.address)}</dt><dd><code dir="ltr">${p.baseUrl}</code></dd></div>
     <div><dt>${html(copy.model)}</dt><dd><code dir="ltr">${p.model}</code>
       <button type="button" data-copy="${html(quote.copied)}" aria-describedby="hint-${p.label}" hidden>${html(quote.copy)}</button></dd>
       <dd class="model-hint" id="hint-${p.label}">${html(hint).replace('{model}',`<bdi dir="ltr">${html(p.model)}</bdi>`)}</dd></div>
    </dl>
    <div class="provider-links">${link(p.keys,copy.getKey)}${link(p.rates,copy.seeRates)}</div>
   </article>`;
 }
 return `<div id="providers">
  <h3>${html(copy.quickStart)}</h3>
  <p>${html(copy.keySteps)}</p>
  <div class="provider-grid">${card(starters.openrouter,true)}${card(starters.aihubmix,false)}</div>
  <div class="estimate"><div><strong dir="ltr">AIHubMix · DeepSeek</strong>
   <b>${html(quote.summary)}</b>
   <small class="offer">${html(quote.promo)}</small>
   <small>${html(quote.rates)}</small>
   </div><p>${html(quote.basis)}</p>
  </div>
  <p class="scope">${icon('tune',18)} <span>${html(copy.tryOne)} ${html(copy.consentInfo)}</span></p>
 </div>`;
}
function setupHelp(tag){
 const guide=guides[tag];
 if(!guide)return '';
 const clip='/assets/draft-'+tag+'.mp4';
 if(!existsSync(join(root,'public',clip))) throw Error('Missing demo: '+clip);
 const labelText=text=>html(text).replace(/[\p{Script=Han}，]+/gu,word=>`<b lang="zh-Hans">${word}</b>`);
 return `<div class="help">
 <details id="settings"><summary>${icon('tune')}${html(guide.title)}${icon('down',18)}</summary>
 <dl>${guide.rows.map(([title,body])=>`<div><dt>${html(title)}</dt><dd>${labelText(body)}</dd></div>`).join('')}</dl>
 </details>
 <a href="${clip}" target="_blank" rel="noopener noreferrer">${html(guide.video)} ${icon('arrow',17)}</a>
 </div>`;
}
const json = o=>JSON.stringify(o).replaceAll('<','\\u003c');
const label = l=>`<a lang="${l.tag}" dir="auto" hreflang="${l.tag}" href="${l.path}">${html(l.native)}</a>`;
function page(l){
 const {tag,path,url,native}=l;
 const copy=JSON.parse(readFileSync(join(root,'../src/options/locales',tag.toLowerCase()+'.json'),'utf8'));
 const [[,,keyword,headline,accent],[description],[features,guide,faq,installLabel,steps,free,key,language],
 [online,placeholder,translate,tryIt,reset,q1,q2,answer,draft],[how,...items],[start,...setup],[faqTitle,...faqs],
 [privacy,support,independent,zoom,close,works,extension]]=l.rows.map(row=>row.map(html));
 const rtl=['ar','fa','ur','he'].includes(tag);
 const snippet=keyword+' — '+description;
 const title=keyword+' | TG Translate';
 const code=tag==='ko'?'ja':'ko';
 const [source,line1,yes,line2]=demos[code];
 const options=Object.entries(demos).filter(([k])=>!tag.startsWith(k.split('-')[0]));
 const schema={'@context':'https://schema.org','@graph':[
  {'@type':'WebSite','@id':site+'/#site',name:'TG Translate',url:site+'/',inLanguage:locales.map(x=>x.tag)},
  {'@type':'WebPage','@id':url+'#page',url,name:keyword,inLanguage:tag,isPartOf:{'@id':site+'/#site'},mainEntity:{'@id':url+'#extension'}},
  {'@type':'SoftwareApplication','@id':url+'#extension',name:'TG Translate',url,description:l.rows[1][0],
   applicationCategory:'CommunicationApplication',operatingSystem:'Windows, macOS, Linux, ChromeOS',softwareRequirements:'Google Chrome 144+',
   image:site+'/assets/01-chat.png',screenshot:shots.map(f=>site+'/assets/'+f+'.png'),installUrl:store,license:github+'/blob/main/LICENSE',offers:{'@type':'Offer',price:'0',priceCurrency:'USD',url:store}}
 ]};
 const cta=`<a class="btn primary" href="${store}" target="_blank" rel="noopener noreferrer">${installLabel}${icon('arrow',19)}</a>`;
 const bubble=(n,t,time)=>`<div class="bubble"><div class="original" lang="${code}" data-msg="${n}">${t}</div><div class="translated" dir="auto">${n===1?q1:q2}</div><time>${time}</time></div>`;
 return `<!doctype html>
<html lang="${tag}" dir="${rtl?'rtl':'ltr'}">
<head>
<meta charset="utf-8">
${path==='/' && verification ? `<meta name="google-site-verification" content="${verification}">` : ''}
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title}</title>
<meta name="description" content="${snippet}">
<meta name="theme-color" content="#ffffff">
<link rel="canonical" href="${url}">
${links}
<meta property="og:type" content="website">
<meta property="og:site_name" content="TG Translate">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${description}">
<meta property="og:url" content="${url}">
<meta property="og:image" content="${site}/assets/social.png?v=${version}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<meta name="robots" content="index,follow,max-image-preview:large">
<meta property="og:image:alt" content="${title}">
<link rel="icon" type="image/png" href="/assets/logo.png">
<link rel="apple-touch-icon" href="/assets/logo.png">
<link rel="preload" href="/manrope-latin.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/style.css">
<script type="application/ld+json">${json(schema)}</script>
<script defer src="/site.js"></script>
</head>
<body id="top">
<header class="topbar"><div class="wrap bar">${logo}
<nav><a href="#features">${features}</a><a href="#setup">${guide}</a><a href="#faq">${faq}</a></nav>
<div class="tools"><a id="suggest" hidden></a>
<details id="languages"><summary aria-label="${language} · ${html(native)}">${icon('globe')}<bdi>${html(native)}</bdi>${icon('down',14)}</summary>
<div class="menu"><strong>${language}</strong><div>${locales.map(label).join('')}</div></div></details>
<a class="github" href="${github}" aria-label="GitHub">${icon('github',19)}<span>GitHub</span>${icon('arrow',15)}</a>
</div></div></header>
<main>
<section class="intro"><div class="wrap hero">
<div class="copy">
<div class="tag">${icon('chrome',19)} ${extension}</div>
<h1><span>${headline}</span> <em>${accent}</em></h1>
<p>${description}</p>
<div class="actions">${cta}<a class="btn secondary" href="#setup">${icon('book')}${steps}</a></div>
<div class="meta"><span>${icon('code',17)}${free}</span><a href="#providers" title="${key}">${icon('key',16)}OpenRouter · ${html(copy.freePlan)} ${icon('down',14)}</a></div>
</div>
<div class="art">
<div class="halo"></div>
<svg class="route" aria-hidden="true" viewBox="0 0 605 235" fill="none"><path d="M8 199C-23 78 105-11 220 49S430 158 467 62C487 9 417 4 424 50C432 108 515 68 566 22" stroke="#63a6f7" stroke-width="2" stroke-dasharray="6 7" stroke-linecap="round"/></svg>
<div class="chat" dir="ltr" data-examples="${html(json(demos))}">
<div class="chatbar"><img alt="" src="/avatar.svg" width="42" height="42"><div class="name">Mina <small dir="auto">${online}</small></div>
<label class="pair">${icon('swap',18)}<span data-msg="0" lang="${code}">${source}</span>${icon('down',13)}<select aria-label="${language}" id="source">${options.map(([k,v])=>`<option lang="${k}" value="${k}">${v[0]}</option>`).join('')}</select></label></div>
<div class="thread">
${bubble(1,line1,'10:24')}
<div class="bubble mine"><span data-msg="2" lang="${code}">${yes}</span> 😊 <time>10:24 ${icon('check',15)}</time></div>
${bubble(3,line2,'10:25')}
<div class="composer">
<button class="reply" id="play" aria-label="${tryIt}" title="${tryIt}">${icon('swap',20)}<span dir="auto">${answer}</span><b>${translate} ${icon('enter',15)}</b></button>
<div class="draft" aria-label="${draft}" role="group">${icon('clip',19)}<span aria-live="polite" data-placeholder="${placeholder}" dir="auto">${placeholder}</span>${icon('smile',20)}
<button id="reset" aria-label="${reset}" title="${reset}" hidden>${icon('replay',19)}</button><i>${icon('send',18)}</i></div>
</div></div></div>
<img class="plane" src="/plane.svg" alt="" width="120" height="108">
<div class="hint"><button id="try" data-again="${reset}" data-try="${tryIt}"><span>${tryIt}</span>${icon('enter',16)}</button>
<a href="#providers">${html(copy.quickStart)}${icon('down',16)}</a></div>
</div>
</div></section>
<div class="partners"><div class="wrap vendors"><span>${works}</span><div dir="ltr"><strong>Anthropic</strong><b>DeepSeek</b><strong>OpenRouter</strong><b>Ollama</b><strong>LM Studio</strong></div></div></div>
<section class="wrap section" id="features">
<h2>${how}</h2><div class="feature-grid"><div class="options">
${shots.map((file,i)=>`<article><h3><button type="button" data-slide="${file}" data-image="/assets/${file}.png?v=${version}" aria-pressed="${!i}">${icon(['chat','swap','tune'][i],22)}${items[2*i]}</button></h3><p>${items[2*i+1]}</p></article>`).join('')}
</div><button id="preview" aria-label="${zoom}"><img src="/assets/01-chat.png?v=${version}" width="1280" height="800" loading="lazy" alt="${items[0]}"><i>${icon('zoom')}</i></button>
</div><dialog id="full"><button aria-label="${close}">×</button><img alt=""></dialog></section>
<section class="install" id="setup"><div class="wrap section"><h2>${start}</h2>
<ol>${[0,1,2].map(i=>`<li><h3>${setup[i*2]}</h3><p>${setup[2*i+1]}</p>${i===0?cta:i===2?'<a href="https://web.telegram.org/k/">Telegram Web K ↗</a> · <a href="https://web.telegram.org/a/">Web A ↗</a>':''}</li>`).join('')}</ol>
${providerGuide(tag,copy)}
${setupHelp(tag)}
</div></section>
<section class="section wrap questions" id="faq"><h2>${faqTitle}</h2>
<div>${faqs.filter((_,i)=>i%2===0).map((question,i)=>`<details><summary>${question}${icon('plus')}</summary><p>${faqs[i*2+1]}</p></details>`).join('')}</div></section>
</main>
<footer class="wrap"><div>${logo}<p>${independent}</p></div>
<div class="legal"><a href="${github}/blob/main/PRIVACY.md${tag.startsWith('zh')?'':'#english'}">${privacy}</a><a href="${github}/issues">${support}</a><a href="${github}">GitHub ↗</a></div>
<details class="all"><summary>${icon('globe',16)}${language} (${locales.length}) ${icon('down',14)}</summary><div>${locales.map(label).join('')}</div></details></footer>
</body></html>\n`;
}
rmSync(out,{recursive:true,force:true});
cpSync(join(root,'public'),out,{recursive:true});
mkdirSync(join(out,'assets'),{recursive:true});
copyFileSync(join(root,'../static/icons/128.png'),join(out,'assets/logo.png'));
for(const key of shots) copyFileSync(join(root,'../store/'+key+'.png'),join(out,'assets/'+key+'.png'));
for(const l of locales){
  const base=join(out,l.path);
  mkdirSync(base,{recursive:true});
  writeFileSync(join(base,'index.html'),page(l));
}
writeFileSync(join(out,'sitemap.xml'),`<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${locales.map(l=>`<url><loc>${l.url}</loc></url>`).join('\n')}
</urlset>\n`);
writeFileSync(join(out,'robots.txt'),`User-agent: *\nAllow: /\nSitemap: ${site}/sitemap.xml\n`);
writeFileSync(join(out,'404.html'),`<!doctype html><html lang="en"><meta charset="utf-8"><title>404 · TG Translate</title><meta name="robots" content="noindex"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/style.css"><main class="wrap section"><h1>404</h1><a class="btn primary" href="/">TG Translate →</a></main></html>`);
// The per-site proof is served at the root but is never added to the source repository.
const proof = join(root, '.indexnow');
if(existsSync(proof)){
  const key=readFileSync(proof,'utf8').trim();
  if(!/^[a-f0-9]{32}$/.test(key)) throw Error('Invalid IndexNow proof');
  writeFileSync(join(out,key+'.txt'),key);
}
console.log('TG Translate '+version+' · '+locales.length+' languages');
