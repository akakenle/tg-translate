// @vitest-environment happy-dom
/** 页面脚本什么时候发请求、什么时候重试。用假的页面和假的时钟，不用真的等几分钟。 */
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import type {Adapter, Chat, Message} from '../src/content/adapters/types';
import {Controller} from '../src/content/controller';
import type {Push, Reply} from '../src/shared/rpc';
import {DEFAULT_SETTINGS, toPublic, newConnection} from '../src/shared/settings';
import type {ApiErrorInfo, ChatPrefs, ErrorKind, TranslateJob, TranslateResult} from '../src/shared/types';

const SECOND = 1000, MINUTE = 60_000;

/** 假的聊天页面：换对话、来新消息都直接改这里。 */
class FakePage implements Adapter {
  readonly name = 'k';
  readonly attributes = [];
  readonly el = document.createElement('main');
  private readonly lists = new Map<string, Message[]>();
  current = 'a';

  constructor() {
    document.body.replaceChildren(this.el);
  }

  root = () => this.el;
  hasMessages = () => false;
  mountButton = () => true;

  chat(): Chat {
    return {
      id: this.current, list: this.current, kind: 'private', scroller: this.el, *items() {}, restores: 'item',
      follows: () => true, waits: false, firstUnread: () => null, covered: () => 0, focused: () => null
    };
  }

  messages(): Message[] {
    return this.lists.get(this.current) ?? [];
  }

  /** @param top 离列表顶端多远；列表在这里没有高度，超过 300 就算离得远 */
  add(text: string, top = 0, chat = this.current): Message {
    const anchor = document.createElement('p'), box = document.createElement('div');
    anchor.textContent = text;
    box.append(anchor);
    box.getBoundingClientRect = () => new DOMRect(0, top, 100, 20);
    this.el.append(box);
    const list = this.lists.get(chat) ?? [];
    this.lists.set(chat, list);
    const message: Message = {key: `${chat}_${list.length + 1}`, out: false, sender: null, text, quote: '', spoiler: false, busy: false, box, anchor};
    list.push(message);
    return message;
  }
}

/** 屏幕附近的才算看得到；滚动以后用 {@link look} 重新判断一遍。 */
class FakeSight {
  static all = new Set<FakeSight>();
  private readonly targets = new Set<Element>();
  constructor(private readonly report: (entries: {target: Element, isIntersecting: boolean}[]) => void) {
    FakeSight.all.add(this);
  }
  observe(target: Element): void {
    this.targets.add(target);
    queueMicrotask(() => this.targets.has(target) && this.look());
  }
  look(): void {
    this.report([...this.targets].map((target) => ({target, isIntersecting: target.getBoundingClientRect().top < 300})));
  }
  disconnect(): void {
    this.targets.clear();
    FakeSight.all.delete(this);
  }
}

type Outcome = 'ok' | 'cached' | 'hang' | ErrorKind;

let page: FakePage;
let listeners: ((message: Push) => void)[];
let jobs: TranslateJob[];
/** 后台怎么回应每次请求。 */
let outcome: (job: TranslateJob, index: number) => Outcome | {ok: true, every: number};
let prefs: Record<string, ChatPrefs>;

const push = (message: Push): void => listeners.forEach((listener) => listener(message));
const wait = (ms: number): Promise<unknown> => vi.advanceTimersByTimeAsync(ms);
const asked = (from = 0): string[] => jobs.slice(from).flatMap((job) => job.lines.filter((l) => l.key).map((l) => l.text));
/** 每条消息下面显示的文字：译文、「…」（在等）、「!」（失败）。 */
const shown = (): string[] => page.messages().map(({anchor}) => {
  const root = (anchor.nextElementSibling as HTMLElement | null)?.shadowRoot;
  return !root ? '' : root.querySelector('.dots') ? '…' : root.querySelector('.error') ? '!' : root.textContent ?? '';
});
const retryButton = ({anchor}: Message) => (anchor.nextElementSibling as HTMLElement).shadowRoot!.querySelector('button')!;
/** 页面有变化，重新扫描。 */
const scan = async(): Promise<void> => {
  document.dispatchEvent(new Event('visibilitychange'));
  await wait(1);
};

async function translate(job: TranslateJob): Promise<TranslateResult> {
  const how = outcome(job, jobs.push(job) - 1), wanted = job.lines.filter((l) => l.key);
  const every = typeof how === 'object' ? how.every : 0, kind = typeof how === 'object' ? 'ok' : how;
  const result: TranslateResult = {items: {}, failed: {}};
  if(kind === 'hang') return new Promise(() => {});
  await new Promise((resolve) => setTimeout(resolve, 100));
  for(const {key, text} of wanted) {
    if(kind !== 'ok' && kind !== 'cached') {
      result.failed[key!] = {kind, message: kind} satisfies ApiErrorInfo;
      continue;
    }
    if(every) await new Promise((resolve) => setTimeout(resolve, every));
    result.items[key!] = `[${text}]`;
    push({push: 'item', jobId: job.jobId, key: key!, text: `[${text}]`, cached: kind === 'cached'});
  }
  return result;
}

beforeEach(async() => {
  vi.useFakeTimers();
  page = new FakePage();
  listeners = [];
  jobs = [];
  prefs = {};
  outcome = () => 'ok';
  FakeSight.all.clear();
  const settings = toPublic({...DEFAULT_SETTINGS, connections: [newConnection({id: 'c', model: 'm'})], activeId: 'c', autoSummary: false});
  const answers: Record<string, (params: any) => unknown> = {
    hello: () => settings,
    getChat: ({chatId}) => prefs[chatId] ?? {},
    setChat: ({chatId, patch}) => (prefs[chatId] = {...prefs[chatId], ...patch}),
    translate
  };
  vi.stubGlobal('IntersectionObserver', FakeSight);
  vi.stubGlobal('chrome', {
    runtime: {
      id: 'test',
      onMessage: {addListener: (listener: (message: Push) => void) => listeners.push(listener)},
      sendMessage: async({method, params}: {method: string, params: unknown}): Promise<Reply<unknown>> => ({ok: true, value: await answers[method]!(params)})
    },
    i18n: {detectLanguage: async() => ({isReliable: false, languages: []})}
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

/** 打开对话，等到该发的都发出去。 */
async function open(...texts: string[]): Promise<Message[]> {
  const messages = texts.map((text) => page.add(text));
  new Controller([page]).start();
  await wait(1500);
  return messages;
}

it('打开对话就翻译，来了新消息接着翻译', async() => {
  await open('안녕하세요', '감사합니다');
  expect(shown()).toEqual(['[안녕하세요]', '[감사합니다]']);
  page.add('내일 봐요');
  await scan();
  await wait(200);
  expect(shown().at(-1)).toBe('[내일 봐요]');
  expect(asked()).toEqual(['안녕하세요', '감사합니다', '내일 봐요']);
});

describe.each(['server', 'rate_limit', 'network'] as const)('接口断了一阵（%s），自动重试都用完了', (kind) => {
  let first: Message, count: number;
  beforeEach(async() => {
    outcome = () => kind;
    [first] = await open('첫 번째예요', '두 번째예요', '세 번째예요') as [Message];
    await wait(10 * MINUTE);
    count = jobs.length;
    expect(count).toBe(4);
    expect(shown()).toEqual(['!', '!', '!']);
    await wait(10 * MINUTE);
    expect(jobs).toHaveLength(count);
    outcome = () => 'ok';
  });

  it('恢复后来了新消息：前面没翻成的一起补上', async() => {
    page.add('네 번째예요');
    await scan();
    await wait(SECOND);
    expect(shown()).toEqual(['[첫 번째예요]', '[두 번째예요]', '[세 번째예요]', '[네 번째예요]']);
  });

  it('恢复后点了其中一条的「重试」：其余的也补上，不用一条条点', async() => {
    retryButton(first).click();
    await wait(SECOND);
    expect(shown()).toEqual(['[첫 번째예요]', '[두 번째예요]', '[세 번째예요]']);
  });

  it('期间翻到有旧译文的消息，不会让上面两条失效，也不会当成接口已经恢复', async() => {
    outcome = () => 'cached';
    page.add('예전 메시지예요');
    await scan();
    await wait(SECOND);
    expect(shown()).toEqual(['!', '!', '!', '[예전 메시지예요]']);
    outcome = () => 'ok';
    page.add('새 메시지예요');
    await scan();
    await wait(SECOND);
    expect(shown()).toEqual(['[첫 번째예요]', '[두 번째예요]', '[세 번째예요]', '[예전 메시지예요]', '[새 메시지예요]']);
  });
});

it('两批同时发出，一批慢慢出译文、一批报错：报错的隔几秒再试，不会跟着译文一条条地试', async() => {
  // 一批最多 10 条；接口同一时间只肯处理一个请求
  let busy = 0;
  outcome = () => busy++ ? 'server' : {ok: true, every: 600};
  await open(...Array.from({length: 14}, (_, i) => `${i + 1}번째 메시지예요`));
  await wait(3000);
  expect(jobs).toHaveLength(2);
  await wait(2500);
  expect(jobs).toHaveLength(3);
  outcome = () => 'ok';
  await wait(30 * SECOND);
  expect(shown().every((text) => text.startsWith('['))).toBe(true);
});

it('刚失败过：没试过的新消息隔 5 秒就试；被限流的话等到点', async() => {
  outcome = () => 'server';
  await open('첫 번째예요');
  await wait(5 * SECOND);
  expect(jobs).toHaveLength(2);
  // 下一次自动重试要等 20 秒
  page.add('두 번째예요');
  await scan();
  outcome = () => 'rate_limit';
  await wait(5.2 * SECOND);
  expect(asked(2)).toEqual(['두 번째예요']);
  const count = jobs.length;
  page.add('세 번째예요');
  await scan();
  await wait(8 * SECOND);
  expect(jobs).toHaveLength(count);
});

describe('关掉这个对话的翻译', () => {
  const off = async() => {
    prefs.a = {enabled: false};
    push({push: 'chat', chatId: 'a', prefs: prefs.a});
    await wait(1);
  };

  it('后台停掉没做完的请求，不算接口出错；再打开就重新发', async() => {
    outcome = (_, index) => index ? 'ok' : 'hang';
    await open('안녕하세요');
    expect(shown()).toEqual(['…']);
    await off();
    expect(shown()).toEqual(['']);
    await wait(MINUTE);
    expect(jobs).toHaveLength(1);
    push({push: 'chat', chatId: 'a', prefs: {enabled: true}});
    await wait(500);
    expect(shown()).toEqual(['[안녕하세요]']);
  });

  it('不占着名额：换到别的对话马上能翻译', async() => {
    outcome = () => 'hang';
    // 三个名额都占满
    await open(...Array.from({length: 40}, (_, i) => `${i + 1}번째 메시지예요`));
    expect(jobs).toHaveLength(3);
    await off();
    outcome = () => 'ok';
    page.current = 'b';
    page.add('다른 대화예요');
    await scan();
    await wait(500);
    expect(shown()).toEqual(['[다른 대화예요]']);
  });
});

it('往上翻着看旧消息时，下面很远处来的新消息先不翻译，翻到了再说', async() => {
  await open('안녕하세요');
  const far = page.add('새 메시지예요', 2000);
  await scan();
  await wait(5 * SECOND);
  expect(asked()).toEqual(['안녕하세요']);
  far.box.getBoundingClientRect = () => new DOMRect(0, 100, 100, 20);
  FakeSight.all.forEach((sight) => sight.look());
  await wait(500);
  expect(shown()).toEqual(['[안녕하세요]', '[새 메시지예요]']);
});
