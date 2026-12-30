const $ = selector => document.querySelector(selector);
const langMenu = $('#languages');
for (const link of document.querySelectorAll('a[hreflang]')) {
  if (link.hreflang === document.documentElement.lang) link.setAttribute('aria-current','page');
}
document.addEventListener('click',e=>{ if(!langMenu.contains(e.target)) langMenu.open=false; });
document.addEventListener('keydown',e=>{
  if (e.key==='Escape' && langMenu.open) {
    langMenu.open=false;
    langMenu.querySelector('summary').focus();
  }
});

const chat = $('.chat'), sample = JSON.parse(chat.dataset.examples);
const source = $('#source'), draft = $('.draft span'), retry = $('#reset'), run = $('#try');
function demo(show){
  const lines = sample[source.value];
  for (const node of chat.querySelectorAll('[data-msg]')){
    node.lang=source.value;
    node.textContent=lines[node.dataset.msg];
  }
  chat.classList.toggle('ready',show);
  draft.textContent=show ? lines[4] : draft.dataset.placeholder;
  draft.lang=show ? source.value : document.documentElement.lang;
  retry.hidden=!show;
  run.querySelector('span').textContent=show ? run.dataset.again : run.dataset.try;
}
source.onchange=()=>demo(false);
run.onclick=$('#play').onclick=()=>demo(retry.hidden);
retry.onclick=()=>{demo(false);$('#play').focus({preventScroll:true})};
demo(false);

const preview=$('#preview'), full=$('#full');
for(const tab of document.querySelectorAll('[data-slide]')){
  tab.onclick=()=>{
    $('.options button[aria-pressed="true"]').setAttribute('aria-pressed','false');
    tab.setAttribute('aria-pressed','true');
    const img=preview.querySelector('img');
    img.src='/assets/'+tab.dataset.slide+'.png';
    img.alt=tab.textContent;
  };
}
preview.onclick=()=>{
  const img=preview.querySelector('img');
  full.querySelector('img').src=img.src;
  full.querySelector('img').alt=img.alt;
  full.showModal();
};
full.onclick=()=>full.close();

const copy=$('#copy');
copy.onclick=async()=>{
  const code=$('code');
  try {
    await navigator.clipboard.writeText(code.textContent);
    copy.querySelector('span').textContent=copy.dataset.done;
    setTimeout(()=>copy.querySelector('span').textContent=copy.dataset.copy,2000);
  } catch {
    window.getSelection().selectAllChildren(code);
  }
};

// Keep every URL in its original language. Offer a direct link to the visitor's preferred edition.
if (document.documentElement.lang === 'en') {
  const preferred = navigator.language.toLowerCase();
  const tag = preferred.startsWith('zh') ? (/hant|tw|hk|mo/.test(preferred) ? 'zh-Hant' : 'zh-Hans')
    : ({'iw':'he','in':'id','tl':'fil'}[preferred] || preferred.split('-')[0]);
  const link=Array.from(langMenu.querySelectorAll('a')).find(a=>a.hreflang===tag);
  if(link && tag!=='en') {
    const suggest=$('#suggest');
    suggest.href=link.href;
    suggest.lang=link.lang;
    suggest.dir='auto';
    suggest.textContent=link.textContent;
    suggest.hidden=false;
  }
}
