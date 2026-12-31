/** 把用户粘贴的各种写法统一成 SDK 要的 baseURL。 */

export type UrlResult =
  | {ok: true, baseUrl: string, endpoint: string, origin: string, suggestion?: string}
  | {ok: false, reason: 'emptyUrl' | 'invalidUrl' | 'protocol' | 'insecure' | 'credentials' | 'openai', error: string, suggestion?: string};

/** 本机和局域网服务使用更长的响应超时。 */
export function isLocalHost(hostname: string): boolean {
  const h = hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if(h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h === '::1') return true;
  if(/^(fc|fd)[0-9a-f]{2}:/.test(h) || /^fe80:/.test(h)) return true;
  const m = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(h);
  if(!m) return false;
  const a = Number(m[1]), b = Number(m[2]);
  return a === 127 || a === 10 || a === 0 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31) ||
    (a === 169 && b === 254) || (a === 100 && b >= 64 && b <= 127);
}

/** 这几家的 OpenAI 格式和 Messages 格式不在同一个地址下，粘错了要提醒。 */
const MESSAGES_PATHS: readonly [host: RegExp, wrongPath: RegExp, rightPath: string][] = [
  [/^api\.(?:deepseek\.com|moonshot\.(?:ai|cn)|xiaomimimo\.com|minimax\.(?:io|cn))$/, /^$/, '/anthropic'],
  [/^(?:open\.bigmodel\.cn|api\.z\.ai)$/, /^(?:\/api(?:\/coding)?(?:\/paas(?:\/v4)?)?)?$/, '/api/anthropic'],
  [/^dashscope(?:-intl)?\.aliyuncs\.com$|\.maas\.aliyuncs\.com$/, /^(?:\/compatible-mode)?$/, '/apps/anthropic'],
  [/^ark\.[\w-]+\.volces\.com$/, /^(?:\/api(?:\/v3)?)?$/, '/api/compatible'],
  [/^openrouter\.ai$/, /^$/, '/api']
];

// 只有回环地址允许明文，避免把密钥和聊天内容暴露在网络上。
const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]']);

export function normalizeBaseUrl(input: string): UrlResult {
  let text = input.trim().replace(/^["'“”‘’`]+|["'“”‘’`]+$/g, '').trim();
  if(!text) return {ok: false, reason: 'emptyUrl', error: '请填写接口地址'};

  if(!/^[a-z][a-z0-9+.-]*:\/\//i.test(text)) {
    const host = text.startsWith('[::1]') ? '[::1]' : text.split(/[/:?#]/)[0]!.toLowerCase();
    text = (LOOPBACK.has(host) ? 'http://' : 'https://') + text;
  }

  let url: URL;
  try {
    url = new URL(text);
  } catch{
    return {ok: false, reason: 'invalidUrl', error: '地址格式不对，应类似 https://api.example.com'};
  }

  if(url.protocol !== 'https:' && url.protocol !== 'http:') return {ok: false, reason: 'protocol', error: '只支持 https 或 http 地址'};
  if(url.protocol === 'http:' && !LOOPBACK.has(url.hostname)) {
    return {ok: false, reason: 'insecure', error: 'HTTP 没有加密。远程和局域网接口请使用 HTTPS，只有本机回环地址可使用 HTTP。'};
  }
  if(url.username || url.password) return {ok: false, reason: 'credentials', error: '地址里不要带用户名或密码，key 请填在下面'};

  const openAi = /\/chat\/completions\/*$/.test(url.pathname);
  const path = url.pathname
  .replace(/\/+$/, '')
  .replace(/\/chat\/completions$/, '')
  .replace(/\/v1(?:\/messages(?:\/count_tokens)?|\/models)?$/, '')
  .replace(/\/+$/, '');
  const right = MESSAGES_PATHS.find(([host, wrong]) => host.test(url.hostname) && wrong.test(path))?.[2];
  const suggestion = right && {suggestion: url.origin + right};
  if(openAi) {
    return {ok: false, reason: 'openai', error: '这是 OpenAI 格式的地址，请填这家服务的 Messages（Anthropic 兼容）地址', ...suggestion};
  }

  const baseUrl = url.origin + path;
  return {
    ok: true,
    baseUrl,
    endpoint: baseUrl + '/v1/messages',
    origin: `${url.protocol}//${url.hostname}/*`,
    ...suggestion
  };
}
