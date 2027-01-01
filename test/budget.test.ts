import {expect, it} from 'vitest';
import {budget} from '../src/options/budget';
import {locales} from '../src/options/i18n';
import starters from '../src/options/starters.json';
import {PRESETS} from '../src/options/presets';

it('estimates the sample volume using the indicated rates', () => {
  expect(budget('en').summary).toContain('1,280,000');
});

it.each(locales)('shows an illustrative rate without a deadline for %s', (lang) => {
  const quote = budget(lang);
  expect(quote.promo.trim()).not.toBe('');
  expect(quote.promo + quote.rates).not.toMatch(/UTC|2027|\d{1,2}:\d{2}/);
  expect(quote.summary).not.toContain('{count}');
  expect(quote.rates).toContain('$0.0485 / $0.194');
});

it('prefills the advertised model IDs for the correct origins', () => {
  for(const p of Object.values(starters)) {
    const preset = PRESETS.find(provider=>provider.baseUrl===p.baseUrl);
    expect(preset?.models[0]).toBe(p.model);
  }
  expect(starters.openrouter.model).toBe('openrouter/free');
  expect(starters.aihubmix.model).toBe('deepseek-v4.1-flash-1214');
});
