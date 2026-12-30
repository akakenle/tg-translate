// @vitest-environment happy-dom
import {expect, it} from 'vitest';
import {readText, type TextRules} from '../src/content/text';

const RULES: TextRules = {skip: '.time', atom: (el) => el.getAttribute('alt'), block: 'pre'};
const read = (html: string): string => {
  const el = document.createElement('div');
  el.innerHTML = html;
  return readText(el, RULES);
};

it('读出正文：保留换行和表情，去掉时间和行尾空格', () => {
  expect(read('안녕 <img alt="👋">  <br>내일 봐요\u00a0<span class="time">12:30</span>')).toBe('안녕 👋\n내일 봐요');
  expect(read('a<pre>b</pre>c')).toBe('a\nb\nc');
  expect(read('a<br><br><br><br>b')).toBe('a\n\nb');
});

it('一长串空格也不能让页面卡住', () => {
  const started = performance.now();
  expect(read(`a${' \t'.repeat(16_000)}b`)).toHaveLength(32_002);
  expect(performance.now() - started).toBeLessThan(500);
});
