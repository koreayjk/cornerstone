// Live data (Supabase): the public calendar on the website and in the portal, office sign-in,
// the invitation link, and the office's calendar editor. Supabase is mocked here; the real
// policies are tested in supabase/tests/rls_test.sql.
const { test, expect, SUPABASE } = require('./fixtures');
const { open, layoutIssues, axe } = require('./helpers');

const ROWS = () => [
  { id: 'r1', title: 'Thanksgiving Holiday', note: null, translations: { ko: { title: '추수감사절 연휴' } }, starts_on: '2026-11-23', ends_on: '2026-11-27', start_time: null, kind: 'off', is_public: true },
  { id: 'r2', title: 'Live test day', note: 'From the office', translations: { ko: { title: '실시간 테스트 날' } }, starts_on: '2026-11-10', ends_on: null, start_time: null, kind: 'event', is_public: true }
];
const json = (route, body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

// a fake but well-formed session (supabase-js only reads it)
function session() {
  const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const user = { id: 'u-office', aud: 'authenticated', role: 'authenticated', email: 'office@example.com', app_metadata: { role: 'admin' }, user_metadata: {}, created_at: '2026-12-05T00:00:00Z' };
  return { access_token: `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: user.id, role: 'authenticated', exp, aud: 'authenticated' })}.sig`, token_type: 'bearer', expires_in: 3600, expires_at: exp, refresh_token: 'refresh', user };
}

// Supabase stand-in: auth, profiles and a writable events table; records every write
async function mockSupabase(page, rows = ROWS()) {
  const writes = [];
  const s = session();
  await page.route(SUPABASE + '/**', async route => {
    const req = route.request(), url = new URL(req.url()), m = req.method();
    if (url.pathname === '/auth/v1/token') return json(route, s);
    if (url.pathname === '/auth/v1/user') return json(route, s.user);
    if (url.pathname === '/auth/v1/logout') return route.fulfill({ status: 204 });
    if (url.pathname === '/rest/v1/profiles') return json(route, [{ full_name: 'Office Tester', role: 'admin', lang: 'en' }]);
    if (url.pathname === '/rest/v1/events') {
      if (m === 'GET') return json(route, rows);
      const body = req.postDataJSON ? req.postDataJSON() : null;
      const id = (url.searchParams.get('id') || '').replace(/^eq\./, '');
      writes.push({ m, id, body });
      if (m === 'POST') rows.push({ id: 'r' + (rows.length + 1), ...(Array.isArray(body) ? body[0] : body) });
      if (m === 'PATCH') Object.assign(rows.find(r => r.id === id), body);
      if (m === 'DELETE') rows.splice(rows.findIndex(r => r.id === id), 1);
      return route.fulfill({ status: m === 'POST' ? 201 : 204 });
    }
    return json(route, []);
  });
  return writes;
}

test('website calendar shows the office’s dates from the database', async ({ page }) => {
  await mockSupabase(page);
  await open(page, 'student-life/', 'ko');
  const cal = page.locator('#cal');
  await expect(cal).toHaveAttribute('data-source', 'live');
  await cal.locator('[data-m="2026-11"]').click();
  await expect(cal.locator('td.c-off')).toHaveCount(5);
  await expect(cal.locator('.cal-list li')).toHaveCount(2);
  await expect(cal.locator('.cal-list')).toContainText('실시간 테스트 날');
  await expect(cal.locator('.cal-list')).not.toContainText('Thanksgiving Feast');   // built-in dates replaced
});

test('portal calendar shows the database dates to every visitor', async ({ page }) => {
  await mockSupabase(page);
  await open(page, 'portal/', 'en');
  await page.waitForFunction(() => S.eventsLive === true);
  await page.evaluate(() => { enter('parent'); S.calMonth = '2026-11'; go('cal') });
  await expect(page.locator('.cal p')).toHaveCount(2);
  await expect(page.locator('.cal')).toContainText('Live test day');
  await expect(page.locator('.pcal td.k-off')).toHaveCount(5);
});

test('office signs in and adds, edits and deletes a date', async ({ page }, info) => {
  const writes = await mockSupabase(page);
  const problems = await open(page, 'portal/', 'en');
  await page.locator('#signin summary').click();
  await page.fill('#siEmail', 'office@example.com');
  await page.fill('#siPass', 'correct horse');
  await page.locator('#signin button[type=submit]').click();
  await expect(page.locator('#portal')).toHaveClass(/open/);
  await expect(page.locator('body')).toHaveClass(/is-live/);
  if (info.project.name === 'desktop') await expect(page.locator('#meName')).toHaveText('Office Tester');
  await expect(page.locator('.live-note')).toContainText('website’s calendar');
  if (info.project.name === 'desktop') await expect(page.locator('#brandSub')).toHaveText('Office Portal');

  // add
  await page.evaluate(() => { S.calMonth = '2026-11'; render() });
  await page.getByRole('button', { name: 'Add a date' }).click();
  await page.fill('#lfTitle', 'Snow day');
  await page.fill('#lfStart', '2026-11-12');
  await page.selectOption('#lfKind', 'off');
  await page.locator('.live-form summary').click();
  await page.fill('#lfT_ko', '눈 때문에 휴교');
  problems.push(...await layoutIssues(page, '#portal'));
  if (info.project.name === 'desktop') problems.push(...await axe(page, '#portal'));
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('.cal')).toContainText('Snow day');
  const add = writes.find(w => w.m === 'POST').body;
  expect(add).toMatchObject({ title: 'Snow day', starts_on: '2026-11-12', ends_on: null, kind: 'off', is_public: true, translations: { ko: { title: '눈 때문에 휴교', note: '' } } });
  await expect(page.locator('.pcal td.k-off')).toHaveCount(6);

  // edit
  await page.getByRole('button', { name: 'Edit Snow day' }).click();
  await expect(page.locator('#lfTitle')).toHaveValue('Snow day');
  await page.fill('#lfTitle', 'Snow day (icy roads)');
  await page.fill('#lfEnd', '2026-11-11');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('#lfMsg')).toHaveText('The last day must be on or after the first day.');
  await page.fill('#lfEnd', '');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('.cal')).toContainText('Snow day (icy roads)');
  expect(writes.find(w => w.m === 'PATCH')).toMatchObject({ id: 'r3', body: { title: 'Snow day (icy roads)' } });

  // delete
  page.once('dialog', d => d.accept());
  await page.getByRole('button', { name: 'Delete Snow day (icy roads)' }).click();
  await expect(page.locator('.cal')).not.toContainText('Snow day');
  expect(writes.find(w => w.m === 'DELETE')).toMatchObject({ id: 'r3' });
  expect(problems).toEqual([]);
});

test('an invitation link asks for a password, then signs in', async ({ page }) => {
  await mockSupabase(page);
  const s = session();
  await open(page, `portal/#access_token=${s.access_token}&refresh_token=refresh&expires_in=3600&expires_at=${s.expires_at}&token_type=bearer&type=invite`, 'en');
  await expect(page.locator('#siNew')).toBeVisible();
  await page.fill('#siNew', 'short');
  await page.fill('#siNew2', 'short');
  await page.getByRole('button', { name: 'Save and sign in' }).click();
  await expect(page.locator('#siMsg')).toHaveText('Use at least 8 characters.');
  await page.fill('#siNew', 'a good password');
  await page.fill('#siNew2', 'a good password');
  await page.getByRole('button', { name: 'Save and sign in' }).click();
  await expect(page.locator('body')).toHaveClass(/is-live/);
  expect(page.url()).not.toContain('access_token');
});

test('a signed-in account the office never set up sees nothing', async ({ page }) => {
  await mockSupabase(page);
  await page.route(SUPABASE + '/rest/v1/profiles**', r => json(r, []));
  await open(page, 'portal/', 'en');
  await page.locator('#signin summary').click();
  await page.fill('#siEmail', 'stranger@example.com');
  await page.fill('#siPass', 'whatever123');
  await page.locator('#signin button[type=submit]').click();
  await expect(page.locator('#siMsg')).toContainText('hasn’t been set up');
  await expect(page.locator('#portal')).not.toHaveClass(/open/);
});

test('an expired link explains how to get a new one', async ({ page }) => {
  await mockSupabase(page);
  await open(page, 'portal/#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired', 'en');
  await expect(page.locator('#siMsg')).toContainText('Forgot your password?');
  await expect(page.locator('#siEmail')).toBeFocused();
  expect(page.url()).not.toContain('error');
});
