/** Telegram Web K（web.telegram.org/k/）。选择器依据 tweb 源码，只用全局类名和 data 属性，不碰会变的哈希类名。 */
import {readText, type TextRules} from '../text';
import type {Adapter, Chat, Message} from './types';

const ACTIVE = '#column-center .chats-container > .chat.active';
const SOURCE = '[data-message-text-source]';
/** 切走时它记住最上面露出来的那个气泡，切回来再放回原处。它自己也是这样挑的。 */
const ITEM = '.bubble[data-mid]:not(.is-date,.is-sponsored,.botforum-new-topic-bubble)';

const RULES: TextRules = {
  skip: '.time,.clearfix,.code-header,.tgico,canvas,svg,button,.text-highlight-overlay,reactions-element,.reply-summary,.message-spoiler-overlay',
  atom: (el) => {
    const data = (el as HTMLElement).dataset;
    if('inlineMath' in data || 'blockMath' in data) return data.source ?? null;
    return data.originalText ?? data.stickerEmoji ?? (el.tagName === 'IMG' ? el.getAttribute('alt') ?? '' : null);
  },
  block: 'pre,blockquote'
};

/** 官方通知（登录验证码）和验证码机器人：内容敏感，完全不碰。 */
const NEVER = new Set(['777000', '489000']);

/** 每个对话窗口正常打开时是哪个对话。从消息里点开别人会再叠一个窗口，返回后原来那个还在，所以分开记。 */
const homes = new WeakMap<Element, Pick<Chat, 'id' | 'kind'>>();
/** 从别的对话里搜出来的列表。Web K 每换一份列表都会新建这个元素。 */
const foundElsewhere = new WeakSet<Element>();

export const webK: Adapter = {
  name: 'k',
  attributes: ['data-mid', 'data-source-revision', 'class'],

  root: () => document.getElementById('column-center'),

  chat() {
    const el = document.querySelector<HTMLElement>(ACTIVE);
    const scroller = el?.querySelector<HTMLElement>('.bubbles-scrollable');
    const inner = scroller?.querySelector<HTMLElement>(':scope > .bubbles-inner');
    if(!el || !scroller || !inner) return null;
    if(['scheduled', 'logs', 'stories', 'welcome', 'news'].includes(el.dataset.type ?? '')) return null;

    const bubbles = inner.querySelectorAll<HTMLElement>('.bubble[data-mid][data-peer-id]');
    const avatar = el.querySelector<HTMLElement>('.topbar .person-avatar[data-peer-id]')?.dataset;
    const last = bubbles[bubbles.length - 1]?.dataset.peerId;
    // 点 #话题标签 搜索时，顶栏没有头像，用搜索之前的那个对话
    const searched = !avatar && el.dataset.type === 'chat' ? homes.get(el) : null;
    // 其余以消息自己的归属为准。例外是由普通群升级来的超级群：升级前的消息还记在旧群名下，顶栏上的才是现在的群
    const id = searched?.id ?? (last?.startsWith('-') && avatar?.peerId?.startsWith('-') ? avatar.peerId : last ?? avatar?.peerId);
    if(!id || NEVER.has(id)) {
      homes.delete(el);
      return null;
    }
    // 选了「我的消息」或「公开帖子」：列表里是别的对话的消息。不能看 aria-selected，它在什么都没选时也标着第一项
    const elsewhere = el.querySelector('.topbar-search-left-search-types > .active:not(:first-child)');
    // 顶栏有头像，说明已经换到普通的对话，只是搜索栏还没消失
    if(elsewhere && !avatar) foundElsewhere.add(inner);
    // 再点回「这个对话」：服务器回应之前，屏幕上仍是刚才那份列表。
    // 不能靠里面有几个对话来认：升级来的群，旧群的消息也在同一份列表里；搜出来的一整页也可能都是同一个频道的
    if(elsewhere || foundElsewhere.has(inner)) return null;

    const likeGroup = inner.classList.contains('is-chat');
    // 正数 id 却按群显示的是「收藏夹」和「回复」，不是和人聊天，按频道处理（默认不翻译）。搜索时这个标记可能是错的
    const kind = searched?.kind ?? (inner.classList.contains('is-broadcast') || (likeGroup && !id.startsWith('-')) ? 'channel' :
      likeGroup || id.startsWith('-') ? 'group' : 'private');
    if(avatar) homes.set(el, {id, kind});
    return {
      // 切换话题时滚动容器不变，只有顶栏的头像标着是哪个话题，它和消息同时换。置顶消息的列表没有头像
      id, list: [id, el.dataset.type, avatar?.peerId, avatar?.threadId].join('_'), kind, scroller,
      *items() {
        for(const el of scroller.querySelectorAll<HTMLElement>(ITEM)) yield [`${el.dataset.peerId}_${el.dataset.mid}`, el];
      },
      restores: 'item',
      // 它自己的标记：离底部不到 300 像素，而且下面的都加载了
      follows: () => !!scroller.closest('.bubbles')?.classList.contains('scrolled-down'),
      waits: false,
      firstUnread: () => inner.querySelector<HTMLElement>('.bubble.is-first-unread'),
      // 盖住多高，就有一个多高的占位元素
      covered: () => scroller.querySelector<HTMLElement>(':scope > .bubbles-padding-top')?.offsetHeight ?? 0,
      focused: () => inner.querySelector<HTMLElement>('.bubble.is-highlighted')
    };
  },

  composer(chat) {
    const before = chat.scroller.closest(ACTIVE)?.querySelector<HTMLElement>(
      '.chat-input-main:not(.is-selecting,.is-recording) > .chat-input-main-container:not(.is-centering)'
    );
    const editor = before?.querySelector<HTMLElement>('.new-message-wrapper .input-message-input[contenteditable="true"]');
    const spacer = chat.scroller.querySelector<HTMLElement>(':scope > .bubbles-padding-bottom');
    return before && editor ? {before, editor, spacer} : null;
  },

  messages(chat) {
    const out: Message[] = [];
    const bubbles = chat.scroller.querySelectorAll<HTMLElement>(':scope > .bubbles-inner .bubble[data-mid]:not(.service,.is-sponsored)');
    for(const bubble of bubbles) {
      if(NEVER.has(bubble.dataset.peerId ?? '')) continue;
      for(const source of bubble.querySelectorAll<HTMLElement>(SOURCE)) {
        // 编辑消息时的过渡动画会放一份旧内容的副本，标着 inert，不是真的消息
        const copy = source.closest('[inert]');
        if(copy && bubble.contains(copy)) continue;
        const message = readMessage(bubble, source, chat);
        if(message) out.push(message);
      }
    }
    return out;
  },

  hasMessages: (node) => node.matches(SOURCE) || !!node.querySelector(SOURCE),

  mountButton(button) {
    const tools = document.querySelector<HTMLElement>(`${ACTIVE} > .topbar .chat-utils`);
    if(!tools) return false;
    if(button.parentElement !== tools) tools.prepend(button);
    return true;
  }
};

function readMessage(bubble: HTMLElement, source: HTMLElement, chat: Chat): Message | null {
  const box = source.closest<HTMLElement>('.message') ?? source.parentElement;
  if(!box || !bubble.contains(box)) return null;

  const owner = source.closest<HTMLElement>('[data-mid]');
  // 相册的说明文字属于其中某一张，由 data-text-mid 指出
  const mid = owner === bubble ? bubble.dataset.textMid ?? bubble.dataset.mid! : owner?.dataset.mid ?? bubble.dataset.mid!;
  const text = readText(source, RULES);
  if(!text) return null;

  // 文件的说明文字和时间在同一个元素里，译文要放在两者之间；其他消息放在正文元素后面
  const anchor = source.matches('.document-message') ?
    [...source.children].find((c) => c.matches('[data-source-revision]') || c.querySelector('[data-source-revision]')) :
    source;
  if(!anchor) return null;

  return {
    key: `${bubble.dataset.peerId ?? chat.id}_${mid}`,
    out: bubble.classList.contains('is-out'),
    sender: chat.kind === 'private' ? null : senderOf(bubble),
    text,
    quote: bubble.querySelector('.reply .reply-subtitle')?.textContent?.trim() ?? '',
    spoiler: !!source.querySelector('.spoiler'),
    // 临时 id 带小数：正在发送，或机器人正在逐字输出
    busy: !Number.isInteger(Number(mid)) || !!source.querySelector('.text-loading'),
    box,
    anchor
  };
}

function senderOf(bubble: HTMLElement): string | null {
  const group = bubble.closest('.bubbles-group');
  return group?.querySelector<HTMLElement>(':scope > .bubbles-group-avatar-container .bubbles-group-avatar[data-peer-id]')?.dataset.peerId ??
    group?.querySelector<HTMLElement>('.bubble-content > .name[data-peer-id]')?.dataset.peerId ??
    null;
}
