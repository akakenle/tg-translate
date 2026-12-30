import {describe, expect, it} from 'vitest';
import {baseLang, guessLang, needsTranslation, replyLanguage, resolveLang, stripNonLanguage, type Detector} from '../src/shared/languages';

const never: Detector = async() => {
  throw new Error('不该用到浏览器的语言识别');
};
const detect = (lang: string, reliable: boolean): Detector => async() => ({lang, reliable});

const MAIL = 'Dear Mr. Tanaka, thank you for your inquiry regarding the updated price list. Unfortunately we are unable to keep the previous unit price because the cost of raw materials has increased significantly since last quarter. Please let us know if this works for you.';

describe('只看文字', () => {
  it.each([
    ['안녕하세요', 'ko'],
    ['ㅋㅋㅋㅋ', 'ko'],
    ['ㅇㅋ 내일 봐', 'ko'],
    ['내일 meeting 3시에 zoom으로 하죠', 'ko'],
    ['네 PDF 파일 보내드릴게요 https://example.com/a/b/c', 'ko'],
    ['こんにちは', 'ja'],
    ['了解です！', 'ja'],
    ['OKです', 'ja'],
    ['明日の会議は3時からです', 'ja'],
    ['メッセージ', 'ja'],
    ['你好，明天几点开会？', 'zh'],
    ['我们周五见', 'zh'],
    ['Привет, как дела?', 'ru'],
    ['สวัสดีครับ', 'th'],
    ['مرحبا كيف حالك', 'ar'],
    ['नमस्ते', 'hi'],
    ['好的(๑•̀ㅂ•́)و✧ 明天见', 'zh'],
    ['他说周末要去홍대逛街', 'zh'],
    ['「안녕하세요」是什么意思', 'ko'],
    ['了解ですㅋㅋ', 'ja'],
    ['@taroさんありがとうございます！', 'ja'],
    ['@minsu_kim님 감사합니다', 'ko'],
    [`この件どう思いますか？\n\n${MAIL}`, 'ja'],
    [`${MAIL}\n\nこれで返信していいですか？`, 'ja']
  ])('%s → %s', (text, lang) => expect(guessLang(text)).toEqual({lang, sure: true}));

  it.each(['12:30', '👍👍', 'https://example.com/안녕', '@user_name', '…', '+82 10-1234-5678', '/start'])('没有可翻译的文字：%s', (text) => {
    expect(guessLang(text)).toEqual({lang: null, sure: true});
  });

  // 体、写、没、点、会这些字，中日文都用
  it.each(['大丈夫', '了解', '問題無', '体調不良', '写真', '下午六点', '今天很忙', '時間到了', '會議中', '温泉'])('全是汉字，拿不准，先按中文：%s', (text) => {
    expect(guessLang(text)).toEqual({lang: 'zh', sure: false});
  });
  it.each(['没问题', '谢谢', '明天见', '我马上到'])('有简体独有的字，肯定是中文：%s', (text) => expect(guessLang(text)).toEqual({lang: 'zh', sure: true}));
  // 会議、残業：一个字像简体，一个字像繁体，中文不会这样混着写
  it.each(['変更済', '気分最高', '駅前集合', '時々', '会議中', '残業'])('有日本独有的字形或写法，算日语，但仍不确定：%s', (text) => {
    expect(guessLang(text)).toEqual({lang: 'ja', sure: false});
  });
  it('汉字后面的 ㅋㅋ 不算韩语', () => expect(guessLang('笑死我了ㅋㅋㅋㅋ')).toEqual({lang: 'zh', sure: false}));
  it('中文里夹一个「の」不算日语', () => expect(guessLang('我买了优の良品').lang).toBe('zh'));
  it.each([
    ['李华さん、本日出荷完了です', 'ja'], ['顺丰速运の追跡番号お願いします', 'ja'], ['我买了ポケモン卡，明天给你看', 'ja'], ['上海贸易公司 입금 확인', 'ko']
  ])('简体字占多数、又有日语或韩语：可能是写了中国的人名，也可能是中文里夹了几个词，拿不准：%s', (text, lang) => {
    expect(guessLang(text)).toEqual({lang, sure: false});
  });
  it.each(['张さん、おはようございます', '「谢谢」ってどういう意味？'])('假名占多数，写了中国的人名也肯定是日语：%s', (text) => expect(guessLang(text)).toEqual({lang: 'ja', sure: true}));
  it('一大段英文里只夹了个片假名的词，不算日语', () => {
    expect(guessLang(`The ポケモン cards arrived. ${MAIL}`)).toEqual({lang: 'und', sure: false});
  });
  it('拉丁字母拿不准', () => expect(guessLang('see you tomorrow')).toEqual({lang: 'und', sure: false}));
});

describe('结合说话人', () => {
  it('平时说日语的人发「大丈夫」是日语', async() => expect((await resolveLang('大丈夫', 'ja', never)).lang).toBe('ja'));
  it('平时说中文的人发「了解」是中文', async() => expect((await resolveLang('了解', 'zh', never)).lang).toBe('zh'));
  it('不知道平时说什么：全汉字按中文', async() => expect((await resolveLang('大丈夫', null, never)).lang).toBe('zh'));
  it.each([
    ['陈さん、契約書確認済です', 'ja', 'ja'], ['陈さん、契約書確認済です', null, 'ja'], ['我买了ポケモン卡，明天给你看', 'zh', 'zh'],
    ['上海贸易公司 입금 확인', 'ko', 'ko'], ['上海贸易公司 입금 확인', null, 'ko'], ['「안녕」这个词怎么用比较自然', 'zh', 'zh']
  ])('中文和日语、韩语写在一起（%s），平时说 %s → %s', async(text, habit, lang) => expect((await resolveLang(text, habit, never)).lang).toBe(lang));
  it('平时说中文的人发一句夹着韩语的英语：不当成中文', async() => {
    expect((await resolveLang('BTS 정국 is my favourite singer of all time', 'zh', detect('en', true))).lang).not.toBe('zh');
  });
  it('平时说韩语的人发 ok：不当成韩语', async() => expect((await resolveLang('ok', 'ko', detect('en', false))).lang).toBe('und'));
  it('平时说韩语的人发一句英语', async() => {
    expect(await resolveLang('Sounds good, see you at the office tomorrow morning', 'ko', detect('en', true))).toEqual({lang: 'en', sure: true});
  });
  it('短的英语句子浏览器拿不准，也要认得是英语：有人看不懂英语', async() => {
    const {lang} = await resolveLang('Can we meet at 3pm tomorrow?', 'ko', detect('en', false));
    expect(lang).toBe('en');
    expect(needsTranslation(lang, ['zh'], 'zh-Hans')).toBe(true);
    expect(needsTranslation(lang, ['zh', 'en'], 'zh-Hans')).toBe(false);
  });
  it('短句识别不准：按这个人平时的语言', async() => expect((await resolveLang('hola', 'es', detect('it', false))).lang).toBe('es'));
  it('有英语不用的字母', async() => expect((await resolveLang('đi không', null, detect('en', false))).lang).toBe('xx'));
});

describe('要不要翻译', () => {
  const read = ['zh', 'en'];
  it.each([
    ['ko', 'en', true], ['ja', 'en', true], ['xx', 'en', true],
    ['en', 'zh-Hans', false], ['zh', 'en', false], ['und', 'en', false], [null, 'en', false],
    ['ko', 'ko', false], ['ja', '粤语口语', true]
  ])('%s → 目标 %s：%s', (lang, target, expected) => expect(needsTranslation(lang, read, target)).toBe(expected));
  it('简体、繁体都是中文', () => expect(needsTranslation('zh', ['en'], 'zh-Hant')).toBe(false));
  it('自定义说法不拆', () => expect(baseLang('粤语-口语')).toBe('粤语-口语'));
});

it('去掉链接、用户名、标签后剩下的才是语言', () => {
  expect(stripNonLanguage('봐요 https://t.me/x @someone #태그 a@b.co example.com/path').trim()).toBe('봐요');
  expect(stripNonLanguage('메일은 hong.gildong+work@mail.example.co.kr 로 주세요').replace(/\s+/g, ' ')).toBe('메일은 로 주세요');
});

it.each([
  ['1-', '1-'], ['a.', 'a.'], ['a@', 'a@'], ['a-.', 'a-.'], ['가 ', '가 '], ['@a', '@a'], ['aa1', 'aa1']
])('特制的长串（%s…）也不能让页面卡住', (_, unit) => {
  const text = unit.repeat(Math.ceil(32_768 / unit.length)), started = performance.now();
  guessLang(text);
  expect(performance.now() - started).toBeLessThan(500);
});

describe('自动选择回复语言', () => {
  const line = (lang: string | null, text: string, sure = true, out = false, busy = false) => ({
    lang, sure, msg: {text, out, busy}
  });
  const korean = line('ko', '네, 알겠습니다');
  const english = line('en', 'Will u try to turn off content filer or will u directly use it ?', false);
  it('英语原文翻成中文时，自己用什么语言都不影响回复语言', () => {
    expect(replyLanguage([korean, english, line('zh', '我明天再试一次', true, true)], 'zh-Hans')).toBe('en');
  });
  it('忽略链接、表情、未定语言和正在编辑的消息', () => {
    expect(replyLanguage([korean, line(null, '🙂'), line(null, 'https://example.com'), line('und', 'OK'),
      line('xx', 'é'), line('ja', 'お世話になっております', true, false, true)], 'zh-Hant')).toBe('ko');
  });
  it('按对方最近的原文切换，借用的短句不改变语种', () => {
    expect(replyLanguage([korean, line('ja', '来週はどうですか？'), line('en', 'OK thanks', false)], 'zh-Hans')).toBe('ja');
  });
  it('没有其他线索时可以用较短的消息判断', () => {
    expect(replyLanguage([line('en', 'Hi there', false)], 'zh-Hans')).toBe('en');
  });
  it('收件译成英语，对方说中文，回复用中文', () => {
    expect(replyLanguage([line('zh', '你现在方便吗？')], 'en')).toBe('zh-Hans');
  });
  it('没有对方消息时使用备用语言', () => {
    expect(replyLanguage([], 'zh-Hans')).toBe('en');
    expect(replyLanguage([line('ja', 'わかりました', true, true)], 'en')).toBe('zh-Hans');
  });
});
