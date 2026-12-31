import en from './locales/en.json';
import ar from './locales/ar.json';
import de from './locales/de.json';
import es from './locales/es.json';
import fa from './locales/fa.json';
import fil from './locales/fil.json';
import fr from './locales/fr.json';
import he from './locales/he.json';
import hi from './locales/hi.json';
import id from './locales/id.json';
import it from './locales/it.json';
import ja from './locales/ja.json';
import ko from './locales/ko.json';
import ms from './locales/ms.json';
import nl from './locales/nl.json';
import pl from './locales/pl.json';
import pt from './locales/pt.json';
import ru from './locales/ru.json';
import th from './locales/th.json';
import tr from './locales/tr.json';
import uk from './locales/uk.json';
import vi from './locales/vi.json';
import zhHans from './locales/zh-hans.json';
import zhHant from './locales/zh-hant.json';

export type Message = keyof typeof en;
const catalogs: Record<string, typeof en> = {
  en,
  ar,
  de,
  es,
  fa,
  fil,
  fr,
  he,
  hi,
  id,
  it,
  ja,
  ko,
  ms,
  nl,
  pl,
  pt,
  ru,
  th,
  tr,
  uk,
  vi,
  'zh-Hans': zhHans,
  'zh-Hant': zhHant
};

export const UI_KEY = 'uiLanguage';
export const locales = Object.keys(catalogs);
export const rtl = (tag: string): boolean => ['ar', 'fa', 'he'].includes(tag);

export function resolveLocale(choice: unknown, browser: string): string {
  if(typeof choice === 'string' && locales.includes(choice)) return choice;
  try {
    const locale = new Intl.Locale(browser.replaceAll('_', '-'));
    if(locale.language === 'zh') return locale.maximize().script === 'Hant' ? 'zh-Hant' : 'zh-Hans';
    const tag = locale.language === 'tl' ? 'fil' : locale.language;
    return locales.includes(tag) ? tag : 'en';
  } catch {
    return 'en';
  }
}

let strings = en;
let names: Intl.DisplayNames;
export const t = (key: Message): string => strings[key] ?? en[key];
export const languageName = (code: string): string => names.of(code) ?? code;
export function localize(tag: string): void {
  strings = catalogs[tag] ?? en;
  names = new Intl.DisplayNames([tag], {type: 'language'});
  document.documentElement.lang = tag;
  document.documentElement.dir = rtl(tag) ? 'rtl' : 'ltr';
  document.title = t('settings') + ' · TG Translate';
  for(const node of document.querySelectorAll<HTMLElement>('[data-msg], [data-hint], [data-label]')) {
    const {msg, hint, label} = node.dataset;
    if(msg) node.textContent = t(msg as Message);
    if(hint) node.setAttribute('placeholder', t(hint as Message));
    if(label) node.setAttribute('aria-label', t(label as Message));
  }
}
