/** 假的 Messages 接口：记录收到的请求，按测试给的脚本回应。 */
import {createServer, type IncomingHttpHeaders, type ServerResponse} from 'node:http';
import type {AddressInfo} from 'node:net';

export interface Seen {
  path: string;
  headers: IncomingHttpHeaders;
  body: any;
}

type Handler = (seen: Seen, res: ServerResponse, index: number) => void | Promise<void>;

export interface MockServer {
  url: string;
  seen: Seen[];
  /** 客户端提前断开的次数。 */
  dropped: number;
  handler: Handler;
  close(): Promise<void>;
}

export async function startServer(): Promise<MockServer> {
  const mock: MockServer = {url: '', seen: [], dropped: 0, handler: (_, res) => sse(res, reply('ok')), close: async() => {}};
  const server = createServer((req, res) => {
    let raw = '';
    // 一个字可能被切在两个网络包里，不能逐包解码
    req.setEncoding('utf8');
    req.on('data', (piece) => (raw += piece));
    req.on('end', () => {
      const seen: Seen = {path: req.url!, headers: req.headers, body: raw ? JSON.parse(raw) : null};
      mock.seen.push(seen);
      res.on('close', () => {
        if(!res.writableEnded) mock.dropped++;
      });
      void mock.handler(seen, res, mock.seen.length - 1);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  mock.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  mock.close = () => new Promise((resolve) => {
    server.closeAllConnections();
    server.close(() => resolve());
  });
  return mock;
}

export interface StreamEvent {
  type: string;
  [key: string]: unknown;
}

/** 一次正常回复的事件序列。 */
export function reply(text: string, {stop = 'end_turn', thinking = '', pieces = 7} = {}): StreamEvent[] {
  const events: StreamEvent[] = [{type: 'message_start', message: {id: 'm', role: 'assistant', content: [], usage: {input_tokens: 120, output_tokens: 1}}}];
  let index = 0;
  if(thinking) {
    events.push(
      {type: 'content_block_start', index, content_block: {type: 'thinking', thinking: '', signature: ''}},
      {type: 'content_block_delta', index, delta: {type: 'thinking_delta', thinking}},
      {type: 'content_block_stop', index}
    );
    index++;
  }
  events.push({type: 'content_block_start', index, content_block: {type: 'text', text: ''}});
  for(let i = 0; i < text.length; i += pieces) {
    events.push({type: 'content_block_delta', index, delta: {type: 'text_delta', text: text.slice(i, i + pieces)}});
  }
  events.push(
    {type: 'content_block_stop', index},
    {type: 'message_delta', delta: {stop_reason: stop, stop_sequence: null}, usage: {output_tokens: 34}},
    {type: 'message_stop'}
  );
  return events;
}

export interface SseOptions {
  /** 有的服务只发 data 行，不发 event 行。 */
  eventLines?: boolean;
  doneLine?: boolean;
  end?: boolean;
}

export function sse(res: ServerResponse, events: readonly StreamEvent[], {eventLines = true, doneLine = false, end = true}: SseOptions = {}): void {
  if(!res.headersSent) res.writeHead(200, {'content-type': 'text/event-stream; charset=utf-8'});
  for(const event of events) {
    res.write(`${eventLines ? `event: ${event.type}\n` : ''}data: ${JSON.stringify(event)}\n\n`);
  }
  if(doneLine) res.write('data: [DONE]\n\n');
  if(end) res.end();
}

export function json(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, {'content-type': 'application/json'});
  res.end(JSON.stringify(body));
}
