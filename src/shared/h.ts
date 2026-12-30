type Props = Record<string, string | boolean | ((e: Event) => void) | undefined>;

/** 建元素。属性名以 on 开头的当作事件，true 表示布尔属性。文字一律走 textContent，不解析 HTML。 */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...children: (Node | string)[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for(const [name, value] of Object.entries(props)) {
    if(value === undefined || value === false) continue;
    if(typeof value === 'function') el.addEventListener(name.slice(2), value);
    else el.setAttribute(name, value === true ? '' : value);
  }
  el.append(...children);
  return el;
}
