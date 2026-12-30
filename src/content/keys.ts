/**
 * 键盘隔离。
 *
 * 两个网页版都会把「焦点不在输入框里」时的按键转给聊天输入框，这时按回车会直接把
 * 没写完的草稿发出去。从影子 DOM 里发出的按键，在它们看来正是这种情况。
 * 所以必须赶在它们之前（window 的捕获阶段，且在页面脚本运行前注册）拦下来自我们界面的按键。
 */
type Guard = (e: Event) => void;
const ours = new WeakMap<EventTarget, Guard | undefined>();
/** 面板开着时，返回关掉它的办法。 */
let openPanel: () => (() => void) | null = () => null;

const KEYS = ['keydown', 'keyup', 'keypress', 'paste', 'copy', 'cut'];
const TYPES = [...KEYS, 'beforeinput', 'input', 'compositionstart', 'compositionupdate', 'compositionend'];

export function installKeyGuard(): void {
  for(const type of TYPES) window.addEventListener(type, guard, {capture: true});
}

// 模型回应很快时，按住第一次回车不放，系统可能把重复按键送到刚获得焦点的原生输入框。
let translatingEnter = false;

function guard(e: Event): void {
  if(translatingEnter && e instanceof KeyboardEvent && e.key === 'Enter') {
    if(e.type === 'keydown' && !e.repeat) translatingEnter = false;
    else {
      if(e.type === 'keyup') translatingEnter = false;
      e.stopImmediatePropagation();
      e.preventDefault();
      return;
    }
  }
  const close = openPanel();
  if(close && e instanceof KeyboardEvent && e.type === 'keydown' && e.key === 'Escape' && !e.isComposing) {
    close();
    e.preventDefault();
    e.stopImmediatePropagation();
    return;
  }
  const path = e.composedPath();
  // 面板开着时，焦点可能落空（刚按过的按钮消失了），这时按键同样不能传过去
  const lost = !!close && (path[0] === document.body || path[0] === document.documentElement);
  // 只拦传播，不取消默认动作，所以在面板里照常能打字、复制、粘贴
  const host = path.find((node) => ours.has(node));
  if(lost || host) {
    // 面板的表单仍需收到 input 事件。翻译框的输入和回车则在此处理，不能传给聊天页面。
    const handle = host && ours.get(host);
    if(!handle && !KEYS.includes(e.type)) return;
    e.stopImmediatePropagation();
    handle?.(e);
    if(handle && e instanceof KeyboardEvent && e.type === 'keydown' && e.key === 'Enter' && e.defaultPrevented) {
      translatingEnter = true;
    }
  }
}

export function guardKeysIn(host: HTMLElement, handle?: Guard): void {
  ours.set(host, handle);
}

export function guardPanel(panel: () => (() => void) | null): void {
  openPanel = panel;
}
