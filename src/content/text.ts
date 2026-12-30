/** 从渲染好的消息里还原纯文本。 */

/** 我们自己插入的元素都带这个属性。 */
export const OWN = 'data-tg-translate';

export interface TextRules {
  /** 整个跳过的元素。 */
  skip: string;
  /** 用一段文字代替整个元素（表情、日期等）；返回 null 表示照常往里走。 */
  atom(el: Element): string | null;
  /** 前后要换行的元素。 */
  block: string;
}

/** 元素里的内容在页面上占几行。 */
export function countLines(el: Element): number {
  const range = document.createRange();
  range.selectNodeContents(el);
  const box = el.parentElement!, lineHeight = parseFloat(getComputedStyle(box).lineHeight) || 21;
  // Web K 新加载的消息有一段从小放大的动画，这时量到的偏小
  const scale = box.getBoundingClientRect().height / box.offsetHeight || 1;
  return Math.max(1, Math.round(range.getBoundingClientRect().height / scale / lineHeight));
}

export function readText(root: Element, rules: TextRules): string {
  const skip = `[${OWN}],${rules.skip}`;
  let out = '';
  const breakLine = () => {
    if(out && !out.endsWith('\n')) out += '\n';
  };
  const visit = (node: Node) => {
    if(node.nodeType === Node.TEXT_NODE) {
      out += (node as Text).data;
      return;
    }
    if(node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as HTMLElement;
    if(el.matches(skip) || el.style?.display === 'none') return;
    const atom = rules.atom(el);
    if(atom !== null) {
      out += atom;
      return;
    }
    if(el.tagName === 'BR') {
      out += '\n';
      return;
    }
    const isBlock = el.matches(rules.block);
    if(isBlock) breakLine();
    el.childNodes.forEach(visit);
    if(isBlock) breakLine();
  };
  root.childNodes.forEach(visit);
  return out.replace(/\u00a0/g, ' ').replace(/(?<![ \t])[ \t]+$/gm, '').replace(/\n{3,}/g, '\n\n').trim();
}
