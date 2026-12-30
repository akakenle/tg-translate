import {describe, expect, it} from 'vitest';
import {newConnection} from '../src/shared/settings';
import {cleanDetail, describeBody, fromStatus} from '../src/worker/errors';

const conn = newConnection({baseUrl: 'https://api.example.com', apiKey: 'sk-secret-key'});

describe('各家的报错', () => {
  it.each([
    ['Anthropic', 401, {type: 'error', error: {type: 'authentication_error', message: 'invalid x-api-key'}}, 'auth', '401：invalid x-api-key'],
    ['智谱', 400, {error: {code: '1211', message: 'Unknown Model, please check the model code.'}}, 'not_found', '400：Unknown Model, please check the model code.'],
    ['硅基流动', 400, {code: 20012, message: 'Model does not exist. Please check it carefully.', data: null}, 'not_found', '400：Model does not exist. Please check it carefully.'],
    ['vLLM', 401, {error: 'Unauthorized'}, 'auth', '401：Unauthorized'],
    ['Anthropic 停用账号', 400, {type: 'error', error: {type: 'invalid_request_error', message: 'This organization has been disabled.'}}, 'auth', '400：This organization has been disabled.'],
    ['xAI 的 key 不对', 400, {error: 'Incorrect API key provided: xx. You can obtain an API key from https://console.x.ai.'}, 'auth', '400：Incorrect API key provided: xx. You can obtain an API key from https://console.x.ai.'],
    ['Gemini 的 key 不对', 400, {error: {code: 400, message: 'API key not valid. Please pass a valid API key.', status: 'INVALID_ARGUMENT'}}, 'auth', '400：API key not valid. Please pass a valid API key.'],
    ['中转站的 key 过期', 400, {error: {message: 'API Key 已过期'}}, 'auth', '400：API Key 已过期'],
    ['Groq 停用账号', 400, {error: {message: 'Organization has been restricted. Please reach out to support.'}}, 'auth', '400：Organization has been restricted. Please reach out to support.'],
    ['智谱的模型下线', 400, {error: {code: '1221', message: 'API glm-4 已下线。'}}, 'not_found', '400：API glm-4 已下线。'],
    ['New API 没有给模型定价', 400, {error: {message: '模型 foo 倍率或价格未配置，请联系管理员设置'}}, 'not_found', '400：模型 foo 倍率或价格未配置，请联系管理员设置'],
    ['Anthropic 到了自己设的用量上限', 400, {error: {message: 'You have reached your specified API usage limits. You will regain access on 2027-01-01 at 00:00 UTC.'}}, 'billing', '400：You have reached your specified API usage limits. You will regain access on 2027-01-01 at 00:00 UTC.'],
    ['欠费', 403, {error: {message: 'Your account is in arrears'}}, 'billing', '403：Your account is in arrears'],
    ['One API 的令牌额度', 401, {error: {message: '该令牌额度已用尽'}}, 'billing', '401：该令牌额度已用尽'],
    ['阿里云欠费', 400, {code: 'Arrearage', message: 'Access denied, please make sure your account is in good standing.'}, 'billing', '400：Access denied, please make sure your account is in good standing.'],
    ['AWS 权限不够', 403, {message: 'insufficient permissions'}, 'auth', '403：insufficient permissions'],
    ['只认 x-api-key', 422, {detail: [{type: 'missing', loc: ['header', 'x-api-key'], msg: 'Field required'}]}, 'auth', '422：{"detail":[{"type":"missing","loc":["header","x-api-key"],"msg":"Field required"}]}'],
    ['OpenRouter 的模型名', 400, {error: {message: 'abc is not a valid model ID', code: 400}}, 'not_found', '400：abc is not a valid model ID'],
    ['DeepSeek 的模型名', 400, {error: {message: 'The supported API model names are a or b, but you passed c.'}}, 'not_found', '400：The supported API model names are a or b, but you passed c.'],
    ['限流', 429, {error: {message: 'Rate limit exceeded'}}, 'rate_limit', '429：Rate limit exceeded'],
    ['没有说明', 502, '', 'server', 'HTTP 502']
  ])('%s', (_, status, body, kind, detail) => expect(fromStatus(status, body, null, conn).info).toMatchObject({kind, detail}));

  it.each([
    ['智谱', 400, {error: {code: '1301', message: 'System detected potentially unsafe or sensitive content in input or generation.'}}],
    ['Kimi', 400, {error: {type: 'content_filter', message: 'The request was rejected because it was considered high risk'}}],
    ['火山方舟', 400, {error: {code: 'InputTextSensitiveContentDetected', message: 'The request failed because the input text may contain sensitive information.'}}],
    ['DeepSeek', 400, {error: {message: 'Content Exists Risk', type: 'invalid_request_error'}}],
    ['阿里云', 400, {code: 'DataInspectionFailed', message: 'Input data may contain inappropriate content.'}],
    ['MiniMax', 200, {base_resp: {status_code: 1026, status_msg: 'input new_sensitive'}}],
    ['只有代码、没有说明', 400, {error: {code: 'content_filter', message: 'Request rejected'}}],
    ['OpenRouter', 403, {error: {code: 403, message: 'Your chosen model requires moderation and your input was flagged'}}],
    ['New API 的敏感词过滤', 500, {type: 'error', error: {type: 'sensitive_words_detected', message: 'sensitive words detected'}}],
    ['OpenAI', 400, {error: {message: 'Invalid prompt: your prompt was flagged as potentially violating our usage policy.', code: 'invalid_prompt'}}],
    ['Gemini（经 New API）', 400, {error: {message: 'request blocked by Gemini API: PROHIBITED_CONTENT'}}],
    ['xAI', 403, {error: 'Content violates usage guidelines. Failed check: SAFETY_CHECK_TYPE_CSAM'}],
    ['网关的防注入', 403, {error: {code: 403, message: 'Request blocked: prompt injection patterns detected'}}],
    ['中文说法', 400, {error: {message: '您输入的内容不合规，请修改后重试'}}],
    ['「不合规」写在前面', 400, {error: {message: '检测到不合规内容，已拦截'}}],
    ['451', 451, {error: {message: 'blocked'}}],
    ['小米', 421, {error: {message: 'The request was rejected'}}]
  ])('内容审核没放行（%s）：只算这几条消息的问题', (_, status, body) => {
    expect(fromStatus(status, body, null, conn).info.kind).toBe('refusal');
  });

  it.each([
    ['模型名区分大小写', 400, 'Model not found. Model names are case-sensitive.', 'not_found'],
    ['模型名不分大小写', 400, 'Unknown parameter. Header names are case-insensitive.', 'bad_request'],
    ['账号被风控', 403, 'Your account has been flagged as high risk', 'auth'],
    ['参数不合规', 400, '请求参数不合规：messages', 'bad_request'],
    ['某个参数不合规', 400, '参数 thinking 不合规，请检查', 'bad_request'],
    ['输入的参数不合规', 400, '输入参数不合规：thinking', 'bad_request'],
    ['消息的格式不合规', 400, '消息格式不合规', 'bad_request'],
    ['大小写敏感', 400, '模型名称大小写敏感，请检查 model 参数', 'bad_request'],
    ['账号涉嫌违规被封', 403, '您的账号涉嫌违规，已被封禁，请联系客服', 'auth'],
    ['账号涉嫌违规被冻结', 400, '您的账户因涉嫌违规已被冻结', 'auth'],
    ['账号违反规范被停用', 403, 'Your account has been suspended because it violates usage guidelines.', 'auth'],
    ['账号因为内容被封', 403, '您的账号因涉嫌违规内容已被系统自动封禁', 'auth'],
    ['「帐号」', 400, '帐号因多次发送违规内容已被永久封禁', 'auth'],
    ['没说「已」，但开头就说了', 403, '账号被封禁：多次触发敏感词', 'auth'],
    ['用户被管理员封禁', 400, '用户已被管理员封禁，原因：内容违规', 'auth'],
    ['审核系统停用了账号', 403, 'Your account will be reviewed. It has been suspended because it triggered our moderation system.', 'auth'],
    ['普通的 500', 500, 'internal error, please check sensitive settings', 'server']
  ])('字面相近、但不是内容审核：%s', (_, status, message, kind) => {
    expect(fromStatus(status, {error: {message}}, null, conn).info.kind).toBe(kind);
  });

  it.each([
    'Content violates usage guidelines. Repeated violations may result in your account being suspended.', '内容违规，多次违规账号将被封禁',
    '您的输入包含敏感内容，多次违规将导致账号被封禁', '请求包含敏感词，请勿重复提交，以免账号被封禁', '提示词包含敏感信息，累计 5 次账号自动禁用',
    '内容违规，已被拦截，否则帐号会被冻结', '账号安全提示：输入已被禁用词规则拦截，属于违规内容',
    'Prompt was flagged by our moderation system. Repeated violations may get your account banned.', 'sensitive words detected, repeated violations will get your account banned',
    'Request rejected: sensitive content. Your account can be suspended if this continues.', "Blocked: your organization's content filter has restricted this topic"
  ])('只是警告以后可能封号：仍然只算这条消息的问题（%s）', (message) => {
    for(const status of [400, 403]) expect(fromStatus(status, {error: {message}}, null, conn).info.kind).toBe('refusal');
  });

  it.each([
    'The model produced invalid content. Consider modifying your prompt if you are seeing this error persistently.',
    'upstream model returned an invalid response', 'upstream load balancer closed the connection'
  ])('只是带着 model、balance 的字样：不是模型名不对、余额不足（%s）', (message) => {
    expect(fromStatus(400, {error: {message}}, null, conn).info.kind).toBe('bad_request');
  });

  it.each([
    ['没说是哪个字段', 400, {error: {message: 'Provider returned error', code: 400}}, true],
    ['说了是哪个字段', 400, {error: {message: 'thinking.type.disabled is not supported for this model'}}, false],
    ['key 不对', 401, {error: {message: 'invalid x-api-key'}}, false],
    ['服务出错', 500, {error: {message: 'Provider returned error'}}, false],
    ['返回了网页', 400, '<!DOCTYPE html><title>400 Bad Request</title>', false]
  ])('报错说得清不清楚：%s', (_, status, body, vague) => expect(fromStatus(status, body, null, conn).vague).toBe(vague));

  it('HTTP 200 里另有状态码：以里面的为准', () => {
    expect(fromStatus(200, {code: 401, msg: '令牌已过期或验证不正确', success: false}, null, conn).info).toMatchObject({kind: 'auth', detail: '401：令牌已过期或验证不正确'});
    expect(fromStatus(200, {error: {code: 429, message: 'slow down'}}, null, conn).info.kind).toBe('rate_limit');
    expect(fromStatus(200, {error: {message: 'max_tokens is too large'}}, null, conn).info.kind).toBe('bad_request');
  });

  it.each([
    ['什么都没有', '', 'server'],
    ['繁忙', {code: -1, msg: '系统繁忙，请稍后再试'}, 'server'],
    ['限流（MiniMax）', {base_resp: {status_code: 1002, status_msg: 'rate limit'}}, 'rate_limit'],
    ['限流（智谱）', {code: 1302, msg: '您当前使用该API的并发数过高，请降低并发', success: false}, 'rate_limit'],
    ['限流（New API）', {error: {message: 'Too many requests, please try again later.', code: 'rate_limit_exceeded'}}, 'rate_limit'],
    ['内部错误（MiniMax）', {base_resp: {status_code: 1024, status_msg: 'internal error'}}, 'server'],
    ['超时（MiniMax）', {base_resp: {status_code: 1001, status_msg: 'request timeout'}}, 'server']
  ])('HTTP 200 里包着临时的问题（%s）：过一会再试就好，不能当成设置有错', (_, body, kind) => {
    expect(fromStatus(200, body, null, conn).info.kind).toBe(kind);
  });

  it('HTTP 200、500 里说的其实是 404（智谱）：地址不对', () => {
    expect(fromStatus(200, {code: 500, msg: '404 NOT_FOUND', success: false}, null, conn).info.kind).toBe('not_found');
  });

  it('HTTP 200 里说没有这个模型', () => {
    expect(fromStatus(200, {base_resp: {status_code: 2022, status_msg: 'model is not exist'}}, null, conn).info.kind).toBe('not_found');
  });

  it.each([
    ['New API', {error: {code: 'model_not_found', message: '当前分组 default 下对于模型 x 无可用渠道（distributor）', type: 'new_api_error'}}],
    ['sub2api', {type: 'error', error: {type: 'api_error', message: 'No available accounts: no available accounts supporting model: x'}}]
  ])('中转站里没有这个模型，报的却是 503（%s）：说明是模型名的问题，也不马上再试', (_, body) => {
    const error = fromStatus(503, body, null, conn);
    expect(error.info).toMatchObject({kind: 'server', message: '这个接口现在没有这个模型可用，请核对模型名'});
    expect(error.retryAfter).toBeGreaterThan(10_000);
  });

  it('流里的 error 事件只能看类型', () => {
    expect(fromStatus(undefined, {error: {type: 'overloaded_error', message: 'x'}}, 'overloaded_error', conn).info.kind).toBe('server');
    expect(fromStatus(undefined, {error: {type: 'rate_limit_error', message: 'x'}}, 'rate_limit_error', conn).info.kind).toBe('rate_limit');
  });
  it.each([
    ['Your credit balance is too low to access the Anthropic API.', 'billing'], ['This organization has been disabled.', 'auth'],
    ['Provider returned error', 'bad_request'], ['stream closed before completed', 'server']
  ])('流里说「请求不合法」，还要看文字：%s → %s', (message, kind) => {
    expect(fromStatus(undefined, {error: {type: 'invalid_request_error', message}}, 'invalid_request_error', conn).info.kind).toBe(kind);
  });

  it.each([
    [400, 'This organization has been disabled.'], [400, '账号涉嫌违规，已被封禁'], [403, '用户已被封禁'], [403, 'User has been banned'],
    [400, '该用户已被管理员禁用'], [403, '您的帐号已被冻结'], [400, 'User has been permanently banned']
  ])('账号被停用（%i %s）：不说成 key 不对', (status, message) => {
    expect(fromStatus(status, {error: {message}}, null, conn).info).toMatchObject({kind: 'auth', message: '账号被服务商停用或限制了，请联系服务商'});
  });

  it('本机 403：没有说明才是 Ollama 拒绝来源；本机的中转服务会说清楚原因', () => {
    const local = newConnection({baseUrl: 'http://localhost:11434', apiKey: 'x'});
    expect(fromStatus(403, '', null, local).info.detail).toContain('OLLAMA_ORIGINS');
    const quota = fromStatus(403, {error: {message: '用户额度不足, 剩余额度: ¥0.000000', type: 'new_api_error'}}, null, local).info;
    expect(quota).toEqual({kind: 'billing', message: '账户余额或额度不足', detail: '403：用户额度不足, 剩余额度: ¥0.000000'});
  });

  it('被网站的防护页拦住：不能因为网页源码里的词当成内容审核', () => {
    const page = '<!DOCTYPE html><html><head><title>Just a moment...</title><meta http-equiv="content-security-policy" content="script-src \'unsafe-eval\'"></head><body>insufficient credit</body></html>';
    expect(fromStatus(403, page, null, conn).info).toMatchObject({kind: 'not_found', message: expect.stringContaining('防护'), detail: '403：返回了网页：Just a moment...'});
    expect(fromStatus(503, page, null, conn).info.kind).toBe('server');
    expect(fromStatus(200, page, null, conn).info.kind).toBe('not_found');
  });

  it.each([
    [403, {error: 'Client not allowed', message: 'Your client is not authorized to use this API key', allowedClients: ['claude_code']}],
    [403, {type: 'error', error: {type: 'permission_error', message: 'This group is restricted to Claude Code clients'}}],
    [400, {type: 'error', error: {type: 'invalid_request_error', message: 'This credential is only authorized for use with Claude Code and cannot be used for other API requests.'}}],
    [400, {error: {message: '请勿在 Claude Code CLI 之外使用接口'}}],
    [401, {error: {message: '暂不支持非 claude code 请求'}}]
  ])('key 只许在指定的客户端里用（%i %j）', (status, body) => {
    const error = fromStatus(status, body, null, conn);
    expect(error.info.message).toContain('只许在指定的客户端');
    expect(error.fixable).toBe(false);
  });

  it.each([
    [403, 'Your Claude Code subscription has expired', '没有权限'], [429, 'Claude Code usage limit reached', '太频繁']
  ])('只是提到 Claude Code，不算（%i %s）', (status, message, says) => {
    expect(fromStatus(status, {error: {message}}, null, conn).info.message).toContain(says);
  });

  it.each(['Request not allowed', 'This model is not available in your region.', 'Country, region, or territory not supported'])('不支持的地区：%s', (message) => {
    expect(fromStatus(403, {error: {type: 'forbidden', message}}, null, conn).info).toMatchObject({kind: 'auth', message: '接口不接受来自你所在地区的请求'});
  });
  it('不支持的地区，报的是 400（Gemini）', () => {
    expect(fromStatus(400, {error: {message: 'User location is not supported for the API use.'}}, null, conn).info).toMatchObject({kind: 'auth', message: '接口不接受来自你所在地区的请求'});
  });
});

describe('显示给用户之前', () => {
  it('去掉 key', () => expect(cleanDetail('bad key sk-secret-key!', conn)).toBe('bad key ***!'));
  it('网页只留标题', () => expect(cleanDetail('<!DOCTYPE html><title> 502 Bad Gateway </title>…', conn)).toBe('返回了网页：502 Bad Gateway'));
  it('太长截断', () => expect(cleanDetail('x'.repeat(1000), conn)).toHaveLength(301));
  it('认不出的结构原样给出', () => expect(describeBody({foo: 1})).toBe('{"foo":1}'));
  it('既有代号又有说明时，取说明', () => expect(describeBody({error: 'Daily cost limit exceeded', message: '已达到每日费用限制'})).toBe('已达到每日费用限制'));
});
