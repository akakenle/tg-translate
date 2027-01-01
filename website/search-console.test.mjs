import test from 'node:test';
import assert from 'node:assert/strict';
import {queryDates, summarize} from './search-console.mjs';

test('end yesterday in Pacific time, including the DST change', () => {
  assert.equal(queryDates(new Date('2026-03-08T07:59Z')).endDate, '2026-03-06');
  assert.equal(queryDates(new Date('2026-03-08T08:00Z')).endDate, '2026-03-07');
  assert.equal(queryDates(new Date('2026-03-09T07:00Z')).endDate, '2026-03-08');
});

// A spike on the last day exposes unweighted averages of daily rates and positions.
const rows = Array.from({length: 56}, (_, i) => ({
  keys: [new Date(Date.UTC(2026, 0, i + 1)).toISOString().slice(0, 10)],
  clicks: 1, impressions: 10, position: 10
}));
Object.assign(rows.at(-1), {clicks: 12, impressions: 60, position: 4});

test('compare disjoint 7 and 28 day periods using totals, irrespective of API order', () => {
  const {days7, days28} = summarize(rows.toReversed());
  assert.equal(days7.current.ctr, 18 / 120);
  assert.equal(days7.current.position, 7);
  assert.equal(days7.delta.position, -3);
  assert.ok(Math.abs(days7.delta.ctrPoints - 5) < 1e-10);
  assert.equal(days28.previous.startDate, '2026-01-01');
  assert.equal(days28.current.startDate, '2026-01-29');
  assert.equal(days28.delta.clicks, 11);
  assert.equal(days28.delta.impressions, 50);
});

test('mark missing days and withhold deltas, even for gaps within the reported period', () => {
  assert.equal(summarize([]).status, 'no_data');
  const {days7, days28, latest} = summarize(rows.toSpliced(52, 1));
  assert.equal(latest.clicks, 12);
  assert.equal(days7.current.daysReported, 6);
  assert.equal(days7.current.status, 'incomplete');
  assert.equal(days7.delta, null);
  assert.equal(days28.delta, null);
  assert.equal(days28.previous.clicks, 28);
});
