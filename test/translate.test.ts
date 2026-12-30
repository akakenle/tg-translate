import type {ServerResponse} from 'node:http';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {DEFAULT_SETTINGS, newConnection} from '../src/shared/settings';
import type {ChatPrefs, Connection, TranslateJob} from '../src/shared/types';
import {hashText} from '../src/worker/cache';
import {forgetQuirks} from '../src/worker/client';
import {Gate, summarize, translate} from '../src/worker/translate';
import {installChrome} from './helpers/chrome';
import {json, reply, sse, startServer, type MockServer, type Seen} from './helpers/mock-server';
import {skipWaits} from './helpers/waits';

let server: MockServer;
let conn: Connection;

beforeEach(async() => {
  installChrome();
  skipWaits();
  server = await startServer();
  conn = newConnection({baseUrl: server.url, apiKey: 'sk-test', model: 'm'});
  await forgetQuirks(conn);
});
afterEach(() => {
  vi.restoreAllMocks();
  return server.close();
});

const job = (...texts: string[]): TranslateJob => ({
  jobId: 'j', chatId: 'c', kind: 'private', target: 'en',
  lines: [{who: 'me', text: 'context'}, ...texts.map((text, i) => ({who: 'them', text, key: `k${i + 1}`}))]
});

async function run(j: TranslateJob, limit = 3, prefs: ChatPrefs = {}) {
  const stream: string[] = [];
  const result = await translate(j, {
    settings: DEFAULT_SETTINGS, prefs, conn, gate: new Gate(limit), onItem: (key, text) => stream.push(`${key}=${text}`)
  });
  return {...result, stream};
}

/** 从请求里取出要翻译的消息：[编号, 原文]。 */
const asked = ({body}: Seen): [string, string][] =>
  [...String(body.messages[0].content).matchAll(/<m from="\w+" id="(\d+)">([\s\S]*?)<\/m>/g)].map((m) => [m[1]!, m[2]!]);
const contentOf = (seen: Seen) => String(seen.body.messages[0].content);
const answer = (seen: Seen) => asked(seen).map(([id, text]) => `<t id="${id}">[${text}]</t>`).join('\n');
/** 第 n 条（从 0 数）的编号。 */
const idOf = (seen: Seen, n: number): string => asked(seen)[n]![0];
/** 第一条译完，第二条只有半句。 */
const half = (seen: Seen): string => `<t id="${idOf(seen, 0)}">A</t><t id="${idOf(seen, 1)}">half`;

describe('翻译一批消息', () => {
  it('逐条交回，结果齐全', async() => {
    server.handler = (seen, res) => sse(res, reply(answer(seen)));
    const {items, failed, stream} = await run(job('가', '나', '다'));
    expect(items).toEqual({k1: '[가]', k2: '[나]', k3: '[다]'});
    expect(failed).toEqual({});
    expect(stream).toEqual(['k1=[가]', 'k2=[나]', 'k3=[다]']);
    expect(server.seen).toHaveLength(1);
  });

  it('特别长的消息：整条发出去，给译文留的长度也更多', async() => {
    server.handler = (seen, res) => sse(res, reply(answer(seen), {pieces: 5000}));
    const long = '아주 긴 공지입니다. '.repeat(700).trim();
    const {items} = await run(job(long));
    expect(items.k1).toBe(`[${long}]`);
    expect(server.seen[0]!.body.max_tokens).toBe(long.length * 2);
    await run(job('짧은 메시지'));
    expect(server.seen[1]!.body.max_tokens).toBe(8192);
  });

  it('漏了一条：只补翻那条，其余当上下文', async() => {
    server.handler = (seen, res, i) => sse(res, reply(i === 0 ? `<t id="${idOf(seen, 0)}">A</t>\n<t id="${idOf(seen, 2)}">C</t>` : answer(seen)));
    const {items} = await run(job('가', '나', '다'));
    expect(items).toEqual({k1: 'A', k2: '[나]', k3: 'C'});
    expect(asked(server.seen[1]!).map(([, text]) => text)).toEqual(['나']);
    expect(server.seen[1]!.body.messages[0].content).toContain('<m from="them">가</m>');
  });

  it('用看不见的字符敷衍：当作漏了，补翻', async() => {
    server.handler = (seen, res, i) => sse(res, reply(i === 0 ? answer(seen).replace('[나]', '\u3164') : answer(seen)));
    expect((await run(job('가', '나'))).items).toEqual({k1: '[가]', k2: '[나]'});
    expect(server.seen).toHaveLength(2);
  });

  it('只有一条、没写标签：整段当译文', async() => {
    server.handler = (_, res) => sse(res, reply('Hello!'));
    expect((await run(job('안녕'))).items).toEqual({k1: 'Hello!'});
  });

  it('平时都写标签，偏偏这条没写：多半是推辞或解释，再问一次，不行就说明', async() => {
    server.handler = (seen, res) => sse(res, reply(answer(seen)));
    await run(job('가'));
    server.seen.length = 0;
    server.handler = (_, res) => sse(res, reply('Let us talk about something else.'));
    const {items, failed} = await run(job('안녕'));
    expect(items).toEqual({});
    expect(failed.k1).toMatchObject({kind: 'bad_output', detail: '模型的回答：Let us talk about something else.'});
    expect(server.seen).toHaveLength(2);
  });

  it('平时都写标签，偏偏这条在推辞：说是拒绝，不说格式不对', async() => {
    server.handler = (seen, res) => sse(res, reply(answer(seen)));
    await run(job('가'));
    server.handler = (_, res) => sse(res, reply("I'm sorry, but I can't help with translating this message."));
    expect((await run(job('안녕'))).failed.k1).toMatchObject({kind: 'refusal'});
  });

  it('把原文照抄回来：单独再问一次；还是照抄就说明，不当成译文', async() => {
    const echo = (seen: Seen, skip = '') => asked(seen).map(([id, text]) => `<t id="${id}">${text === skip ? `[${text}]` : text}</t>`).join('');
    server.handler = (seen, res, i) => sse(res, reply(i ? answer(seen) : echo(seen, '안녕하세요')));
    expect((await run(job('안녕하세요', '감사합니다'))).items).toEqual({k1: '[안녕하세요]', k2: '[감사합니다]'});
    expect(server.seen.map((seen) => asked(seen).length)).toEqual([2, 1]);

    server.handler = (seen, res) => sse(res, reply(echo(seen)));
    const {items, failed} = await run(job('ありがとう', 'OK', '👍'));
    // 本来就不用翻的，照抄没有问题
    expect(items).toEqual({k2: 'OK', k3: '👍'});
    expect(failed.k1).toEqual({kind: 'bad_output', message: '模型把原文照抄了一遍，没有翻译'});
    // 目标是自己写的说法：本来就可能一样
    expect((await run({...job('ありがとう'), target: 'やさしい日本語'})).items).toEqual({k1: 'ありがとう'});
  });

  it.each([
    ['en', 'What does 눈치 mean?', true], ['en', 'Put 서울시 강남구 테헤란로 123 into the map app', true], ['en', 'Is it こんにちは or こんばんは?', true],
    ['zh-Hans', '地址：서울시 강남구 테헤란로 123，你打车过去', true], ['zh-Hans', '「안녕하세요」是什么意思', true],
    ['en', '내일 meeting 3시에 zoom으로 하죠', false], ['en', 'OK 감사합니다', false], ['zh-Hans', '明日の会議は3時に変更になりました', false], ['zh-Hans', '上海贸易公司 입금 확인했습니다 내일 봬요', false],
    // 夹着好几个英文、中文名字，仍然是没翻
    ['en', 'Google Meet のリンク送ります', false], ['en', 'Netflix の Squid Game 見た？', false], ['en', 'Visual Studio Code 설치했어?', false], ['en', 'Thank you so much 감사합니다', false], ['zh-Hans', '小红书 봤어?', false],
    // 只有一个字的回答，和颜文字
    ['en', '네', false], ['zh-Hans', '왜?', false], ['en', '行く？', false], ['en', 'ヽ(・∀・)ノ', true], ['en', '優の良品', true]
  ])('目标 %s，照抄「%s」：是引用了几个词才算对（%s）', async(target, text, fine) => {
    server.handler = (seen, res) => sse(res, reply(asked(seen).map(([id, t]) => `<t id="${id}">${t}</t>`).join('')));
    const {items, failed} = await run({...job(text), target});
    expect({items, failed: failed.k1?.message}).toEqual(fine ? {items: {k1: text}, failed: undefined} : {items: {}, failed: '模型把原文照抄了一遍，没有翻译'});
    expect(server.seen).toHaveLength(fine ? 1 : 2);
  });

  it('把整段对话都翻了、又没写标签：不能整段贴上去，去掉前文再问一次', async() => {
    server.handler = (seen, res) => sse(res, reply([...contentOf(seen).matchAll(/<m [^>]*>([\s\S]*?)<\/m>/g)].map((m) => `[${m[1]}]`).join('\n')));
    const chat = job('가', '나');
    chat.lines.unshift({who: 'them', text: 'a'}, {who: 'me', text: 'b'}, {who: 'them', text: 'c'});
    const {items, failed} = await run(chat);
    expect(items).toEqual({k1: '[가]', k2: '[나]'});
    expect(failed).toEqual({});
    expect(server.seen).toHaveLength(3);
    expect(contentOf(server.seen[1]!)).not.toContain('context');
  });

  it('思考的开头没有标签：草稿先交出去了，也会换成最后的译文', async() => {
    server.handler = (seen, res) => sse(res, reply(`Maybe <t id="${idOf(seen, 0)}">draft</t>?\n</think>\n\n${answer(seen)}`));
    const {items, stream} = await run(job('가', '나'));
    expect(items).toEqual({k1: '[가]', k2: '[나]'});
    expect(stream).toEqual(['k1=draft', 'k1=[가]', 'k2=[나]']);
    expect(server.seen).toHaveLength(1);
  });

  it('模型说「不能翻译」：算拒绝，不当成译文', async() => {
    server.handler = (_, res) => sse(res, reply("I'm sorry, but I can't help with translating this message."));
    const {items, failed} = await run(job('안녕'));
    expect(items).toEqual({});
    expect(failed.k1!.kind).toBe('refusal');
  });

  const refusals: [string, (res: ServerResponse) => void][] = [
    ['模型拒绝', (res) => sse(res, reply('', {stop: 'refusal'}))],
    ['服务商的内容审核不放行', (res) => json(res, 400, {error: {code: '1301', message: '系统检测到输入或生成内容可能包含不安全或敏感内容'}})]
  ];

  it.each(refusals)('%s整批：拆开逐条试，只有那一条失败', async(_, refuse) => {
    server.handler = (seen, res) => contentOf(seen).includes('나') ? refuse(res) : sse(res, reply(answer(seen)));
    const {items, failed} = await run(job('가', '나', '다'));
    expect(items).toEqual({k1: '[가]', k3: '[다]'});
    expect(failed.k2!.kind).toBe('refusal');
    expect(server.seen).toHaveLength(4);
  });

  it.each(refusals)('%s是因为前文或背景：不带它们再试一次', async(_, refuse) => {
    server.handler = (seen, res) => /context|背景/.test(contentOf(seen)) ? refuse(res) : sse(res, reply(answer(seen)));
    const {items, failed} = await run(job('가'), 3, {notes: '背景'});
    expect(items).toEqual({k1: '[가]'});
    expect(failed).toEqual({});
    expect(server.seen).toHaveLength(2);
  });

  it('没说完就断开、最后一条是半句：不能当成译文', async() => {
    server.handler = (seen, res, i) => sse(res, i ? reply(answer(seen)) : reply(half(seen)).slice(0, -3));
    expect((await run(job('가', '나'))).items).toEqual({k1: 'A', k2: '[나]'});
  });

  it('被长度上限截断：已完成的留下，剩下的加大上限重试', async() => {
    server.handler = (seen, res, i) => sse(res, i === 0 ? reply(half(seen), {stop: 'max_tokens'}) : reply(answer(seen)));
    const {items} = await run(job('가', '나'));
    expect(items).toEqual({k1: 'A', k2: '[나]'});
    expect(server.seen[1]!.body.max_tokens).toBe(16384);
  });

  it('一直不按格式：补试一次后报错，不会无限重试', async() => {
    server.handler = (_, res) => sse(res, reply('Sure! Here are the translations.'));
    const {failed} = await run(job('가', '나'));
    // 拆成单条后没有标签，整段就当成译文，所以这里不会失败；空回复才算失败
    expect(failed).toEqual({});
    server.handler = (_, res) => sse(res, reply(''));
    server.seen.length = 0;
    const second = await run(job('가', '나'));
    expect(Object.values(second.failed).map((e) => e.detail)).toEqual(['模型什么都没有回答', '模型什么都没有回答']);
    expect(server.seen).toHaveLength(3);
  });

  it.each([
    ['只顾着思考，到了长度上限', reply('', {thinking: 'hmm', stop: 'max_tokens'}), '没说完就停了'], ['答成了 JSON', reply('{"311": "Hello"}'), '模型的回答：{"311": "Hello"}']
  ])('没有得到译文（%s）：说明是怎么回事', async(_, events, detail) => {
    server.handler = (_s, res) => sse(res, events);
    expect((await run(job('가'))).failed.k1).toMatchObject({kind: 'bad_output', detail: expect.stringContaining(detail)});
  });

  it('说到一半断线：已收到的不丢，剩下的再试一次', async() => {
    server.handler = (seen, res, i) => {
      if(i > 0) return sse(res, reply(answer(seen)));
      sse(res, reply(half(seen), {pieces: 100}).slice(0, 3), {end: false});
      setTimeout(() => res.destroy(), 20);
    };
    expect((await run(job('가', '나'))).items).toEqual({k1: 'A', k2: '[나]'});
  });

  it('流到一半报错再重来：第一次的半句不会混进第二次的结果', async() => {
    server.handler = (seen, res, i) => sse(res, i ? reply(answer(seen)) :
      [...reply(half(seen)).slice(0, -3), {type: 'error', error: {type: 'invalid_request_error', message: 'x'}}]);
    expect((await run(job('가', '나'))).items).toEqual({k1: 'A', k2: '[나]'});
  });

  it('每次都断在同一处：报错，不把半句当成译文，也不算设置有错', async() => {
    server.handler = (seen, res) => {
      const [first, second] = asked(seen).map(([id]) => id);
      const text = second ? `<t id="${first}">A</t><t id="${second}">half` : `<t id="${first}">half`;
      sse(res, [...reply(text).slice(0, -3), {type: 'error', error: {type: 'invalid_request_error', message: 'x'}}]);
    };
    const {items, failed} = await run(job('가', '나'));
    expect(items).toEqual({k1: 'A'});
    expect(failed.k2!.kind).toBe('server');
    expect(server.seen).toHaveLength(2);
  });

  it('key 不对：整批标为失败，不逐条重试', async() => {
    server.handler = (_, res) => json(res, 401, {error: {message: 'bad key'}});
    const {items, failed} = await run(job('가', '나'));
    expect(items).toEqual({});
    expect(Object.values(failed).map((e) => e.kind)).toEqual(['auth', 'auth']);
    expect(server.seen).toHaveLength(2);
  });
});

it('同时进行的请求不超过上限，也不会卡住', async() => {
  const gate = new Gate(2);
  let now = 0, most = 0;
  await Promise.all(Array.from({length: 9}, (_, i) => gate.run(async() => {
    most = Math.max(most, ++now);
    await new Promise((r) => setTimeout(r, i % 3));
    now--;
    if(i === 4) throw new Error('x');
  }).catch(() => {})));
  expect(most).toBe(2);
  expect(now).toBe(0);
});

describe('整理背景', () => {
  const lines = [{who: 'them', text: '네'}];
  it('返回新的背景', async() => {
    server.handler = (_, res) => sse(res, reply('<note>对方是韩国供应商。</note>'));
    expect(await summarize(conn, new Gate(1), '', lines, 'private')).toBe('对方是韩国供应商。');
  });
  it.each([
    ['没有变化', '<note>旧的</note>'],
    ['没写标签的推辞', '你好，这个问题我暂时无法回答，让我们换个话题再聊聊吧。'],
    ['没写标签的说明', '没有新的信息需要更新。'],
    ['写在标签里的推辞', '<note>抱歉，我无法协助处理这段内容。</note>'],
    ['把「还没有」抄了回来', '<note>（还没有）</note>'],
    ['空的', '<note> </note>'],
    ...['没有新的信息需要更新。', '（无新信息）', '暂无', '无', '没什么变化', '背景无需更新', '保持不变', '还没有任何背景信息', 'No changes.'].map((t) => [`标签里只写了「${t}」`, `<note>${t}</note>`])
  ])('%s：不改原来的', async(_, says) => {
    server.handler = (_s, res) => sse(res, reply(says));
    expect(await summarize(conn, new Gate(1), '旧的', lines, 'private')).toBeNull();
  });
  it('忽然只剩一句话：多半是在说「没有变化」，不能拿它换掉原来的', async() => {
    const old = '对方是韩国供应商金智秀，说话客气，回复很快。最近在谈样品和交期，单价不含税。\n견적 = 报价\n납기 = 交期\n샘플 = 样品';
    server.handler = (_, res) => sse(res, reply('<note>没有新的信息需要更新。</note>'));
    expect(await summarize(conn, new Gate(1), old, lines, 'private')).toBeNull();
    server.handler = (_, res) => sse(res, reply(`<note>${old}\n입금 = 付款</note>`));
    expect(await summarize(conn, new Gate(1), old, lines, 'private')).toBe(`${old}\n입금 = 付款`);
  });
  it.each(['无需敬语，关系很熟', '不用敬语', '还没有见过面，刚认识', '没有称呼，直接叫名字'])('很短、但说了有用的：照样采用（%s）', async(says) => {
    server.handler = (_, res) => sse(res, reply(`<note>${says}</note>`));
    expect(await summarize(conn, new Gate(1), '旧的', lines, 'private')).toBe(says);
  });
  it('话题换了，过时的词都删掉了：短了一大截也采用', async() => {
    const old = `对方是首尔一家化妆品公司的采购金智秀，长期客户，说话客气。\n${Array.from({length: 15}, (_, i) => `제품${i} = 产品 ${i}`).join('\n')}`;
    const now = '对方是首尔一家化妆品公司的采购金智秀，长期客户，关系已经比较熟。最近在聊周末去北汉山爬山。\n북한산 = 北汉山';
    expect(now.length).toBeLessThan(old.length / 3);
    server.handler = (_, res) => sse(res, reply(`<note>${now}</note>`));
    expect(await summarize(conn, new Gate(1), old, lines, 'private')).toBe(now);
  });
  it('没说完就停了：不改原来的', async() => {
    server.handler = (_, res) => sse(res, reply('<note>半句</note>', {stop: 'max_tokens'}));
    expect(await summarize(conn, new Gate(1), '旧的', lines, 'private')).toBeNull();
  });
});

it('散列：文字不同结果就不同，且稳定', () => {
  const texts = ['', 'a', 'b', '안녕', '안녕 ', '你好', '你好!'];
  expect(new Set(texts.map(hashText)).size).toBe(texts.length);
  expect(hashText('안녕')).toBe(hashText('안녕'));
});
