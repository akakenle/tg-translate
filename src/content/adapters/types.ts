import type {ChatKind} from '../../shared/types';

export interface Chat {
  /** 对方（或群、频道）的 id，两个网页版里私聊的 id 相同。 */
  id: string;
  /** 哪一份列表：同一个对话可能有好几份（各个话题、置顶消息），各记各的位置。 */
  list: string;
  kind: ChatKind;
  /** 消息列表所在的滚动容器。 */
  scroller: HTMLElement;
  /** 客户端盯着它的高度变化来决定要不要滚到底（只有 Web A 这样），见 ScrollKeeper。 */
  content?: HTMLElement | null;
  /** 列表里的每一条，从上到下，没有文字的也算。 */
  items(): Iterable<[key: string, el: HTMLElement]>;
  /** 切回来时怎么恢复上次的位置：把当时最上面那条放回原处，有未读也一样（Web K）；还是按当时离底部多远（Web A）。 */
  restores: 'item' | 'offset';
  /** 离底部这么远时来了新消息，客户端会不会自己滚到底。下面还有没加载的消息时不会。 */
  follows(gap: number): boolean;
  /** 窗口不在前台时来了新消息，客户端最多滚到其中第一条碰到屏幕顶端，等人回来从那里读起（只有 Web A 这样）。 */
  waits: boolean;
  /** 第一条未读，或它上面的分隔线。 */
  firstUnread(): HTMLElement | null;
  /** 顶栏盖在列表上面，盖住了多高。 */
  covered(): number;
  /** 客户端刚跳到的那条消息，会标亮一两秒。 */
  focused(): HTMLElement | null;
}

export interface Message {
  /** 会话 id + 消息 id，编辑后不变。 */
  key: string;
  /** 自己发的。 */
  out: boolean;
  /** 群里的发送者 id；私聊为 null。 */
  sender: string | null;
  text: string;
  /** 被回复的那条消息的摘录。 */
  quote: string;
  /** 原文里有「防剧透」，译文也要先遮住。 */
  spoiler: boolean;
  /** 暂时别碰：客户端自带翻译正在工作，或机器人还在逐字输出。 */
  busy: boolean;
  /** 用来判断是否在屏幕上的元素。 */
  box: HTMLElement;
  /** 译文块应当紧跟在它后面。 */
  anchor: Element;
}

/** 不同网页版的页面结构都收在这一层，其余代码不直接接触页面的选择器。 */
export interface Composer {
  editor: HTMLElement;
  /** 在原生输入行之前插入翻译框。 */
  before: HTMLElement;
  /** Web K 只为原生输入框留空，要另留出翻译框的高度。Web A 会量整个页脚。 */
  spacer?: HTMLElement | null;
}

export interface Adapter {
  name: 'k' | 'a';
  /** 需要监听变化的区域；页面还没渲染好时为 null。 */
  root(): HTMLElement | null;
  /** 需要监听的属性。 */
  attributes: string[];
  /** 当前打开的对话；没有打开、或不该翻译（如官方通知）时为 null。 */
  chat(): Chat | null;
  composer?(chat: Chat): Composer | null;
  /** 按时间顺序列出已渲染的消息。 */
  messages(chat: Chat): Message[];
  /** 判断新加入的节点里有没有消息，决定是否要立刻处理。 */
  hasMessages(node: Element): boolean;
  /** 把按钮放进对话顶栏；没有顶栏时返回 false。 */
  mountButton(button: HTMLElement): boolean;
}
