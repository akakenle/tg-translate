/** 语言表，以及「这条消息是什么语言」的判断。 */

export interface Language {
  code: string;
  /** 界面显示。 */
  label: string;
  /** 写进提示词的说法。 */
  prompt: string;
}

export const LANGUAGES: readonly Language[] = [
  {code: 'en', label: '英语', prompt: 'English'},
  {code: 'zh-Hans', label: '简体中文', prompt: 'Simplified Chinese (简体中文)'},
  {code: 'zh-Hant', label: '繁体中文', prompt: 'Traditional Chinese (繁體中文)'},
  {code: 'ja', label: '日语', prompt: 'Japanese (日本語)'},
  {code: 'ko', label: '韩语', prompt: 'Korean (한국어)'},
  {code: 'fr', label: '法语', prompt: 'French (français)'},
  {code: 'de', label: '德语', prompt: 'German (Deutsch)'},
  {code: 'es', label: '西班牙语', prompt: 'Spanish (español)'},
  {code: 'pt', label: '葡萄牙语', prompt: 'Portuguese (português)'},
  {code: 'it', label: '意大利语', prompt: 'Italian (italiano)'},
  {code: 'ru', label: '俄语', prompt: 'Russian (русский)'},
  {code: 'vi', label: '越南语', prompt: 'Vietnamese (Tiếng Việt)'},
  {code: 'th', label: '泰语', prompt: 'Thai (ไทย)'},
  {code: 'id', label: '印尼语', prompt: 'Indonesian (Bahasa Indonesia)'},
  {code: 'ar', label: '阿拉伯语', prompt: 'Arabic (العربية)'},
  {code: 'tr', label: '土耳其语', prompt: 'Turkish (Türkçe)'},
  {code: 'hi', label: '印地语', prompt: 'Hindi (हिन्दी)'}
];

const BY_CODE = new Map(LANGUAGES.map((l) => [l.code, l]));

export const languageLabel = (lang: string): string => BY_CODE.get(lang)?.label ?? lang;
export const languagePrompt = (lang: string): string => BY_CODE.get(lang)?.prompt ?? lang;

/** zh-Hans / zh-Hant / zh-CN 都算 zh。自定义说法原样返回。 */
export const baseLang = (lang: string): string => BY_CODE.has(lang) || /^[a-z]{2,3}(-[A-Za-z]+)?$/.test(lang) ?
  lang.split('-')[0]! :
  lang;

/**
 * 去掉链接、@用户名、#标签、/命令、邮箱：它们不代表消息的语言。
 * 邮箱名最长 64、域名每段最长 63。不写上限的话，遇到「1-1-1-…」这样连成一片的长串，耗时按字数的平方增长。
 */
export function stripNonLanguage(text: string): string {
  return text
  .replace(/\b(?:https?:\/\/|www\.)\S+/gi, ' ')
  .replace(/\b[\w.+-]{1,64}@[\w-]{1,63}\.[\w.-]+\b/g, ' ')
  // 用户名和命令只会是英文字母和数字，后面紧跟着的假名、韩文是正文；标签才可以是任何文字
  .replace(/(^|\s)(?:[@/]\w+|#[\w가-힣ぁ-んァ-ヶ一-鿿]+)/gu, ' ')
  .replace(/\b(?:[a-z0-9-]{1,63}\.){1,8}(?:com|net|org|io|me|co|jp|kr|cn|dev|app|ai|xyz)\b\S*/gi, ' ');
}

/** 除了拉丁字母和汉字，看文字就能基本确定语言的那些。 */
const SCRIPTS: readonly [code: string, re: RegExp][] = [
  ['ru', /\p{Script=Cyrillic}/gu],
  ['th', /\p{Script=Thai}/gu],
  ['ar', /\p{Script=Arabic}/gu],
  ['he', /\p{Script=Hebrew}/gu],
  ['hi', /\p{Script=Devanagari}/gu],
  ['el', /\p{Script=Greek}/gu],
  ['bn', /\p{Script=Bengali}/gu],
  ['ta', /\p{Script=Tamil}/gu],
  ['te', /\p{Script=Telugu}/gu],
  ['ka', /\p{Script=Georgian}/gu],
  ['hy', /\p{Script=Armenian}/gu],
  ['km', /\p{Script=Khmer}/gu],
  ['lo', /\p{Script=Lao}/gu],
  ['my', /\p{Script=Myanmar}/gu],
  ['si', /\p{Script=Sinhala}/gu],
  ['am', /\p{Script=Ethiopic}/gu]
];

/** 老式编码的汉字区就是各地的常用字表，不必自己抄。返回这几行里的全部汉字。 */
function charset(label: string, firstRow: number, lastRow: number, firstCell = 0xa1): Set<string> {
  const bytes: number[] = [];
  for(let row = firstRow; row <= lastRow; row++) {
    for(let cell = firstCell; cell <= 0xfe; cell++) {
      if(cell < 0x7f || cell > 0xa0) bytes.push(row, cell);
    }
  }
  return new Set(new TextDecoder(label).decode(new Uint8Array(bytes)).match(/\p{Script=Han}/gu));
}

interface TellingChars {
  /** 只在简体中文里用的（这、说、问），日文里没有。 */
  zh: Set<string>;
  /** 日文里用，简体中文里不用的（議、業、気）。 */
  notSimplified: Set<string>;
  /** 日文里用，繁体中文里不用的（会、残、気）。 */
  notTraditional: Set<string>;
}
let telling: TellingChars | undefined;

/** 能分出中文和日语的字。 */
function tellingChars(): TellingChars {
  if(!telling) {
    const simplified = charset('gb2312', 0xb0, 0xf7);
    const japanese = charset('euc-jp', 0xb0, 0xf4).add('々');
    const traditional = charset('big5', 0xa4, 0xf9, 0x40);
    telling = {
      zh: new Set([...simplified].filter((c) => !japanese.has(c))),
      notSimplified: new Set([...japanese].filter((c) => !simplified.has(c))),
      notTraditional: new Set([...japanese].filter((c) => !traditional.has(c)))
    };
  }
  return telling;
}

export interface LangGuess {
  /** 语言代码；null 表示没有可翻译的文字；und 表示看不出来。 */
  lang: string | null;
  /** 只凭这条消息就能确定。 */
  sure: boolean;
}

const count = (text: string, re: RegExp): number => text.match(re)?.length ?? 0;

/**
 * 只看文字本身来判断。韩文、日文假名、俄文等一眼可辨；
 * 全是汉字时可能是中文也可能是日语（「大丈夫」「了解」），全是拉丁字母时更多，
 * 这两种情况标为不确定，交给 {@link resolveLang} 结合同一个人的其他消息判断。
 */
export function guessLang(input: string): LangGuess {
  const text = stripNonLanguage(input);
  const kana = count(text, /[\p{Script=Hiragana}\p{Script=Katakana}]/gu);
  const han = count(text, /\p{Script=Han}/gu);
  // 和汉字写在一起的 ㅋㅋ、ㅠㅠ 和颜文字里的 ㅂ，中国人也用，不代表是韩语
  const hangul = han && !/[가-힣]/.test(text) ? 0 : count(text, /\p{Script=Hangul}/gu);
  // 一个拉丁字母的信息量远小于一个汉字或韩文音节
  const latin = count(text, /\p{Script=Latin}/gu) / 4;
  const total = hangul + kana + han + latin;

  let other: [string, number] = ['', 0];
  for(const [code, re] of SCRIPTS) {
    const n = count(text, re);
    if(n > other[1]) other = [code, n];
  }

  if(!total && !other[1]) return {lang: null, sure: true};
  if(other[1] > total) return {lang: other[0], sure: true};

  // 有简体独有的字、汉字又占多数：可能是中文里夹了几个日语词、韩语词，也可能是日语、韩语里写了中国的人名、公司名
  // （「李华さん、本日出荷完了です」），要看这个人平时说什么
  const sure = !(han > kana + hangul && [...text].some((c) => tellingChars().zh.has(c)));
  if(hangul && hangul >= Math.max(kana, han) * 0.5 && hangul / total >= 0.15) return {lang: 'ko', sure};
  if(kana) {
    // 中文里偶尔夹一个「の」不算日语
    const ja = kana >= 2 || han < 3;
    if(ja && kana / total >= 0.1) return {lang: 'ja', sure};
  }
  if(han && han >= latin) {
    const {zh, notSimplified, notTraditional} = tellingChars();
    const chars = [...text];
    if(chars.some((c) => zh.has(c))) return {lang: 'zh', sure: true};
    // 「駅」简体繁体里都没有；「会議」「残業」一个字像简体、一个字像繁体，也只有日文这样写
    const ja = chars.some((c) => notSimplified.has(c)) && chars.some((c) => notTraditional.has(c));
    return {lang: ja ? 'ja' : 'zh', sure: false};
  }
  if(hangul) return {lang: 'ko', sure: false};
  // 一两句日语带着一大段英文（转来的邮件、报错）。成句的日语少不了平假名，只有片假名的多半是英文里夹了个词
  if(kana >= 2 && /\p{Script=Hiragana}/u.test(text)) return {lang: 'ja', sure: true};
  return {lang: 'und', sure: false};
}

/** 浏览器自带的语言识别。短句的结果不可靠，会标出来。 */
export type Detector = (text: string) => Promise<{lang: string, reliable: boolean} | null>;

/** 看得出不是英语，但说不准是哪种。 */
const FOREIGN = 'xx';
const NON_LATIN_HABITS = new Set(['zh', 'ja', 'ko', ...SCRIPTS.map(([code]) => code)]);

/**
 * 结合说话人平时用的语言，得出最终判断。
 * @param habit 同一个人其他消息里最常见的、有把握的语言
 */
export async function resolveLang(text: string, habit: string | null, detect: Detector): Promise<LangGuess> {
  const guess = guessLang(text);
  if(guess.lang === null || guess.sure) return guess;
  if(guess.lang === 'zh' || guess.lang === 'ja') {
    // 全是汉字：平时说日语的人发「大丈夫」是日语，平时说中文的人发就是中文
    return {lang: habit === 'ja' || habit === 'zh' ? habit : guess.lang, sure: false};
  }
  if(guess.lang === 'ko') return habit === 'zh' && /\p{Script=Han}/u.test(text) ? {lang: 'zh', sure: false} : guess;

  const clean = stripNonLanguage(text);
  const detected = await detect(clean);
  if(detected?.reliable) return {lang: baseLang(detected.lang), sure: true};
  // 太短，识别不准：看这个人平时说什么；再看有没有英语不用的字母（é、ñ、ạ…）
  if(habit && !NON_LATIN_HABITS.has(habit)) return {lang: habit, sure: false};
  if(/[\u00c0-\u024f\u1e00-\u1eff]/.test(clean)) {
    const lang = detected ? baseLang(detected.lang) : FOREIGN;
    return {lang: lang === 'en' ? FOREIGN : lang, sure: false};
  }
  // 剩下的多半是英语；不懂英语的人需要翻译它。只有一个词的（ok、lol）不用管
  return {lang: /\p{L}{2}\P{L}+\p{L}{2}/u.test(clean) ? 'en' : 'und', sure: false};
}

/** 看不出语言的（「ok」「lol」这样的短词）不翻译。 */
export function needsTranslation(lang: string | null, readLangs: readonly string[], target: string): boolean {
  if(!lang || lang === 'und') return false;
  if(lang === baseLang(target)) return false;
  return !readLangs.some((l) => baseLang(l) === lang);
}

interface ReplySample {
  msg: {out: boolean, busy: boolean, text: string};
  lang: string | null | undefined;
  sure: boolean;
}

/** 从最近收到的原文判断回复语言。不拿自己写的消息或屏幕上的译文当样本。 */
export function replyLanguage(messages: readonly ReplySample[], reading: string): string {
  const reader = baseLang(reading);
  let weak: string | undefined;
  for(let i = messages.length - 1; i >= 0; i--) {
    const {msg, lang, sure} = messages[i]!;
    if(msg.out || msg.busy || !lang || lang === 'und' || lang === FOREIGN || baseLang(lang) === reader) continue;
    const code = lang === 'zh' ? 'zh-Hans' : lang;
    // 「OK thanks」这类短句不应让一直说韩语的人突然变成说英语。
    if(sure || count(stripNonLanguage(msg.text), /\p{L}/gu) >= 10) return code;
    weak ??= code;
  }
  return weak ?? (reader === 'en' ? 'zh-Hans' : 'en');
}
