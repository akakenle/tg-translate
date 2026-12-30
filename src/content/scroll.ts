import {h} from '../shared/h';
import type {Chat, Message} from './adapters/types';
import {OWN} from './text';

/**
 * 插入译文会让消息变高。画面该停在哪，看人在做什么：
 *
 * - 正跟着看最新消息：一直停在最底部。上次停稳时在底部、之后没人往上翻，就算「正跟着看」。
 * - 在翻以前的消息：正在看的那条不动，也就是看得到原文的第一条。浏览器自带的滚动锚定不够用：它可能锚定在
 *   上面那条只露出来的译文上，会偏一条；消息正在做移动动画时它干脆不管。所以改完都自己对一次。
 *   只有人正在滚的时候，零星几条还是交给它：自己改位置会打断滚动。
 * - 刚跳到某条消息（点了回复、置顶消息、搜索结果）：看的是标亮的那条，它不动，直到人动手为止。
 *   它要是就在末尾那一屏，还是停在最底部，只是不把它顶出屏幕。
 *
 * 客户端自己也在管滚动，有几处要配合：
 *
 * - 新消息到来时，它用动画滚到底，终点在动画开始时就算好了，译文在途中插入，最后就会差一截。
 *   连着来很多条时能差出一屏，它还会以为人在往上翻，后面的新消息就不再滚了。
 *   所以插入后再盯一小会，等它停稳，把差的补上。
 * - 打开有未读的对话时，它按没有译文的高度排，未读的刚好一屏放得下就停在底部。补上译文后要是还贴着底部，
 *   前几条未读就被顶出去了，所以最多滚到第一条未读碰到屏幕顶端。窗口不在前台时，Web A 对新消息也是这样。
 * - 切回一个对话时，Web K 把上次最上面那条放回原处，但那一刻译文还没补上，补完就偏了。
 *   Web A 按离底部多远恢复，但只在滚动时记，停下之后才到的译文没算进去，也会偏。
 *   所以每个对话都记着读到哪条，再放回去一次。
 * - Web A 靠「内容变高了多少」推断原本是不是停在底部。上方一次插入很多译文，它会误判，把人拉到底。
 *   所以在它判断的那一刻，末尾临时垫一段空白。它在上方补载历史时会跳过判断，但机器忙的时候跳不过，
 *   补载的历史和同时放进去的译文就一起算了。
 * - 翻到很早以前时，后面的消息还没加载，内容的末尾不是最新消息，不能跟过去。拿掉译文后内容变矮，
 *   画面可能正好落在这个末尾上：Web K 只在往下滚时才接着加载，已经到头就滚不动了，要替人滚一下。
 */

/** 最后一次插入之后，再盯这么久。 */
const WATCH_MS = 1500;
const STEP_MS = 50;
/** 停住这么久才算动画结束：它最后四分之一的时间里总共移动不到一个像素，看起来像停了。 */
const REST_MS = 200;
/** 新消息到了，客户端要过一会才开始滚。这时也是停着的，要多等等。 */
const START_MS = 400;
/** 从新消息到来算起，客户端的动画不会超过这么久。 */
const GLIDE_MS = 1000;
/** 零星几条的译文不会超过这个高度；超过说明是成批改动：刚打开、关掉翻译，或在成页加载历史。 */
const MAX_GROWN = 200;
/** 原文至少露出这么高，才算看得到：不到这么多，露出来的只是气泡的边。 */
const VISIBLE = 12;
/** 滚动停下这么久，才算停稳了。 */
const NOTE_MS = 150;
/** 离开时离底部只有这么点，客户端就当成在底部，回来时不恢复位置。 */
const AT_END = 16;
/** 算下来离底部只剩这么点，Web A 就可能当成「原本停在底部」。它自己的界线是 50。 */
const PAD = 200;
/** 位置带小数，差这么点不算差。 */
const SLACK = 2;
/** 替人滚一下时，往回退之后等这么久再滚下来。 */
const NUDGE_MS = 100;
/** 滚动吸附关掉这么久。 */
const SNAP_MS = 300;

const INPUT = ['wheel', 'touchstart', 'touchmove', 'pointerdown', 'keydown'] as const;
const SCROLL_KEYS = new Set(['PageUp', 'PageDown', 'Home', 'End', 'ArrowUp', 'ArrowDown']);

/** 某条消息，离列表顶端多远。 */
interface Place {
  key: string;
  box: HTMLElement;
  top: number;
}

/** top 是它该在哪，at 是实际停在哪：内容变矮，上面或下面不够长了，就放不到该在的地方。 */
interface Still extends Place {
  inset: number;
  at: number;
}

/** 读到哪了：最上面露出来的那条。 */
interface Spot {
  key: string;
  top: number;
  /** 停在这里的时候，画面顶端离内容末尾最近、最远有多远。译文、新消息陆续到了会变大。 */
  depths: [min: number, max: number];
  /** 离开时拿掉译文，内容变矮，离底部就很近了：画面可能被挤到底部，Web A 也可能当成停在底部。 */
  sunk: boolean;
}

/** 列表滚动到哪、多高，以及 tail 那条离列表顶端多远（没有就是 NaN）。 */
interface Size {
  top: number;
  height: number;
  client: number;
  tail: number;
}

/** 不能被顶到 top 以上的元素。 */
interface Guard {
  el: HTMLElement;
  top: number;
}

export class ScrollKeeper {
  private chat: Chat | null = null;
  /** 每个对话读到哪了。停在底部的不记。 */
  private readonly spots = new Map<string, Spot>();
  private noteTimer = 0;
  /** 刚打开对话，还没放过译文。 */
  private opening = false;
  /** 刚打开对话，还没滚动过：客户端恢复位置时会滚一次。 */
  private returning: Spot | null = null;
  /** 最后一次滚动时，画面顶端离内容末尾多远。 */
  private depth = 0;
  /** 打开对话以来，人没有动过，也没有来过新消息。 */
  private untouched = false;

  /** 正跟着看最新消息时，是停在底部那一刻的最后一条；没在跟着看就是 null。 */
  private tail: string | null = null;
  /** 窗口不在前台。 */
  private away = false;
  /** 窗口不在前台时来的第一条新消息。 */
  private missed: string | null = null;

  /** 刚到的新消息，和画面最多能退到哪：它到来那一刻在屏幕上的位置，加上之后插入的高度。 */
  private arrivals: {box: HTMLElement, top: number, at: number}[] = [];

  /** 上次改动译文时让哪条不动。只要它没有再挪过就一直是它：关掉翻译再打开，画面才回得到原处。 */
  private still: Still | null = null;
  /** 客户端跳到的那条，跳过去之后人还没动过手，也没来过新消息。 */
  private target: HTMLElement | null = null;
  /** 还标亮着，但已经不用留住的那条。 */
  private ignored: HTMLElement | null = null;
  /** 人正在滚。过了这个时刻没有新动静，就算停了。 */
  private movingUntil = 0;

  private last: Size = {top: 0, height: 0, client: 0, tail: NaN};
  /** 过了这个时刻还没有动静，才算停稳了。 */
  private restAt = 0;
  private restTop = 0;
  private until = 0;
  private timer = 0;
  /** 这个标签页从什么时候开始看不见。 */
  private hiddenAt = 0;

  /** 临时垫在末尾的空白。 */
  private readonly blank = h('div', {[OWN]: ''});
  /** 从上次画面刷新到现在：最初离底部多远，译文一共撑高了多少。 */
  private pending: {gap: number, grown: number, sizes: ResizeObserver} | null = null;
  /** 上次画面刷新时内容有多高。刚打开对话，还没刷新过，就是 0：Web A 这时也还不会判断。 */
  private seen = 0;
  private readonly sizes = new ResizeObserver(([entry]) => (this.seen = (entry!.target as HTMLElement).offsetHeight));

  /** @param messages 页面上现有的消息，从上到下 */
  constructor(private readonly messages: () => Message[]) {}

  attach(chat: Chat | null): void {
    const old = this.chat;
    this.chat = chat;
    if(chat?.content !== old?.content) {
      this.seen = 0;
      this.sizes.disconnect();
      if(chat?.content) this.sizes.observe(chat.content);
    }
    if(chat?.scroller === old?.scroller && chat?.list === old?.list) return;
    this.release();
    this.unpad();
    clearTimeout(this.noteTimer);
    this.tail = this.missed = this.still = this.target = this.ignored = this.returning = null;
    this.movingUntil = 0;
    this.arrivals = [];
    this.opening = this.untouched = true;
    if(!old || !chat) this.listen(!!chat);
    if(!chat) return;
    this.last = this.size();
    this.onScroll();
    this.returning = this.spots.get(chat.list) ?? null;
  }

  /**
   * 离开对话。原来的列表可能还留在页面里：置顶消息的列表是叠在上面的，返回时还是原来那个。
   * 拿掉译文之后内容变矮，画面会被挤到别处，所以正在读的那条要留在原处，回来时才对得上。
   *
   * @param work 拿掉译文
   */
  leave(work: () => void): void {
    // 用之前记下的，不能现在找：顶栏这时可能已经变了高度，最上面的不是原来那条了
    const spot = this.chat && this.spots.get(this.chat.list), place = spot && this.find(spot.key);
    work();
    if(place) {
      this.chat!.scroller.scrollTop += this.topOf(place.box) - place.top;
      spot!.sunk = this.gap() <= PAD;
    }
    this.attach(null);
  }

  private listen(on: boolean): void {
    const change = on ? 'addEventListener' : 'removeEventListener';
    for(const type of INPUT) document[change](type, this.onInput, {capture: true, passive: true});
    // Web K 自己调整位置时会把滚动事件截住，监听列表本身是收不到的，要在它之前
    document[change]('scroll', this.onAnyScroll, {capture: true, passive: true});
    document[change]('visibilitychange', this.onVisible);
    window[change]('blur', this.onBlur);
    window[change]('focus', this.onFocus);
    this.away = !document.hasFocus();
  }

  /**
   * 末尾多出了消息。这时它们已经在页面上，但客户端还没开始滚。
   *
   * @param sure 是不是新消息。多出来很多条时说不准，也可能是人往下翻、在加载后面的历史
   */
  arrive(first: Message, sure: boolean): void {
    const {top, height, client} = this.last, was = this.following();
    this.track();
    const left = was && !this.following();
    if(!sure && !this.following()) return;
    this.untouched = false;
    // 不管离底部多远：正在跳转的时候，Web A 还当自己停在底部，也会滚过去
    this.dismiss();
    this.expect(first.box, this.topOf(first.box));
    if(!left && this.chat!.follows(height - client - top)) this.arm();
    if(this.away && this.chat!.waits) this.missed ??= first.key;
  }

  /** @param work 修改页面，返回是否真的改了什么 */
  change(work: () => boolean): void {
    if(!this.chat) {
      work();
      return;
    }
    const {scroller: el, content} = this.chat;
    const padded = this.blank.isConnected;
    this.blank.remove();
    this.track();
    const height = el.scrollHeight, top = el.scrollTop, gap = this.gap(), atEnd = gap <= SLACK && this.chat.follows(gap);
    const landed = this.onScreen(this.landed());
    const back = this.fresh() && !landed ? this.restored(this.spots.get(this.chat.list)) : null;
    // 上次差的还没补，又有译文到了：已经停稳了就一起补上
    const toEnd = !back && !this.squeezed() && (atEnd || (this.following() && performance.now() >= this.restAt));
    const guard = toEnd ? this.guard() : null;
    const keep = toEnd ? null : back ?? landed ?? this.same() ?? this.steady();
    if(!work()) {
      if(padded) content?.after(this.blank);
      return;
    }
    this.opening = false;
    const grown = el.scrollHeight - height;
    // 客户端正往底部滚：停稳了再说
    const settled = back || !this.following();
    // 人正在滚：浏览器已经补偿过的零星几条，就不动了
    const alone = performance.now() < this.movingUntil && el.scrollTop !== top && Math.abs(grown) <= MAX_GROWN;
    const held = !!keep && settled && !alone;
    if(toEnd) this.toEnd(guard);
    else if(held) this.hold(keep);
    // 没有跟到底部，就让人从那里读起
    if(back && this.gap() > SLACK) this.tail = null;
    this.still = keep && !back ? this.stay(keep, held) : null;
    if(!toEnd) this.nudge();
    for(const arrival of this.arrivals) arrival.top += Math.max(0, grown);
    this.last = this.size();
    this.note();

    if(this.following()) return this.watch();
    this.release();
    // 为了留住未读，没有跟到底部
    const short = atEnd && this.gap() > SLACK;
    if(content && (short || !atEnd)) this.pad(content, gap, grown, short);
  }

  private size(): Size {
    const {scrollTop: top, scrollHeight, clientHeight: client} = this.chat!.scroller;
    const tail = this.tailBox();
    return {top, height: scrollHeight - this.blank.offsetHeight, client, tail: tail ? this.topOf(tail) : NaN};
  }

  private gap(): number {
    const {top, height, client} = this.size();
    return height - client - top;
  }

  private topOf(el: HTMLElement): number {
    return el.getBoundingClientRect().top - this.chat!.scroller.getBoundingClientRect().top;
  }

  private hold({box, top}: Place): void {
    const off = this.topOf(box) - top;
    // 差不到一个像素就不动，免得来回取整
    if(Math.abs(off) >= 1) this.move(off);
  }

  private move(by: number): void {
    const {scroller: el} = this.chat!;
    // Web A 停在底部时开着滚动吸附，退得不远的话，浏览器又会吸回底部。先关一会，它发现已经离开底部，就会自己关掉
    if(getComputedStyle(el).scrollSnapType !== 'none') {
      el.style.scrollSnapType = 'none';
      setTimeout(() => (el.style.scrollSnapType = ''), SNAP_MS);
    }
    el.scrollTop += by;
  }

  /** @param held 已经尽量放回该在的地方了；没有的话，现在在哪就算哪 */
  private stay(place: Place, held = false): Still {
    const at = this.topOf(place.box);
    return {...place, top: held ? place.top : at, at, inset: this.inset()};
  }

  /** 画面落在了已加载部分的末尾，后面其实还有：往回退一点，等客户端看到了再滚回来，它就会接着加载。 */
  private nudge(): void {
    const {scroller: el, follows} = this.chat!, gap = this.gap();
    if(gap > SLACK || follows(gap) || !el.scrollTop) return;
    el.scrollTop -= 1;
    // 下一帧发出滚动事件，Web K 收到后再过 24 毫秒才去量
    requestAnimationFrame(() => setTimeout(() => {
      if(el.isConnected) el.scrollTop += 1;
    }, NUDGE_MS));
  }

  /* ---------- 跟着看最新消息 ---------- */

  private arm(): void {
    this.tail = this.messages().findLast((m) => !m.busy && m.box.isConnected)?.key ?? null;
    this.last = this.size();
  }

  private following(): boolean {
    // 当时的最后一条不在了，说明客户端跳去了别处
    return !!this.tailBox();
  }

  private tailBox(): HTMLElement | null {
    const {tail} = this;
    const box = tail !== null && this.messages().findLast((m) => m.key === tail)?.box;
    return box && box.isConnected ? box : null;
  }

  /**
   * 看一眼位置。往上去了，就是有人在翻以前的消息：滚轮、拖滚动条、跳到被回复的那条，都算。
   * 要看消息在屏幕上的位置，不能看 scrollTop：来新消息时 Web K 会同时删掉最上面的旧消息，scrollTop 也会变小。
   */
  private track(): void {
    const {last} = this, now = this.last = this.size();
    if(Math.abs(now.top - this.restTop) > 0.5) {
      this.restTop = now.top;
      this.restAt = Math.max(this.restAt, performance.now() + REST_MS);
    }
    // 贴纸、图片没有文字，不会经过 arrive，但它也会为它们滚动
    const below = ({height, top, tail}: Size) => height - top - tail;
    if(below(now) - below(last) > SLACK) this.expect(this.tailBox()!, last.tail);
    // 末尾的内容变矮、输入框收起来，画面也会往回退，那不算
    const shrunk = Math.max(0, last.height - now.height) + Math.max(0, now.client - last.client);
    if(now.tail - last.tail > shrunk + SLACK && !this.gliding()) this.tail = null;
  }

  /**
   * 末尾多了内容，客户端接下来会滚到底。
   *
   * @param top 滚动之前 box 离列表顶端多远
   */
  private expect(box: HTMLElement, top: number): void {
    const now = performance.now();
    this.restAt = Math.max(this.restAt, now + START_MS);
    this.arrivals.push({box, top, at: now});
  }

  /**
   * 往回退的会不会是客户端自己：动画每一帧都按开始时算好的路线放，途中插入译文、补到底，下一帧又被它放回去。
   * 它只会往下走，所以退得再多，也不会比新消息刚到时更靠上。
   */
  private gliding(): boolean {
    const since = performance.now() - GLIDE_MS;
    this.arrivals = this.arrivals.filter(({box, at}) => at > since && box.isConnected);
    return this.arrivals.some(({box, top}) => this.topOf(box) <= top + SLACK);
  }

  /** 跟到底部的时候，哪一条不能被顶出屏幕。已经看不到了就不管。 */
  private guard(): Guard | null {
    const {firstUnread, covered} = this.chat!;
    const el = this.landed() ?? (this.untouched ? firstUnread() : this.missed && this.messages().find((m) => m.key === this.missed)?.box);
    if(!el) return null;
    const top = covered() + 4;
    return this.topOf(el) >= top - SLACK ? {el, top} : null;
  }

  private toEnd(guard: Guard | null): void {
    const {scroller: el} = this.chat!;
    // 浏览器的滚动锚定可能已经把它顶出去了，所以也可能是往回滚
    if(guard) this.move(Math.min(this.gap(), this.topOf(guard.el) - guard.top));
    else el.scrollTop = el.scrollHeight;
    // 停在了半路，就让人从那里读起
    if(this.gap() > SLACK) this.tail = null;
  }

  private watch(): void {
    this.until = performance.now() + WATCH_MS;
    this.timer ||= window.setInterval(() => {
      this.track();
      if(!this.following()) return this.release();
      const now = performance.now();
      if(now < this.restAt) return;
      if(this.gap() > SLACK) {
        this.toEnd(this.guard());
        this.last = this.size();
      }
      if(now > this.until) this.release();
    }, STEP_MS);
  }

  private release(): void {
    clearInterval(this.timer);
    this.timer = 0;
  }

  /** 普通打字不算动手。 */
  private readonly onInput = (e: Event): void => {
    // Web A 删除上方的消息时，内容可能挪了却没有滚动事件。点开置顶列表或切换对话之前再记一次
    if(e.type === 'pointerdown' && this.chat!.restores === 'offset' && !this.fresh()) this.mark();
    const key = e instanceof KeyboardEvent ? e.key : null;
    if(key !== null && key !== 'Enter' && !SCROLL_KEYS.has(key)) return;
    this.untouched = false;
    this.dismiss();
    if(e.type === 'wheel' || e.type === 'touchmove' || SCROLL_KEYS.has(key!)) this.movingUntil = performance.now() + NOTE_MS;
    // 往上翻：不等位置真的变了，马上停手
    if(e instanceof WheelEvent && e.deltaY < 0 && this.chat!.scroller.contains(e.target as Node)) this.tail = null;
  };

  /** 看不见的时候客户端的动画停在半路，回来才接着放：中间这段时间不算。 */
  private readonly onVisible = (): void => {
    const now = performance.now();
    if(document.hidden) {
      this.hiddenAt = now;
      return;
    }
    // 看不见以后才来的不用管：客户端回来后才开始滚，那时算的终点是对的
    for(const arrival of this.arrivals) if(arrival.at < this.hiddenAt) arrival.at += now - this.hiddenAt;
    this.restAt = Math.max(this.restAt, now + REST_MS);
    if(this.following()) this.watch();
  };

  private readonly onBlur = (): void => {
    this.away = true;
  };

  private readonly onFocus = (): void => {
    this.away = false;
    // 客户端停在了离开后的第一条上，就让人从那里读起
    if(this.missed && this.gap() > SLACK) this.tail = null;
    this.missed = null;
  };

  /* ---------- 读到哪了 ---------- */

  /** 最上面露出来的那条。 */
  private topmost(): Place | null {
    const edge = this.chat!.scroller.getBoundingClientRect().top;
    for(const [key, box] of this.chat!.items()) {
      const {top, bottom} = box.getBoundingClientRect();
      if(bottom > edge + 1) return {key, box, top: top - edge};
    }
    return null;
  }

  /** 改动译文时该让哪条不动：看得到原文的第一条。再往上的只露出译文，或者被顶栏盖住了，译文变长变短都不该推动下面的。 */
  private steady(): Place | null {
    const {scroller, covered, items} = this.chat!, edge = scroller.getBoundingClientRect().top, limit = edge + covered() + VISIBLE;
    let first: Place | null = null;
    for(const [key, box] of items()) {
      const {top, bottom} = box.getBoundingClientRect();
      if(bottom <= edge + 1) continue;
      if(top >= edge + scroller.clientHeight) break;
      const place = {key, box, top: top - edge}, block = [...box.querySelectorAll(`[${OWN}]`)].at(-1);
      if((block ? block.getBoundingClientRect().top : bottom) > limit) return place;
      first ??= place;
    }
    return first;
  }

  /** 客户端跳到的那条。标亮一两秒就没了，要自己记着。 */
  private landed(): HTMLElement | null {
    const box = this.chat!.focused();
    if(box !== this.ignored) {
      this.ignored = null;
      if(box) this.target = box;
    }
    return this.target;
  }

  /** 不用再留住跳到的那条了。它可能还标亮着，不能又当成刚跳到的。 */
  private dismiss(): void {
    this.target = null;
    this.ignored = this.chat!.focused();
  }

  private inset(): number {
    return parseFloat(this.chat!.scroller.style.getPropertyValue('--message-list-bottom-inset')) || 0;
  }

  /** 上次让它不动的那条，要是没有再挪过。不能看 scrollTop 变没变：客户端在上面加载了历史，它也会变。 */
  private same(): Still | null {
    const {still} = this, now = still && this.onScreen(still.box);
    if(!now) return null;
    const moved = now.top - still.at;
    if(Math.abs(moved) <= SLACK) return still;
    // Web A 收起翻译框时分好几帧调整页脚留白。被挤到底部后，消息跟着留白缩小而下移。
    if(still.at - still.top > SLACK && this.gap() <= SLACK && Math.abs(moved + this.inset() - still.inset) <= SLACK) return still;
    return null;
  }

  /** 画面在底部，是因为关掉翻译后下面不够长了，不是人要看最新消息。再打开时要回到原处。 */
  private squeezed(): boolean {
    const same = this.same();
    return !!same && same.at - same.top > SLACK;
  }

  private onScreen(box: HTMLElement | null): Place | null {
    if(!box?.isConnected) return null;
    const top = this.topOf(box);
    return top < this.chat!.scroller.clientHeight && top + box.offsetHeight > 0 ? {key: '', box, top} : null;
  }

  private find(key: string): Place | null {
    for(const [id, box] of this.chat!.items()) if(id === key) return {key, box, top: this.topOf(box)};
    return null;
  }

  /**
   * 客户端想恢复的是上次的位置时，返回当时最上面那条。它去了别处（未读消息、搜索结果）就不管。
   *
   * @param scrolled 它刚滚过去
   */
  private restored(spot: Spot | undefined | null, scrolled = false): Place | null {
    const place = spot && this.find(spot.key);
    if(!place) return null;
    const off = place.top - spot.top, {height, top} = this.size(), depth = height - top;
    const byItem = this.chat!.restores === 'item';
    // 译文还没补上，下面的内容不够长，放不到那么靠上，只好停在底部。Web A 收起、放出置顶栏的时候还会再挪开一点
    const sunk = byItem ? off > 0 && this.gap() <= SLACK : spot.sunk && this.gap() <= PAD;
    // Web A 在滚动停下后不久才记，说不准是哪一刻的
    const byOffset = !byItem && scrolled && depth >= spot.depths[0] - SLACK && depth <= spot.depths[1] + SLACK;
    return Math.abs(off) <= SLACK || sunk || byOffset ? {...place, top: spot.top} : null;
  }

  private mark(): void {
    const {list, follows} = this.chat!, {top, height, client} = this.size(), gap = height - client - top;
    const first = this.topmost(), old = this.spots.get(list);
    if(gap <= AT_END && follows(gap)) this.spots.delete(list);
    else if(first) {
      // 还停在原处：Web A 存下的可能是更早的那个数，所以都算
      const same = old?.key === first.key && Math.abs(old.top - first.top) <= SLACK;
      const depths = [this.depth, height - top, ...same ? old.depths : []];
      this.spots.set(list, {key: first.key, top: first.top, depths: [Math.min(...depths), Math.max(...depths)], sunk: false});
    }
  }

  /** 刚打开：译文还没放上，人没动过，也没来过新消息。上次读到哪，这时要用，不能冲掉。 */
  private fresh(): boolean {
    return this.opening && this.untouched;
  }

  /** 停稳了。 */
  private readonly note = (): void => {
    const landed = this.onScreen(this.landed());
    if(landed) this.still = this.stay(landed);
    else if(!this.same()) this.still = null;
    if(!this.fresh()) this.mark();
    if(this.gap() <= SLACK && this.chat!.follows(0) && !this.squeezed()) this.arm();
  };

  private readonly onAnyScroll = (e: Event): void => {
    if(e.target === this.chat?.scroller) this.onScroll();
  };

  private readonly onScroll = (): void => {
    const {list, restores} = this.chat!, {returning} = this;
    const back = restores === 'offset' && !this.onScreen(this.landed()) && this.restored(returning, true);
    this.returning = null;
    if(back) {
      this.hold(back);
      this.spots.set(list, returning!);
    }
    const {top} = this.last, now = performance.now();
    this.track();
    // 改动译文引起的滚动，改完就记过位置了，不算人在滚
    if(now < this.movingUntil && this.last.top !== top) {
      this.movingUntil = now + NOTE_MS;
      this.still = null;
    }
    this.depth = this.last.height - this.last.top;
    // 随时可能切走，所以不等停下就记
    if(!this.fresh()) this.mark();
    clearTimeout(this.noteTimer);
    this.noteTimer = window.setTimeout(this.note, NOTE_MS);
  };

  /* ---------- 不让 Web A 误判 ---------- */

  /**
   * @param gap 插入之前离底部多远
   * @param grown 插入让内容变高了多少
   * @param held 原本在底部，但不想跟下去
   */
  private pad(content: HTMLElement, gap: number, grown: number, held: boolean): void {
    if(!this.pending) {
      // 高度变化的通知在画面刷新之前发出，先注册的先收到：轮到这里时它已经判断完了
      const sizes = new ResizeObserver(() => this.unpad());
      sizes.observe(content);
      this.pending = {gap, grown: 0, sizes};
    }
    const total = this.pending.grown += grown;
    const above = total - (this.gap() - this.pending.gap);
    // Web A 自己也刚加了内容：多半是在上方补载历史，还没来得及把画面移回原处。移完离底部又会近这么多
    const whole = this.seen && content.offsetHeight - this.seen;
    const loading = whole > total + SLACK && this.chat!.follows(0) && this.gap() - 2 * whole <= PAD;
    if(!held && !loading && (above <= 0 || this.pending.gap - above > PAD)) return;
    // 不写位置，它就紧跟在内容后面。写死了的话，Web A 这时要是给顶栏腾出一截空白，按「离底部多远」补偿就会算错
    this.blank.style.cssText = `position: absolute; width: 1px; height: ${Math.max(0, Math.ceil(total), whole) + PAD}px; overflow-anchor: none; pointer-events: none;`;
    // 不能直接放进滚动容器：Web A 会把它的每个子元素都当成切换动画里的一页
    content.after(this.blank);
  }

  private unpad(): void {
    this.pending?.sizes.disconnect();
    this.pending = null;
    this.blank.remove();
  }
}
