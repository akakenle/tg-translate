/** 假的 Messages 接口：按提示词里的编号逐条返回译文，并记录每次请求。 */
import {createServer} from 'node:http';

const KNOWN = {
  '我们明天可以再试一次。': 'We can try again tomorrow.',
  'Will you try again tomorrow?': '你明天会再试一次吗？',
  '明天三点见\n我会带上样品。': '내일 3시에 봬요.\n샘플을 가져갈게요.',
  '今天可以发货吗？': '오늘 발송해 주실 수 있나요?',
  '네 어제 받았어요! 근데 하나가 좀 깨져 있더라고요 ㅠㅠ': 'Yes, I got them yesterday! But one of them was a bit cracked 😢',
  '사진 보내드릴게요': "I'll send you a photo",
  '파란색이요. 교환 가능할까요?': 'The blue one. Could I exchange it?',
  '첫 번째 줄이에요\n두 번째 줄\n\n마지막 줄입니다': "This is the first line\nSecond line\n\nThat's the last line",
  'ㅋㅋㅋㅋ': 'hahaha',
  '수정된 메시지예요': 'This message was edited',
  '그럼 내일 3시에 봬요': 'See you tomorrow at 3, then',
  '明日の打ち合わせ、何時からでしたっけ？': "What time does tomorrow's meeting start again?",
  '了解です': 'Got it',
  '저는 2시로 알고 있어요': 'I think it was 2:00',
  '大丈夫': 'No problem',
  '넵 감사합니다~': 'Great, thank you!',
  '사진 먼저 보내드려요. 색상이 조금 다르게 나왔어요.': "Sending the photo first. The color came out a little different.",
  '견적서 첨부했습니다. 확인 부탁드려요': "I've attached the quotation. Please take a look",
  '앨범 설명이에요': 'This is the album caption',
  '첫 번째 파일': 'First file',
  '두 번째 파일': 'Second file',
  '전달된 메시지입니다': 'This is a forwarded message'
};
const filler = (text) => /^(\d+)번째 샘플은 지난주에/.exec(text)?.[1];
export const translate = (text) => KNOWN[text] ?? (filler(text) ? `I sent sample ${filler(text)} last week. Please check!` : `[EN] ${text}`);

export async function startModel() {
  const model = {
    /** ok | auth | rate | down | hang */
    mode: 'ok',
    /** 这个名字的模型永远不回应。 */
    stuck: '',
    /** 请求里只要出现这个词，就像国内服务商的内容审核那样整个拒绝。 */
    banned: '',
    /** 拒绝时怎么说：状态码和内容。 */
    refusal: [400, {error: {code: '1301', message: '系统检测到输入或生成内容可能包含不安全或敏感内容'}}],
    /** 多久之后才开始回应，用来模拟慢接口。 */
    headerDelay: 0,
    /** 每条译文之间的间隔。 */
    itemDelay: 30,
    /** 先都不回应，直到调用返回的函数。 */
    hold() {
      let release;
      model.held = new Promise((resolve) => (release = resolve));
      return release;
    },
    held: null,
    /** 不翻译，把原文照抄回来。 */
    copy: false,
    /** 加在每条译文后面，用来让译文比原文长。 */
    suffix: '',
    requests: [],
    summary: '对方是韩国供应商 Jisoo，语气客气。',
    url: '',
    close: async() => {}
  };

  const server = createServer((req, res) => {
    let raw = '';
    // 一个字可能被切在两个网络包里，不能逐包解码
    req.setEncoding('utf8');
    req.on('data', (piece) => (raw += piece));
    req.on('end', () => void answer(req, raw ? JSON.parse(raw) : null, res));
  });

  async function answer(req, body, res) {
    // 本机的端口健康检查不属于模型请求。
    if(req.method === 'HEAD') return res.writeHead(204).end();
    if(req.method !== 'GET' && !body?.messages?.length) return res.writeHead(400).end();
    if(req.method === 'GET') {
      res.writeHead(200, {'content-type': 'application/json'});
      return res.end(JSON.stringify({data: [{id: 'mock-fast'}, {id: 'mock-smart'}]}));
    }
    const user = body.messages[0].content;
    const asked = [...user.matchAll(/<m from="(\w+)" id="(\d+)">(?:<quote>([\s\S]*?)<\/quote>\n)?([\s\S]*?)<\/m>/g)]
    .map(([, from, id, quote, text]) => ({from, id, quote, text}));
    const isSummary = !asked.length;
    const record = {at: Date.now(), isSummary, asked, user, system: body.system, model: body.model, maxTokens: body.max_tokens, headers: req.headers, closed: false};
    model.requests.push(record);
    res.on('close', () => (record.closed = !res.writableEnded));

    const {mode} = model;
    if(mode === 'hang' || body.model === model.stuck) return;
    await sleep(model.headerDelay);
    await model.held;
    const [status, message] = {auth: [401, 'invalid api key'], rate: [429, 'too many requests'], down: [500, 'upstream is down']}[mode] ?? [];
    if(status) {
      res.writeHead(status, {'content-type': 'application/json'});
      return res.end(JSON.stringify({type: 'error', error: {type: 'x', message}}));
    }
    if(model.banned && user.includes(model.banned)) {
      const [code, reply] = model.refusal;
      res.writeHead(code, {'content-type': 'application/json'});
      return res.end(JSON.stringify(reply));
    }
    res.writeHead(200, {'content-type': 'text/event-stream'});
    const send = (event) => res.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
    send({type: 'message_start', message: {usage: {input_tokens: user.length, output_tokens: 1}}});
    send({type: 'content_block_start', index: 0, content_block: {type: 'text', text: ''}});
    const pieces = isSummary ? [`<note>${model.summary}</note>`] : asked.map(({id, text}) => `<t id="${id}">${model.copy ? text : translate(text)}${model.suffix}</t>\n`);
    for(const text of pieces) {
      await sleep(model.itemDelay);
      send({type: 'content_block_delta', index: 0, delta: {type: 'text_delta', text}});
    }
    send({type: 'content_block_stop', index: 0});
    send({type: 'message_delta', delta: {stop_reason: 'end_turn'}, usage: {output_tokens: 20 * pieces.length}});
    send({type: 'message_stop'});
    res.end();
  }

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  model.url = `http://127.0.0.1:${server.address().port}`;
  model.close = () => new Promise((resolve) => {
    server.closeAllConnections();
    server.close(resolve);
  });
  return model;
}

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
