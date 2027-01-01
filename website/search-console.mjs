import {sign} from 'node:crypto';
import {readFileSync} from 'node:fs';

const properties = ['sc-domain:tgtranslate.app', 'https://tgtranslate.app/'];
const oauth = 'https://oauth2.googleapis.com/token';
const post = (url, headers, body) => fetch(url, {
  method: 'POST', headers, body, redirect: 'error', signal: AbortSignal.timeout(20_000)
});

async function accessToken() {
  if (process.env.GSC_ACCESS_TOKEN?.trim()) return process.env.GSC_ACCESS_TOKEN.trim();
  if (!process.env.GSC_CREDENTIALS_FILE) return null;
  const account = JSON.parse(readFileSync(process.env.GSC_CREDENTIALS_FILE, 'utf8'));
  if (account.type !== 'service_account' || !account.client_email || !account.private_key) throw Error();
  const encode = obj => Buffer.from(JSON.stringify(obj)).toString('base64url');
  const iat = Math.floor(Date.now() / 1000);
  const claims = {
    iss: account.client_email, aud: oauth, iat, exp: iat + 3600,
    scope: 'https://www.googleapis.com/auth/webmasters.readonly'
  };
  const input = encode({alg: 'RS256', typ: 'JWT'}) + '.' + encode(claims);
  const assertion = input + '.' + sign('RSA-SHA256', Buffer.from(input), account.private_key).toString('base64url');
  const res = await post(oauth, {}, new URLSearchParams({
    grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion
  }));
  const token = res.ok && (await res.json()).access_token;
  if (!token) throw Error();
  return token;
}

// Search Console groups dates in Pacific time. Do calendar arithmetic on date labels, even across DST.
const shift = (date, days) => new Date(Date.parse(date) + days * 86400000).toISOString().slice(0, 10);
export function queryDates(now) {
  const today = new Intl.DateTimeFormat('sv-SE', {timeZone: 'America/Los_Angeles'}).format(now);
  return {startDate: shift(today, -90), endDate: shift(today, -1)};
}

export function summarize(rows) {
  if (!rows.length) return {status: 'no_data'};
  const dates = new Map(rows.map(row => [row.keys[0], row]));
  const latestDate = [...dates.keys()].sort().at(-1);
  function period(days, endDate) {
    const startDate = shift(endDate, 1 - days);
    const records = Array.from({length: days}, (_, i) => dates.get(shift(startDate, i))).filter(Boolean);
    const range = {startDate, endDate, daysReported: records.length};
    // Dates omitted by the API aren't evidence of zero traffic.
    if (records.length !== days) return {...range, status: 'incomplete'};
    const sum = fn => records.reduce((total, row) => total + fn(row), 0);
    const clicks = sum(row => row.clicks);
    const impressions = sum(row => row.impressions);
    return {...range, status: 'complete', clicks, impressions,
      ctr: impressions ? clicks / impressions : null,
      position: impressions ? sum(row => row.impressions * row.position) / impressions : null};
  }
  function compare(days) {
    const current = period(days, latestDate);
    const previous = period(days, shift(latestDate, -days));
    const delta = current.status === 'complete' && previous.status === 'complete' ? {
      clicks: current.clicks - previous.clicks, impressions: current.impressions - previous.impressions,
      ctrPoints: current.ctr != null && previous.ctr != null ? (current.ctr - previous.ctr) * 100 : null,
      position: current.position != null && previous.position != null ? current.position - previous.position : null
    } : null;
    return {current, previous, delta};
  }
  return {status: 'ok', latest: period(1, latestDate), days7: compare(7), days28: compare(28)};
}

async function report() {
  let token;
  try { token = await accessToken(); }
  catch { return {status: 'authentication_failed'}; }
  if (!token) return {status: 'credentials_missing'};
  const query = {...queryDates(new Date()), type: 'web', dataState: 'final',
    dimensions: ['date'], aggregationType: 'byProperty'};
  for (const property of properties) {
    const url = 'https://www.googleapis.com/webmasters/v3/sites/' + encodeURIComponent(property) + '/searchAnalytics/query';
    const response = await post(url, {Authorization: 'Bearer ' + token, 'Content-Type': 'application/json'}, JSON.stringify(query));
    if ([403, 404].includes(response.status) && property === properties[0]) continue;
    if (!response.ok) return {status: 'api_error', httpStatus: response.status, property};
    const {rows = []} = await response.json();
    return {property, query, ...summarize(rows)};
  }
}

if (import.meta.main) {
  // Keep provider responses, credentials and file paths out of scheduled task logs.
  const result = await report().catch(() => ({status: 'request_failed'}));
  console.log(JSON.stringify(result, null, 2));
  if (result.status.endsWith('_failed') || result.status === 'api_error') process.exitCode = 1;
}
