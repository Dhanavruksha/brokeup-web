// End-to-end check of the real server, using a temporary database and made-up files.
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const PORT = Number(process.env.TEST_PORT || 3497);
const BASE = `http://127.0.0.1:${PORT}`;
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'brokeup-test-'));
let logs = '';
const server = spawn(process.execPath, ['server/index.js'], {
  env: {
    ...process.env,
    NODE_ENV: 'production', HOST: '127.0.0.1', PORT: String(PORT), DATA_DIR: dataDir, DB_PATH: path.join(dataDir, 'test.db'),
    ADMIN_ID: 'test-admin-id', USER_ID: 'test-user-id', ADMIN_ID_HASH: '', USER_ID_HASH: '',
    SESSION_SECRET: 'test-secret', DATABASE_URL: '', DEFAULT_DATA_MONTH: 'December 2026',
  },
});
server.stdout.on('data', (d) => { logs += d; });
server.stderr.on('data', (d) => { logs += d; });

const login = (id) => fetch(`${BASE}/api/auth/login`, {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id }),
});
const get = (url, cookie) => fetch(BASE + url, { headers: cookie ? { cookie } : {} });
const update = (cookie, month, files, mode = 'new') => {
  const form = new FormData();
  if (month) form.append('dataMonth', month);
  if (mode) form.append('mode', mode);
  for (const [name, text] of files) form.append('files', new Blob([text]), name);
  return fetch(`${BASE}/api/admin/update`, { method: 'POST', headers: cookie ? { cookie } : {}, body: form });
};
const leftovers = () => fs.readdirSync(os.tmpdir()).filter((n) => n.startsWith('brokeup-upload-')).length;

try {
  for (let i = 0; ; i++) {
    try { if ((await get('/api/health')).ok) break; } catch { /* starting */ }
    if (i > 80) throw new Error('Server did not start');
    await new Promise((r) => setTimeout(r, 200));
  }
  assert.match(logs, /Permanent online storage: OFF/, 'tests must never touch an online database');

  // Nobody sees data without an ID
  for (const url of ['/api/directory', '/api/search-index', '/api/amcs/hdfc', '/api/admin/update-history', '/api/flagged', '/api/history', '/api/history/1']) {
    assert.equal((await get(url)).status, 401, url);
  }
  assert.equal((await update(null, '5 January 2027', [['HDFC.csv', 'x']])).status, 401);
  assert.equal((await login('wrong')).status, 401);

  const cookieOf = async (id, role) => {
    const res = await login(id);
    assert.equal((await res.json()).role, role);
    return res.headers.get('set-cookie').split(';')[0];
  };
  const user = await cookieOf('test-user-id', 'user');
  const admin = await cookieOf('test-admin-id', 'admin');

  // Users are refused every admin action
  const before = leftovers();
  assert.equal((await update(user, '5 January 2027', [['HDFC.csv', 'x']])).status, 403);
  assert.equal((await get('/api/admin/update-history', user)).status, 403);
  assert.equal((await get('/api/flagged', user)).status, 403);
  assert.equal((await get('/api/history', user)).status, 403);
  assert.equal((await get('/api/history/1', user)).status, 403);
  for (const url of ['/api/admin/data-month', '/api/admin/access-id', '/api/flagged/1/resolve', '/api/history/1/live']) {
    assert.equal((await fetch(BASE + url, { method: 'POST', headers: { cookie: user } })).status, 403, url);
  }

  // The new quarter / missed file choice is compulsory
  for (const bad of ['', 'other']) assert.equal((await update(admin, '5 January 2027', [['HDFC.csv', 'x']], bad)).status, 400);

  // Missing or impossible date, missing files
  for (const bad of ['January 2027', '31 February 2027', '0 May 2027', '5 Foo 2027']) {
    assert.equal((await update(admin, bad, [['HDFC.csv', 'x']])).status, 400, bad);
  }
  assert.equal((await update(admin, '', [['HDFC.csv', 'x']])).status, 400);
  assert.equal((await update(admin, '5 January 2027', [])).status, 400);

  const hdfc = (a) => ['Scheme Name,Year,Without GST,Brokerage Including GST', `Fund A,2025,0.50%,${a}`, 'Fund C,2025,Not provided,0.60%', 'Fund D,2025,0.35%,Not provided'].join('\n');
  const rates = async (cookie, slug) => {
    const res = await get(`/api/amcs/${slug}`, cookie);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    const data = await res.json();
    return Object.fromEntries((data.schemes || []).map((s) => [s.schemeName, s.rates]));
  };
  const history = async () => (await (await get('/api/history', admin)).json()).quarters;
  const goLive = (id, live) => fetch(`${BASE}/api/history/${id}/live`, { method: 'POST', headers: { cookie: admin, 'Content-Type': 'application/json' }, body: JSON.stringify({ live }) });

  // First month, including the four GST cases
  let res = await update(admin, '5 December 2026', [['HDFC_2025.csv', hdfc('0.59%')], ['Axis_2025.csv', 'Scheme Name,2025 Brokerage\nPlain Fund,0.75%\n']]);
  let body = await res.json();
  assert.equal(body.status, 'SUCCESS', JSON.stringify(body));
  assert.equal(body.inserted, 4);
  let r = await rates(user, 'hdfc');
  assert.deepEqual([r['Fund A'].rateInclGstDisplay, r['Fund A'].rateExclGstDisplay, r['Fund A'].gstStatus], ['0.59%', '0.50%', 'BOTH']);
  assert.deepEqual([r['Fund C'].rateExclGstDisplay, r['Fund C'].gstStatus], ['—', 'INCL_ONLY']);
  assert.deepEqual([r['Fund D'].rateInclGstDisplay, r['Fund D'].gstStatus], ['—', 'EXCL_ONLY']);
  assert.equal((await rates(user, 'axis'))['Plain Fund'].gstStatus, 'ASSUMED_INCL');
  assert.deepEqual(await history(), []);

  // Next month: the already signed-in user, and a user signing in afterwards, both get the new data.
  // Bad files are reported and do not block the good one.
  res = await update(admin, '5 January 2027', [['HDFC_2025.csv', hdfc('0.71%')], ['HDFC_empty.csv', 'nothing here\n'], ['Zzqx.csv', 'Scheme Name,2025 Brokerage\nMystery,0.10%\n']]);
  body = await res.json();
  assert.equal(body.status, 'COMPLETED_WITH_ISSUES', JSON.stringify(body));
  assert.equal(body.fileResults.filter((f) => f.errorMessage).length, 2);
  for (const cookie of [user, admin, await cookieOf('test-user-id', 'user')]) {
    assert.equal((await rates(cookie, 'hdfc'))['Fund A'].rateInclGstDisplay, '0.71%');
    assert.equal((await (await get('/api/directory', cookie)).json()).meta.dataMonth, '5 January 2027');
  }

  // Axis had no file this quarter: undealt everywhere, for users too
  assert.deepEqual(body.newlyUndealt.length, 1);
  assert.equal((await get('/api/amcs/axis', user)).status, 403);
  let index = await (await get('/api/search-index', user)).json();
  assert.equal(index.amcs.find((a) => a.slug === 'axis').status, 'UNDEALT');
  assert.ok(!index.schemes.some((s) => s.amcSlug === 'axis'));

  // Adding the missed file leaves HDFC alone, even when it is sent in a later month
  body = await (await update(admin, '3 February 2027', [['Axis_2025.csv', 'Scheme Name,2025 Brokerage\nPlain Fund,0.80%\nWrong Fund,9.00%\n']], 'add')).json();
  assert.deepEqual(body.newlyUndealt, []);
  assert.equal((await rates(user, 'axis'))['Plain Fund'].rateInclGstDisplay, '0.80%');
  assert.equal((await rates(user, 'hdfc'))['Fund A'].rateInclGstDisplay, '0.71%');

  // Re-sending a corrected file removes what the wrong copy had published
  await update(admin, '3 February 2027', [['Axis_2025.csv', 'Scheme Name,2025 Brokerage\nPlain Fund,0.80%\n']], 'add');
  assert.deepEqual(Object.keys(await rates(user, 'axis')), ['Plain Fund']);
  assert.equal((await rates(user, 'hdfc'))['Fund A'].rateInclGstDisplay, '0.71%');

  // An upload with nothing usable changes neither the data nor the month
  body = await (await update(admin, '5 February 2027', [['HDFC_empty.csv', 'nothing here\n']])).json();
  assert.equal(body.status, 'FAILED');
  const dir = await (await get('/api/directory', user)).json();
  assert.equal(dir.meta.dataMonth, '3 February 2027');
  assert.deepEqual(dir.sourceFiles, []);
  assert.equal(dir.counters.availableAmcs, 2);

  // History lists quarterly updates only: not missed files, corrections or failed uploads
  let past = await history();
  assert.deepEqual(past.map((q) => [q.date, q.live]), [['5 December 2026', false]]);
  const december = await (await get(`/api/history/${past[0].id}`, admin)).json();
  assert.equal(december.schemes.length, 4);
  assert.equal(december.schemes.find((s) => s.name === 'Fund A').rates.rateInclGstDisplay, '0.59%');

  // Go live shows the past rates to users beside the current ones; removing takes them away again
  const mainPage = async () => {
    const directory = await (await get('/api/directory', user)).json();
    const search = await (await get('/api/search-index', user)).json();
    const page = await (await get('/api/amcs/hdfc', user)).json();
    return [directory.meta.liveQuarters.length, page.liveQuarters.length,
      ...[search.schemes.find((s) => s.name === 'Fund A'), page.schemes.find((s) => s.schemeName === 'Fund A')]
        .flatMap((s) => [s.rates.rateInclGstDisplay, s.past[past[0].id]?.rateInclGstDisplay])];
  };
  assert.deepEqual(await mainPage(), [0, 0, '0.71%', undefined, '0.71%', undefined]);
  assert.equal((await goLive(past[0].id, true)).status, 200);
  assert.deepEqual(await mainPage(), [1, 1, '0.71%', '0.59%', '0.71%', '0.59%']);
  assert.equal((await goLive(past[0].id, false)).status, 200);
  assert.deepEqual(await mainPage(), [0, 0, '0.71%', undefined, '0.71%', undefined]);
  assert.equal((await goLive(past[0].id + 1, true)).status, 404, 'the current quarter is not a past one');
  assert.equal((await goLive(past[0].id, 'yes')).status, 400);
  await goLive(past[0].id, true);

  // Only one rate per scheme, even when the quarter's files cover two years.
  // A scheme dropped from the AMC's new file must not keep showing its old rate next quarter.
  await update(admin, '5 January 2027', [['HDFC_2024.csv', 'Scheme Name,2024 Brokerage\nFund A,0.40%\n']], 'add');
  r = await rates(user, 'hdfc');
  assert.equal(r['Fund A'].rateInclGstDisplay, '0.71%');
  // Any fund with different rates for different periods is explained, for users too; ordinary funds are not
  assert.deepEqual(r['Fund A'].periods.map((p) => [p.label, p.incl, p.shown]), [['2024', '0.40% (ASSUMED)', false], ['2025', '0.71%', true]]);
  assert.equal(r['Fund C'].periods, null);
  assert.equal((await update(admin, '5 December 2026', [['HDFC_2025.csv', hdfc('0.71%')]])).status, 400, 'date already used');
  await update(admin, '5 April 2027', [['HDFC_2025.csv', 'Scheme Name,2025 Brokerage\nFund A,0.90%\n'], ['Axis.csv', 'Scheme Name,Brokerage\nNo Year Fund,0.30%\n']]);
  const april = (await (await get('/api/amcs/hdfc', user)).json()).schemes;
  assert.deepEqual(april.map((s) => s.schemeName), ['Fund A']);
  assert.equal(april[0].rates.rateInclGstDisplay, '0.90%');
  assert.ok(!('years' in april[0]), 'no yearly data is sent to anyone');

  // The new quarter added one history entry and took the old column off the main page
  past = await history();
  assert.deepEqual(past.map((q) => [q.date, q.live]), [['5 January 2027', false], ['5 December 2026', false]]);

  // Redo replaces the mistaken quarter without adding it to history
  assert.equal((await update(admin, '5 January 2027', [['HDFC_2025.csv', hdfc('0.95%')]], 'redo')).status, 400);
  await update(admin, '5 April 2027', [['HDFC_2025.csv', 'Scheme Name,2025 Brokerage\nFund A,0.95%\n'], ['Axis.csv', 'Scheme Name,Brokerage\nNo Year Fund,0.30%\n']], 'redo');
  assert.equal((await rates(user, 'hdfc'))['Fund A'].rateInclGstDisplay, '0.95%');
  assert.deepEqual(await history(), past);
  const january = await (await get(`/api/history/${past[0].id}`, admin)).json();
  assert.equal(january.schemes.find((s) => s.name === 'Fund A').rates.rateInclGstDisplay, '0.71%');
  assert.equal(january.schemes.filter((s) => s.rates.periods).length, 1, 'the explanation is kept in history');
  assert.ok(!january.schemes.some((s) => s.name === 'Wrong Fund'), 'corrected mistakes stay out of history');

  // Live comparison: a fund found in only one of the two updates shows UNDEALT in the other column
  await goLive(past[0].id, true);
  const pair2 = async (slug) => {
    const page = await (await get(`/api/amcs/${slug}`, user)).json();
    const index2 = (await (await get('/api/search-index', user)).json()).schemes.filter((s) => s.amcSlug === slug);
    const show = (list, name) => Object.fromEntries(list.map((s) => [s[name], [s.rates.rateInclGstDisplay, s.past[past[0].id].rateInclGstDisplay]]));
    assert.deepEqual(show(index2, 'name'), show(page.schemes, 'schemeName'), 'main page and AMC page agree');
    return show(page.schemes, 'schemeName');
  };
  assert.deepEqual(await pair2('hdfc'), { 'Fund A': ['0.95%', '0.71%'], 'Fund C': ['UNDEALT', '0.60%'], 'Fund D': ['UNDEALT', '—'] });
  assert.deepEqual(await pair2('axis'), { 'No Year Fund': ['0.30%', 'UNDEALT'], 'Plain Fund': ['UNDEALT', '0.80%'] });
  await goLive(past[0].id, false);
  assert.deepEqual(Object.keys(await rates(user, 'hdfc')), ['Fund A']);

  // A file that never states its year is still read
  assert.equal((await rates(user, 'axis'))['No Year Fund'].rateInclGstDisplay, '0.30%');

  // Two updates at once: one is told to wait
  const pair = await Promise.all([5, 6].map((day) => update(admin, `${day} July 2027`, [['HDFC_2025.csv', hdfc('0.71%')]])));
  assert.ok(pair.some((p) => p.status === 200) && pair.every((p) => [200, 409].includes(p.status)));

  // Clearing a flagged rate works, and Excel export works for users
  const flagged = (await (await get('/api/flagged', admin)).json()).records;
  if (flagged.length) {
    const done = await fetch(`${BASE}/api/flagged/${flagged[0].id}/resolve`, { method: 'POST', headers: { cookie: admin, 'Content-Type': 'application/json' }, body: '{"action":"dismiss_flag"}' });
    assert.equal(done.status, 200);
  }
  const xlsx = Buffer.from(await (await get('/api/amcs/hdfc/export', user)).arrayBuffer());
  assert.equal(xlsx.subarray(0, 2).toString(), 'PK');
  const headers = async (cookie = user) => {
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(Buffer.from(await (await get('/api/amcs/hdfc/export', cookie)).arrayBuffer()));
    return book.worksheets[0].getRow(4).values.filter(Boolean).slice(0, 6);
  };
  assert.deepEqual((await headers(admin)).slice(0, 5), ['Mutual Fund Scheme', 'Category', 'Incl. GST', 'Excl. GST', 'GST Label']);
  assert.ok(!(await headers()).includes('GST Label'), 'classification is admin only');
  const newest = (await history())[0];
  await goLive(newest.id, true);
  assert.deepEqual((await headers()).slice(2), ['Incl. GST', 'Excl. GST', `${newest.date} – Incl. GST`, `${newest.date} – Excl. GST`]);

  // A whole AMC that is undealt now opens only while an update containing it is live
  const axisNow = async () => (await (await get('/api/directory', user)).json()).amcs.find((a) => a.slug === 'axis');
  const aprilId = (await history()).find((q) => q.date === '5 April 2027').id;
  await goLive(aprilId, true);
  assert.deepEqual([(await axisNow()).status, (await axisNow()).canOpen], ['UNDEALT', true]);
  const axisPage = await (await get('/api/amcs/axis', user)).json();
  assert.deepEqual(axisPage.schemes.map((s) => [s.rates.rateInclGstDisplay, s.past[aprilId].rateInclGstDisplay]), [['UNDEALT', '0.30%']]);
  assert.equal(axisPage.amc.totalSchemes, 0);
  const axisBook = new ExcelJS.Workbook();
  await axisBook.xlsx.load(Buffer.from(await (await get('/api/amcs/axis/export', user)).arrayBuffer()));
  const axisRow = axisBook.worksheets[0].getRow(5).values;
  assert.ok(axisRow.includes('UNDEALT') && axisRow.includes('0.30% (ASSUMED)') && !axisRow.includes('NEEDS VERIFICATION'), JSON.stringify(axisRow));
  await goLive(aprilId, false);
  assert.equal((await get('/api/amcs/axis', user)).status, 403);
  assert.equal((await axisNow()).canOpen, false);

  // Two rates within the same year, as two columns or as two rows: the one for the update's date is shown
  await update(admin, '10 February 2029', [
    ['Helios.csv', 'Scheme Name,Jan 2029 to Feb 2029 Including GST,March 2029 Onwards Including GST\nSplit Fund,0.50%,0.40%\n'],
    ['Axis.csv', 'Scheme Name,From Date,To Date,Brokerage Including GST\nRow Fund,01-Jan-2029,20-Feb-2029,0.70%\nRow Fund,21-Feb-2029,31-Mar-2029,0.60%\nPlain Fund,01-Jan-2029,31-Mar-2029,0.30%\n'],
    ['Trust.csv', 'Scheme Name,From Date,To Date,Brokerage Including GST\nMonth Fund,01-Jan-2029,31-Jan-2029,0.20%\n'],
  ]);
  const shown = async (slug, fund) => {
    const x = (await rates(user, slug))[fund];
    return [x.rateInclGstDisplay, x.periods?.map((p) => `${p.label} ${p.incl}`)];
  };
  const split = ['Jan 2029 to Feb 2029 0.50%', 'Mar 2029 Onwards 0.40%'];
  const byRow = ['01-Jan-2029 to 20-Feb-2029 0.70%', '21-Feb-2029 to 31-Mar-2029 0.60%'];
  assert.deepEqual(await shown('helios', 'Split Fund'), ['0.50%', split]);
  assert.deepEqual(await shown('axis', 'Row Fund'), ['0.70%', byRow]);
  assert.deepEqual(await shown('axis', 'Plain Fund'), ['0.30%', undefined]);
  // A rate given for only part of the quarter says so from the day it is uploaded, whatever the date
  assert.equal((await rates(user, 'trust'))['Month Fund'].validPeriod, '01-Jan-2029 to 31-Jan-2029');
  assert.equal((await rates(user, 'axis'))['Plain Fund'].validPeriod, null);
  await fetch(`${BASE}/api/admin/data-month`, { method: 'POST', headers: { cookie: admin, 'Content-Type': 'application/json' }, body: '{"dataMonth":"10 March 2029"}' });
  assert.deepEqual(await shown('helios', 'Split Fund'), ['0.40%', split]);
  assert.deepEqual(await shown('axis', 'Row Fund'), ['0.60%', byRow]);
  assert.equal((await rates(user, 'trust'))['Month Fund'].validPeriod, '01-Jan-2029 to 31-Jan-2029');
  // A corrected file with a single rate replaces both periods
  await update(admin, '10 March 2029', [['Helios new.csv', 'Scheme Name,2029 Including GST\nSplit Fund,0.45%\n']], 'add');
  assert.deepEqual(await shown('helios', 'Split Fund'), ['0.45%', undefined]);

  // Control page: IDs can be changed only by an admin who types the current Admin ID again
  const changeId = (cookie, role, newId, currentAdminId) => fetch(`${BASE}/api/admin/access-id`, {
    method: 'POST', headers: { cookie, 'Content-Type': 'application/json' }, body: JSON.stringify({ role, newId, currentAdminId }),
  });
  assert.equal((await changeId(user, 'admin', 'hacked-admin-id', 'test-admin-id')).status, 403);
  assert.equal((await changeId(admin, 'user', 'new-user-id-1', 'wrong')).status, 403);
  assert.equal((await changeId(admin, 'user', 'short', 'test-admin-id')).status, 400);
  assert.equal((await changeId(admin, 'user', 'test-admin-id', 'test-admin-id')).status, 400, 'both IDs must differ');
  assert.equal((await changeId(admin, 'other', 'new-user-id-1', 'test-admin-id')).status, 400);
  assert.equal((await get('/api/directory', user)).status, 200, 'refused changes sign nobody out');

  assert.equal((await changeId(admin, 'user', 'new-user-id-1', 'test-admin-id')).status, 200);
  assert.equal((await get('/api/directory', user)).status, 401, 'old users are signed out');
  assert.equal((await login('test-user-id')).status, 401);
  await cookieOf('new-user-id-1', 'user');
  assert.equal((await get('/api/directory', admin)).status, 200);

  res = await changeId(admin, 'admin', 'new-admin-id-1', 'test-admin-id');
  assert.equal(res.status, 200);
  const newAdmin = res.headers.get('set-cookie').split(';')[0];
  assert.equal((await get('/api/history', newAdmin)).status, 200, 'the admin who changed it stays signed in');
  assert.equal((await get('/api/directory', admin)).status, 401, 'other admin devices are signed out');
  assert.equal((await login('test-admin-id')).status, 401);
  for (let i = 0; i < 10; i++) await changeId(newAdmin, 'user', 'new-user-id-2', 'guess');
  assert.equal((await changeId(newAdmin, 'user', 'new-user-id-2', 'new-admin-id-1')).status, 429, 'guessing is blocked');

  assert.equal(leftovers(), before, 'uploaded files must be deleted after each update');
  console.log('ALL CHECKS PASSED');
} catch (err) {
  console.error(logs);
  throw err;
} finally {
  const gone = new Promise((r) => server.once('exit', r));
  if (server.exitCode === null) { server.kill(); await gone; }
  fs.rmSync(dataDir, { recursive: true, force: true });
}
