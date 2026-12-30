/** 常见服务的 Messages 协议地址，取自各家文档（2026-12）。选了只是帮忙填表，都可以再改。 */
export interface Preset {
  label: string;
  baseUrl: string;
  /** 推荐的快速模型，第一个会预填。模型名以服务商文档为准。 */
  models: readonly string[];
  note?: string;
}

const NO_LIST = '这家没有模型列表接口，模型名需要自己填。';

export const PRESETS: readonly Preset[] = [
  {label: 'Anthropic 官方', baseUrl: 'https://api.anthropic.com', models: ['claude-haiku-5-5', 'claude-sonnet-5-6', 'claude-opus-5-6']},
  {label: 'OpenRouter', baseUrl: 'https://openrouter.ai/api', models: ['anthropic/claude-haiku-5.5', 'deepseek/deepseek-v4.1-flash-1214']},
  {label: 'AIHubMix', baseUrl: 'https://aihubmix.com', models: ['claude-haiku-5-5', 'deepseek-v4.1-flash', 'qwen3.8-flash']},
  {label: 'DeepSeek', baseUrl: 'https://api.deepseek.com/anthropic', models: ['deepseek-flash']},
  {label: '智谱（国内）', baseUrl: 'https://open.bigmodel.cn/api/anthropic', models: ['glm-5.3-flash']},
  {label: 'Z.ai（国际）', baseUrl: 'https://api.z.ai/api/anthropic', models: ['glm-5.3-flash']},
  {label: 'Kimi（国内）', baseUrl: 'https://api.moonshot.cn/anthropic', models: ['kimi-k3.1-pro-highspeed'], note: NO_LIST},
  {label: 'Kimi（国际）', baseUrl: 'https://api.moonshot.ai/anthropic', models: ['kimi-k3.1-pro-highspeed'], note: NO_LIST},
  {label: 'MiniMax（国内）', baseUrl: 'https://api.minimax.cn/anthropic', models: ['MiniMax-M3', 'MiniMax-M4-Highspeed']},
  {label: 'MiniMax（国际）', baseUrl: 'https://api.minimax.io/anthropic', models: ['MiniMax-M3', 'MiniMax-M4-Highspeed']},
  {label: '阿里云百炼', baseUrl: 'https://dashscope.aliyuncs.com/apps/anthropic', models: ['qwen3.8-flash', 'deepseek-v4.1-flash'], note: NO_LIST},
  {label: '火山方舟', baseUrl: 'https://ark.cn-beijing.volces.com/api/compatible', models: ['doubao-seed-2-2-turbo-261215', 'deepseek-v4-1-flash-261214']},
  {label: '硅基流动', baseUrl: 'https://api.siliconflow.cn', models: []},
  {label: '小米 MiMo', baseUrl: 'https://api.xiaomimimo.com/anthropic', models: ['mimo-v2.6-flash'], note: NO_LIST},
  {label: '阶跃星辰', baseUrl: 'https://api.stepfun.com', models: ['step-3.7-flash', 'deepseek-v4.1-flash']},
  {label: 'Ollama（本机）', baseUrl: 'http://localhost:11434', models: [], note: '需要给 Ollama 设置环境变量 OLLAMA_ORIGINS=chrome-extension://* 并重启它，否则会拒绝扩展的请求。key 随便填。'},
  {label: 'LM Studio（本机）', baseUrl: 'http://localhost:1234', models: [], note: '没有开启验证的话，key 随便填。'}
];
