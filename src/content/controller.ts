/**
 * 总控：盯着页面上的消息，决定哪些要翻译、何时发给后台，并把译文放回原处。
 *
 * 页面随时会重建、回收消息元素，所以状态按「会话 id + 消息 id」保存，
 * 每次扫描都重新和页面对上，译文块丢了就补回去。
 */
import {call, isOrphaned, type Push} from '../shared/rpc';
import {guessLang, needsTranslation, replyLanguage, resolveLang, type Detector} from '../shared/languages';
import {
  CONFIG_ERRORS, type ApiErrorInfo, type ChatPrefs, type PublicSettings, type SummaryLine, type TranscriptLine
} from '../shared/types';
import type {Adapter, Chat, Message} from './adapters/types';
import {Block, type BlockState} from './block';
import {Panel} from './panel';
import {DraftBar} from './draft';
import {ScrollKeeper} from './scroll';
import {countLines, OWN} from './text';

type State =
  /** 还没轮到，或不需要翻译。 */
  | 'idle'
  | 'waiting'
  | 'done'
  /** 译文和原文一样，不必显示。 */
  | 'same'
  | 'failed';

interface Unit {
  msg: Message;
  state: State;
  /** 在等哪次请求，或译文是哪次请求给的。 */
  job: string;
  /** undefined：还没判断。 */
  lang: string | null | undefined;
  sure: boolean;
  translation: string;
  error: ApiErrorInfo | null;
  block: Block | null;
  /** 等译文时预留几行：和原来的译文一样多，没翻译过的就和原文一样多；0 表示还没量。 */
  lines: number;
  tries: number;
  /** 跳过缓存重新翻译。 */
  force: boolean;
  /** 上次被编辑的时间；0 表示没见过它变。 */
  editedAt: number;
  /** 接连被编辑了几次，从什么时候开始的。 */
  edits: number;
  editsSince: number;
  /** 在这之前先不翻译。 */
  readyAt: number;
}

interface Job {
  chatId: string;
  target: string;
  /** 什么时候发出的。 */
  sentAt: number;
  units: Map<string, Unit>;
  /** 已经收到的译文。同一条可能收到两次：先是模型思考时的草稿，以后一次为准。 */
  got: Map<string, string>;
  /** 发出时的设置是第几版。 */
  version: number;
}

/** 一批最多几条、多少字、跨多少行。一批太大，第一条译文就要等更久。 */
const BATCH = 10;
const BATCH_CHARS = 3000;
const BATCH_SPAN = 40;
/** 上下文里过长的消息只取开头。 */
const CONTEXT_CHARS = 600;
/** 留在内存里的译文、语言识别结果最多各这么多条。 */
const MEMORY = 5000;
/** 一次在末尾多出这么几条以内，才算是新消息；再多就是客户端在成页加载历史。 */
const ARRIVALS = 3;
/** 屏幕外这么多像素以内的也翻译，往回翻时译文已经准备好。 */
const NEARBY = 300;
const RETRY_DELAYS = [5_000, 20_000, 60_000];
/** 隔这么久没再改，之后的编辑就重新算起。 */
const EDITS_OVER = 180_000;
/** 新译文攒够这么多、并且安静了一会，就整理一次对话背景。 */
const SUMMARY_EVERY = 12;
const SUMMARY_QUIET = 20_000;
const SUMMARY_LINES = 40;

export class Controller {
  private adapter: Adapter | null = null;
  private settings: PublicSettings | null = null;
  private chat: Chat | null = null;
  private prefs: ChatPrefs | null = null;
  private readonly prefsCache = new Map<string, ChatPrefs>();

  private units = new Map<string, Unit>();
  private order: Unit[] = [];
  private readonly jobs = new Map<string, Job>();
  private readonly memory = new Map<string, string>();
  /** 被模型或服务商拒绝过的消息：重新打开对话时直接说明，不再白问一次。 */
  private readonly refused = new Map<string, ApiErrorInfo>();
  /** 每个人平时说什么语言，用来判断全是汉字或很短的消息。 */
  private readonly habits = new Map<string, Map<string, number>>();
  private readonly labels = new Map<string, string>();
  private readonly detected = new Map<string, {lang: string, reliable: boolean} | null>();

  /** 需要用户改设置才能好的错误：先停下，不再自动请求。 */
  private halt: ApiErrorInfo | null = null;
  /** 接口临时出错：连着错了几回，什么时候再试。 */
  private strikes = 0;
  private resumeAt = 0;
  /** 上次临时出错的时间；0 表示没出过错，或之后又通了。 */
  private failedAt = 0;
  /** 上次是被限流：没试过的消息也要等到点。 */
  private limited = false;
  /** 每个对话上次整理背景之后，又新翻译了几条。 */
  private readonly fresh = new Map<string, number>();
  private version = 0;

  private readonly panel: Panel;
  private readonly draft = new DraftBar(
    (lang) => this.savePrefs({draftLang: lang || undefined}),
    () => this.draftContext(),
    () => {
      const live = this.adapter?.chat();
      if(this.on && live && live.list === this.chat?.list) return this.adapter?.composer?.(live)?.editor;
      return undefined;
    }
  );
  private readonly keeper = new ScrollKeeper(() => this.order.map((unit) => unit.msg));
  private mutations: MutationObserver | null = null;
  private watched: HTMLElement | null = null;
  private sight: IntersectionObserver | null = null;
  private sightRoot: HTMLElement | null = null;
  private seen = new WeakSet<Element>();
  private visible = new Set<Element>();
  private scanTimer = 0;
  private pumpTimer = 0;
  private summaryTimer = 0;
  private heartbeat = 0;
  private jobCount = 0;
  private enteredAt = 0;

  constructor(private readonly adapters: readonly Adapter[]) {
    this.panel = new Panel({
      setOn: (on) => this.savePrefs({enabled: on}),
      setTarget: (lang) => this.savePrefs({targetLang: lang ?? undefined}),
      setNotes: (text) => this.savePrefs({notes: text}),
      setSummary: (text) => this.savePrefs({summary: text}),
      setConnection: (id) => void call('setActive', {id}).catch(() => {}),
      retranslate: () => this.retranslate(),
      retry: () => this.retry(),
      openOptions: () => void call('openOptions', null).catch(() => {})
    });
  }

  start(): void {
    chrome.runtime.onMessage.addListener((message: Push) => {
      if(message?.push === 'item') this.onItem(message);
      else if(message?.push === 'settings') this.applySettings(message.settings);
      else if(message?.push === 'chat') this.applyPrefs(message.chatId, message.prefs);
      return false;
    });
    document.addEventListener('visibilitychange', () => this.scheduleScan(0));
    this.heartbeat = window.setInterval(() => this.watch(), 1000);
    this.watch();
    void this.load();
  }

  /** 后台可能正在启动或更新，连不上就过一会再试。 */
  private async load(): Promise<void> {
    while(!this.settings && !isOrphaned()) {
      await call('hello', null).then(
        (settings) => this.settings ?? this.applySettings(settings),
        () => new Promise((resolve) => setTimeout(resolve, 2000))
      );
    }
  }

  /** 页面主体可能还没渲染、也可能被整个换掉，所以定时确认监听的还是当前那个。 */
  private watch(): void {
    if(isOrphaned()) return this.stop();
    const adapter = this.adapters.find((a) => a.root());
    const root = adapter?.root() ?? null;
    if(root === this.watched) return;
    this.mutations?.disconnect();
    this.adapter = adapter ?? null;
    this.watched = root;
    if(!root || !adapter) return this.leave();
    this.mutations = new MutationObserver((records) => this.onMutations(records));
    this.mutations.observe(root, {
      childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: adapter.attributes
    });
    this.scan();
  }

  /** 扩展被更新或移除：旧脚本已经连不上后台，清理干净，等用户刷新页面。 */
  private stop(): void {
    clearInterval(this.heartbeat);
    this.mutations?.disconnect();
    this.leave();
    this.adapter = null;
    this.panel.destroy();
  }

  private onMutations(records: MutationRecord[]): void {
    const isOwn = (node: Node) => node instanceof Element && node.hasAttribute(OWN);
    let relevant = false;
    for(const record of records) {
      if(record.type !== 'childList') {
        relevant = true;
        continue;
      }
      for(const node of record.addedNodes) {
        if(isOwn(node)) continue;
        relevant = true;
        // 重新渲染出来的消息如果已有译文，要赶在画面刷新之前补上，否则会闪
        if(node instanceof Element && this.adapter!.hasMessages(node)) return this.scan();
      }
      relevant ||= [...record.removedNodes].some((node) => !isOwn(node) || this.isMissing(node as Element));
    }
    if(relevant) this.scheduleScan(120);
  }

  /** 我们的译文块被页面删掉了，需要补回去。 */
  private isMissing(el: Element): boolean {
    return !el.isConnected && this.order.some((u) => u.block?.el === el);
  }

  private scheduleScan(delay: number): void {
    if(this.scanTimer) return;
    this.scanTimer = window.setTimeout(() => this.scan(), delay);
  }

  /* ---------- 对话与设置 ---------- */

  private get target(): string {
    return this.prefs?.targetLang ?? this.settings!.targetLang;
  }

  private get on(): boolean {
    return !!this.settings && !!this.chat && !!this.prefs && (this.prefs.enabled ?? this.settings.autoTranslate[this.chat.kind]);
  }

  private applySettings(settings: PublicSettings): void {
    const before = this.settings;
    this.settings = settings;
    this.version++;
    // 设置变了，之前的错误可能已经解决
    this.halt = settings.connections.length ? null : {kind: 'no_connection', message: '还没有填写接口'};
    this.strikes = this.resumeAt = 0;
    if(before && before.targetLang !== settings.targetLang && !this.prefs?.targetLang) this.forgetTranslations();
    // 换了接口：旧接口可能正卡着，没翻完的不再等它
    const switched = before && before.activeId !== settings.activeId;
    if(switched) this.jobs.clear();
    this.refused.clear();
    for(const unit of this.order) {
      if(unit.state === 'failed' || (switched && unit.state === 'waiting')) this.reset(unit);
    }
    this.scan();
  }

  private applyPrefs(chatId: string, prefs: ChatPrefs): void {
    this.prefsCache.set(chatId, prefs);
    // 关掉了：后台会停掉没做完的，不再等它们，也不算接口出错
    if(prefs.enabled === false) {
      for(const [id, job] of this.jobs) if(job.chatId === chatId) this.jobs.delete(id);
      for(const unit of this.units.values()) if(unit.state === 'waiting' && !this.jobs.has(unit.job)) this.reset(unit);
    }
    if(chatId !== this.chat?.id) return;
    const before = this.prefs && this.settings ? this.target : null;
    this.prefs = prefs;
    if(before !== null && before !== this.target) this.forgetTranslations();
    this.scan();
  }

  private savePrefs(patch: ChatPrefs): void {
    const chatId = this.chat?.id;
    if(!chatId) return;
    // 先在本地生效，界面不用等后台
    const next: ChatPrefs = {...this.prefs, ...patch};
    if(!next.notes) delete next.notes;
    if(!next.summary) delete next.summary;
    if(!next.targetLang) delete next.targetLang;
    this.applyPrefs(chatId, next);
    const wire = Object.fromEntries(Object.entries(patch).map(([k, v]) => [k, v ?? null]));
    void call('setChat', {chatId, patch: wire}).catch(() => {});
  }

  private enter(chat: Chat): void {
    this.leave();
    this.enteredAt = Date.now();
    this.chat = chat;
    this.prefs = this.prefsCache.get(chat.id) ?? null;
    void call('getChat', {chatId: chat.id}).then((prefs) => this.applyPrefs(chat.id, prefs), () => {});
  }

  private leave(): void {
    // 先关面板：没存完的背景说明要存到原来的对话里
    this.panel.setOpen(false);
    clearTimeout(this.summaryTimer);
    if(this.chat && (this.fresh.get(this.chat.id) ?? 0) >= SUMMARY_EVERY) this.summarize();
    this.keeper.leave(() => {
      this.draft.detach();
      for(const unit of this.units.values()) unit.block?.remove();
    });
    this.units.clear();
    this.order = [];
    this.labels.clear();
    this.chat = null;
    this.prefs = null;
    this.sight?.disconnect();
    this.sight = this.sightRoot = null;
    this.visible.clear();
    this.seen = new WeakSet();
  }

  /** 目标语言变了：当前显示的译文都不算数。 */
  private forgetTranslations(): void {
    for(const unit of this.units.values()) this.reset(unit);
  }

  private reset(unit: Unit): void {
    // 等新译文的时候保持原来那么高。先缩回去再撑开的话，上面的长消息会整条缩出屏幕，画面就回不到原处了
    if(unit.state === 'done') unit.lines = unit.block?.lines() || unit.lines;
    unit.state = 'idle';
    unit.job = '';
    unit.translation = '';
    unit.error = null;
    unit.tries = 0;
  }

  /* ---------- 扫描页面 ---------- */

  private scan(): void {
    clearTimeout(this.scanTimer);
    this.scanTimer = 0;
    if(!this.adapter || !this.settings) return;

    const chat = this.adapter.chat();
    if(!chat) {
      if(this.chat) this.leave();
      this.panel.button.remove();
      return;
    }
    if(chat.list !== this.chat?.list) this.enter(chat);
    this.chat = chat;
    this.keeper.attach(chat);
    this.watchSight(chat.scroller);
    this.adapter.mountButton(this.panel.button);

    const units = new Map<string, Unit>();
    let edited = false;
    this.order = [];
    for(const msg of this.adapter.messages(chat)) {
      // 过渡动画里，同一条消息可能同时出现两份
      if(units.has(msg.key)) continue;
      let unit = this.units.get(msg.key);
      if(!unit || unit.msg.text !== msg.text) {
        const now = Date.now();
        const goingOn = !!unit && now - unit.editedAt < EDITS_OVER;
        const edits = !unit ? 0 : goingOn ? unit.edits + 1 : 1;
        const editsSince = goingOn ? unit!.editsSince : now;
        edited ||= edits === 1;
        const guess = guessLang(msg.text);
        unit = {
          msg, state: 'idle', job: '', lang: guess.sure ? guess.lang : undefined, sure: guess.sure,
          translation: '', error: null, block: unit?.block ?? null, lines: 0, tries: 0, force: false,
          editedAt: unit ? now : 0, edits, editsSince, readyAt: now + quietAfter(edits, now - editsSince)
        };
        this.learnHabit(unit);
        this.adopt(unit);
      }
      unit.msg = msg;
      units.set(msg.key, unit);
      if(!msg.out && !this.seen.has(msg.box)) {
        this.seen.add(msg.box);
        this.sight!.observe(msg.box);
      }
      this.order.push(unit);
    }
    const added = this.additions(), arrived = added.length <= ARRIVALS ? added : [];
    if(added.length) this.keeper.arrive(added[0]!.msg, arrived.length > 0);
    // 滚出去、被删掉的消息：元素已经不在，记住的译文还在 memory 里
    for(const [key, unit] of this.units) {
      if(!units.has(key)) unit.block?.remove();
    }
    this.units = units;

    this.recall();
    // 新消息和刚编辑过的消息马上处理：等待动画要赶在客户端计算滚动终点之前放好，
    // 编辑过的也不会先缩回去再撑开
    if(arrived.length) {
      // 正在上面看旧消息的话，下面远处新来的等翻到了再说
      const edge = chat.scroller.getBoundingClientRect().bottom + NEARBY;
      for(const {msg} of arrived) if(msg.box.getBoundingClientRect().top < edge) this.visible.add(msg.box);
    }
    if(edited || arrived.length) this.pump();
    this.paint(this.order);
    this.refreshPanel();
    void this.judge().then(() => {
      this.paint(this.order);
      this.schedulePump(120);
    });
  }

  /** 对话打开之后，末尾多出来的消息。 */
  private additions(): Unit[] {
    // 刚打开时，历史消息也是一段段加进来的
    if(Date.now() - this.enteredAt < 1000) return [];
    let start = this.order.length;
    while(start > 0 && !this.units.has(this.order[start - 1]!.msg.key)) start--;
    return start > 0 ? this.order.slice(start) : [];
  }

  private memoryKey(unit: Unit): string {
    return `${unit.msg.key}|${this.target}|${unit.msg.text}`;
  }

  /** 之前翻译过的直接拿来用。 */
  private recall(): void {
    if(!this.prefs) return;
    for(const unit of this.order) {
      if(unit.state !== 'idle' || unit.force || unit.msg.out) continue;
      const key = this.memoryKey(unit), text = this.memory.get(key), refusal = this.refused.get(key);
      if(text !== undefined) this.settle(unit, text);
      else if(refusal) this.fail(unit, refusal);
    }
  }

  /** 滚出去又回来、换了对话又切回来：之前的请求可能还在进行，接着等它，不再发一次。 */
  private adopt(unit: Unit): void {
    if(!this.prefs) return;
    const {key, text} = unit.msg;
    for(const [id, job] of this.jobs) {
      if(job.target !== this.target || job.got.has(key) || job.units.get(key)?.msg.text !== text) continue;
      job.units.set(key, unit);
      unit.state = 'waiting';
      unit.job = id;
      return;
    }
  }

  private remember(key: string, text: string): void {
    this.memory.delete(key);
    this.memory.set(key, text);
    if(this.memory.size > MEMORY) this.memory.delete(this.memory.keys().next().value!);
  }

  private settle(unit: Unit, text: string): void {
    const plain = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();
    unit.translation = text;
    unit.error = null;
    unit.tries = 0;
    unit.force = false;
    unit.state = plain(text) === plain(unit.msg.text) ? 'same' : 'done';
  }

  private view(unit: Unit): BlockState | null {
    if(!this.on || unit.msg.out || unit.msg.busy || this.readable(unit)) return null;
    switch(unit.state) {
      case 'done':
        return {kind: 'text', text: unit.translation, veiled: unit.msg.spoiler};
      case 'failed':
        return {kind: 'error', info: unit.error!};
      case 'same':
        return null;
      default: {
        // 屏幕外还没轮到的也先占好位置，翻到时内容才不会被突然撑开
        const live = unit.state === 'waiting';
        if(!live && (this.halt || unit.lang === undefined)) return null;
        unit.lines ||= countLines(unit.msg.anchor);
        return {kind: 'pending', live, lines: unit.lines};
      }
    }
  }

  /** 先把要显示什么都算好，再一起改页面，免得反复排版。 */
  private paint(units: readonly Unit[]): void {
    const work: (() => boolean)[] = [];
    // 输入框和译文会一起改变列表高度，尤其是返回旧对话时，要放好两者再恢复阅读位置。
    if(units === this.order && this.chat && this.settings) {
      const slot = this.on ? this.adapter?.composer?.(this.chat) : null;
      this.draft.update(this.chat, slot ?? null, replyLanguage(this.order, this.target), this.prefs?.draftLang, (change) => work.push(change));
    }
    for(const unit of units) {
      const view = this.view(unit);
      if(!view) {
        if(unit.block?.el.isConnected) work.push(() => unit.block!.remove());
        continue;
      }
      const block = unit.block ??= new Block();
      block.onRetry = () => this.retry(unit);
      work.push(() => {
        const changed = block.show(view);
        return block.mountAfter(unit.msg.anchor) || changed;
      });
    }
    if(work.length) this.keeper.change(() => work.map((run) => run()).includes(true));
  }

  private refreshPanel(): void {
    if(!this.settings || !this.chat) return;
    this.panel.update({
      settings: this.settings,
      prefs: this.prefs ?? {},
      on: this.on,
      busy: this.jobs.size > 0,
      error: this.on ? this.halt : null
    });
  }

  /* ---------- 哪些需要翻译 ---------- */

  private who(unit: Unit): string {
    if(unit.msg.out) return 'me';
    if(this.chat!.kind === 'private') return 'them';
    const sender = unit.msg.sender ?? '?';
    let label = this.labels.get(sender);
    if(!label) this.labels.set(sender, label = `S${this.labels.size + 1}`);
    return label;
  }

  private draftContext(): TranscriptLine[] {
    const n = this.settings?.contextSize;
    if(!n) return [];
    return this.order.filter((u) => !u.msg.busy && !isRefused(u)).slice(-n)
      .map((unit) => ({who: this.who(unit), text: clip(unit.msg.text, CONTEXT_CHARS)}));
  }

  private habitKey(unit: Unit): string {
    return unit.msg.out ? 'me' : `${this.chat!.id}/${unit.msg.sender ?? ''}`;
  }

  private learnHabit(unit: Unit): void {
    if(!unit.sure || !unit.lang || unit.lang === 'und') return;
    const key = this.habitKey(unit);
    let counts = this.habits.get(key);
    if(!counts) this.habits.set(key, counts = new Map());
    counts.set(unit.lang, (counts.get(unit.lang) ?? 0) + 1);
  }

  private habit(unit: Unit): string | null {
    const counts = this.habits.get(this.habitKey(unit));
    let best: string | null = null, most = 0;
    for(const [lang, n] of counts ?? []) {
      if(n > most) [best, most] = [lang, n];
    }
    return best;
  }

  private readonly detect: Detector = async(text) => {
    let result = this.detected.get(text);
    if(result === undefined) {
      const {isReliable, languages} = await chrome.i18n.detectLanguage(text);
      const top = languages[0];
      result = top ? {lang: top.language, reliable: isReliable} : null;
      if(this.detected.size >= MEMORY) this.detected.clear();
      this.detected.set(text, result);
    }
    return result;
  };

  /** 判断还没有定论的消息是什么语言。看得到的消息多了，之前拿不准的可能就能确定。 */
  private async judge(): Promise<void> {
    for(const unit of this.order) {
      // 直接用了旧译文、或接着等旧请求的，也要判断一次：不然不知道它是不是已经看得懂、该收起来
      if(unit.msg.out || unit.sure || (unit.state !== 'idle' && unit.lang !== undefined)) continue;
      const {lang, sure} = await resolveLang(unit.msg.text, this.habit(unit), this.detect).catch(() => ({lang: 'und', sure: false}));
      unit.lang = lang;
      if(sure && !unit.sure) {
        unit.sure = true;
        this.learnHabit(unit);
      }
    }
  }

  /** 是看得懂的语言，或没有可翻译的内容。先翻译了、后来才在设置里勾上的语言也算，译文会收起来。 */
  private readable(unit: Unit): boolean {
    return unit.lang !== undefined && !unit.force && !needsTranslation(unit.lang, this.settings!.readLangs, this.target);
  }

  private wants(unit: Unit): boolean {
    return unit.state === 'idle' && !unit.msg.out && !unit.msg.busy && unit.readyAt <= Date.now() && this.visible.has(unit.msg.box) &&
      (unit.force || (unit.lang !== undefined && !this.readable(unit)));
  }

  /* ---------- 发送 ---------- */

  private watchSight(scroller: HTMLElement): void {
    if(this.sightRoot === scroller) return;
    this.sight?.disconnect();
    this.visible.clear();
    this.seen = new WeakSet();
    this.sightRoot = scroller;
    this.sight = new IntersectionObserver((entries) => {
      for(const {target, isIntersecting} of entries) {
        if(isIntersecting) this.visible.add(target);
        else this.visible.delete(target);
      }
      this.schedulePump(120);
    }, {root: scroller, rootMargin: `${NEARBY}px 0px`});
  }

  private schedulePump(delay: number): void {
    clearTimeout(this.pumpTimer);
    this.pumpTimer = window.setTimeout(() => this.pump(), delay);
  }

  private pump(): void {
    if(!this.on || this.halt || document.hidden) return;
    // 接口断断续续时，没试过的消息不用陪着等那么久
    const untried = !this.limited && this.order.some((unit) => this.wants(unit) && !unit.tries);
    const wait = Math.min(this.resumeAt, untried ? this.failedAt + RETRY_DELAYS[0]! : Infinity) - Date.now();
    if(wait > 0) return this.schedulePump(wait);
    while(this.jobs.size < this.settings!.concurrency) {
      const batch = this.nextBatch();
      if(!batch.length) break;
      this.send(batch);
    }
    this.refreshPanel();
    const later = this.order.filter((u) => u.state === 'idle' && u.readyAt > Date.now()).map((u) => u.readyAt);
    if(later.length) this.schedulePump(Math.min(...later) - Date.now() + 10);
  }

  /** 从最新的开始取：打开对话时，先看到的是最下面几条。 */
  private nextBatch(): Unit[] {
    const batch: Unit[] = [];
    let chars = 0, last = -1;
    for(let i = this.order.length - 1; i >= 0 && batch.length < BATCH; i--) {
      if(last >= 0 && last - i >= BATCH_SPAN) break;
      const unit = this.order[i]!;
      if(!this.wants(unit)) continue;
      // 强制重译和普通翻译不混在一批
      if(batch.length && (chars + unit.msg.text.length > BATCH_CHARS || unit.force !== batch[0]!.force)) break;
      if(last < 0) last = i;
      chars += unit.msg.text.length;
      batch.unshift(unit);
    }
    return batch;
  }

  private send(batch: Unit[]): void {
    const chat = this.chat!, target = this.target;
    const inBatch = new Set(batch);
    const from = Math.max(0, this.order.indexOf(batch[0]!) - this.settings!.contextSize);
    const to = this.order.indexOf(batch[batch.length - 1]!);
    // 上下文设成 0 条：除了要翻译的消息本身，什么都不发
    const bare = !this.settings!.contextSize;
    // 被拒绝过的消息不放进上下文，否则之后每条都会跟着被拒绝
    const lines = this.order.slice(from, to + 1).filter((u) => inBatch.has(u) || (!bare && !isRefused(u))).map((unit): TranscriptLine => {
      const {text, quote, key} = unit.msg;
      const mine = inBatch.has(unit);
      return {
        who: this.who(unit),
        text: mine ? text : clip(text, CONTEXT_CHARS),
        ...(quote && !bare && {quote: clip(quote, 200)}),
        ...(mine && {key})
      };
    });

    const jobId = `${Date.now().toString(36)}-${++this.jobCount}`;
    const force = batch[0]!.force;
    const job: Job = {chatId: chat.id, target, sentAt: Date.now(), version: this.version, units: new Map(batch.map((u) => [u.msg.key, u])), got: new Map()};
    this.jobs.set(jobId, job);
    for(const unit of batch) {
      unit.state = 'waiting';
      unit.job = jobId;
    }
    this.paint(batch);

    call('translate', {jobId, chatId: chat.id, kind: chat.kind, target, lines, force}).then(
      (result) => {
        // 取消通知可能比设置变更先到。释放名额，等页面用新设置重新判断
        if(!result) {
          if(!this.jobs.delete(jobId)) return;
          for(const unit of this.order) if(unit.state === 'waiting' && unit.job === jobId) this.reset(unit);
          this.schedulePump(250);
          return;
        }
        const {items, failed} = result;
        for(const [key, text] of Object.entries(items)) this.onItem({jobId, key, text, cached: true});
        this.finish(jobId, failed, null);
      },
      (err: {info?: ApiErrorInfo}) => this.finish(jobId, {}, err.info ?? {kind: 'internal', message: '扩展内部出错', detail: String(err)})
    );
  }

  private onItem({jobId, key, text, cached}: {jobId: string, key: string, text: string, cached: boolean}): void {
    const job = this.jobs.get(jobId);
    const unit = job?.units.get(key);
    if(!job || !unit || job.got.get(key) === text) return;
    if(!cached && !job.got.has(key)) this.countFresh(job.chatId);
    job.got.set(key, text);
    this.remember(`${key}|${job.target}|${unit.msg.text}`, text);
    // 出错之后才发出的请求有了结果，才说明接口又通了
    if(!cached && this.failedAt && job.sentAt > this.failedAt) this.recover();
    // 等待期间对话换了、消息被编辑了、或改成在等别的请求了，就只记住，不显示
    if(this.units.get(key) !== unit || unit.job !== jobId) return;
    this.settle(unit, text);
    this.paint([unit]);
  }

  private finish(jobId: string, failed: Record<string, ApiErrorInfo>, error: ApiErrorInfo | null): void {
    const job = this.jobs.get(jobId);
    if(!job) return;
    this.jobs.delete(jobId);

    const left = this.order.filter((unit) => unit.state === 'waiting' && unit.job === jobId);
    const errors = left.map((unit) => error ?? failed[unit.msg.key] ?? {kind: 'bad_output', message: '没有收到译文'} as ApiErrorInfo);
    const config = errors.find((e) => CONFIG_ERRORS.has(e.kind));
    if(job.version !== this.version) {
      // 等待期间改过设置，旧设置下的失败不算数
      for(const unit of left) this.reset(unit);
    } else if(config) {
      // 同一个原因会让每条都失败：只在最新一条下面说明，其余等问题解决后自动继续
      this.halt = config;
      for(const unit of left) this.fail(unit, config);
      const told = this.order.filter((unit) => unit.error && CONFIG_ERRORS.has(unit.error.kind));
      for(const unit of told.slice(0, -1)) this.reset(unit);
    } else {
      left.forEach((unit, i) => this.fail(unit, errors[i]!));
      this.backOff(errors);
    }

    this.paint(this.order);
    this.schedulePump(0);
    this.refreshPanel();
  }

  private fail(unit: Unit, error: ApiErrorInfo): void {
    unit.state = 'failed';
    unit.error = error;
    if(isRefused(unit)) this.refused.set(this.memoryKey(unit), error);
  }

  /** 限流、断线、服务出错：过一会自动重试，间隔逐次拉长，三次后等接口恢复，或用户点「重试」。 */
  private backOff(errors: readonly ApiErrorInfo[]): void {
    if(!errors.some(isTransient)) return;
    this.failedAt = Date.now();
    this.limited = errors.some((e) => e.kind === 'rate_limit');
    // 同时发出的几批多半一起失败，只算一次
    if(this.resumeAt <= Date.now()) {
      this.resumeAt = Date.now() + RETRY_DELAYS[Math.min(this.strikes, RETRY_DELAYS.length - 1)]!;
      this.strikes++;
    }
    window.setTimeout(() => this.revive(RETRY_DELAYS.length), this.resumeAt - Date.now());
  }

  /** @param most 每条最多自动重试几次 */
  private revive(most: number): void {
    for(const unit of this.order) {
      if(unit.state !== 'failed' || !unit.error || !isTransient(unit.error) || unit.tries >= most) continue;
      unit.tries++;
      unit.state = 'idle';
      unit.error = null;
    }
    this.schedulePump(0);
  }

  /** 接口又通了：刚才没翻成的马上再试一次，不用等到点，也不用人一条条去点。 */
  private recover(): void {
    this.strikes = this.resumeAt = this.failedAt = 0;
    this.revive(RETRY_DELAYS.length + 1);
  }

  /** 点了某条的「重试」，或面板里的「重试」。 */
  private retry(unit?: Unit): void {
    this.halt = null;
    this.strikes = this.resumeAt = 0;
    for(const u of unit ? [unit] : this.order) {
      if(u.state === 'failed') this.reset(u);
    }
    if(unit) unit.force = true;
    this.pump();
    this.paint(this.order);
  }

  private retranslate(): void {
    this.halt = null;
    this.strikes = this.resumeAt = 0;
    for(const unit of this.order) {
      if(unit.msg.out || this.readable(unit) || !this.visible.has(unit.msg.box) || !['done', 'same', 'failed'].includes(unit.state)) continue;
      this.memory.delete(this.memoryKey(unit));
      this.reset(unit);
      unit.force = true;
    }
    this.pump();
    this.paint(this.order);
  }

  /* ---------- 整理背景 ---------- */

  private countFresh(chatId: string): void {
    if(!this.settings?.autoSummary) return;
    const count = (this.fresh.get(chatId) ?? 0) + 1;
    this.fresh.set(chatId, count);
    if(chatId !== this.chat?.id) return;
    clearTimeout(this.summaryTimer);
    if(count >= SUMMARY_EVERY) this.summaryTimer = window.setTimeout(() => this.summarize(), SUMMARY_QUIET);
  }

  private summarize(): void {
    if(!this.chat || !this.on || this.halt || !this.settings?.autoSummary) return;
    this.fresh.delete(this.chat.id);
    const lines = this.order.filter((u) => !u.msg.busy && !isRefused(u)).slice(-SUMMARY_LINES).map((unit): SummaryLine => ({
      who: this.who(unit),
      text: clip(unit.msg.text, CONTEXT_CHARS),
      ...(unit.state === 'done' && {translation: clip(unit.translation, CONTEXT_CHARS)})
    }));
    // 整理失败不影响翻译，下次攒够了再来
    void call('summarize', {chatId: this.chat.id, kind: this.chat.kind, lines}).catch(() => {});
  }
}

/**
 * 第一次编辑马上重新翻译。改了又改的（机器人边生成边改、行情播报），等它停下来再翻译，
 * 改得越久等得越久，免得每改一次就花一次钱。
 */
const quietAfter = (edits: number, elapsed: number): number =>
  edits < 2 ? 0 : Math.min(60_000, Math.max(elapsed / 4, Math.min(edits - 1, 3) * 1500));

const isTransient = (e: ApiErrorInfo): boolean => ['rate_limit', 'server', 'network', 'timeout', 'internal'].includes(e.kind);
const isRefused = (unit: Unit): boolean => unit.error?.kind === 'refusal';
/** 不把表情符号切成两半。 */
const clip = (text: string, max: number): string => text.length > max ? text.slice(0, max).replace(/[\ud800-\udbff]$/, '') + '…' : text;
