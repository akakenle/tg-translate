import {describe, expect, it} from 'vitest';
import {isLocalHost, normalizeBaseUrl} from '../src/shared/url';

const base = (input: string) => {
  const r = normalizeBaseUrl(input);
  return r.ok ? r.baseUrl : `错误：${r.error}`;
};

describe('接口地址', () => {
  it.each([
    ['https://api.anthropic.com', 'https://api.anthropic.com'],
    ['https://api.anthropic.com/', 'https://api.anthropic.com'],
    ['https://api.anthropic.com/v1', 'https://api.anthropic.com'],
    ['https://api.anthropic.com/v1/messages', 'https://api.anthropic.com'],
    ['https://api.anthropic.com/v1/messages/count_tokens', 'https://api.anthropic.com'],
    ['https://openrouter.ai/api/v1/models', 'https://openrouter.ai/api'],
    ['  "https://openrouter.ai/api/v1/" ', 'https://openrouter.ai/api'],
    ['https://api.deepseek.com/anthropic//', 'https://api.deepseek.com/anthropic'],
    ['https://api.stepfun.com/step_plan', 'https://api.stepfun.com/step_plan'],
    ['https://ark.cn-beijing.volces.com/api/compatible', 'https://ark.cn-beijing.volces.com/api/compatible'],
    ['api.example.com', 'https://api.example.com'],
    ['localhost:11434', 'http://localhost:11434'],
    ['192.168.1.5:4000/anthropic', 'https://192.168.1.5:4000/anthropic'],
    ['https://host.example/v1/messages?beta=true#x', 'https://host.example'],
    ['https://host.example/v1beta', 'https://host.example/v1beta']
  ])('%s', (input, expected) => expect(base(input)).toBe(expected));

  it.each(['', '   ', 'ftp://a.com', 'https://user:pw@a.com', 'https://', 'https://a.com/v1/chat/completions'])('不接受：%s', (input) => {
    expect(normalizeBaseUrl(input).ok).toBe(false);
  });

  it('显示最终请求地址和要申请的访问范围', () => {
    expect(normalizeBaseUrl('http://localhost:11434/v1')).toEqual({
      ok: true, baseUrl: 'http://localhost:11434', endpoint: 'http://localhost:11434/v1/messages', origin: 'http://localhost/*'
    });
  });

  it.each(['api.example.com', '10.0.0.2', 'localhost.example.com', 'machine.local', '0.0.0.0'])('拒绝未加密的 %s', (host) => {
    expect(normalizeBaseUrl('http://' + host)).toMatchObject({ok: false});
  });

  it.each(['localhost', '127.0.0.1', '[::1]'])('允许本机回环 %s', (host) => {
    expect(base(host + ':8080')).toBe('http://' + host + ':8080');
  });

  it.each([
    ['https://api.deepseek.com/v1', 'https://api.deepseek.com/anthropic'],
    ['https://api.deepseek.com/chat/completions', 'https://api.deepseek.com/anthropic'],
    ['https://api.moonshot.cn/v1', 'https://api.moonshot.cn/anthropic'],
    ['https://open.bigmodel.cn/api/paas/v4', 'https://open.bigmodel.cn/api/anthropic'],
    ['https://api.z.ai/api/coding/paas/v4/chat/completions', 'https://api.z.ai/api/anthropic'],
    ['https://dashscope.aliyuncs.com/compatible-mode/v1', 'https://dashscope.aliyuncs.com/apps/anthropic'],
    ['https://ark.cn-beijing.volces.com/api/v3', 'https://ark.cn-beijing.volces.com/api/compatible'],
    ['https://openrouter.ai', 'https://openrouter.ai/api']
  ])('认出 OpenAI 格式的地址并给出正确的：%s', (input, right) => expect(normalizeBaseUrl(input).suggestion).toBe(right));

  it.each(['https://api.deepseek.com/anthropic', 'https://open.bigmodel.cn/api/anthropic', 'https://openrouter.ai/api/v1', 'https://api.anthropic.com/v1', 'https://dashscope.aliyuncs.com/apps/anthropic'])('地址本来就对，不提醒：%s', (input) => {
    expect(normalizeBaseUrl(input).suggestion).toBeUndefined();
  });
});

it.each([
  ['localhost', true], ['127.0.0.1', true], ['[::1]', true], ['mac.local', true], ['172.16.0.9', true], ['100.100.1.1', true],
  ['172.32.0.1', false], ['8.8.8.8', false], ['localhost.example.com', false], ['100.128.0.1', false]
])('%s 是不是本机或内网：%s', (host, expected) => expect(isLocalHost(host)).toBe(expected));
