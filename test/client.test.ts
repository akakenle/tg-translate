import type {ServerResponse} from 'node:http';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {newConnection} from '../src/shared/settings';
import type {Connection} from '../src/shared/types';
import {complete, forgetQuirks, listModels, readTokenLimit} from '../src/worker/client';
import {TranslateError} from '../src/worker/errors';
import {installChrome} from './helpers/chrome';
import {json, reply, sse, startServer, type MockServer, type StreamEvent} from './helpers/mock-server';
import {skipWaits} from './helpers/waits';

const KEY = 'sk-test-0123456789';
const REQUEST = {system: 'SYSTEM', user: 'USER', maxTokens: 8192};

let server: MockServer;
let conn: Connection;
let waits: number[];

beforeEach(async() => {
  installChrome();
  waits = skipWaits();
  server = await startServer();
  conn = newConnection({baseUrl: server.url, apiKey: KEY, model: 'my-model'});
  await forgetQuirks(conn);
});
afterEach(() => {
  vi.restoreAllMocks();
  return server.close();
});

const failure = async(work: Promise<unknown>): Promise<TranslateError> => {
  const err = await work.then(() => null, (e: unknown) => e);
  expect(err).toBeInstanceOf(TranslateError);
  return err as TranslateError;
};

describe('请求内容', () => {
  it('发到 /v1/messages，带模型名、system、key，默认尽量关掉思考', async() => {
    const pieces: string[] = [];
    const out = await complete(conn, REQUEST, {onText: (t) => pieces.push(t)});
    expect(out).toMatchObject({text: 'ok', cut: false, refused: false, inputTokens: 120, outputTokens: 34});
    expect(pieces.join('')).toBe('ok');
    const {path, headers, body} = server.seen[0]!;
    expect(path).toBe('/v1/messages');
    expect(headers.authorization).toBe(`Bearer ${KEY}`);
    expect(headers['x-api-key']).toBeUndefined();
    expect(headers['anthropic-version']).toBe('2023-06-01');
    expect(headers['anthropic-beta']).toBeUndefined();
    expect(body).toEqual({
      model: 'my-model', max_tokens: 8192, system: 'SYSTEM', stream: true,
      messages: [{role: 'user', content: 'USER'}],
      thinking: {type: 'disabled'}, output_config: {effort: 'low'}
    });
  });

  it('地址自带路径时接在后面', async() => {
    await complete({...conn, baseUrl: server.url + '/apps/anthropic'}, REQUEST);
    expect(server.seen[0]!.path).toBe('/apps/anthropic/v1/messages');
  });

  it('被截成一半的表情符号换成替代字符，免得接口拒绝整个请求', async() => {
    await complete(conn, {...REQUEST, user: '안녕\ud83d'});
    expect(server.seen[0]!.body.messages[0].content).toBe('안녕\ufffd');
  });

  it('思考设为默认时不发送思考字段', async() => {
    await complete({...conn, thinking: 'default'}, REQUEST);
    expect(server.seen[0]!.body).not.toHaveProperty('thinking');
    expect(server.seen[0]!.body).not.toHaveProperty('output_config');
  });

  it('附加请求体、请求头会合并进去，请求头写 null 表示去掉', async() => {
    await complete({...conn, extraBody: '{"top_k": 40, "thinking": {"type": "adaptive"}}', extraHeaders: '{"X-Title": "tg", "anthropic-version": null}'}, REQUEST);
    const {headers, body} = server.seen[0]!;
    expect(body.top_k).toBe(40);
    expect(body.thinking).toEqual({type: 'adaptive'});
    expect(headers['x-title']).toBe('tg');
    expect(headers['anthropic-version']).toBeUndefined();
  });
});

describe('key 的发送方式', () => {
  it('自动：Bearer 被拒后换 x-api-key，并记住', async() => {
    server.handler = ({headers}, res) => headers['x-api-key'] === KEY ? sse(res, reply('ok')) : json(res, 401, {error: {message: 'no key'}});
    await complete(conn, REQUEST);
    expect(server.seen).toHaveLength(2);
    expect(server.seen[1]!.headers.authorization).toBeUndefined();
    await complete(conn, REQUEST);
    expect(server.seen).toHaveLength(3);
    expect(server.seen[2]!.headers['x-api-key']).toBe(KEY);
  });

  it('两种都被拒：报 key 错误，只试两次，不泄露 key', async() => {
    server.handler = (_, res) => json(res, 401, {type: 'error', error: {type: 'authentication_error', message: `invalid key ${KEY}`}});
    const err = await failure(complete(conn, REQUEST));
    expect(err.info.kind).toBe('auth');
    expect(err.info.detail).toBe('401：invalid key ***');
    expect(server.seen).toHaveLength(2);
  });

  it.each([['bearer', 'authorization', 'x-api-key'], ['x-api-key', 'x-api-key', 'authorization']] as const)('指定 %s 时只用这一种', async(authMode, sent, absent) => {
    server.handler = (_, res) => json(res, 401, {error: 'Unauthorized'});
    await failure(complete({...conn, authMode}, REQUEST));
    expect(server.seen).toHaveLength(1);
    expect(server.seen[0]!.headers[sent]).toContain(KEY);
    expect(server.seen[0]!.headers[absent]).toBeUndefined();
  });
});

describe('接口要跳转到别的网址', () => {
  it.each([301, 302, 307, 308])('%i：不跟过去，key 和聊天内容不会发到那里，并说明原因', async(status) => {
    const other = await startServer();
    server.handler = ({path}, res) => void res.writeHead(status, {location: other.url + path}).end();
    for(const authMode of ['auto', 'x-api-key'] as const) {
      const err = await failure(complete({...conn, authMode}, REQUEST));
      expect(err.info).toMatchObject({kind: 'not_found', detail: '这个地址会跳转到别的网址，请直接填写最终的地址'});
    }
    expect((await failure(listModels(conn))).info.detail).toContain('跳转');
    expect(other.seen).toHaveLength(0);
    // 两次翻译各一次，读模型列表时两种 key 的写法各一次
    expect(server.seen).toHaveLength(4);
    await other.close();
  });
});

describe('接口不接受的字段', () => {
  /** 各家文档里写明的限制。 */
  const RULES: [name: string, reject: (body: any) => string | null, final: object][] = [
    ['不认识 output_config（Haiku 4.5 一类）', (b) => b.output_config ? 'output_config: Extra inputs are not permitted' : null, {thinking: {type: 'disabled'}}],
    ['不许关思考（Opus 5.6、GLM-5.3、MiniMax-M4）', (b) => b.thinking?.type === 'disabled' ? '"thinking.type.disabled" is not supported for this model' : null, {output_config: {effort: 'low'}}],
    ['Haiku 4.5 的原话', (b) => b.output_config ? 'This model does not support the effort parameter.' : null, {thinking: {type: 'disabled'}}],
    ['MiniMax-M4 的原话', (b) => b.thinking ? 'model "MiniMax-M4" requires adaptive thinking; thinking.type="disabled" is not allowed (2013)' : null, {output_config: {effort: 'low'}}],
    ['两个字段都不认识', (b) => b.thinking || b.output_config ? 'unknown field' : null, {}],
    ['中转站把上游的 400 报成 500', (b) => b.output_config ? 'operation error Bedrock Runtime: StatusCode: 400, ValidationException: output_config: Extra inputs are not permitted' : null, {thinking: {type: 'disabled'}}]
  ];
  it.each(RULES)('%s：换一种写法，并记住', async(name, reject, final) => {
    server.handler = ({body}, res) => {
      const problem = reject(body);
      if(problem) json(res, name.includes('500') ? 500 : 400, {type: 'error', error: {type: 'invalid_request_error', message: problem}});
      else sse(res, reply('ok'));
    };
    await complete(conn, REQUEST);
    expect(waits).toEqual([]);
    const tries = server.seen.length;
    const {thinking, output_config} = server.seen.at(-1)!.body;
    expect({...(thinking && {thinking}), ...(output_config && {output_config})}).toEqual(final);
    await complete(conn, REQUEST);
    expect(server.seen).toHaveLength(tries + 1);
  });

  it('max_tokens 超过上限：按报错里的数字调低，并记住', async() => {
    server.handler = ({body}, res) => body.max_tokens > 4096 ?
      json(res, 400, {error: {message: `max_tokens: ${body.max_tokens} > 4096, which is the maximum allowed number of output tokens for my-model`}}) :
      sse(res, reply('ok'));
    await complete(conn, REQUEST);
    expect(server.seen.map((s) => s.body.max_tokens)).toEqual([8192, 4096]);
    expect(server.seen[1]!.body.thinking).toEqual({type: 'disabled'});
    await complete(conn, REQUEST);
    expect(server.seen[2]!.body.max_tokens).toBe(4096);
  });

  it.each([[400, 4], [404, 1]])('模型名写错（%i）：最多请求 %i 次，然后报地址或模型不对', async(status, times) => {
    server.handler = (_, res) => json(res, status, {code: 20012, message: 'Model does not exist. Please check it carefully.', data: null});
    const err = await failure(complete(conn, REQUEST));
    expect(err.info.kind).toBe('not_found');
    expect(server.seen).toHaveLength(times);
  });

  it('怎么都是 400：最多试四种写法', async() => {
    server.handler = (_, res) => json(res, 400, {error: {message: 'something else'}});
    const err = await failure(complete(conn, REQUEST));
    expect(err.info).toMatchObject({kind: 'bad_request', detail: '400：something else'});
    expect(server.seen).toHaveLength(4);
  });

  it('翻成过之后才遇到上限，报错里又没写字段名：照样调低，不当成内容被拦', async() => {
    await complete(conn, REQUEST);
    server.handler = ({body}, res) => body.max_tokens > 16384 ? json(res, 400, {error: {message: 'The maximum output tokens is 16384'}}) : sse(res, reply('ok'));
    await complete(conn, {...REQUEST, maxTokens: 20_000});
    expect(server.seen.map((s) => s.body.max_tokens)).toEqual([8192, 20_000, 16384]);
  });

  it.each([
    ['max_tokens: 8192 > 4096, which is the maximum', 4096],
    ['Range of max_tokens should be [1, 6144]', 6144],
    ['max_tokens is too large: 8192. This model supports at most 4,096 completion tokens', 4096],
    ['The maximum output tokens is 2048', 2048],
    ['400：max_tokens 8192 is invalid', null],
    ['temperature must be 1', null],
    ['top_k 4096 is not allowed', null]
  ])('读上限：%s', (text, limit) => expect(readTokenLimit(text, 8192)).toBe(limit));
});

describe('翻成过的写法，忽然「不接受」又不说原因', () => {
  type Rule = (body: any) => boolean;
  /** 符合条件的请求一律回一句说不清的 400。 */
  const reject = (rule: Rule): void => {
    server.handler = ({body}, res) => rule(body) ? json(res, 400, {error: {message: 'Provider returned error', code: 400}}) : sse(res, reply('ok'));
  };
  const optional: Rule = (body) => !!(body.thinking || body.output_config);
  /** 每次请求带不带可有可无的字段。 */
  const sent = (): boolean[] => server.seen.splice(0).map(({body}) => optional(body));
  beforeEach(async() => {
    await complete(conn, REQUEST);
    expect(sent()).toEqual([true]);
  });

  it('去掉可有可无的字段再试一次；成了就用，但不记住', async() => {
    reject(optional);
    expect((await complete(conn, REQUEST)).text).toBe('ok');
    expect(sent()).toEqual([true, false]);
    reject(() => false);
    await complete(conn, REQUEST);
    expect(sent()).toEqual([true]);
  });

  it('还是不行：当作这段话被拦，附上原话，不影响别的', async() => {
    reject((body) => body.messages[0].content === 'BLOCKED');
    for(let i = 0; i < 20; i++) {
      const {info} = await failure(complete(conn, {...REQUEST, user: 'BLOCKED'}));
      expect(info).toMatchObject({kind: 'refusal', detail: '400：Provider returned error'});
      expect(sent()).toEqual([true, false]);
      await complete(conn, REQUEST);
      expect(sent()).toEqual([true]);
    }
  });

  it('接连八次都这样：是接口变了，重新试出能用的写法并记住', async() => {
    reject((body) => !!body.thinking);
    for(let i = 0; i < 8; i++) await complete(conn, REQUEST);
    expect(sent()).toHaveLength(16);
    await complete(conn, REQUEST);
    expect(server.seen.at(-1)!.body.output_config).toEqual({effort: 'low'});
    expect(sent()).toHaveLength(3);
    await complete(conn, REQUEST);
    expect(sent()).toHaveLength(1);
  });

  it('接连八次都不行，怎么写都不行：报「不接受」，由页面停下来说明', async() => {
    reject(() => true);
    for(let i = 0; i < 8; i++) expect((await failure(complete(conn, REQUEST))).info.kind).toBe('refusal');
    expect((await failure(complete(conn, REQUEST))).info.kind).toBe('bad_request');
  });

  it('好几批同时进行，次数也一起算：真的变了，很快就停下来说明', async() => {
    reject(() => true);
    const kinds: string[] = [];
    for(let i = 0; i < 4; i++) kinds.push(...(await Promise.all(Array.from({length: 4}, () => failure(complete(conn, REQUEST))))).map(({info}) => info.kind));
    expect(kinds.filter((kind) => kind === 'refusal')).toHaveLength(8);
    expect(kinds.slice(8)).toEqual(Array(8).fill('bad_request'));
  });

  it('记录过期了要重新试写法，先碰上的正好是被拦的那条：仍然只算它的问题', async() => {
    const now = Date.now();
    vi.spyOn(Date, 'now').mockImplementation(() => now + 8 * 24 * 3600_000);
    reject((body) => body.messages[0].content === 'BLOCKED');
    expect((await failure(complete(conn, {...REQUEST, user: 'BLOCKED'}))).info.kind).toBe('refusal');
    expect(sent()).toHaveLength(4);
    await complete(conn, REQUEST);
    expect((await failure(complete(conn, {...REQUEST, user: 'BLOCKED'}))).info.kind).toBe('refusal');
    expect(sent()).toHaveLength(3);
  });

  it('期间后台被浏览器停掉过，次数也接着算', async() => {
    reject((body) => !!body.thinking);
    for(let i = 0; i < 9; i++) {
      vi.resetModules();
      const fresh = await import('../src/worker/client');
      sent();
      await fresh.complete(conn, REQUEST);
    }
    expect(sent()).toHaveLength(3);
  });
});

const wire = (events: readonly StreamEvent[]): string => events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join('');

describe('返回格式', () => {
  const cases: [string, () => void][] = [
    ['没有 event: 行', () => (server.handler = (_, res) => sse(res, reply('你好'), {eventLines: false}))],
    ['以 [DONE] 结尾', () => (server.handler = (_, res) => sse(res, reply('你好').slice(0, -1), {doneLine: true}))],
    ['没有 message_stop 就断开', () => (server.handler = (_, res) => sse(res, reply('你好').slice(0, -1)))],
    ['不理会 stream，返回整段 JSON', () => (server.handler = (_, res) => json(res, 200, {
      type: 'message', content: [{type: 'thinking', thinking: 'hmm'}, {type: 'text', text: '你好'}], stop_reason: 'end_turn', usage: {input_tokens: 120, output_tokens: 34}
    }))],
    ['先思考再回答', () => (server.handler = (_, res) => sse(res, reply('你好', {thinking: '草稿'})))],
    ['是流，响应头却写成 JSON', () => (server.handler = (_, res) => void res.writeHead(200, {'content-type': 'application/json'}).end(wire(reply('你好'))))],
    ['是整段 JSON，响应头却写成流，前面还有心跳', () => (server.handler = (_, res) => void res.writeHead(200, {'content-type': 'text/event-stream'}).end(': PING\n\n' + JSON.stringify({
      content: [{type: 'text', text: '你好'}], stop_reason: 'end_turn', usage: {input_tokens: 120, output_tokens: 34}
    })))]
  ];
  it.each(cases)('%s', async(_, setup) => {
    setup();
    const pieces: string[] = [];
    const out = await complete(conn, REQUEST, {onText: (t) => pieces.push(t)});
    expect(out).toMatchObject({text: '你好', cut: false, inputTokens: 120, outputTokens: 34});
    expect(pieces.join('')).toBe('你好');
  });

  it('一个汉字被拆在两个网络包里也不会乱码', async() => {
    server.handler = async(_, res) => {
      res.writeHead(200, {'content-type': 'text/event-stream'});
      const bytes = Buffer.from(wire(reply('안녕하세요 こんにちは', {pieces: 100})));
      for(let i = 0; i < bytes.length; i += 5) {
        res.write(bytes.subarray(i, i + 5));
        if(i % 100 === 0) await new Promise((r) => setTimeout(r, 1));
      }
      res.end();
    };
    expect((await complete(conn, REQUEST)).text).toBe('안녕하세요 こんにちは');
  });

  it.each([
    ['refusal', 'refused'], ['content_filter', 'refused'], ['sensitive', 'refused'],
    ['max_tokens', 'cut'], ['repetition_truncation', 'cut'], ['model_context_window_exceeded', 'cut'], ['network_error', 'cut'],
    ['end_turn', null], ['stop_sequence', null], ['stop', null]
  ])('停下的原因：%s', async(stop, sign) => {
    server.handler = (_, res) => sse(res, reply('你好', {stop}));
    expect(await complete(conn, REQUEST)).toMatchObject({refused: sign === 'refused', cut: sign === 'cut'});
  });
});

describe('出错', () => {
  it.each([
    ['200 里包着报错（MiniMax、Z.ai 的写法）', 200, {base_resp: {status_code: 1008, status_msg: 'insufficient balance'}}, 'billing'],
    ['403 余额不足', 403, {error: {message: '账户余额不足，请充值'}}, 'billing'],
    ['402', 402, {error: {message: 'Payment Required'}}, 'billing'],
    ['404', 404, {type: 'error', error: {type: 'not_found_error', message: 'Model not found'}}, 'not_found'],
    ['413', 413, {type: 'error', error: {type: 'request_too_large', message: 'too big'}}, 'too_large']
  ])('%s', async(_, status, body, kind) => {
    server.handler = (_s, res) => json(res, status, body);
    expect((await failure(complete(conn, REQUEST))).info.kind).toBe(kind);
  });

  const busy = (status: number, headers = {}) => (_: unknown, res: ServerResponse) => {
    res.writeHead(status, {'content-type': 'application/json', ...headers});
    res.end('{"error":{"message":"busy"}}');
  };

  it.each([[529, 'server', [600, 2500]], [429, 'rate_limit', [600, 2500]], [500, 'server', [600]]])('%i：悄悄再试，恢复后照常返回；一直不恢复就报错', async(status, kind, pauses) => {
    server.handler = (seen, res, i) => i ? sse(res, reply('ok')) : busy(status)(seen, res);
    expect((await complete(conn, REQUEST)).text).toBe('ok');
    expect(server.seen).toHaveLength(2);

    server.seen.length = waits.length = 0;
    server.handler = busy(status);
    expect((await failure(complete(conn, REQUEST))).info.kind).toBe(kind);
    expect(server.seen).toHaveLength(pauses.length + 1);
    expect(waits).toEqual(pauses);
  });

  it('接口说了等几秒：照它说的等', async() => {
    server.handler = busy(429, {'retry-after': '5'});
    await failure(complete(conn, REQUEST));
    expect(waits).toEqual([5000, 5000]);
  });

  it.each([
    ['retry-after', '1800'], ['retry-after', new Date(Date.now() + 3_600_000).toUTCString()], ['retry-after-ms', '1800000']
  ])('要等很久（%s: %s）：直接报错，不占着名额干等', async(name, value) => {
    server.handler = busy(429, {[name]: value});
    expect((await failure(complete(conn, REQUEST))).info).toMatchObject({kind: 'rate_limit', detail: '429：busy'});
    expect(server.seen).toHaveLength(1);
  });

  it.each([
    ['说完一段就断开', (events: StreamEvent[]) => events.slice(0, -3)],
    ['到了长度上限', () => reply('你好', {stop: 'max_tokens'})]
  ])('没说完（%s）：标出来，不当成完整的回答', async(_, change) => {
    server.handler = (_s, res) => sse(res, change(reply('你好')));
    expect(await complete(conn, REQUEST)).toMatchObject({text: '你好', cut: true});
  });

  it('流到一半收到 error 事件：前面的文字已经交出去，再报错', async() => {
    const pieces: string[] = [];
    server.handler = (_, res) => sse(res, [...reply('abcdefg').slice(0, 3), {type: 'error', error: {type: 'overloaded_error', message: 'Overloaded'}}]);
    const err = await failure(complete(conn, REQUEST, {onText: (t) => pieces.push(t)}));
    expect(err.info.kind).toBe('server');
    expect(err.midway).toBe(true);
    expect(pieces.join('')).toBe('abcdefg');
    expect(server.seen).toHaveLength(1);
  });

  it.each([
    ['已经开始回答', reply('').slice(0, 1), 'x'],
    ['还没开始回答', [], 'stream error: stream disconnected before completion: stream closed before response.completed']
  ])('中转断线却报成「请求不合法」（%s）：当作服务出错再试，不改请求的写法', async(_, events, message) => {
    server.handler = (_s, res, i) => sse(res, i ? reply('ok') : [...events, {type: 'error', error: {type: 'invalid_request_error', message}}]);
    expect((await complete(conn, REQUEST)).text).toBe('ok');
    expect(server.seen.map(({body}) => body.output_config)).toEqual([{effort: 'low'}, {effort: 'low'}]);
    expect(waits).toEqual([600]);
  });

  it.each([
    'The model produced invalid content. Consider modifying your prompt if you are seeing this error persistently.',
    'The model is currently not available, please try again later', 'upstream load balancer closed the connection'
  ])('已经开始回答，说明地址和模型名都没错：中途出的错算服务那边的（%s）', async(message) => {
    server.handler = (_, res) => sse(res, [...reply('abc').slice(0, 3), {type: 'error', error: {type: 'invalid_request_error', message}}]);
    expect(await failure(complete(conn, REQUEST))).toMatchObject({midway: true, info: {kind: 'server', detail: message}});
  });
  it('中途说余额不足：是真的', async() => {
    server.handler = (_, res) => sse(res, [...reply('abc').slice(0, 3), {type: 'error', error: {type: 'invalid_request_error', message: 'Your credit balance is too low to access the Anthropic API.'}}]);
    expect((await failure(complete(conn, REQUEST))).info.kind).toBe('billing');
  });

  it('流到一半连接断开', async() => {
    server.handler = (_, res) => {
      sse(res, reply('abcdefg').slice(0, 3), {end: false});
      setTimeout(() => res.destroy(), 20);
    };
    expect((await failure(complete(conn, REQUEST))).info.kind).toMatch(/network|server/);
  });

  it.each([[200, '返回了网页：Sign in'], [403, '403：返回了网页：Sign in']])('返回网页（%i：地址填错、被登录页或防护页拦截）：直接说明，不换写法反复试', async(status, detail) => {
    server.handler = (_, res) => {
      res.writeHead(status, {'content-type': 'text/html'});
      res.end('<!doctype html><html><head><title>Sign in</title><meta name="csrf-token" content="x"></head><body>…</body></html>');
    };
    const err = await failure(complete(conn, REQUEST));
    expect(err.info).toMatchObject({kind: 'not_found', detail});
    expect(server.seen).toHaveLength(1);
  });

  it('中转站自己出错，返回 nginx 的网页', async() => {
    server.handler = (_, res) => {
      res.writeHead(502, {'content-type': 'text/html'});
      res.end('<html>\r\n<head><title>502 Bad Gateway</title></head>\r\n<body>…</body></html>');
    };
    expect((await failure(complete(conn, REQUEST))).info).toMatchObject({kind: 'server', detail: '502：返回了网页：502 Bad Gateway'});
  });

  it.each([['Bad gateway: upstream timed out', '502：Bad gateway: upstream timed out'], ['', 'HTTP 502']])('返回的不是 JSON（%j）：原样给出，不带 SDK 自己加的字', async(text, detail) => {
    server.handler = (_, res) => void res.writeHead(502, {'content-type': 'text/plain'}).end(text);
    expect((await failure(complete(conn, REQUEST))).info).toMatchObject({kind: 'server', detail});
  });

  it('连不上', async() => {
    const {url} = server;
    await server.close();
    const err = await failure(complete({...conn, baseUrl: url}, REQUEST));
    expect(err.info.kind).toBe('network');
    server = await startServer();
  });

  it.each([
    ['一个事件都没有', ''], ['只有心跳', ': PING\n\n: PING\n\n']
  ])('流是空的（%s）', async(_, text) => {
    server.handler = (_s, res) => void res.writeHead(200, {'content-type': 'text/event-stream'}).end(text);
    expect((await failure(complete(conn, REQUEST))).info).toMatchObject({kind: 'server', detail: '接口返回了空内容'});
  });

  it.each([
    ['心跳之后接着一段 JSON', ': PING\n\n{"type":"error","error":{"type":"new_api_error","message":"用户额度不足"}}'],
    ['error 事件里不是 JSON', 'event: error\ndata: 余额不足，请充值\n\n']
  ])('先答应了是流，然后才报错（%s）：说得出原因', async(_, text) => {
    server.handler = (_s, res) => void res.writeHead(200, {'content-type': 'text/event-stream'}).end(text);
    expect((await failure(complete(conn, REQUEST))).info.kind).toBe('billing');
  });

  it('中转站里没有这个模型（503）：不连着再试，免得浏览器停发请求', async() => {
    server.handler = (_, res) => json(res, 503, {error: {code: 'model_not_found', message: '无可用渠道', type: 'new_api_error'}});
    expect((await failure(complete(conn, REQUEST))).info.message).toContain('没有这个模型');
    expect(server.seen).toHaveLength(1);
  });
});

describe('连着报 500 之后，Chrome 会暂时不肯再发', () => {
  /** 接下来几次请求被浏览器拦下。 */
  let held: number;
  beforeEach(() => {
    held = 0;
    const real = globalThis.fetch;
    vi.spyOn(globalThis, 'fetch').mockImplementation((url, init) => held-- > 0 ?
      Promise.reject(new TypeError('Failed to fetch')) : real(String(url).replace('https://relay.example.com', server.url), init));
    conn = {...conn, baseUrl: 'https://relay.example.com'};
  });
  const trip = async() => {
    server.handler = (_, res) => json(res, 500, {error: {message: 'upstream exploded'}});
    await failure(complete(conn, REQUEST));
    server.handler = (_, res) => sse(res, reply('ok'));
    waits.length = 0;
  };

  it('等它放行，不当成断线', async() => {
    await trip();
    held = 4;
    expect((await complete(conn, REQUEST)).text).toBe('ok');
    expect(waits).toEqual([1500, 1500, 1500, 1500]);
  });

  it('一直不放行：说明是怎么回事，附上接口原来的报错', async() => {
    await trip();
    held = 100;
    expect((await failure(complete(conn, REQUEST))).info).toEqual({
      kind: 'network', message: '接口刚才连着出错，浏览器要过一会才肯再发请求', detail: '接口之前的报错：500：upstream exploded'
    });
    held = 0;
    await complete(conn, REQUEST);
  });

  it('没报过 500 的，就是连不上', async() => {
    held = 100;
    expect((await failure(complete(conn, REQUEST))).info).toEqual({kind: 'network', message: '连不上接口', detail: '可能是地址写错了、断网了，或者这家要开代理才能访问'});
    expect(waits).toEqual([600, 2500]);
    held = 100;
    expect((await failure(complete({...conn, baseUrl: 'http://localhost:11434'}, REQUEST))).info.detail).toContain('没有启动');
  });
});

describe('取消与超时', () => {
  it('取消后立即结束，并断开连接', async() => {
    server.handler = (_, res) => sse(res, reply('abcdefg').slice(0, 3), {end: false});
    const abort = new AbortController();
    const work = complete(conn, REQUEST, {signal: abort.signal, onText: () => abort.abort(new Error('不要了'))});
    await expect(work).rejects.toThrow();
    await vi.waitFor(() => expect(server.dropped).toBe(1));
  });

  it('说到一半没了下文：按超时处理，并断开连接', async() => {
    vi.restoreAllMocks();
    vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout', 'Date']});
    try {
      server.handler = (_, res) => sse(res, reply('abcdefg').slice(0, 3), {end: false});
      const remote = {...conn};
      const work = failure(complete(remote, REQUEST, {onText: () => queueMicrotask(() => vi.advanceTimersByTimeAsync(241_000))}));
      expect((await work).info.kind).toBe('timeout');
    } finally {
      vi.useRealTimers();
    }
    await vi.waitFor(() => expect(server.dropped).toBe(1));
  });
});

describe('只有心跳', () => {
  /** 每次收到心跳，时间都往前跳一大步。 */
  const pinging = (steps: number, then: readonly StreamEvent[]) => async(_: unknown, res: ServerResponse) => {
    sse(res, reply('ok').slice(0, 1), {end: false});
    for(let i = 0; i < steps && !res.destroyed; i++) {
      await new Promise((r) => setTimeout(r, 20));
      now += 50_000;
      sse(res, [{type: 'ping'}], {end: false});
    }
    if(!res.destroyed) sse(res, then);
  };
  let now: number;
  beforeEach(() => {
    now = Date.now();
    vi.spyOn(Date, 'now').mockImplementation(() => now);
  });

  it('上游慢，但心跳还在：继续等', async() => {
    server.handler = pinging(3, reply('ok').slice(1));
    expect((await complete(conn, REQUEST)).text).toBe('ok');
  });

  it('心跳写成注释行，也算还在', async() => {
    server.handler = async(_, res) => {
      res.writeHead(200, {'content-type': 'text/event-stream'});
      for(let i = 0; i < 3; i++) {
        res.write(': PING\n\n');
        await new Promise((r) => setTimeout(r, 20));
        now += 50_000;
      }
      sse(res, reply('ok'));
    };
    expect((await complete({...conn, baseUrl: server.url.replace('127.0.0.1', 'localhost')}, REQUEST)).text).toBe('ok');
  });

  it('一直只有心跳：按超时处理，并断开连接', async() => {
    server.handler = pinging(50, []);
    expect((await failure(complete(conn, REQUEST))).info.kind).toBe('timeout');
    await vi.waitFor(() => expect(server.dropped).toBe(1));
  });
});

describe('模型列表', () => {
  it('读 id 或 model_id，去重排序', async() => {
    server.handler = (_, res) => json(res, 200, {data: [{id: 'b'}, {model_id: 'a'}, {id: 'b'}, {id: 3}]});
    expect(await listModels(conn)).toEqual(['a', 'b']);
    expect(server.seen[0]!.path).toMatch(/^\/v1\/models/);
  });

  it('一页放不下：再要一次大的', async() => {
    server.handler = ({path}, res) => json(res, 200, path.includes('limit=1000') ? {data: [{id: 'a'}, {id: 'b'}], has_more: false} : {data: [{id: 'a'}], has_more: true});
    expect(await listModels(conn)).toEqual(['a', 'b']);
  });

  it('两种 key 的写法都不行：以第一次的说法为准', async() => {
    server.handler = ({headers}, res) => json(res, 401, {error: {message: headers.authorization ? 'Incorrect API key' : 'No API key provided'}});
    expect((await failure(listModels(conn))).info.detail).toBe('401：Incorrect API key');
  });

  it('返回的是网页：说明地址不对', async() => {
    server.handler = (_, res) => void res.writeHead(200, {'content-type': 'text/html'}).end('<!doctype html><title>New API</title>');
    expect((await failure(listModels(conn))).info).toMatchObject({kind: 'not_found', detail: '返回了网页：New API'});
  });

  it('没有这个接口时报错，不影响别的', async() => {
    server.handler = (_, res) => json(res, 404, {error: 'nope'});
    expect((await failure(listModels(conn))).info.kind).toBe('not_found');
  });

  it('智谱：key 不对时也返回 HTTP 200，不能当成没有模型', async() => {
    server.handler = (_, res) => json(res, 200, {code: 401, msg: '令牌已过期或验证不正确', success: false});
    expect((await failure(listModels(conn))).info).toMatchObject({kind: 'auth', detail: '401：令牌已过期或验证不正确'});
  });
});
