import {h} from '../shared/h';
import {LANGUAGES, languageLabel} from '../shared/languages';
import {call, RpcError} from '../shared/rpc';
import type {TranscriptLine} from '../shared/types';
import type {Chat, Composer} from './adapters/types';
import {isolatePointer, shadowHost, THEME} from './dom';
import {guardKeysIn} from './keys';

const ROW = 50;
const CSS = `
  :host { ${THEME} position: relative; display: block; width: 100%; height: ${ROW}px; min-width: 0; flex: none;
    pointer-events: auto; color: var(--text); font: 14px/1.4 system-ui, -apple-system, sans-serif; direction: ltr; }
  * { box-sizing: border-box; }
  .draft { display: flex; gap: 8px; align-items: center; border-radius: 18px; height: 44px; padding: 5px 6px 5px 14px;
    background: var(--surface); box-shadow: 0 1px 5px rgb(0 0 0 / 12%); }
  .draft:focus-within { box-shadow: 0 0 0 2px var(--accent), 0 1px 6px rgb(0 0 0 / 12%); }
  textarea, select, button { font: inherit; color: inherit; border: none; background: none; margin: 0; min-width: 0; }
  textarea { flex: 1; resize: none; line-height: 22px; height: 32px; padding: 5px 0; outline: none; user-select: text;
    font-size: 15px; scrollbar-width: thin; }
  textarea::placeholder { color: var(--sub); }
  select { max-width: 26%; padding: 2px 3px; cursor: pointer; color: var(--accent); text-overflow: ellipsis; }
  option { color: #111; background: #fff; }
  button { border-radius: 12px; font-weight: 550; height: 32px; padding: 0 12px; cursor: pointer;
    color: var(--accent); background: color-mix(in srgb, var(--accent) 12%, transparent); }
  button:hover { background: color-mix(in srgb, var(--accent) 20%, transparent); }
  button:disabled { color: var(--sub); cursor: default; }
  output { position: absolute; bottom: calc(100% + 5px); left: 0; padding: 6px 12px; color: var(--error);
    background: var(--surface); border-radius: 12px; box-shadow: 0 2px 8px rgb(0 0 0 / 15%); overflow-wrap: anywhere; }
  output:empty { display: none; }
`;

/** 原生输入框里的表情、附件占位或纯空格也是已有草稿。 */
function empty(editor: HTMLElement): boolean {
  return !editor.textContent && !editor.querySelector('img,video,canvas,[contenteditable="false"]');
}

export class DraftBar {
  private readonly ui = shadowHost('div', CSS);
  private readonly source = h('textarea', {rows: '1', dir: 'auto', placeholder: '输入要翻译的内容，回车填入下方',
    'aria-label': '输入翻译', title: 'Enter 翻译，译文填入后再按 Enter 发送，Shift + Enter 换行'});
  private readonly language = h('select', {'aria-label': '输入翻译的目标语言', title: '自动识别对方的原文语言，也可以为这个对话指定回复语言'});
  private readonly button = h('button', {type: 'button', title: '翻译并填入下方，不发送'}, '翻译 ↵');
  private readonly error = h('output', {role: 'alert'});
  private readonly drafts = new Map<string, string>();
  private current: {chat: Chat, slot: Composer, target: string} | null = null;
  private request = 0;

  constructor(setLanguage: (lang: string) => void, private context: () => TranscriptLine[], private editor: () => HTMLElement | undefined) {
    const {host, root} = this.ui;
    root.append(h('div', {class: 'draft'}, this.source, this.language, this.button), this.error);
    isolatePointer(host);
    guardKeysIn(host, (e) => {
      if(root.activeElement !== this.source) return;
      if(e.type === 'input') this.reset();
      if(e instanceof KeyboardEvent && e.type === 'keydown' && e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229) {
        e.preventDefault();
        if(!e.repeat && e.isTrusted) void this.submit();
      }
    });
    this.language.addEventListener('change', () => setLanguage(this.language.value));
    this.button.addEventListener('click', () => {
      this.source.focus({preventScroll: true});
      void this.submit();
    });
  }

  private reset(): void {
    this.request++;
    this.button.disabled = false;
    this.button.textContent = '翻译 ↵';
    this.error.textContent = '';
  }

  detach(): void {
    if(!this.current) return;
    const {chat, slot} = this.current;
    this.reset();
    // 只在当前标签页里暂存未翻译的输入，按话题分开，刷新后清空。
    if(this.source.value) {
      this.drafts.set(chat.list, this.source.value);
      if(this.drafts.size > 20) this.drafts.delete(this.drafts.keys().next().value!);
    }
    this.source.value = '';
    this.ui.host.remove();
    slot.spacer?.style.removeProperty('margin-bottom');
    this.current = null;
  }

  update(chat: Chat, slot: Composer | null, fallback: string, lang: string | undefined, change: (work: () => boolean) => void): void {
    const old = this.current, host = this.ui.host;
    const mount = !!slot && (slot.editor !== old?.slot.editor || slot.spacer !== old?.slot.spacer || host.nextElementSibling !== slot.before);
    if(!slot) {
      if(old) change(() => {
        this.detach();
        return true;
      });
      return;
    }
    const target = lang || fallback;
    if(old?.target !== target) this.reset();
    const label = '自动 · ' + languageLabel(fallback);
    if(this.language.options[0]?.text !== label) {
      this.language.replaceChildren(new Option(label, ''), ...LANGUAGES.map((l) => new Option(l.label, l.code)));
    }
    if(this.language.value !== (lang ?? '')) this.language.value = lang ?? '';
    const next = {chat, slot, target};
    if(!mount) {
      this.current = next;
      return;
    }
    change(() => {
      this.detach();
      this.source.value = this.drafts.get(chat.list) ?? '';
      this.drafts.delete(chat.list);
      slot.before.before(host);
      if(slot.spacer) slot.spacer.style.marginBottom = ROW + 'px';
      this.current = next;
      return true;
    });
  }

  private async submit(): Promise<void> {
    const state = this.current, text = this.source.value;
    if(!state || this.button.disabled || !text.trim()) return;
    const {chat, target, slot: {editor}} = state;
    if(text.length > 4096) return this.warn('内容超过 4096 字，请分段翻译');
    if(editor !== this.editor() || !editor.isConnected) return this.warn('对话正在切换，请稍后重试');
    if(!empty(editor)) return this.warn('Telegram 已有草稿，请先发送或清空下方内容');
    const request = ++this.request;
    this.error.textContent = '';
    this.button.disabled = true;
    this.button.textContent = '翻译中…';
    try {
      const value = await call('draft', {chatId: chat.id, kind: chat.kind, target, text, context: this.context()});
      if(request !== this.request || text !== this.source.value) return;
      if(!value) return this.warn('翻译已取消，请重试');
      if(value.length > 4096) return this.warn('译文超过 4096 字，请分段翻译');
      if(editor !== this.editor() || !editor.isConnected || !editor.isContentEditable || !editor.getClientRects().length) {
        return this.warn('对话已切换，未写入草稿');
      }
      if(!empty(editor)) return this.warn('下方草稿有变化，已保留原内容');
      // 让两个客户端自己的编辑器接收纯文本。无需读写系统剪贴板，也不模拟回车。
      const data = new DataTransfer();
      data.setData('text/plain', value);
      editor.dispatchEvent(new ClipboardEvent('paste', {clipboardData: data, bubbles: true, cancelable: true}));
      if(empty(editor)) return this.warn('未能填入 Telegram，请重试');
      // ProseMirror 的纯文本粘贴会把选区留在插入位置。只接管仍在翻译框里的焦点，
      // 不打断用户在别处的操作。后续按键完全交给 Telegram。
      const focus = this.ui.root.activeElement === this.source && document.hasFocus();
      this.source.value = '';
      if(focus) editor.focus({preventScroll: true});
    } catch(err) {
      if(request === this.request) this.warn(err instanceof RpcError ? err.message : '翻译失败，请重试');
    } finally {
      if(request === this.request) {
        this.button.disabled = false;
        this.button.textContent = '翻译 ↵';
      }
    }
  }

  private warn(message: string): void {
    this.error.textContent = message;
  }
}
