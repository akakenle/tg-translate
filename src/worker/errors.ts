/** 把接口的各种报错整理成一句用户看得懂的中文，并判断该怎么处理。 */
import {APIConnectionError, APIConnectionTimeoutError, APIError} from '@anthropic-ai/sdk';
import type {ApiErrorInfo, Connection, ErrorKind} from '../shared/types';
import {isLocalHost} from '../shared/url';

export class TranslateError extends Error {
  /** 接口要求等多久再试（毫秒）。 */
  retryAfter = 0;
  /** 已经开始回答，中途才出的错。 */
  midway = false;
  /** 说的可能是「这个模型不支持某个字段」，换一种请求的写法也许就行。 */
  fixable = false;
  /** 说「不接受」，却没说是哪个字段。 */
  vague = false;

  constructor(readonly info: ApiErrorInfo, readonly status?: number) {
    super(info.message);
    this.name = 'TranslateError';
  }
}

const MESSAGES: Record<ErrorKind, string> = {
  no_connection: '还没有填写接口，请先到设置里添加',
  permission: '还没有允许扩展访问这个地址，请到设置里重新保存一次并点「允许」',
  auth: 'key 不对，或者这个 key 没有权限用这个模型',
  billing: '账户余额或额度不足',
  not_found: '地址或模型名不对',
  bad_request: '接口不接受这个请求',
  too_large: '内容太长，超过了接口的上限',
  rate_limit: '请求太频繁，或额度已用完',
  server: '接口那边出错了',
  network: '连不上接口',
  timeout: '接口太久没有回应',
  refusal: '模型或服务商拒绝翻译这条消息',
  bad_output: '模型没有按要求的格式返回译文',
  internal: '扩展内部出错'
};

export const NOTHING = '接口返回了空内容';
/** 马上再试也没有用。 */
const NOT_SOON = 60_000;

export const makeError = (kind: ErrorKind, detail?: string, status?: number): TranslateError =>
  new TranslateError({kind, message: MESSAGES[kind], ...(detail && {detail})}, status);

/** 各家的报错格式不一样，依次找最像说明文字的字段。 */
export function describeBody(body: unknown): string {
  if(typeof body === 'string') return body;
  if(!body || typeof body !== 'object') return '';
  const b = body as Record<string, any>;
  const candidates = [
    b.error?.message, b.message, b.msg, b.error, b.detail, b.base_resp?.status_msg, b.error_msg, b.errorMessage
  ];
  const found = candidates.find((c) => typeof c === 'string' && c.trim());
  return found ?? JSON.stringify(body);
}

const isHtml = (text: string): boolean => /^\s*<(?:!doctype|html)/i.test(text);
const titleOf = (html: string): string => /<title[^>]*>([^<]*)/i.exec(html)?.[1]?.trim() ?? '';

/** 去掉 key、压成一行、限制长度，才能显示给用户。 */
export function cleanDetail(text: string, conn: Pick<Connection, 'apiKey'>): string {
  let out = text;
  if(conn.apiKey.length >= 4) out = out.replaceAll(conn.apiKey, '***');
  if(isHtml(out)) {
    const title = titleOf(out);
    out = title ? `返回了网页：${title}` : '返回了网页，不是接口数据';
  }
  out = out.replace(/\s+/g, ' ').trim();
  return out.length > 300 ? out.slice(0, 300) + '…' : out;
}

const BILLING = /insufficient(?!.{0,20}(?:permission|scope|privilege))|API usage limits|balance(?![rd])|quota|credit|billing|arrear|overdue|good standing|欠费|余额|额度|充值/i;
const NO_MODEL = /model(?! (?:produced|returned|generated|output)\b).{0,60}(?:not (?:exist|found|support|available|allow|a valid)|does ?n[o']t exist|invalid|unknown)|not a valid model|supported (?:api )?model names?|not support (?:this |the )?model|(?:unknown|invalid|no such|unsupported) model|taken offline|模型.{0,20}(?:不存在|不支持|无效|未找到|未开通)|模型.{0,60}未配置|已下线/i;
const BAD_KEY = /api.?key|(?:un|not )authori[sz]ed|(?:invalid|expired|access) token|token.{0,20}(?:invalid|expired)|login fail|鉴权|认证|令牌/i;
/** key 有问题，报的却是 400。只认 x-api-key 的服务，没收到它时有的报「缺少参数」。 */
const BAD_KEY_400 = /x-api-key|(?:invalid|incorrect|expired) api.?key|api.?key.{0,20}(?:not valid|invalid|expired|无效|错误|过期)|(?:无效|错误)的? ?api.?key/i;
/**
 * 明说账号已经停用了。和内容审核的说法写在一起时，只有这样才算：「多次违规将导致账号被封禁」「may get your account banned」
 * 只是警告，当真的话，一条消息被拦下就会停掉所有对话。
 */
const ALREADY_DISABLED = new RegExp([
  /\b(?:organi[sz]ation|account|workspace|project|user)\b.{0,40}\b(?:(?:has|have)(?: \w+)? been|is|was)(?: now| \w+ly)? (?:disabled|suspended|deactivated|banned|restricted)\b/,
  /(?:^|[^\w\s]\s*)account (?:disabled|suspended|deactivated|banned)\b/,
  /(?:(?:[账帐][号户].{0,20}|用户)已经?被?|^(?:您的?|你的?|该|当前)?(?:[账帐][号户]|用户)被)(?:系统|平台|管理员|永久|临时|暂时|自动)*(?:停用|禁用(?!词)|封禁|冻结)/
].map((re) => re.source).join('|'), 'i');
/** 账号整个被停用，官方接口报的也是 400。没有提到内容审核时，说得含糊一点的也算；「可能会被停用」还是不算。 */
const DISABLED = new RegExp([
  /\b(?:organi[sz]ation|account|workspace|project)\b(?:(?!\b(?:may|might|could|will)\b).){0,40}\b(?<!\bbeing )(?:disabled|suspended|deactivated|banned|restricted)\b/,
  /[账帐][号户](?:(?![将会]|可能).){0,10}(?:停用|禁用|封禁|冻结)/,
  ALREADY_DISABLED
].map((re) => re.source).join('|'), 'i');
const LIMITED = /rate.?limit|(?:growth|conn\w*|usage) limit|too many requests|concurren|并发|频率|频繁|限流|请求过多/i;
const BUSY = /\bbusy\b|overload|high load|(?:try|retry)(?: again)? later|(?:internal|system|server|unknown) error|time(?:d )?out|繁忙|过载|稍后|(?:系统|内部|服务器)(?:错误|异常)/i;
const REGION = /\bregion\b|\bcountry\b|territor|request not allowed|地区|location is not supported/i;
const REGION_400 = /location is not supported/i;
/** 有的 key 只许在指定的客户端里用，多半是 Claude Code。 */
const OTHER_CLIENT = /client.{0,20}not (?:allowed|authorized|supported)|(?:only|restricted|limited|仅|只|非).{0,40}claude.?code|claude.?code.{0,20}(?:only|之外|以外)/i;
/** 报错提到了可有可无的字段。 */
const OPTIONAL_FIELD = /output_config|thinking|effort|max_(?:output_)?tokens/i;

/** 中转服务（New API、One API、sub2api）没有渠道提供这个模型，报的是 503：多半是模型名写错了，也可能只是暂时没有。 */
const NO_CHANNEL = /无可用渠道|no available (?:channel|account)|model_not_found/i;

/**
 * 服务商的内容审核没有放行，各家说法不同。只和这几条消息有关，换条消息就好了，不能当成设置有错。
 * 要避开字面相近的：模型名不分大小写（case-insensitive）、账号被风控（account … high risk）、参数或格式不合规。
 */
const MODERATED = /(?<!case[- ]?(?:in)?)sensitive|content[ _-]?filter|request.{0,60}high risk|exists risk|inappropriate|data_?inspection|moderation|censorship|unsafe|prohibited_content|prompt was flagged|prompt injection|safety system|violates usage guidelines|(?<!大小写)敏感|违规内容|内容(?:违规|安全|审核)|(?:内容|文本|输入|输出|消息)(?:(?!参数|格式|字段).){0,6}不合规|不合规的?(?:内容|信息|文本|表述|言论)|涉嫌违规/i;

/** 中转服务（New API 一类）自带的敏感词过滤，报的却是 500。 */
const WORD_FILTER = /sensitive[ _-]?words?|content[ _-]?filter|敏感词/i;

/** 中转服务和上游之间断了，却报成「请求不合法」（CLIProxyAPI）。 */
const DISCONNECTED = /stream (?:error|closed|disconnected)|disconnected before/i;

/** 有的接口出错也返回 HTTP 200，真正的状态码写在内容里。 */
function innerStatus(body: unknown): number | undefined {
  const b = body as Record<string, any> | null | undefined;
  const code = Number(b?.error?.code ?? b?.code ?? b?.status);
  return code >= 400 && code < 600 ? code : undefined;
}

/** @param clues 说明文字，加上各家自己的错误代码 */
function isModerated(status: number, clues: string): boolean {
  // 421 是小米的用法
  return status === 451 || status === 421 || (status < 429 && MODERATED.test(clues)) || (status >= 500 && WORD_FILTER.test(clues));
}

/** @param page 返回的是网页 */
function kindOf(status: number | undefined, type: string | null | undefined, detail: string, page: boolean): ErrorKind {
  // 接口不会用网页回答：地址填成了官网或登录页，或者被网站的防护页拦住了
  if(page && status !== undefined && status < 500 && ![408, 413, 429].includes(status)) return 'not_found';
  if(status === undefined || status === 200) {
    // 流里面的 error 事件，或者 200 里包着报错：只能看类型和文字
    if(type === 'overloaded_error' || type === 'api_error' || type === 'timeout_error') return 'server';
    if(type === 'rate_limit_error') return 'rate_limit';
    if(type === 'authentication_error' || type === 'permission_error') return 'auth';
    if(type === 'billing_error') return 'billing';
    if(type === 'not_found_error') return 'not_found';
    if(type === 'request_too_large') return 'too_large';
    if(type === 'invalid_request_error') return DISCONNECTED.test(detail) ? 'server' : rejected(detail);
    if(BILLING.test(detail)) return 'billing';
    if(BAD_KEY.test(detail)) return 'auth';
    if(LIMITED.test(detail)) return 'rate_limit';
    if(NO_MODEL.test(detail)) return 'not_found';
    return status === 200 && detail && !BUSY.test(detail) ? 'bad_request' : 'server';
  }
  if(status === 402) return 'billing';
  if(status === 401 || status === 403) return BILLING.test(detail) ? 'billing' : 'auth';
  if(status === 404 || status === 405) return 'not_found';
  if(status === 408) return 'timeout';
  if(status === 413) return 'too_large';
  if(status === 429) return 'rate_limit';
  // 智谱遇到不存在的路径，说的是「500：404 NOT_FOUND」
  if(status >= 500) return /^404 not.?found$/i.test(detail.trim()) ? 'not_found' : 'server';
  return rejected(detail);
}

/** 都叫「请求不合法」，其实 key、模型名、余额、账号的问题都有报成这样的。 */
function rejected(detail: string): ErrorKind {
  if(BAD_KEY_400.test(detail) || REGION_400.test(detail)) return 'auth';
  if(NO_MODEL.test(detail)) return 'not_found';
  if(BILLING.test(detail)) return 'billing';
  return DISABLED.test(detail) ? 'auth' : 'bad_request';
}

export function fromStatus(status: number | undefined, body: unknown, type: string | null | undefined, conn: Connection): TranslateError {
  const raw = describeBody(body), page = isHtml(raw);
  // 网页的源码里什么词都有，只看标题
  const words = page ? titleOf(raw) : raw;
  if(status === undefined || status === 200) status = innerStatus(body) ?? status;
  const b = body as Record<string, any> | null | undefined;
  const clues = [words, type, b?.error?.type, b?.error?.code, b?.code].filter((c) => typeof c === 'string').join(' ');
  // 「账号涉嫌违规，已被封禁」说的是账号，不是这条消息
  const kind = !page && !ALREADY_DISABLED.test(words) && isModerated(status ?? 200, clues) ? 'refusal' : kindOf(status, type, words, page);
  let detail = cleanDetail(raw, conn);
  if(status && status !== 200) detail = detail ? `${status}：${detail}` : `HTTP ${status}`;
  const error = makeError(kind, detail || (status === 200 ? NOTHING : ''), status);
  const {info} = error, otherClient = (kind === 'auth' || kind === 'bad_request') && OTHER_CLIENT.test(words);
  // 「某某模型不支持某字段」和「模型不存在」光看文字分不清，所以只要不能肯定是地址不对，就都算。
  // 中转服务还会把上游的 400 报成 500
  error.fixable = !page && !otherClient && (kind === 'bad_request' ||
    (kind === 'not_found' && status !== 404 && status !== 405) || (kind === 'server' && OPTIONAL_FIELD.test(words)));
  error.vague = error.fixable && kind === 'bad_request' && !OPTIONAL_FIELD.test(words);

  if(otherClient) {
    info.message = '这个 key 只许在指定的客户端（比如 Claude Code）里用，扩展用不了，请换一个';
  } else if(kind === 'auth' && DISABLED.test(words)) {
    info.message = '账号被服务商停用或限制了，请联系服务商';
  } else if(page && kind === 'not_found') {
    info.message = '这个地址返回的是网页，不是接口。可能填错了，或者被网站的防护拦住了';
  } else if(status && status >= 500 && NO_CHANNEL.test(clues)) {
    info.message = '这个接口现在没有这个模型可用，请核对模型名';
    error.retryAfter = NOT_SOON;
  } else if((status === 403 || REGION_400.test(words)) && kind === 'auth' && REGION.test(words)) {
    info.message = '接口不接受来自你所在地区的请求';
  } else if(status === 403 && !raw && isLocalHost(new URL(conn.baseUrl).hostname)) {
    // Ollama 拒绝陌生来源时，什么说明都不给
    info.message = '本机的模型服务拒绝了浏览器扩展的请求';
    info.detail = `${detail}。如果是 Ollama，请设置环境变量 OLLAMA_ORIGINS=chrome-extension://* 后重启它`;
  }
  return error;
}

/** Retry-After 可以是秒数，也可以是日期；有的接口另给毫秒数。 */
function readRetryAfter(headers: Headers | undefined): number {
  const exact = Number(headers?.get('retry-after-ms'));
  if(exact > 0) return exact;
  const value = headers?.get('retry-after');
  if(!value) return 0;
  const ms = Number.isNaN(Number(value)) ? Date.parse(value) - Date.now() : Number(value) * 1000;
  return Math.max(0, ms || 0);
}

/** 返回的不是 JSON 时，SDK 把原文放在 message 里，前后加上状态码和路径。 */
function readBody(err: APIError): unknown {
  if(err.error) return err.error;
  const text = err.message.replace(/^\d{3} /, '').replace(/ \([^()]*\bpath: [^()]*\)$/, '');
  return text === 'status code (no body)' ? '' : text;
}

export function toTranslateError(err: unknown, conn: Connection): TranslateError {
  if(err instanceof TranslateError) return err;
  if(err instanceof APIConnectionTimeoutError) return makeError('timeout');
  if(err instanceof APIConnectionError) {
    if(err.cause instanceof TranslateError) return err.cause;
    const cause = err.cause instanceof Error ? err.cause.message : '';
    // 浏览器只肯说这一句，等于没说
    if(cause === 'Failed to fetch') {
      return makeError('network', isLocalHost(new URL(conn.baseUrl).hostname) ? '可能是模型服务没有启动，或者地址、端口不对' : '可能是地址写错了、断网了，或者这家要开代理才能访问');
    }
    return makeError('network', cleanDetail(cause || err.message, conn));
  }
  if(err instanceof APIError) {
    const error = fromStatus(err.status, readBody(err), err.type, conn);
    error.retryAfter = Math.max(error.retryAfter, readRetryAfter(err.headers));
    return error;
  }
  return makeError('internal', cleanDetail(err instanceof Error ? err.message : String(err), conn));
}
