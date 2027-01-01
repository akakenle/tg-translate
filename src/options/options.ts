/** 设置页。通用设置改了就存；接口要先取得浏览器的访问许可，所以单独点保存。 */
import {h} from '../shared/h';
import {baseLang, LANGUAGES} from '../shared/languages';
import {call, RpcError, type TrialResult} from '../shared/rpc';
import {
  cleanSettings, clearChatPrefs, loadSettings, newConnection, parseJsonObject, saveSettings, SETTINGS_KEY
} from '../shared/settings';
import type {ApiErrorInfo, AuthMode, ChatKind, Connection, Settings, ThinkingMode, TranscriptLine} from '../shared/types';
import {normalizeBaseUrl} from '../shared/url';
import {PRESETS} from './presets';
import starters from './starters.json';
import {budget} from './budget';
import {languageName, locales, localize, resolveLocale, rtl, t, UI_KEY, type Message} from './i18n';

const TELEGRAM = 'https://web.telegram.org/*';
const CUSTOM = '__custom';
const SAMPLE = '오늘 7시쯤 도착할 것 같아요 ㅎㅎ';
const TRIAL_EXAMPLE = [
  '샘플 받으셨어요?',
  'Me: Not yet, the tracking says it is still in customs',
  '아 그렇구나ㅠㅠ 통관이 좀 늦어지나 봐요. 내일까지 안 오면 제가 확인해 볼게요!',
  '了解です！じゃあ金曜までに届かなければ連絡しますね',
  'Me: Thanks! By the way, is the price still the same?',
  '네 개당 3만 5천원 그대로예요. 100개 이상이면 5% 빼드릴게요 ㅎㅎ'
].join('\n');

const $ = <T extends HTMLElement = HTMLInputElement>(id: string): T => document.getElementById(id) as T;

let settings: Settings;
const connectionLabel = (c: Connection) => c.name.trim() || c.model.trim() || t('unnamed');
const localized = (key: Message) => h('span', {'data-msg': key}, t(key));

/* ---------- 保存 ---------- */

let statusTimer: ReturnType<typeof setTimeout> | undefined;
function status(text: string): void {
  $('status').textContent = text;
  clearTimeout(statusTimer);
  statusTimer = setTimeout(() => ($('status').textContent = ''), 2500);
}

type Change = (s: Settings) => void;
/** 还没写进存储的修改。 */
const pending = new Set<Change>();
let saving: Promise<void> = Promise.resolve();

/** 以存储里的为准，再补上还没写进去的修改，免得刚点的开关又跳回去。 */
function adopt(stored: Settings): void {
  settings = stored;
  for(const change of pending) change(settings);
}

/**
 * 聊天页面的面板也会改设置，所以每次都在最新的一份上修改。排队执行，免得互相覆盖。
 * change 可能执行多次，里面不能再去读界面上的值。
 */
function update(change: Change): Promise<void> {
  pending.add(change);
  change(settings);
  saving = saving.then(async() => {
    const latest = await loadSettings();
    change(latest);
    await saveSettings(cleanSettings(latest));
    status(t('saved'));
  }).catch((err: unknown) => {
    status(`${t('saveFailed')} · ${err instanceof Error ? err.message : String(err)}`);
  }).then(async() => {
    pending.delete(change);
    adopt(await loadSettings());
  });
  return saving;
}

/* ---------- 接口列表 ---------- */

type Outcome = {text: string, ms: number} | {error: ApiErrorInfo} | {running: true};
const outcomes = new Map<string, Outcome>();

const originOf = (conn: Connection): string | null => {
  const url = normalizeBaseUrl(conn.baseUrl);
  return url.ok ? url.origin : null;
};

let renders = 0;
async function renderConnections(): Promise<void> {
  const turn = ++renders;
  const rows = await Promise.all(settings.connections.map(async(conn) => {
    const origin = originOf(conn);
    const allowed = !!origin && await chrome.permissions.contains({origins: [origin]});
    return connectionRow(conn, origin, allowed);
  }));
  // 查询许可期间又有新的渲染开始了，以新的为准
  if(turn !== renders) return;
  $<HTMLUListElement>('connections').replaceChildren(...rows);
  renderTrialChoices();
}

function connectionRow(conn: Connection, origin: string | null, allowed: boolean): HTMLLIElement {
  const label = connectionLabel(conn);
  const radio = h('input', {type: 'radio', name: 'active', onchange: () => void update((s) => (s.activeId = conn.id))});
  radio.checked = conn.id === settings.activeId;
  const row = h('li', {},
    h('div', {class: 'conn'},
      h('label', {}, radio,
        h('span', {class: 'names'},
          h('b', {title: label}, label),
          h('small', {title: conn.baseUrl}, `${conn.model} · ${conn.baseUrl.replace(/^https?:\/\//, '')}`))),
      h('div', {class: 'buttons'},
        h('button', {type: 'button', onclick: () => void test(conn)}, t('test')),
        h('button', {type: 'button', onclick: () => openEditor(conn)}, t('edit')),
        h('button', {type: 'button', onclick: () => void remove(conn)}, t('remove')))));

  if(!allowed && origin) {
    row.append(h('div', {class: 'error'}, t('permission') + ' ',
      h('button', {type: 'button', class: 'link', onclick: () => {
        void chrome.permissions.request({origins: [origin]});
      }}, t('allow'))));
  }
  const outcome = outcomes.get(conn.id);
  if(outcome) row.append(outcomeView(outcome));
  return row;
}

function outcomeView(outcome: Outcome): HTMLElement {
  if('running' in outcome) return h('div', {class: 'result hint', role: 'status'}, t('testing'));
  if('error' in outcome) return errorView(outcome.error);
  return h('div', {class: 'result', role: 'status'}, h('span', {class: 'ok'}, t('success')), ' · ', seconds(outcome.ms), ' · ', outcome.text);
}

function errorView({kind, detail}: ApiErrorInfo): HTMLElement {
  return h('div', {class: 'error', role: 'alert'}, localized(kind), ...(detail ? [h('small', {}, detail)] : []));
}

const errorOf = (err: unknown): ApiErrorInfo =>
  err instanceof RpcError ? err.info : {kind: 'internal', message: t('internal'), detail: String(err)};

const seconds = (ms: number): string => new Intl.NumberFormat(document.documentElement.lang,
  {style: 'unit', unit: 'second', minimumFractionDigits: 1, maximumFractionDigits: 1}).format(ms / 1000);

async function test(conn: Connection): Promise<void> {
  const running: Outcome = {running: true};
  let outcome: Outcome;
  outcomes.set(conn.id, running);
  await renderConnections();
  try {
    const lines: TranscriptLine[] = [{who: 'them', text: SAMPLE, key: '1'}];
    const {texts, ms, error} = await call('trial', {conn, target: settings.targetLang, lines, fresh: true});
    outcome = error ? {error} : {ms, text: `${SAMPLE} → ${texts[0]}`};
  } catch(err) {
    outcome = {error: errorOf(err)};
  }
  // 等的时候改了地址重新测过，或者删掉了：这次的不算数
  if(outcomes.get(conn.id) !== running) return;
  outcomes.set(conn.id, outcome);
  await renderConnections();
}

/** 不再使用的地址，把访问许可也还回去。 */
async function release(conn: Connection | undefined): Promise<void> {
  const origin = conn && originOf(conn);
  if(origin && !settings.connections.some((c) => originOf(c) === origin)) {
    await chrome.permissions.remove({origins: [origin]}).catch(() => {});
  }
}

async function remove(conn: Connection): Promise<void> {
  if(!confirm(`${t('deleteConfirm')}\n${connectionLabel(conn)}`)) return;
  await update((s) => (s.connections = s.connections.filter((c) => c.id !== conn.id)));
  outcomes.delete(conn.id);
  await release(conn);
  if(editing?.id === conn.id) closeEditor();
  await renderConnections();
}

/* ---------- 编辑接口 ---------- */

let editing: Connection | null = null;
/** 自定义请求头和请求体也可能含有凭据。每个地址单独记，直到编辑结束。 */
const fields = [
  {id: 'f-key', name: 'apiKey', values: new Map<string, string>()},
  {id: 'f-headers', name: 'headers', values: new Map<string, string>()},
  {id: 'f-body', name: 'body', values: new Map<string, string>()}
] as const;

function editorTitle(): void {
  $('editor-title').textContent = editing && settings.connections.some(c => c.id === editing?.id)
    ? t('edit') + ' · ' + connectionLabel(editing) : t('add');
}

function presetHint(): void {
  const note = PRESETS[Number($('f-preset').value)]?.note;
  const target = $('f-model-note');
  target.replaceChildren();
  if(note === 'ollama') target.append(t(note) + ' ', h('code', {dir: 'ltr'}, 'OLLAMA_ORIGINS=chrome-extension://*'), '. ', t('lmStudio'));
  else if(note) target.textContent = t(note);
}

function buildStarters(): void {
  for(const [id, provider] of Object.entries(starters)) {
    const free = id === 'openrouter';
    const button = h('button', {type: 'button', 'data-provider': id, onclick: () => {
      // An advanced body can override the displayed model or add paid fallbacks.
      // Starter buttons always create a plain request for the exact advertised model.
      for(const field of fields) {
        if(field.id !== 'f-key') field.values.delete(new URL(provider.baseUrl).origin);
        $(field.id).value = '';
      }
      $('f-auth').value = 'auto';
      $('f-thinking').value = 'auto';
      $('f-preset').value = String(PRESETS.findIndex(p => p.baseUrl === provider.baseUrl));
      // Choosing a specific model is explicit. A regular provider change still respects custom IDs.
      $('f-model').value = provider.model;
      choosePreset();
      formError();
      $('f-key').focus();
    }}, h('bdi', {dir: 'ltr'}, free ? provider.label : 'AIHubMix · DeepSeek'),
    localized(free ? 'freePlan' : 'paidPlan'), h('code', {dir: 'ltr'}, provider.model));
    const rates = h('a', {href: provider.rates, target: '_blank', rel: 'noopener noreferrer'}, localized('seeRates'), ' ↗');
    const card = h('div', {}, button, h('small', {}, localized(free ? 'freeInfo' : 'paidInfo'), ' ', rates));
    if(!free) card.append(h('details', {id: 'estimate'}, h('summary', {}), h('small', {})));
    $('starter-choices').append(card);
  }
}

function refreshBudget(): void {
  const quote = budget(document.documentElement.lang);
  $('estimate').querySelector('summary')!.textContent = quote.summary;
  $('estimate').querySelector('small')!.textContent = [quote.promo, quote.basis, quote.rates].filter(Boolean).join(' · ');
}

function syncStarter(): void {
  const url = normalizeBaseUrl($('f-url').value);
  const keyLink = $<HTMLAnchorElement>('create-key');
  keyLink.hidden = true;
  keyLink.removeAttribute('href');
  for(const [id, provider] of Object.entries(starters)) {
    const match = url.ok && url.baseUrl === provider.baseUrl;
    const selected = match && $('f-model').value.trim() === provider.model && !$('f-body').value.trim();
    document.querySelector(`[data-provider="${id}"]`)!.setAttribute('aria-pressed', String(selected));
    if(match) {
      keyLink.href = provider.keys;
      keyLink.textContent = provider.label + ' · ' + t('getKey') + ' ↗';
      keyLink.hidden = false;
    }
  }
}

function openEditor(conn: Connection | null): void {
  editing = conn ?? newConnection();
  $('starters').hidden = !!conn;
  $('single-chat').hidden = !!conn || settings.connections.length > 0;
  $('f-single').checked = false;
  $('f-consent').checked = false;
  const known = PRESETS.findIndex((p) => p.baseUrl === editing!.baseUrl);
  editorTitle();
  $<HTMLSelectElement>('f-preset').value = String(known);
  $('f-url').value = editing.baseUrl;
  $('f-key').value = editing.apiKey;
  $('f-model').value = editing.model;
  $('f-name').value = editing.name;
  $<HTMLSelectElement>('f-auth').value = editing.authMode;
  $<HTMLSelectElement>('f-thinking').value = editing.thinking;
  $('f-body').value = editing.extraBody;
  $('f-headers').value = editing.extraHeaders;
  const origin = typedOrigin();
  for(const {id, values} of fields) {
    values.clear();
    if(origin) values.set(origin, $(id).value);
  }
  $<HTMLDetailsElement>('f-more').open = editing.authMode !== 'auto' || editing.thinking !== 'auto' || !!editing.extraBody || !!editing.extraHeaders;
  suggestModels(PRESETS[known]?.models ?? []);
  presetHint();
  formError();
  describeUrl();
  describeKey();
  $('cancel').hidden = !settings.connections.length;
  $('editor').hidden = false;
  $('add').hidden = true;
  if(conn) $('f-model').focus();
  else $('starter-choices').querySelector('button')!.focus({preventScroll: !settings.connections.length});
}

function closeEditor(): void {
  editing = null;
  for(const {id, values} of fields) {
    values.clear();
    $(id).value = '';
  }
  $('editor').hidden = true;
  $('add').hidden = false;
}

function suggestModels(ids: readonly string[]): void {
  $('models').replaceChildren(...ids.map((id) => new Option(id, id)));
}

function choosePreset(): void {
  const index = Number($<HTMLSelectElement>('f-preset').value);
  const preset = PRESETS[index];
  const before = PRESETS.flatMap((p) => p.models);
  $('f-consent').checked = false;
  $('f-url').value = preset?.baseUrl ?? '';
  // 自己写的模型名不覆盖，只替换空白的或之前预填的
  const model = $('f-model');
  if(!model.value.trim() || before.includes(model.value)) model.value = preset?.models[0] ?? '';
  suggestModels(preset?.models ?? []);
  presetHint();
  urlChanged(true);
}

/** Chrome 的访问许可不区分端口，凭据要区分。 */
const typedOrigin = (): string => {
  const url = normalizeBaseUrl($('f-url').value);
  return url.ok ? new URL(url.baseUrl).origin : '';
};

function isOthers({id, values}: typeof fields[number], now: string): boolean {
  const value = $(id).value;
  return !!value.trim() && values.get(now) !== value && [...values.values()].includes(value);
}

/** 改选服务时清掉别家的字段。手动改地址时保留，可能只是同一家换域名，发送前再确认。 */
function urlChanged(chosen: boolean): void {
  const now = typedOrigin();
  for(const field of fields) {
    const input = $(field.id);
    if(chosen && isOthers(field, now)) input.value = '';
    input.value ||= field.values.get(now) ?? '';
    if(chosen && now) field.values.set(now, input.value);
  }
  describeUrl();
  describeKey();
}

function describeKey(): void {
  const {value} = $('f-key'), now = typedOrigin(), note = $('f-key-note');
  note.textContent = now && isOthers(fields[0], now) ? t('keyOld') :
    !value.trim() && [...fields[0].values].some(([origin, key]) => key && origin !== now) ? t('keyNew') : '';
  note.classList.toggle('warn', !!note.textContent);
}

/** 把最终的请求地址写出来，粘贴错了一眼就能看到。 */
function describeUrl(): void {
  syncStarter();
  const note = $('f-url-note');
  const value = $('f-url').value;
  note.classList.remove('warn');
  if(!value.trim()) return note.replaceChildren(t('urlHelp'));
  const url = normalizeBaseUrl(value);
  if(url.ok) note.replaceChildren(t('sendTo') + ' · ', h('bdi', {dir: 'ltr'}, url.endpoint));
  else note.textContent = t(url.reason);
  note.classList.toggle('warn', !url.ok);
  if(url.suggestion && PRESETS.some(p => p.baseUrl === url.suggestion)) {
    const {suggestion} = url;
    note.append(' · ' + t('suggestion') + ' ', h('button', {type: 'button', dir: 'ltr', class: 'link', onclick: () => {
      $('f-url').value = suggestion;
      $('f-url').dispatchEvent(new Event('input'));
    }}, suggestion));
  }
}

let validation: {key?: Message, field?: Message} = {};
function formError(key?: Message, field?: Message): void {
  validation = {key, field};
  $('f-error').textContent = key ? (field ? t(field) + ' · ' : '') + t(key) : '';
  $('f-error').hidden = !key;
}

function checkJson(id: string, field: Message): boolean {
  try {
    parseJsonObject($(id).value);
    return true;
  } catch {
    $<HTMLDetailsElement>('f-more').open = true;
    formError('invalidJson', field);
    $(id).focus();
    return false;
  }
}

/** 读出表单。必须是同步的：申请访问许可要紧跟在点击之后。 */
function readForm(needModel: boolean): {conn: Connection, origin: string} | null {
  const url = normalizeBaseUrl($('f-url').value);
  const key = $('f-key').value.trim().replace(/^["']|["']$/g, '');
  const model = $('f-model').value.trim();
  const problem = !url.ok ? url.reason :
    !key ? 'keyMissing' : /[^\x21-\x7e]/.test(key) ? 'keyInvalid' :
      needModel && !model ? 'modelMissing' : undefined;
  formError(problem);
  if(problem || !url.ok || !checkJson('f-body', 'body') || !checkJson('f-headers', 'headers')) return null;
  if(needModel && !$('f-consent').checked) {
    formError('review');
    $('f-consent').focus();
    return null;
  }
  const now = typedOrigin(), old = fields.filter((f) => isOthers(f, now)).map((f) => t(f.name));
  if(old.length && !confirm(`${t('reuse')}\n${old.join(', ')}\n${now}`)) return null;
  for(const {id, values} of fields) values.set(now, $(id).value);
  describeKey();
  return {
    origin: url.origin,
    conn: {
      ...editing!,
      name: $('f-name').value.trim(),
      baseUrl: url.baseUrl,
      apiKey: key,
      model,
      authMode: $<HTMLSelectElement>('f-auth').value as AuthMode,
      thinking: $<HTMLSelectElement>('f-thinking').value as ThinkingMode,
      extraBody: $('f-body').value.trim(),
      extraHeaders: $('f-headers').value.trim()
    }
  };
}

async function save(conn: Connection, granted: Promise<boolean>): Promise<void> {
  const single = !$('single-chat').hidden && $('f-single').checked;
  try {
    if(!await granted) return formError('permission');
  } catch {
    return formError('permission');
  }
  const before = settings.connections.find((c) => c.id === conn.id);
  await update((s) => {
    const at = s.connections.findIndex((c) => c.id === conn.id);
    if(at < 0) {
      if(single && !s.connections.length) {
        s.autoTranslate = {private: false, group: false, channel: false};
        s.contextSize = 0;
        s.autoSummary = false;
      }
      s.connections.push(conn);
      // 新加的多半就是想用的
      s.activeId = conn.id;
    } else {
      s.connections[at] = conn;
    }
  });
  closeEditor();
  await release(before);
  await test(conn);
}

async function readModels(conn: Connection, granted: Promise<boolean>): Promise<void> {
  const note = $('f-model-note');
  const button = $<HTMLButtonElement>('f-models');
  if(!await granted.catch(() => false)) return formError('permission');
  button.disabled = true;
  note.replaceChildren(localized('loading'));
  try {
    const ids = await call('models', {conn});
    suggestModels(ids);
    if(ids.length) note.replaceChildren(localized('loaded'), ' · ' + ids.length);
    else note.replaceChildren(localized('noList'));
    // 浏览器只列出包含框里文字的，所以全选上：按一下退格就清空，直接打字就是筛选。等的时候已经在打字了就不动
    if(ids.length && document.activeElement !== $('f-model')) $('f-model').select();
  } catch(err) {
    const {kind, detail} = errorOf(err);
    note.replaceChildren(localized('noList'), ' ', localized(kind), detail ? ' · ' + detail : '');
  } finally {
    button.disabled = false;
  }
}

/* ---------- 试译 ---------- */

const unchecked = new Set<string>();

function renderTrialChoices(): void {
  $('trial').hidden = !settings.connections.length;
  $('trial-connections').replaceChildren(...settings.connections.map((conn) => {
    const box = h('input', {type: 'checkbox', value: conn.id, onchange: () => {
      if(box.checked) unchecked.delete(conn.id);
      else unchecked.add(conn.id);
    }});
    box.checked = !unchecked.has(conn.id);
    return h('label', {}, box, connectionLabel(conn));
  }));
}

async function runTrial(): Promise<void> {
  const lines = $('trial-text').value.split('\n').map((l) => l.trim()).filter(Boolean).slice(0, 40).map((line, i): TranscriptLine => {
    const mine = /^(?:我|[Mm][Ee])\s*[：:]\s*/.exec(line);
    return mine ? {who: 'me', text: line.slice(mine[0].length)} : {who: 'them', text: line, key: String(i)};
  });
  const wanted = lines.filter((l) => l.key !== undefined);
  const chosen = settings.connections.filter((c) => !unchecked.has(c.id));
  if(!wanted.length || !chosen.length) return status(chosen.length ? t('noLines') : t('noSelection'));

  const button = $<HTMLButtonElement>('trial-run');
  button.disabled = true;
  const cards = chosen.map((conn) => h('div', {class: 'card'}, h('h3', {}, connectionLabel(conn)), h('small', {role: 'status'}, localized('translating'))));
  $('trial-results').replaceChildren(...cards);
  await Promise.all(chosen.map(async(conn, i) => {
    let result: TrialResult;
    try {
      result = await call('trial', {conn, target: settings.targetLang, lines, fresh: false});
    } catch(err) {
      result = {texts: [], ms: 0, inputTokens: 0, outputTokens: 0, error: errorOf(err)};
    }
    cards[i]!.replaceChildren(h('h3', {}, connectionLabel(conn)), ...trialView(wanted, result));
  }));
  button.disabled = false;
}

function trialView(lines: readonly TranscriptLine[], {texts, ms, inputTokens, outputTokens, error}: TrialResult): HTMLElement[] {
  const out: HTMLElement[] = [];
  if(ms) out.push(h('small', {}, `${seconds(ms)} · `, localized('tokens'), ` · ${inputTokens} / ${outputTokens}`));
  if(error) out.push(errorView(error));
  if(texts.some(Boolean)) {
    out.push(h('dl', {}, ...lines.flatMap((line, i) => [h('dt', {}, line.text), h('dd', {dir: 'auto'}, texts[i] || localized('empty'))])));
  }
  return out;
}

/* ---------- 通用设置 ---------- */

/** 简体、繁体都是「中文」，这里按大类列。 */
const READABLE = [...new Set(LANGUAGES.map(l => baseLang(l.code)))];

function renderGeneral(): void {
  const active = document.activeElement;
  const fill = (el: HTMLInputElement, value: string) => {
    if(el !== active) el.value = value;
  };

  const known = LANGUAGES.some((l) => l.code === settings.targetLang);
  const select = $<HTMLSelectElement>('target');
  if(select !== active && $('target-custom') !== active) {
    select.value = known ? settings.targetLang : CUSTOM;
    $('target-custom').hidden = known;
    $('target-custom').value = known ? '' : settings.targetLang;
  }
  for(const box of document.querySelectorAll<HTMLInputElement>('#read-langs input')) box.checked = settings.readLangs.includes(box.value);
  for(const box of document.querySelectorAll<HTMLInputElement>('[data-kind]')) {
    box.checked = settings.autoTranslate[box.dataset.kind as ChatKind];
  }
  fill($('instructions'), settings.instructions);
  fill($('glossary'), settings.glossary);
  fill($('context-size'), String(settings.contextSize));
  fill($('concurrency'), String(settings.concurrency));
  $('auto-summary').checked = settings.autoSummary;
}

function bindGeneral(): void {
  const select = $<HTMLSelectElement>('target');
  const custom = $('target-custom');

  select.addEventListener('change', () => {
    custom.hidden = select.value !== CUSTOM;
    if(select.value === CUSTOM) custom.focus();
    else {
      const lang = select.value;
      void update((s) => (s.targetLang = lang));
    }
  });
  custom.addEventListener('change', () => {
    const lang = custom.value.trim();
    if(lang) void update((s) => (s.targetLang = lang));
  });


  $('read-langs').addEventListener('change', () => {
    const checked = [...document.querySelectorAll<HTMLInputElement>('#read-langs input:checked')].map((box) => box.value);
    void update((s) => (s.readLangs = checked));
  });
  for(const box of document.querySelectorAll<HTMLInputElement>('[data-kind]')) {
    box.addEventListener('change', () => {
      const {checked} = box;
      void update((s) => (s.autoTranslate[box.dataset.kind as ChatKind] = checked));
    });
  }
  $('auto-summary').addEventListener('change', () => {
    const {checked} = $('auto-summary');
    void update((s) => (s.autoSummary = checked));
  });
  for(const [id, key] of [['context-size', 'contextSize'], ['concurrency', 'concurrency']] as const) {
    $(id).addEventListener('change', () => {
      const {valueAsNumber} = $(id);
      void update((s) => (s[key] = valueAsNumber)).then(() => ($(id).value = String(settings[key])));
    });
  }
  for(const id of ['instructions', 'glossary'] as const) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const store = () => {
      clearTimeout(timer);
      const {value} = $(id);
      if(value !== settings[id]) void update((s) => (s[id] = value));
    };
    $(id).addEventListener('input', () => {
      clearTimeout(timer);
      timer = setTimeout(store, 600);
    });
    $(id).addEventListener('change', store);
  }
}

/* ---------- 已经打开的 Telegram 页面 ---------- */

/** 在扩展安装或更新之前打开的页面里没有我们的脚本，发消息会失败。 */
async function staleTabs(): Promise<chrome.tabs.Tab[]> {
  const tabs = await chrome.tabs.query({url: TELEGRAM});
  const alive = await Promise.all(tabs.map((tab) => chrome.tabs.sendMessage(tab.id!, {push: 'ping'}).then(() => true, () => false)));
  return tabs.filter((_, i) => !alive[i]);
}

async function checkTabs(): Promise<void> {
  $('stale').hidden = !(await staleTabs()).length;
}

/* ---------- 启动 ---------- */

// Relabel controls in place. Never reset the connection editor or move keys on a language change.
function applyLanguage(choice: unknown): void {
  const tag = resolveLocale(choice, chrome.i18n.getUILanguage());
  localize(tag);
  refreshBudget();
  const picker = $<HTMLSelectElement>('ui-language');
  picker.options[0]!.text = t('automatic');
  picker.value = typeof choice === 'string' && locales.includes(choice) ? choice : '';
  picker.dir = rtl(tag) ? 'rtl' : 'ltr';
  $<HTMLAnchorElement>('privacy').href = 'https://github.com/akakenle/tg-translate/blob/main/PRIVACY.md' +
    (tag.startsWith('zh') ? '' : '#english');
  $<HTMLSelectElement>('f-auth').options[0]!.text = t('authAuto') + ' (Bearer → x-api-key)';
  const preset = $<HTMLSelectElement>('f-preset');
  preset.options[0]!.text = t('custom');
  PRESETS.forEach((p, i) => {
    preset.options[i + 1]!.text = p.label + (p.baseUrl.startsWith('http://localhost:') ? ' · ' + t('local') : '');
  });
  for(const opt of $<HTMLSelectElement>('target').options) {
    opt.text = opt.value === CUSTOM ? t('other') : languageName(opt.value);
  }
  for(const box of document.querySelectorAll<HTMLInputElement>('#read-langs input')) {
    box.nextElementSibling!.textContent = languageName(box.value);
  }
  if(editing) {
    editorTitle();
    describeUrl();
    describeKey();
    formError(validation.key, validation.field);
    if(!$('f-model-note').querySelector('[data-msg]')) presetHint();
  }
  $('status').textContent = '';
}

async function start(): Promise<void> {
  settings = await loadSettings();
  const {uiLanguage} = await chrome.storage.local.get(UI_KEY);
  const picker = $<HTMLSelectElement>('ui-language');
  picker.append(new Option('', ''), ...locales.map(code => {
    const option = new Option(new Intl.DisplayNames([code], {type: 'language'}).of(code), code);
    option.lang = code;
    option.dir = 'auto';
    return option;
  }));
  $('f-preset').append(new Option('', '-1'), ...PRESETS.map((p, i) => new Option(p.label, String(i))));
  $('target').append(...LANGUAGES.map(l => new Option('', l.code)), new Option('', CUSTOM));
  $('read-langs').append(...READABLE.map(code => h('label', {}, h('input', {type: 'checkbox', value: code}), h('span', {}))));
  buildStarters();
  applyLanguage(uiLanguage);
  picker.addEventListener('change', () => {
    void chrome.storage.local.set({[UI_KEY]: picker.value}).catch(() => status(t('saveFailed')));
  });
  $('trial-text').value = TRIAL_EXAMPLE;
  bindGeneral();
  renderGeneral();
  await renderConnections();
  document.querySelector('main')!.hidden = false;
  if(!settings.connections.length) openEditor(null);

  $('add').addEventListener('click', () => openEditor(null));
  $('cancel').addEventListener('click', closeEditor);
  $('f-preset').addEventListener('change', choosePreset);
  $('f-model').addEventListener('input', syncStarter);
  $('f-body').addEventListener('input', syncStarter);
  for(const {id, values} of fields) {
    $(id).addEventListener('input', () => {
      const now = typedOrigin();
      if(now) values.set(now, $(id).value);
      describeKey();
    });
  }
  $('f-url').addEventListener('input', () => {
    $('f-consent').checked = false;
    urlChanged(false);
    const url = normalizeBaseUrl($('f-url').value);
    $('f-preset').value = String(url.ok ? PRESETS.findIndex((p) => p.baseUrl === url.baseUrl) : -1);
    presetHint();
  });
  $<HTMLFormElement>('editor').addEventListener('submit', (e) => {
    e.preventDefault();
    const form = readForm(true);
    if(form) void save(form.conn, chrome.permissions.request({origins: [form.origin]}));
  });
  $('f-models').addEventListener('click', () => {
    const form = readForm(false);
    if(form) void readModels(form.conn, chrome.permissions.request({origins: [form.origin]}));
  });
  $('trial-run').addEventListener('click', () => void runTrial());

  $('clear-cache').addEventListener('click', () => {
    if(confirm(t('confirmCache'))) {
      void call('clearCache', null).then((n) => status(t('cleared') + ' · ' + n), (err) => status(t(errorOf(err).kind)));
    }
  });
  $('clear-chats').addEventListener('click', () => {
    if(confirm(t('confirmChats'))) {
      void clearChatPrefs().then((n) => status(t('cleared') + ' · ' + n));
    }
  });

  $('reload').addEventListener('click', () => {
    void staleTabs().then((tabs) => Promise.all(tabs.map((tab) => chrome.tabs.reload(tab.id!)))).then(() => ($('stale').hidden = true));
  });
  document.addEventListener('visibilitychange', () => {
    if(!document.hidden) void checkTabs();
  });
  void checkTabs();

  chrome.storage.onChanged.addListener((changes, area) => {
    if(area !== 'local' || (!changes[UI_KEY] && !changes[SETTINGS_KEY])) return;
    if(changes[UI_KEY]) applyLanguage(changes[UI_KEY].newValue);
    if(changes[SETTINGS_KEY]) {
      adopt(cleanSettings(changes[SETTINGS_KEY].newValue));
      renderGeneral();
    }
    void renderConnections();
  });
  chrome.permissions.onAdded.addListener(() => void renderConnections());
  chrome.permissions.onRemoved.addListener(() => void renderConnections());
}

void start();
