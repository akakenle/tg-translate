// AIHubMix DeepSeek V4.1 Flash 1214, USD per million tokens. Reference prices, not a live quote.
// https://aihubmix.com/model/deepseek-v4.1-flash-1214
// https://aihubmix.com/blog/how-to-use-deepseek-v4-1-flash-1214-setup-keys-and-first-call
import estimates from './estimates.json' with {type: 'json'};

// Sample rates checked 2027-01-01. Never infer a renewal from the current date.
const pricing = {input: 0.0485, output: 0.194};

export function budget(tag: string) {
  const copy = estimates[tag.toLowerCase() as keyof typeof estimates];
  const {input, output} = pricing;
  // Five independent 20-character replies, including prompt and translation tags. See website/README.md.
  const characters = 100 * 1_000_000 / (1146 * input + 117 * output);
  const count = new Intl.NumberFormat(tag, {notation: tag.startsWith("zh") ? "compact" : "standard", maximumSignificantDigits: 3}).format(characters);
  return {
    ...copy,
    summary: copy.summary.replace('{count}', count),
    rates: `${copy.price} · $${input} / $${output}`
  };
}
