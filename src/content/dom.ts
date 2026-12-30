/** 影子 DOM、跟随 Telegram 的配色、隔离页面的点击事件。 */
import {OWN} from './text';

/** 颜色跟随 Telegram 当前主题：前一个变量是 Web K 的，后一个是 Web A 的。 */
export const THEME = `
  --text: var(--primary-text-color, var(--color-text, #111));
  --sub: var(--secondary-text-color, var(--color-text-secondary, #707579));
  --accent: var(--primary-color, var(--color-primary, #3390ec));
  --surface: var(--surface-color, var(--color-background, #fff));
  --error: var(--danger-color, var(--color-error, #df3f40));
`;

/** 打包时填入：正式版为 false，自动化测试要看得到影子 DOM 里面，用的那份为 true（见 build.mjs）。 */
declare const OPEN_SHADOW: boolean;

/**
 * 影子 DOM 让页面样式影响不到我们，页面读取消息文字时也看不到译文。
 * 正式版是封闭的，页面里的脚本读不到面板里的背景说明。
 */
export function shadowHost(tag: 'div' | 'span', css: string): {host: HTMLElement, root: ShadowRoot} {
  const host = document.createElement(tag);
  host.setAttribute(OWN, '');
  // Web A 复制消息时会跳过带这个属性的元素
  host.setAttribute('data-rich-copy-ignore', '');
  const root = host.attachShadow({mode: OPEN_SHADOW ? 'open' : 'closed'});
  root.adoptedStyleSheets = [sheet(css)];
  return {host, root};
}

const sheets = new Map<string, CSSStyleSheet>();
function sheet(css: string): CSSStyleSheet {
  let s = sheets.get(css);
  if(!s) {
    s = new CSSStyleSheet();
    s.replaceSync(css);
    sheets.set(css, s);
  }
  return s;
}

const POINTER = ['click', 'auxclick', 'dblclick', 'mousedown', 'mouseup', 'pointerdown', 'pointerup', 'touchstart', 'touchmove', 'touchend', 'contextmenu', 'wheel'];

/** 在这个元素里的点击不传给 Telegram：否则点顶栏会打开资料页，双击消息会变成回复。 */
export function isolatePointer(el: HTMLElement, types: readonly string[] = POINTER): void {
  for(const type of types) el.addEventListener(type, (e) => e.stopPropagation(), {passive: true});
}
