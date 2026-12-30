/** Telegram Web A（web.telegram.org/a/）。选择器依据 telegram-tt 源码，只用全局类名和 data 属性。 */
import {readText, type TextRules} from '../text';
import type {Adapter, Chat, Message} from './types';

const SLIDE = '#MiddleColumn .Transition_slide';

const RULES: TextRules = {
  skip: '.code-overlay,.code-title,[data-rich-copy-ignore],[aria-hidden="true"],canvas,svg,button',
  atom: (el) => {
    const data = (el as HTMLElement).dataset;
    return data.textContent ?? data.source ?? data.alt ?? (el.tagName === 'IMG' ? el.getAttribute('alt') ?? '' : null);
  },
  block: '.CodeBlock,pre,blockquote,[data-rich-block-type]'
};

const NEVER = new Set(['777000', '489000']);

const activeList = (): HTMLElement | null =>
  document.querySelector<HTMLElement>(`${SLIDE}-active > .MessageList`) ??
  document.querySelector<HTMLElement>(`${SLIDE}-to > .MessageList`);

/** 列表显示的是哪个对话、哪个话题；不该翻译的返回 null。 */
function identify(list: HTMLElement): {id: string, thread: string} | null {
  // 列表自己标着「对话_话题_类型」，和内容同时更新：译文可以赶在它恢复滚动位置之前放好
  const mark = /^(-?\d+)_(.+)_([a-z]+)$/.exec(list.dataset.listKey ?? '');
  if(mark) return mark[3] === 'thread' ? {id: mark[1]!, thread: mark[2]!} : null;
  const hash = /^#(-?\d+)(?:_(.+))?$/.exec(location.hash);
  if(!hash || /(?:^|_)(?:pinned|scheduled)$/.test(hash[2] ?? '')) return null;
  return {id: hash[1]!, thread: hash[2] ?? MAIN};
}

/** 不属于任何话题的主对话。 */
const MAIN = '-1';

/** 见过没有浏览量的消息，肯定是群。记下来，免得翻到一屏全是转发的帖子时又当成频道。 */
const groups = new Set<string>();

/** 显示作者头像的频道，列表上没有标记，只能看消息：频道里每条都有浏览量，群里只有转发来的才有。 */
function isAllPosts(list: HTMLElement, key: string): boolean {
  if(groups.has(key)) return false;
  const metas = [...list.querySelectorAll('.Message:not(.own) .MessageMeta')];
  if(metas.every((meta) => meta.querySelector('.message-views'))) return metas.length > 0;
  groups.add(key);
  return false;
}

export const webA: Adapter = {
  name: 'a',
  attributes: ['data-message-id', 'class'],

  root: () => document.getElementById('MiddleColumn'),

  chat() {
    const list = activeList();
    const found = list && identify(list);
    if(!found || NEVER.has(found.id)) return null;
    const {id, thread} = found;

    // 顶栏对不上，说明正在切换对话（地址栏比界面晚一拍更新）。切换动画里，顶栏会同时有新旧两份
    const heads = [...document.querySelectorAll<HTMLElement>('#MiddleColumn .MiddleHeader .ChatInfo .Avatar[data-peer-id]')];
    const shown = heads.find((el) => el.dataset.peerId === id);
    if(thread === MAIN && heads.length && !shown) return null;

    const saved = !!shown?.classList.contains('saved-messages');
    const kind = saved || (id.startsWith('-') && (list.classList.contains('no-avatars') || isAllPosts(list, `${id}_${thread}`))) ? 'channel' :
      id.startsWith('-') ? 'group' : 'private';
    return {
      id, list: `${id}_${thread}`, kind, scroller: list,
      content: list.querySelector<HTMLElement>('.messages-container'),
      *items() {
        for(const el of list.querySelectorAll<HTMLElement>('.message-list-item[data-message-id]')) yield [el.dataset.messageId!, el];
      },
      restores: 'offset',
      follows: (gap) => gap <= 50 && !!list.querySelector('.list-bottom-marker'),
      waits: true,
      firstUnread: () => list.querySelector<HTMLElement>('.unread-divider'),
      covered() {
        // 顶栏，和它下面的置顶消息
        const covers = [...document.querySelectorAll('#MiddleColumn .MiddleHeader, #MiddleColumn .MiddleHeaderPanesIsland > *')];
        return Math.max(0, ...covers.map((cover) => cover.getBoundingClientRect().bottom)) - list.getBoundingClientRect().top;
      },
      focused: () => list.querySelector<HTMLElement>('.Message.focused')
    };
  },

  composer(chat) {
    const before = chat.scroller.parentElement?.querySelector<HTMLElement>(':scope > .middle-column-footer > .Composer.is-chat-composer.shown');
    const editor = before?.querySelector<HTMLElement>('#editable-message-text[contenteditable="true"]');
    return before && editor && !chat.scroller.classList.contains('select-mode-active') ? {before, editor} : null;
  },

  messages(chat) {
    const out: Message[] = [];
    for(const el of chat.scroller.querySelectorAll<HTMLElement>('.Message[data-message-id]')) {
      const message = readMessage(el, chat);
      if(message) out.push(message);
    }
    return out;
  },

  hasMessages: (node) => node.matches('.Message') || !!node.querySelector('.Message'),

  mountButton(button) {
    const tools = document.querySelector<HTMLElement>('#MiddleColumn .MiddleHeader .HeaderActions');
    if(!tools) return false;
    if(button.parentElement !== tools) tools.prepend(button);
    return true;
  }
};

function readMessage(el: HTMLElement, chat: Chat): Message | null {
  const source = el.querySelector<HTMLElement>('.text-content > .message-text-content') ??
    el.querySelector('.text-content [data-rich-copy-root]')?.closest<HTMLElement>('.text-content > *');
  if(!source) return null;
  const text = readText(source, RULES);
  if(!text) return null;

  return {
    key: `${chat.id}_${el.dataset.messageId}`,
    out: el.classList.contains('own'),
    sender: chat.kind === 'private' ? null :
      el.closest('.sender-group-container')?.querySelector<HTMLElement>(':scope > :not(.Message) .Avatar[data-peer-id]')?.dataset.peerId ?? null,
    text,
    quote: el.querySelector('.message-subheader .embedded-text-wrapper')?.textContent?.trim() ?? '',
    spoiler: !!source.querySelector('[data-entity-type="MessageEntitySpoiler"]'),
    busy: !Number.isInteger(Number(el.dataset.messageId)) ||
      source.classList.contains('text-loading') ||
      !!el.querySelector('.MessageMeta .message-translated, .message-subheader .message-summary'),
    box: source.parentElement!,
    anchor: source
  };
}
