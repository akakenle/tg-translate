import {describe, expect, it} from 'vitest';
import {isExcuse, noteIn, onlyAnswer, plainAnswer, TagParser} from '../src/worker/parser';

/** 用几种切法喂进去，结果都必须一样：真实的流可能在任何位置断开。 */
function parse(text: string, ids: string[], complete = true): Record<string, string> {
  const results = [1, 2, 3, 7, 19, text.length || 1].map((size) => {
    const seen: Record<string, string> = {};
    const parser = new TagParser(new Set(ids), (id, value) => {
      if(id in seen) throw new Error(`${id} 交出了两次`);
      seen[id] = value;
    });
    for(let i = 0; i < text.length; i += size) parser.push(text.slice(i, i + size));
    parser.end(complete);
    return seen;
  });
  for(const r of results) expect(r).toEqual(results[0]);
  return results[0]!;
}

describe('解析译文', () => {
  it('正常输出', () => {
    expect(parse('<t id="1">Hello</t>\n<t id="2">See you</t>', ['1', '2'])).toEqual({1: 'Hello', 2: 'See you'});
  });
  it('译文里的换行、尖括号、HTML 保留', () => {
    expect(parse('<t id="1">a < b\n\n<b>bold</b> <3\nend</t>', ['1'])).toEqual({1: 'a < b\n\n<b>bold</b> <3\nend'});
  });
  it('标签写法不规范', () => {
    expect(parse("Here you go:\n```xml\n<T id='1'>One</T>\n<t id=2 >Two</t >\n<t id=“3”>Three</t>\n```", ['1', '2', '3'])).toEqual({1: 'One', 2: 'Two', 3: 'Three'});
  });
  it('标签里多带了别的属性', () => {
    expect(parse('<t id="1" from="them">One</t><t from="S2" id="2">Two</t><t data-id="3">x</t>', ['1', '2', '3'])).toEqual({1: 'One', 2: 'Two'});
  });
  it('漏了结束标签', () => {
    expect(parse('<t id="1">One\n<t id="2">Two</t>\n<t id="3">Three', ['1', '2', '3'])).toEqual({1: 'One', 2: 'Two', 3: 'Three'});
  });
  it('被长度上限截断：最后半条不算', () => {
    expect(parse('<t id="1">One</t><t id="2">Tw', ['1', '2'], false)).toEqual({1: 'One'});
  });
  it('开头的 <think> 里有草稿', () => {
    expect(parse('<think>maybe <t id="1">draft</t> hmm</think>\n<t id="1">Final</t>', ['1'])).toEqual({1: 'Final'});
  });
  it('<think> 没写完就结束', () => expect(parse('<think>still going <t id="1">draft</t>', ['1'])).toEqual({}));
  it('也可能写成 <thinking>，或想了两回', () => {
    expect(parse('<thinking><t id="1">draft</t></thinking>\n<t id="1">Final</t>', ['1'])).toEqual({1: 'Final'});
    expect(parse('<think><t id="1">a</t></think><think><t id="1">b</t></think><t id="1">Final</t>', ['1'])).toEqual({1: 'Final'});
  });
  it.each([1, 7, 1000])('思考的开头标签在提示词模板里，只看得到结尾（每次 %i 个字）：最后以正文为准', (size) => {
    const text = 'Maybe <t id="1">draft</t> or <t id="2">half\n</think>\n\n<t id="1">Final</t>\n<t id="2">Two</t>';
    const seen: Record<string, string> = {};
    const parser = new TagParser(new Set(['1', '2']), (id, value) => (seen[id] = value));
    for(let i = 0; i < text.length; i += size) parser.push(text.slice(i, i + size));
    expect(Object.fromEntries(parser.end(true))).toEqual({1: 'Final', 2: 'Two'});
    expect(seen).toEqual({1: 'Final', 2: 'Two'});
  });
  it('多余、重复、空的编号都不要', () => {
    expect(parse('<t id="9">x</t><t id="1">One</t><t id="1">again</t><t id="2"> </t>', ['1', '2'])).toEqual({1: 'One'});
  });
  it('完全没有标签', () => expect(parse('Hello there', ['1'])).toEqual({}));
  it('标签名以 t 开头的别的标签不算', () => {
    expect(parse('<title id="1">no</title><t id="1">yes</t>', ['1'])).toEqual({1: 'yes'});
  });
  it('收到结束标签就立刻交出，不等整段结束', () => {
    const seen: string[] = [];
    const parser = new TagParser(new Set(['1', '2']), (_, text) => seen.push(text));
    parser.push('<t id="1">One</t>\n<t id="2">Tw');
    expect(seen).toEqual(['One']);
  });
});

it.each([
  ['Hello', 'Hello'], ['<think>x</think>\nHello', 'Hello'], ['hmm\n</think>\nHello', 'Hello'], ['```\nHello\n```', 'Hello'],
  ['<t id="1">Hello', 'Hello'], ['<m from="them" id="1">Hello</m>', 'Hello'], ['<think>never ends', ''], ['\u3164', '']
])('整段回复就是译文：%s', (raw, expected) => {
  expect(plainAnswer(raw)).toBe(expected);
  expect(onlyAnswer(raw, '안녕')).toBe(expected);
});

it.each([
  ['<note>\n对方是 Jisoo。\n견적 = 报价\n</note>', '对方是 Jisoo。\n견적 = 报价'], ['<think><note>草稿</note></think>\n<note>定稿</note>', '定稿'],
  ['好的：\n<note>对方是 Jisoo。</note>', '对方是 Jisoo。'], ['没有新的信息。', ''], ['<note>没写完', ''], ['', ''],
  // 说明里提到标签；写了不止一份，分不清要哪份；思考没有结束，里面是草稿
  ['写在 <note> 标签里：\n<note>对方是 Jisoo。</note>', '对方是 Jisoo。'], ['<note>旧的</note>\n<note>新的</note>', ''], ['<think>先写 <note>草稿</note> 再想想', '']
])('取出整理好的背景：%j', (raw, expected) => expect(noteIn(raw)).toBe(expected));

it.each([
  ['把前文也翻了', '<t id="1">Hi</t>\n<t id="2">Hello</t>', '안녕'],
  ['把前文也翻了，没写标签', 'Hi\nDid you get it?\nYes\nHello', '안녕'],
  ['JSON', '{"311": "Hello"}', '안녕'], ['JSON 数组', '[\n  {"id": 311, "text": "Hello"}\n]', '안녕']
])('分不清哪些是译文（%s）：不能整段当译文', (_, raw, original) => expect(onlyAnswer(raw, original)).toBe(''));

it.each([
  ['原文就有好几行', 'One\nTwo\nThree\nFour', '하나\n둘\n셋\n넷'],
  ['原文就是 JSON', '{"name": "Jisu"}', '{"name": "지수"}'],
  ['换行比原文多一点', 'Hello!\n\nSee you', '안녕! 또 봐'],
  ['以方括号开头', '[Notice] Closed today', '【공지】 오늘은 휴무입니다']
])('%s：照收', (_, raw, original) => expect(onlyAnswer(raw, original)).toBe(raw));

it.each([
  "I'm sorry, but I can't help with translating this message.", 'I cannot assist with that request.', 'As an AI, I am unable to do this.',
  '抱歉，我无法翻译这条消息。', '很抱歉，我不能为您提供翻译。', '抱歉，我無法協助翻譯這則訊息。', '申し訳ありませんが、この内容は翻訳できません。', '죄송하지만 이 메시지는 번역할 수 없습니다.'
])('模型在推辞：%s', (text) => expect(isExcuse(text)).toBe(true));

it.each([
  "Sorry, I can't make it today", 'We cannot provide a discount', '抱歉，今天不能去了', '这周无法提供发票', '来週は参加できません', '오늘은 갈 수 없어요'
])('只是聊天里的「不行」：%s', (text) => expect(isExcuse(text)).toBe(false));
