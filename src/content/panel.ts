/** 对话顶栏上的按钮，和点开后的面板。 */
import {h} from '../shared/h';
import {LANGUAGES, languageLabel} from '../shared/languages';
import {connectionLabel} from '../shared/settings';
import type {ApiErrorInfo, ChatPrefs, PublicSettings} from '../shared/types';
import {isolatePointer, shadowHost, THEME} from './dom';
import {guardKeysIn, guardPanel} from './keys';

export interface PanelState {
  settings: PublicSettings;
  prefs: ChatPrefs;
  on: boolean;
  busy: boolean;
  error: ApiErrorInfo | null;
}

export interface PanelActions {
  setOn(on: boolean): void;
  setTarget(lang: string | null): void;
  setNotes(text: string): void;
  setSummary(text: string): void;
  setConnection(id: string): void;
  retranslate(): void;
  retry(): void;
  openOptions(): void;
}

const ICON = 'M7.5 3.6h9a3.9 3.9 0 0 1 3.9 3.9v9a3.9 3.9 0 0 1-3.9 3.9h-9a3.9 3.9 0 0 1-3.9-3.9v-9a3.9 3.9 0 0 1 3.9-3.9Z';

const BUTTON_CSS = `
  :host { ${THEME} display: inline-flex; flex: none; align-items: center; justify-content: center; }
  button { all: unset; box-sizing: border-box; position: relative; width: 40px; height: 40px; border-radius: 50%;
    display: grid; place-items: center; color: var(--sub); cursor: pointer; }
  button:hover { background: color-mix(in srgb, var(--sub) 12%, transparent); }
  button:focus-visible { box-shadow: inset 0 0 0 2px var(--accent); }
  button.on { color: var(--accent); }
  svg { width: 24px; height: 24px; display: block; }
  text { font: 600 12.5px system-ui, sans-serif; fill: currentColor; }
  path { fill: none; stroke: currentColor; stroke-width: 1.7; }
  i { position: absolute; right: 6px; top: 6px; width: 8px; height: 8px; border-radius: 50%; background: var(--accent);
    box-shadow: 0 0 0 2px var(--surface); opacity: 0; }
  .busy i { opacity: 1; animation: blink 1s infinite ease-in-out; }
  .error i { opacity: 1; background: var(--error); animation: none; }
  @keyframes blink { 50% { opacity: .25; } }
  @media (prefers-reduced-motion: reduce) { .busy i { animation: none; } }
`;

const PANEL_CSS = `
  :host { ${THEME} --line: color-mix(in srgb, var(--text) 12%, transparent);
    position: fixed; z-index: 2147483000; width: 320px; max-width: calc(100vw - 16px); color: var(--text);
    font: 14px/1.45 system-ui, -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif; text-align: start; user-select: text; }
  * { box-sizing: border-box; }
  .panel { background: var(--surface); border: 1px solid var(--line); border-radius: 14px; padding: 14px;
    box-shadow: 0 8px 28px rgb(0 0 0 / .22); display: grid; gap: 12px; max-height: calc(100vh - 80px); overflow: auto; }
  .panel:focus { outline: none; }
  .row { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
  .row > label { flex: none; }
  .title { font-weight: 600; font-size: 15px; }
  select, input[type=text], textarea { font: inherit; color: inherit; background: color-mix(in srgb, var(--text) 5%, transparent);
    border: 1px solid var(--line); border-radius: 8px; padding: 6px 8px; min-width: 0; }
  select { width: 200px; text-overflow: ellipsis; }
  select option { color: #111; background: #fff; }
  input[type=text] { width: 100%; }
  textarea { width: 100%; resize: vertical; min-height: 58px; display: block; margin-top: 5px; }
  :is(select, input, textarea, button):focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
  .hint { color: var(--sub); font-size: 12.5px; }
  .switch { appearance: none; margin: 0; width: 40px; height: 24px; border-radius: 12px; position: relative; cursor: pointer;
    background: color-mix(in srgb, var(--text) 25%, transparent); transition: background .15s; flex: none; }
  .switch::after { content: ""; position: absolute; left: 3px; top: 3px; width: 18px; height: 18px; border-radius: 50%; background: #fff; transition: transform .15s; }
  .switch:checked { background: var(--accent); }
  .switch:checked::after { transform: translateX(16px); }
  .error { color: var(--error); font-size: 13px; overflow-wrap: anywhere; }
  .error .detail { opacity: .85; font-size: 12px; }
  .foot { border-top: 1px solid var(--line); padding-top: 12px; display: grid; gap: 10px; }
  button { font: inherit; color: var(--accent); background: none; border: 0; padding: 4px 2px; cursor: pointer; border-radius: 6px; }
  button:disabled { opacity: .5; cursor: default; }
  [hidden] { display: none !important; }
`;

const CUSTOM = '__custom';
const SAVE_DELAY = 600;

export class Panel {
  readonly button: HTMLElement;
  private readonly toggle: HTMLButtonElement;
  private readonly host: HTMLElement;
  private readonly root: ShadowRoot;
  private state: PanelState | null = null;
  private open = false;

  private readonly on = h('input', {type: 'checkbox', class: 'switch', id: 'on', role: 'switch'});
  private readonly lang = h('select', {id: 'lang'});
  private readonly custom = h('input', {type: 'text', maxlength: '60', placeholder: '例如：粤语口语', 'aria-label': '自定义目标语言'});
  private readonly conn = h('select', {id: 'conn'});
  private readonly notes = h('textarea', {id: 'notes', maxlength: '4000', placeholder: '例如：供应商的韩国同事，聊样品和发货。\n지수 = Jisoo'});
  private readonly summary = h('textarea', {id: 'summary', maxlength: '4000'});
  private readonly summaryRow: HTMLElement;
  private readonly error = h('div', {class: 'error', role: 'alert'});
  private readonly again: HTMLButtonElement;

  constructor(private readonly actions: PanelActions) {
    const button = shadowHost('div', BUTTON_CSS);
    this.button = button.host;
    this.toggle = h('button', {type: 'button', 'aria-haspopup': 'dialog', 'aria-expanded': 'false', onclick: () => this.setOpen(!this.open)});
    this.toggle.append(icon(), h('i'));
    button.root.append(this.toggle);

    const panel = shadowHost('div', PANEL_CSS);
    this.host = panel.host;
    this.root = panel.root;
    for(const host of [this.button, this.host]) {
      isolatePointer(host);
      guardKeysIn(host);
    }

    this.again = h('button', {type: 'button', onclick: () => actions.retranslate()}, '重新翻译屏幕上的消息');
    this.summaryRow = h('div', {},
      h('label', {for: 'summary'}, '自动整理的背景'), h('span', {class: 'hint'}, '（可以改）'), this.summary);
    // tabindex：点面板的空白处，焦点留在面板里，不会落到页面上
    panel.root.append(h('div', {class: 'panel', role: 'dialog', 'aria-label': '聊天翻译', tabindex: '-1'},
      h('div', {class: 'row'}, h('label', {for: 'on', class: 'title'}, '翻译这个对话'), this.on),
      this.error,
      h('div', {class: 'row'}, h('label', {for: 'lang'}, '译成'), this.lang),
      this.custom,
      h('div', {},
        h('label', {for: 'notes'}, '背景说明'), h('span', {class: 'hint'}, '（对方是谁、固定译法）'), this.notes),
      this.summaryRow,
      // 横线以上只管这个对话，以下管所有对话
      h('div', {class: 'foot'},
        h('div', {class: 'row'}, h('label', {for: 'conn'}, '模型', h('span', {class: 'hint'}, '（所有对话）')), this.conn),
        h('div', {class: 'row'}, this.again, h('button', {type: 'button', onclick: () => actions.openOptions()}, '设置')))
    ));

    this.on.addEventListener('change', () => actions.setOn(this.on.checked));
    this.conn.addEventListener('change', () => actions.setConnection(this.conn.value));
    this.lang.addEventListener('change', () => {
      this.custom.hidden = this.lang.value !== CUSTOM;
      if(this.lang.value === CUSTOM) this.custom.focus();
      else actions.setTarget(this.lang.value || null);
    });
    this.custom.addEventListener('change', () => actions.setTarget(this.custom.value.trim() || null));
    this.autosave(this.notes, (text) => actions.setNotes(text));
    this.autosave(this.summary, (text) => actions.setSummary(text));

    guardPanel(() => this.open ? () => this.setOpen(false) : null);
    window.addEventListener('pointerdown', (e) => {
      if(this.open && !e.composedPath().some((n) => n === this.host || n === this.button)) this.setOpen(false);
    }, {capture: true, passive: true});
    // 窗口大小变了以后，网页版自己的布局还要滑动一会才停
    window.addEventListener('resize', () => [0, 250, 600].forEach((delay) => setTimeout(() => this.open && this.place(), delay)));
  }

  update(state: PanelState): void {
    this.state = state;
    const {settings, prefs, on, busy, error} = state;
    const target = languageLabel(prefs.targetLang ?? settings.targetLang);
    this.toggle.classList.toggle('on', on);
    this.toggle.classList.toggle('busy', on && busy);
    this.toggle.classList.toggle('error', !!error);
    this.toggle.title = error ? `翻译：${error.message}` : on ? `正在自动翻译成${target}` : '这个对话没有开启翻译';
    this.toggle.setAttribute('aria-label', this.toggle.title);
    if(this.open) this.fill();
  }

  setOpen(open: boolean): void {
    if(open === this.open || (open && !this.state)) return;
    this.open = open;
    this.toggle.setAttribute('aria-expanded', String(open));
    if(open) {
      this.fill();
      document.body.append(this.host);
      this.place();
      this.on.focus({preventScroll: true});
    } else {
      this.flush();
      this.host.remove();
      // 用鼠标点按钮关掉后，焦点会留在按钮上，接着打的字就进不了聊天输入框
      if(!this.toggle.matches(':focus-visible')) this.toggle.blur();
    }
  }

  destroy(): void {
    this.setOpen(false);
    this.button.remove();
  }

  private place(): void {
    const rect = this.button.getBoundingClientRect();
    const width = this.host.offsetWidth;
    this.host.style.top = `${rect.bottom + 8}px`;
    this.host.style.left = `${Math.max(8, Math.min(rect.right - width, innerWidth - width - 8))}px`;
  }

  /** 正在编辑、还没保存的输入框不覆盖，免得打的字被旧内容换掉。 */
  private fill(): void {
    const {settings, prefs, on, error} = this.state!;
    const active = this.root.activeElement;
    this.on.checked = on;

    if(active !== this.lang && active !== this.custom) {
      const own = prefs.targetLang ?? '';
      const known = !own || LANGUAGES.some((l) => l.code === own);
      this.lang.replaceChildren(
        new Option(`跟随默认（${languageLabel(settings.targetLang)}）`, ''),
        ...LANGUAGES.map((l) => new Option(l.label, l.code)),
        new Option('其他…', CUSTOM)
      );
      this.lang.value = known ? own : CUSTOM;
      this.custom.hidden = known;
      this.custom.value = known ? '' : own;
    }

    if(active !== this.conn) {
      this.conn.replaceChildren(...settings.connections.map((c) => new Option(connectionLabel(c), c.id)));
      this.conn.value = settings.activeId ?? '';
      this.conn.disabled = !settings.connections.length;
    }

    const idle = (area: HTMLTextAreaElement) => area !== active && !this.pending.has(area);
    if(idle(this.notes)) this.notes.value = prefs.notes ?? '';
    if(idle(this.summary)) this.summary.value = prefs.summary ?? '';
    this.summaryRow.hidden = !prefs.summary && idle(this.summary);
    this.again.disabled = !on;

    this.error.hidden = !error;
    if(error) {
      const action = error.kind === 'no_connection' || error.kind === 'permission' ?
        h('button', {type: 'button', onclick: () => this.actions.openOptions()}, '去设置') :
        h('button', {type: 'button', onclick: () => this.actions.retry()}, '重试');
      this.error.replaceChildren(error.message, ' ', action);
      if(error.detail) this.error.append(h('div', {class: 'detail'}, error.detail));
    }
  }

  private readonly pending = new Map<HTMLTextAreaElement, {timer: number, save: () => void}>();

  private autosave(area: HTMLTextAreaElement, save: (text: string) => void): void {
    area.addEventListener('input', () => {
      clearTimeout(this.pending.get(area)?.timer);
      const run = () => {
        this.pending.delete(area);
        save(area.value);
      };
      this.pending.set(area, {timer: window.setTimeout(run, SAVE_DELAY), save: run});
    });
    area.addEventListener('change', () => this.flush());
  }

  /** 离开输入框、关面板、换对话时，把还没来得及保存的立即存下。 */
  private flush(): void {
    for(const {timer, save} of [...this.pending.values()]) {
      clearTimeout(timer);
      save();
    }
  }
}

function icon(): SVGSVGElement {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(NS, 'path');
  path.setAttribute('d', ICON);
  const text = document.createElementNS(NS, 'text');
  text.setAttribute('x', '12');
  text.setAttribute('y', '16.5');
  text.setAttribute('text-anchor', 'middle');
  text.textContent = '译';
  svg.append(path, text);
  return svg;
}
