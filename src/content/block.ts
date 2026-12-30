/** 每条消息下面的译文块。 */
import {h} from '../shared/h';
import type {ApiErrorInfo} from '../shared/types';
import {isolatePointer, shadowHost, THEME} from './dom';
import {guardKeysIn} from './keys';

export type BlockState =
  /** live：已经发出请求。lines：预留几行，译文出来时少撑动画面。 */
  | {kind: 'pending', live: boolean, lines: number}
  | {kind: 'text', text: string, veiled: boolean}
  | {kind: 'error', info: ApiErrorInfo};

const CSS = `
  :host { ${THEME}
    display: block !important; margin: 5px 0 0; padding: 5px 0 0;
    border-top: 1px solid color-mix(in srgb, currentColor 16%, transparent);
    white-space: normal; text-align: start; user-select: text; -webkit-user-select: text; cursor: auto;
  }
  .text { white-space: pre-wrap; overflow-wrap: anywhere; unicode-bidi: plaintext; }
  .veiled { filter: blur(5px); cursor: pointer; user-select: none; -webkit-user-select: none; }
  .dots { display: flex; gap: 4px; opacity: .55; }
  .dots i { width: 5px; height: 5px; border-radius: 50%; background: currentColor; margin-top: calc(.5lh - 2.5px); opacity: .25; }
  .live i { animation: pulse 1.1s infinite ease-in-out; }
  .live i:nth-child(2) { animation-delay: .15s; }
  .live i:nth-child(3) { animation-delay: .3s; }
  @keyframes pulse { 0%, 70%, 100% { opacity: .25; } 35% { opacity: 1; } }
  @media (prefers-reduced-motion: reduce) { .live i { animation: none; opacity: .6; } }
  .error { font-size: .875em; color: var(--error); overflow-wrap: anywhere; }
  button { all: unset; cursor: pointer; margin-inline-start: 6px; text-decoration: underline; text-underline-offset: 2px; }
  button:focus-visible { outline: 2px solid currentColor; outline-offset: 2px; border-radius: 3px; }
`;

export class Block {
  readonly el: HTMLElement;
  private readonly root: ShadowRoot;
  private shown = '';
  onRetry: () => void = () => {};

  constructor() {
    const {host, root} = shadowHost('div', CSS);
    this.el = host;
    this.root = root;
    // 双击选词时，Telegram 看不到影子 DOM 里的选区，会以为是「双击回复」
    isolatePointer(host, ['dblclick']);
    // 选中一部分译文再按右键：Telegram 的菜单只会复制原文，换浏览器自己的菜单。
    // Mac 上按右键会自动选中光标下的词，那种不算，所以要看按下之前选了什么
    let picked = '';
    host.addEventListener('pointerdown', () => (picked = getSelection()?.toString() ?? ''), {passive: true});
    // Web A 在按下右键时把这里设成「不能选中」，收到 contextmenu 才恢复。后一个要拦，前一个也得拦，否则复制不到东西
    host.addEventListener('mousedown', (e) => {
      if(e.button === 2 && picked) e.stopPropagation();
    });
    host.addEventListener('contextmenu', (e) => {
      if(picked && getSelection()?.toString() === picked) e.stopPropagation();
    });
    // 「重试」按钮可以获得焦点，在上面按回车不能传给 Telegram
    guardKeysIn(host);
  }

  /** @returns 内容是否有变化 */
  show(state: BlockState): boolean {
    const id = JSON.stringify(state);
    if(id === this.shown) return false;
    this.shown = id;
    this.root.replaceChildren(this.render(state));
    return true;
  }

  /** 现在的译文占几行；显示的不是译文就是 0。 */
  lines(): number {
    const text = this.root.querySelector<HTMLElement>('.text');
    return text ? Math.round(text.offsetHeight / (parseFloat(getComputedStyle(text).lineHeight) || 21)) : 0;
  }

  /** 放到消息正文后面；已经在原位就不动。 */
  mountAfter(anchor: Element): boolean {
    if(anchor.nextSibling === this.el) return false;
    anchor.after(this.el);
    return true;
  }

  remove(): boolean {
    const mounted = this.el.isConnected;
    this.el.remove();
    return mounted;
  }

  private render(state: BlockState): HTMLElement {
    if(state.kind === 'pending') {
      const dots = h('div', {class: 'dots'}, h('i'), h('i'), h('i'));
      dots.style.minHeight = `${state.lines}lh`;
      if(state.live) {
        dots.classList.add('live');
        dots.setAttribute('role', 'status');
        dots.setAttribute('aria-label', '正在翻译');
      }
      return dots;
    }
    if(state.kind === 'error') {
      const retry = h('button', {type: 'button', onclick: () => this.onRetry()}, '重试');
      isolatePointer(retry);
      return h('div', {class: 'error', title: state.info.detail ?? ''}, `翻译失败：${state.info.message}`, retry);
    }
    const text = h('div', {class: 'text', dir: 'auto'}, state.text);
    if(state.veiled) {
      text.classList.add('veiled');
      text.title = '原文是防剧透内容，点击显示译文';
      text.addEventListener('click', (e) => {
        e.stopPropagation();
        text.classList.remove('veiled');
        text.removeAttribute('title');
      }, {once: true});
    }
    return text;
  }
}
