// Every test runs offline from Supabase by default: the project answers "no rows", so the
// website and the portal show their built-in dates. Tests that need the live data mock it
// with their own page.route (registered later, so it wins).
const base = require('@playwright/test');
const SUPABASE = 'https://ypownocwwezwgulhlyny.supabase.co';

const test = base.test.extend({
  page: async ({ page }, use) => {
    await page.route(SUPABASE + '/**', r => r.fulfill({ status: 200, contentType: 'application/json', body: '[]' }));
    await use(page);
  }
});
module.exports = { test, expect: base.expect, SUPABASE };
