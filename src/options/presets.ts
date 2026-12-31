/** International Messages endpoints only. Never rewrite a saved connection to another origin. */
export interface Preset {
  label: string;
  baseUrl: string;
  models: readonly string[];
  note?: 'manual' | 'ollama' | 'lmStudio';
}

export const PRESETS: readonly Preset[] = [
  {label: 'Anthropic', baseUrl: 'https://api.anthropic.com', models: ['claude-haiku-5-5', 'claude-sonnet-5-6', 'claude-opus-5-6']},
  {label: 'OpenRouter', baseUrl: 'https://openrouter.ai/api', models: ['anthropic/claude-haiku-5.5', 'deepseek/deepseek-v4.1-flash-1214']},
  {label: 'AIHubMix', baseUrl: 'https://aihubmix.com', models: ['claude-haiku-5-5', 'deepseek-v4.1-flash', 'qwen3.8-flash']},
  {label: 'DeepSeek', baseUrl: 'https://api.deepseek.com/anthropic', models: ['deepseek-flash']},
  {label: 'Z.ai', baseUrl: 'https://api.z.ai/api/anthropic', models: ['glm-5.3-flash']},
  {label: 'Kimi', baseUrl: 'https://api.moonshot.ai/anthropic', models: ['kimi-k3.1-pro-highspeed'], note: 'manual'},
  {label: 'MiniMax', baseUrl: 'https://api.minimax.io/anthropic', models: ['MiniMax-M3', 'MiniMax-M4-Highspeed']},
  {label: 'Ollama', baseUrl: 'http://localhost:11434', models: [], note: 'ollama'},
  {label: 'LM Studio', baseUrl: 'http://localhost:1234', models: [], note: 'lmStudio'}
];
