import {readFileSync, readdirSync} from 'node:fs';
import {it, expect} from 'vitest';
import {locales, resolveLocale, rtl} from '../src/options/i18n';
import {PRESETS} from '../src/options/presets';
import en from '../src/options/locales/en.json';

it.each([
  ['en-GB','en'], ['es-419','es'], ['pt_BR','pt'], ['fil-PH','fil'], ['tl','fil'],
  ['zh-HK','zh-Hant'], ['zh-TW','zh-Hant'], ['zh-CN','zh-Hans'], ['zh-Hans-SG','zh-Hans'],
  ['iw-IL','he'], ['ar-EG','ar'], ['unknown_tag!','en'], ['sv-SE','en']
])('resolves browser locale %s', (browser, expected) => {
  expect(resolveLocale('',browser)).toBe(expected);
  expect(resolveLocale('missing',browser)).toBe(expected);
  expect(resolveLocale('ja',browser)).toBe('ja');
});

it('uses all website languages and complete catalogs with valid metadata', () => {
  const tags = readdirSync('website/locales').map(f=>readFileSync('website/locales/'+f,'utf8').split('|')[0]);
  expect([...locales].sort()).toEqual(tags.sort());
  expect(locales.filter(rtl).sort()).toEqual(['ar','fa','he']);
  for(const tag of locales) {
    const data = JSON.parse(readFileSync('src/options/locales/'+tag.toLowerCase()+'.json','utf8'));
    expect(Object.keys(data).sort(),tag).toEqual(Object.keys(en).sort());
    expect(Object.values(data).every(s=>typeof s==='string' && s.trim()),tag).toBe(true);
    expect(data.extensionName.length).toBeLessThanOrEqual(75);
    expect(data.description.length).toBeLessThanOrEqual(132);
  }
});

it('uses valid message keys for text, accessibility and placeholders', () => {
  const html = readFileSync('src/options/options.html','utf8');
  for(const [,key] of html.matchAll(/data-(?:msg|label|hint)="([^"]+)"/g)) {
    expect(en).toHaveProperty(key!);
  }
});

it('only lists the supported global and local providers', () => {
  expect(PRESETS.map(p=>p.baseUrl)).toEqual([
    'https://api.anthropic.com','https://openrouter.ai/api','https://aihubmix.com',
    'https://api.deepseek.com/anthropic','https://api.z.ai/api/anthropic',
    'https://api.moonshot.ai/anthropic','https://api.minimax.io/anthropic',
    'http://localhost:11434','http://localhost:1234'
  ]);
});
