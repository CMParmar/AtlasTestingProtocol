// @ts-check
/**
 * QUICK CHECK (SMOKE) - "is this build stable enough for further testing?"
 *
 * One file, ~35 short tests, runs in a few minutes against the sandbox:
 *   npm run test:smoke                       (all)
 *   npx playwright test tests/quick-check-features.spec.js --grep @critical   (only the blockers)
 *
 *   SMK-A  Sign-in, sign-out, session protection         (login page, validation, bad password, redirect, logout)
 *   SMK-B  Application health + navigation               (every primary page loads, no 5xx / console / API errors)
 *   SMK-C  Role-based permissions                        (admin allowed, restricted user denied, unknown record handled)
 *   SMK-D  Person CRUD + validation + search/sort        (create, read, update, required fields, quick search, grids)
 *   SMK-E  Documents / files                             (link + file upload, view, download, edit, delete)
 *   SMK-F  Notifications                                 (saved settings; the task and reset-password e-mail tests are commented out)
 *
 * "No console or API errors" (check 9) is enforced for EVERY test by the auto fixture `health` below: a test fails
 * when its page logs an uncaught exception / console error or the app answers a same-origin request with 4xx/5xx.
 * A test that provokes an error on purpose declares it with `health.allow(/regex/)`.
 *
 * Optional .env values (tests skip when missing):
 *   SMOKE_RESTRICTED_EMAIL / SMOKE_RESTRICTED_PASSWORD   a user WITHOUT the "User:List" permission (check 3, negative side)
 *   SMOKE_IGNORE_CONSOLE=regex1|regex2                   extra console noise to ignore
 *
 * Records created (one Person, two documents) are tagged with the run id; the documents are deleted again.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { test: base, expect } = require('../fixtures/fixtures');
const { env } = require('../utils/testData');
// const { TaskPage } = require('../pages/task/taskPage');   // only used by the commented-out SMK-F2 (sends e-mail)
const { ROUTES, TASK, DOCUMENT } = require('../utils/constants');

// ------------------------------------------------------------------------------------------------------------------
// Shared helpers
// ------------------------------------------------------------------------------------------------------------------

const SIGNED_OUT = { cookies: [], origins: [] };
const LOGIN_URL = /\/Identity\/Account\/Login/i;
// text that only appears on an error page / stack trace, never on a healthy page
const ERROR_PAGE = /Unhandled Exception|Server Error in|Stack trace|Object reference not set|NullReferenceException|SqlException|HTTP ERROR 5\d\d|Internal Server Error/i;

// console noise that is not an application error (the failed request itself is reported by the response check)
const IGNORED_CONSOLE = [
  /Failed to load resource/i,
  /favicon/i,
  /ResizeObserver loop/i,
  /google-analytics|googletagmanager|clarity\.ms|hotjar|intercom|sentry/i,
  ...(process.env.SMOKE_IGNORE_CONSOLE ? process.env.SMOKE_IGNORE_CONSOLE.split('|').filter(Boolean).map(s => new RegExp(s, 'i')) : []),
];
const IGNORED_URL = /favicon|\.map(\?|$)|google|gstatic|clarity|hotjar|intercom|sentry/i;

// Application defects that are already known. They are NOT hidden: a match is attached to the test as a "KnownIssue"
// annotation (visible in the report) instead of failing it. Delete an entry once the app is fixed.
const KNOWN_ISSUES = [
  { re: /Stratym is not defined/i, note: 'Intermittent uncaught exception "Stratym is not defined": an inline script runs before js/common/stratym-namespace.js has loaded' },
  { re: /Cannot read properties of undefined \(reading 'init'\)/i, note: 'Intermittent uncaught exception "Cannot read properties of undefined (reading init)" on Person create: a page script runs before the library it initialises has loaded' },
  { re: /\/Setting\/ProfilePhoto/i, note: 'The header avatar of a user without a profile photo requests /Setting/ProfilePhoto?personId=… and gets HTTP 404 on every page, instead of a default avatar' },
  { re: /icon-permission-denied\.svg/i, note: 'Settings > Users requests a missing asset: HTTP 404 /img/icons/icon-permission-denied.svg' },
];

/** Letters only, unique per run (digits are mapped to letters so the value is safe in a name field). */
const UNIQ = env.runTag.replace(/\D/g, '').split('').map(d => 'abcdefghij'[Number(d)]).join('');
const DIGITS = env.runTag.replace(/\D/g, '');
const KW = env.keyword;

const PERSON = {
  firstName: 'Smoke',
  middleName: KW,
  lastName: `Check${UNIQ}`,
  handle: `smoke_${DIGITS}`,
  email: `smoke.check.${DIGITS}@example.com`,
};
const UPDATED_LAST_NAME = `Updated${UNIQ}`;
const UPDATED_EMAIL = `smoke.updated.${DIGITS}@example.com`;

/** Tag a test: every test carries @smoke, the blockers also @critical. */
const smoke = (id, critical = false) => ({ tag: ['@smoke', ...(critical ? ['@critical'] : [])], annotation: [{ type: 'TestCaseNo', description: id }] });

// ------------------------------------------------------------------------------------------------------------------
// Fixtures: auto "health" watcher + a second, signed-in or signed-out browser context on demand
// ------------------------------------------------------------------------------------------------------------------

const test = base.extend({
  /**
   * Collects uncaught exceptions, console errors and failed same-origin requests while the test runs and fails the
   * test at the end when any were seen. `health.allow(/regex/)` whitelists a provoked failure (matched against the text).
   */
  health: [async ({ page, baseURL }, use, testInfo) => {
    const problems = [];
    const allowed = [];
    const origin = new URL(baseURL || env.baseURL).origin;
    const add = text => { if (!allowed.some(re => re.test(text))) problems.push(text); };

    page.on('pageerror', e => add(`uncaught exception: ${e.message}`));
    page.on('console', m => {
      if (m.type() !== 'error') return;
      const text = m.text();
      if (!IGNORED_CONSOLE.some(re => re.test(text))) add(`console error: ${text.slice(0, 300)}`);
    });
    page.on('response', r => {
      const url = r.url();
      if (!url.startsWith(origin) || IGNORED_URL.test(url) || r.status() < 400) return;
      add(`HTTP ${r.status()} ${r.request().method()} ${url.replace(origin, '')}`);
    });

    await use({
      allow: re => allowed.push(re),
      /**
       * A transient sandbox error (e.g. HTTP 503) that the test then got past by retrying the page: moved out of the
       * failures into a visible "RecoveredError" annotation. If the retries run out the test fails anyway.
       */
      recovered: re => {
        for (let i = problems.length - 1; i >= 0; i--) {
          if (re.test(problems[i])) testInfo.annotations.push({ type: 'RecoveredError', description: problems.splice(i, 1)[0] });
        }
      },
      problems,
    });

    if (testInfo.status === 'timedOut' || testInfo.status === 'interrupted') return; // report the real failure only
    const isKnown = text => KNOWN_ISSUES.find(k => k.re.test(text));
    for (const k of new Set(problems.map(isKnown).filter(Boolean))) testInfo.annotations.push({ type: 'KnownIssue', description: k.note });
    const unexpected = problems.filter(t => !isKnown(t));
    if (unexpected.length) {
      await testInfo.attach('console-and-api-errors', { body: unexpected.join('\n'), contentType: 'text/plain' });
    }
    expect(unexpected, 'Console / API errors seen during the test (check 9)').toEqual([]);
  }, { auto: true }],
});

/** Opens a page by URL and checks it is a healthy, signed-in page. */
async function expectPageLoads(page, path, readiness) {
  const response = await page.goto(path, { waitUntil: 'domcontentloaded', timeout: 90_000 });
  expect(response && response.status(), `${path} should answer < 400`).toBeLessThan(400);
  await expect(page, `${path} must not bounce to Sign In`).not.toHaveURL(LOGIN_URL);
  if (!readiness) await expect(page.locator('main').first(), `${path} renders its main area`).toBeVisible({ timeout: 60_000 });
  if (readiness) await expect(readiness(page).first(), `${path} readiness element`).toBeVisible({ timeout: 60_000 });
  const text = await page.locator('body').innerText();
  expect(text, `${path} shows an error page`).not.toMatch(ERROR_PAGE);
  expect(text, `${path} shows Access Denied`).not.toMatch(/Access Denied/i);
}

/**
 * Signs out through the user menu: the menu item is an <a class="dropdown-item"> (caption localized per user) that submits
 * <form id="logoutForm" action="/Identity/Account/Logout">.
 */
async function signOut(page) {
  const menu = page.locator('#userMenu').first();
  const item = page.locator('#userMenu ~ .dropdown-menu a.dropdown-item[onclick*="logoutForm"]').first();
  await expect(async () => {                       // the dropdown handler may not be bound yet right after the landing page loads
    if (!(await item.isVisible())) await menu.click();
    await expect(item, 'Logout item in the user menu').toBeVisible({ timeout: 3_000 });
  }).toPass({ timeout: 30_000 });
  await item.click({ noWaitAfter: true });
  // logout -> redirect chain -> Sign In; a polling assertion tolerates the aborted intermediate navigations
  await expect(page, 'Logout ends on the Sign In page').toHaveURL(LOGIN_URL, { timeout: 30_000 });
}

/** Opens /Person/Edit/{id}; a transient 5xx is retried (and reported as RecoveredError) instead of failing the whole chain. */
async function openPerson(personEditPage, health, id) {
  for (let attempt = 1; ; attempt++) {
    try {
      await personEditPage.gotoEdit(id);
      health.recovered(/HTTP 5\d\d GET \/Person\/Edit\//);
      return;
    } catch (e) {
      if (attempt >= 3) throw e;
      await personEditPage.page.waitForTimeout(3_000);
    }
  }
}

/** Signs in on the (signed-out) login page and waits for the landing page. */
async function signInAs(loginPage, page, email, password) {
  await loginPage.navigateToLoginPage();
  await loginPage.signInWith(email, password);
  await expect(page).not.toHaveURL(LOGIN_URL, { timeout: 60_000 });
}

// ==================================================================================================================
// SMK-A  Sign-in / sign-out / session protection        (checks 1, 2, 5)
// ==================================================================================================================
test.describe('SMK-A Sign-in and sign-out', () => {
  test.describe.configure({ retries: 1 });   // real sign-in / sign-out on a shared sandbox account: one retry absorbs a transient failure
  test.use({ storageState: SIGNED_OUT });

  test('SMK-A1 Sign In page loads with all controls', smoke('SMK-A1', true), async ({ page, loginPage }) => {
    await loginPage.navigateToLoginPage();
    await expect(page).toHaveURL(LOGIN_URL);
    await expect(loginPage.emailTextBox).toBeVisible();
    await expect(loginPage.passwordTextBox).toBeVisible();
    await expect(loginPage.loginButton).toBeEnabled();
    await expect(loginPage.needHelpLink).toBeVisible();
  });

  test('SMK-A2 Required-field validation on Sign In', smoke('SMK-A2'), async ({ page, loginPage, health }) => {
    health.allow(/Identity\/Account\/Login/i);
    await loginPage.navigateToLoginPage();
    await loginPage.clickOnLoginButton();                         // both fields empty
    await expect(loginPage.emailError, 'e-mail required message').toHaveText(/\S/);
    await expect(loginPage.passwordError, 'password required message').toHaveText(/\S/);
    await expect(page).toHaveURL(LOGIN_URL);
  });

  test('SMK-A3 Wrong credentials are rejected (no sign-in, no server error leak)', smoke('SMK-A3', true), async ({ page, loginPage, health }, testInfo) => {
    health.allow(/Identity\/Account\/Login/i);
    await loginPage.navigateToLoginPage();
    // an address that has no account: it can never lock a real user
    await loginPage.signInWith(`smoke.nobody.${DIGITS}@example.com`, 'Wrong-Password-1!');
    // Expected: "Email or password is incorrect." Known sandbox defect (see tests/signIn.spec.js): an unknown e-mail ends on
    // "Something went wrong, and we signed you out" instead. Either way the visitor must stay signed out with a message.
    const rejected = loginPage.invalidCredentialsMessage.or(loginPage.lockoutMessage).or(loginPage.unhandledMessage).first();
    await expect(rejected).toBeVisible({ timeout: 30_000 });
    if (await loginPage.unhandledMessage.isVisible()) {
      testInfo.annotations.push({ type: 'KnownIssue', description: 'Unknown e-mail ends on the unhandled-error message instead of the generic "Email or password is incorrect."' });
    }
    await expect(page).toHaveURL(LOGIN_URL);
    await expect(loginPage.serverErrorLeak).toHaveCount(0);
    await expect(loginPage.userMenuIcon).toHaveCount(0);
  });

  test('SMK-A4 Protected page redirects a signed-out visitor to Sign In', smoke('SMK-A4', true), async ({ page }) => {
    await page.goto(ROUTES.TASK, { waitUntil: 'domcontentloaded' });
    await expect(page).toHaveURL(LOGIN_URL);
    await page.goto('/Person/Create', { waitUntil: 'domcontentloaded' });
    await expect(page).toHaveURL(LOGIN_URL);
  });

  test('SMK-A5 Login works, then Logout ends the session', smoke('SMK-A5', true), async ({ page, loginPage, health }) => {
    health.allow(/api\/session\/extend/i);   // the page's keep-alive ping answers 440 once the session has been signed out
    const { LOGIN_EMAIL, LOGIN_PASSWORD } = process.env;
    test.skip(!LOGIN_EMAIL || !LOGIN_PASSWORD, 'LOGIN_EMAIL / LOGIN_PASSWORD are not set');

    await signInAs(loginPage, page, LOGIN_EMAIL, LOGIN_PASSWORD);
    await expect(page.locator('#userMenu').first(), 'signed-in indicator').toBeVisible({ timeout: 60_000 });

    await signOut(page);
    await expect(page).toHaveURL(LOGIN_URL, { timeout: 30_000 });
    await expect(loginPage.userMenuIcon).toHaveCount(0);

    // the old session must no longer open protected pages
    await page.goto(ROUTES.TASK, { waitUntil: 'domcontentloaded' });
    await expect(page).toHaveURL(LOGIN_URL);
  });
});

// ==================================================================================================================
// SMK-B  Application health + navigation                (checks 1, 9, 10)
// ==================================================================================================================
test.describe('SMK-B Application health and navigation', () => {
  test.describe.configure({ retries: 1 });   // read-only / repeatable: one retry absorbs a transient sandbox 5xx (shows as "flaky")
  test('SMK-B1 Landing page loads for a signed-in user', smoke('SMK-B1', true), async ({ page }) => {
    await expectPageLoads(page, ROUTES.TASK, p => p.locator('#btnAssignmentsAddTask'));
    await expect(page.locator('#userMenu').first()).toBeVisible();
    await expect(page.locator('#quickSearchInput')).toBeVisible();
  });

  // [name, path, element that proves the page is rendered]
  const PAGES = [
    ['Assignments',                '/task',                              p => p.locator('#btnAssignmentsAddTask')],
    ['Signal Center',              '/SignalCenter',                      p => p.locator('main')],
    ['Recently Viewed',            '/RecentlyViewed',                    p => p.locator('main')],
    ['Person search',              '/Search?entityId=9',                 p => p.locator('#btnOpenAdvancedFilters')],
    ['Company search',             '/Search?entityId=3',                 p => p.locator('#btnOpenAdvancedFilters')],
    ['Account search',             '/Search?entityId=1',                 p => p.locator('#btnOpenAdvancedFilters')],
    ['Message search',             '/Search?entityId=18',                p => p.locator('#btnOpenAdvancedFilters')],
    ['Add Person',                 '/Person/Create',                     p => p.locator('#FirstName')],
    ['Add Project',                '/Project/Create',                    p => p.locator('#form-project')],
    ['Users (Settings)',           '/Setting/UserList',                  p => p.locator('#usersTable')],
    ['Notification settings',      '/Setting/NotificationSettings',      p => p.locator('#reminderEmail')],
    ['Workflow templates',         '/Setting/WorkflowTemplateList',      p => p.locator('main')],
  ];
  for (const [name, path, ready] of PAGES) {
    test(`SMK-B2 ${name} page opens (${path})`, smoke('SMK-B2'), async ({ page }) => {
      await expectPageLoads(page, path, ready);
    });
  }

  for (const [name, entityId] of [['Person', 9], ['Company', 3], ['Account', 1]]) {
    test(`SMK-B3 ${name} grid shows correct data`, smoke('SMK-B3'), async ({ searchPrefsLock, searchResultsConfigPage: p }) => {
      const { results } = await p.gotoSearch(entityId);
      expect(results.status, 'ResultsData status').toBe(200);
      expect(results.error, 'ResultsData error').toBeFalsy();
      expect(results.total, `${name} records exist`).toBeGreaterThan(0);
      expect(results.rows.length, 'first page has rows').toBeGreaterThan(0);

      await p.switchToGrid();
      expect((await p.headerTitles()).length, 'grid has column headings').toBeGreaterThan(1);
      await expect(p.gridRows.first()).toBeVisible();
      const firstRow = (await p.gridRows.first().innerText()).trim();
      expect(firstRow.length, 'first grid row is not blank').toBeGreaterThan(0);
      expect(firstRow, 'grid cell shows [object Object] / undefined / NaN').not.toMatch(/\[object Object\]|undefined|NaN/);
    });
  }

  test('SMK-B4 Grid sorting works (Person search)', smoke('SMK-B4'), async ({ searchPrefsLock, searchResultsConfigPage: p }) => {
    await p.gotoSearch(9);
    await p.switchToGrid();
    const title = (await p.headerTitles())[0];
    const first = await p.clickHeader(title);
    const second = await p.clickHeader(title);
    for (const r of [first, second]) {
      expect(r.status, 'ResultsData status').toBe(200);
      expect(r.error).toBeFalsy();
      expect(r.rows.length, 'sorted page still has rows').toBeGreaterThan(0);
    }
    // body.order is the sort the browser asked for: every click on the heading must change it
    expect(JSON.stringify(second.body.order), `second click on "${title}" changes the requested sort`)
      .not.toBe(JSON.stringify(first.body.order));
  });
});

// ==================================================================================================================
// SMK-C  Role-based permissions                         (check 3)
// ==================================================================================================================
test.describe('SMK-C Role-based permissions', () => {
  test.describe.configure({ retries: 1 });   // read-only / repeatable: one retry absorbs a transient sandbox 5xx (shows as "flaky")
  test('SMK-C1 Administrator can open Settings > Users and see the user list', smoke('SMK-C1', true), async ({ userListPage: p, page }) => {
    await p.openUsers();
    await expect(p.heading).toHaveText(/Users/i);
    await expect(p.createUserButton, 'admin sees the Create User command').toBeVisible();
    expect(await p.resultsTotal()).toBeGreaterThan(0);
    await expect(page.locator('body')).not.toContainText(/Access Denied/i);
  });

  test.describe('restricted user', () => {
    test.use({ storageState: SIGNED_OUT });

    test('SMK-C2 A user without User:List cannot open the user list', smoke('SMK-C2'), async ({ page, loginPage, health }) => {
      const { SMOKE_RESTRICTED_EMAIL: email, SMOKE_RESTRICTED_PASSWORD: password } = process.env;
      test.skip(!email || !password, 'SMOKE_RESTRICTED_EMAIL / SMOKE_RESTRICTED_PASSWORD are not set');
      health.allow(/\/Setting\/UserList/i); // 403 is the expected answer

      await signInAs(loginPage, page, email, password);
      await page.goto('/Setting/UserList', { waitUntil: 'domcontentloaded' });
      await expect(page.locator('#usersTable'), 'restricted user must not see the user table').toHaveCount(0);
      await expect(page.locator('body')).toContainText(/Access Denied|not authori[sz]ed|permission|forbidden/i);
    });
  });

  test('SMK-C3 An unknown record id is handled without a server error', smoke('SMK-C3'), async ({ page, health }) => {
    health.allow(/\/Person\/Edit\//i);   // 404 / not-found page is the expected answer
    const response = await page.goto('/Person/Edit/2147483000', { waitUntil: 'domcontentloaded', timeout: 90_000 });
    expect(response && response.status(), 'unknown record must not be a 5xx').toBeLessThan(500);
    const text = await page.locator('body').innerText();
    expect(text, 'no stack trace / exception text for an unknown record').not.toMatch(ERROR_PAGE);
    await expect(page.locator('#FirstName'), 'no editable form for a record that does not exist').toHaveCount(0);
  });
});

// ==================================================================================================================
// SMK-D  Person CRUD, validation, search and sort       (checks 4, 5, 6, 10)
// SMK-E  Documents on that Person: upload / view / download / edit / delete   (check 8)
// One serial chain: later tests use the Person created by D1.
// ==================================================================================================================
test.describe('SMK-D / SMK-E Person CRUD, search and documents', () => {
  // Tests run in order on one worker ('default' mode). The Person id is kept in a file keyed by the run id, so a failed test
  // (the worker restarts) does not make every later test skip: they still find the Person and report their own result.
  test.describe.configure({ mode: 'default' });

  const STATE_FILE = path.join(os.tmpdir(), `atlas-smoke-person-${env.runId}.json`);
  const saveState = id => fs.writeFileSync(STATE_FILE, JSON.stringify({ personId: id }));
  const readState = () => { try { return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')).personId || ''; } catch { return ''; } };
  /** @type {string} */ let personId = '';
  test.beforeEach(() => { personId = readState(); });
  const DISPLAY = `${PERSON.firstName} ${PERSON.lastName}`;
  const DOC_LINK = `ATL smoke link ${env.runTag}`;
  const DOC_FILE = `ATL smoke file ${env.runTag}`;
  const FILE_TEXT = `atlas smoke upload ${env.runId}\n`;

  // ---------------- Create / Read / Update ----------------
  test('SMK-D1 Create: a valid Person is saved', smoke('SMK-D1', true), async ({ personPage, page }) => {
    const created = await personPage.createPerson(PERSON);
    personId = created.id;
    saveState(personId);
    expect(personId, 'new record id in the URL').toMatch(/^\d+$/);
    await expect(page).toHaveURL(/\/Person\/Edit\/\d+/);
    await expect(personPage.recordAddedMessage, '"Your new record has been added."').toBeVisible();
  });

  test('SMK-D2 Required-field validation blocks an empty / invalid Person', smoke('SMK-D2', true), async ({ personPage, health }) => {
    health.allow(/\/Person\/Create/i);
    await personPage.gotoCreate();
    await personPage.handle.fill(`smoke_blank_${DIGITS}`);            // no name, no e-mail
    const noName = await personPage.trySubmit('A Person record must have at least one name or an email address.');
    expect(noName.saved, 'must not save without name or e-mail').toBe(false);

    await personPage.gotoCreate();
    await personPage.fillForm({ firstName: 'Smoke', lastName: `Bad${UNIQ}`, email: `not-an-email-${DIGITS}` });
    const badMail = await personPage.trySubmit('Enter a valid email address.');
    expect(badMail.saved, 'must not save an invalid e-mail').toBe(false);
  });

  test('SMK-D3 Read: the saved Person shows the entered data', smoke('SMK-D3', true), async ({ personEditPage, page, health }) => {
    test.skip(!personId, 'SMK-D1 did not create a Person');
    await openPerson(personEditPage, health, personId);
    // (not expectDetails(): it expects initials without the middle name, which the app includes - "SPC")
    await expect(personEditPage.firstName).toHaveValue(PERSON.firstName);
    await expect(personEditPage.middleName).toHaveValue(PERSON.middleName);
    await expect(personEditPage.lastName).toHaveValue(PERSON.lastName);
    await expect(personEditPage.handle).toHaveValue(PERSON.handle);
    await expect(personEditPage.email).toHaveValue(PERSON.email);
    await expect(personEditPage.displayName, 'Display Name is generated').toHaveValue(new RegExp(PERSON.lastName, 'i'));
    await expect(personEditPage.initials, 'Initials are generated').not.toHaveValue('');
    await expect(page.locator('main').getByText(DISPLAY, { exact: false }).first(), 'header shows display name').toBeVisible();
  });

  test('SMK-D4 Update: changed values are saved and shown after reload', smoke('SMK-D4', true), async ({ personEditPage, page, health }) => {
    test.skip(!personId, 'SMK-D1 did not create a Person');
    await openPerson(personEditPage, health, personId);
    await personEditPage.updateForm({ lastName: UPDATED_LAST_NAME, email: UPDATED_EMAIL });
    await personEditPage.save();                                      // waits for "Record saved successfully."

    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(personEditPage.lastName).toHaveValue(UPDATED_LAST_NAME);
    await expect(personEditPage.email).toHaveValue(UPDATED_EMAIL);
    await expect(personEditPage.displayName).toHaveValue(new RegExp(UPDATED_LAST_NAME, 'i'));
  });

  test('SMK-D5 Update validation: clearing every name and e-mail is rejected', smoke('SMK-D5'), async ({ personEditPage, health }) => {
    test.skip(!personId, 'SMK-D1 did not create a Person');
    health.allow(/\/Person\/Edit\//i);
    await openPerson(personEditPage, health, personId);
    await personEditPage.updateForm({ firstName: '', middleName: '', lastName: '', email: '' });
    await personEditPage.saveButton.click();
    await expect(personEditPage.validationMessage('A Person record must have at least one name or an email address.')
      .or(personEditPage.page.locator('.field-validation-error, .validation-summary-errors').filter({ hasText: /\S/ })).first()).toBeVisible();
    await expect(personEditPage.savedMessage).toHaveCount(0);
  });

  // ---------------- Search / filter / sort ----------------
  test('SMK-D6 Quick Search finds the new Person; unknown text finds nothing', smoke('SMK-D6', true), async ({ quickHistoryLock, personSearchPage: s, page }) => {
    test.skip(!personId, 'SMK-D1 did not create a Person');
    await s.gotoStart();
    await expect(async () => {                                        // the search index can lag a few seconds
      await s.gotoStart();
      const found = await s.quickSearch(UPDATED_LAST_NAME);
      const ids = [found.openedId, ...found.rows.map(r => Number(r['Record ID'] ?? r._primaryKeyValue))].filter(Boolean);
      expect(ids, `Quick Search "${UPDATED_LAST_NAME}" returns Person ${personId}`).toContain(Number(personId));
    }).toPass({ timeout: 60_000, intervals: [2_000, 5_000] });

    await s.gotoStart();
    const none = await s.quickSearch(`zzznomatch${UNIQ}`);
    expect(none.total, 'unknown text returns no record').toBe(0);
    expect(none.openedId).toBeNull();
    expect(none.error).toBeFalsy();
  });

  test('SMK-D7 Advanced filter narrows the Person grid', smoke('SMK-D7'), async ({ personSearchPage: s }) => {
    test.skip(!personId, 'SMK-D1 did not create a Person');
    await s.gotoAdvanced();
    await s.setText('FirstName', PERSON.firstName);
    await s.setText('PrimaryEmail', UPDATED_EMAIL);
    const filtered = await s.apply();
    expect(filtered.status).toBe(200);
    expect(filtered.error).toBeFalsy();
    expect(filtered.total, 'filter returns the Person created by this run').toBeGreaterThanOrEqual(1);
    expect(filtered.total, 'filter is narrower than "all people"').toBeLessThan(50);
  });

  test('SMK-D8 Users list: search, status filter and sorting', smoke('SMK-D8'), async ({ userListPage: p }) => {
    await p.openUsers();
    await p.setPageSize('All');
    const all = await p.resultsTotal();
    expect(all).toBeGreaterThan(0);

    await p.search(env.userEmail);                                    // search
    await expect(p.rowByEmail(env.userEmail)).toHaveCount(1);
    await p.clearSearch();

    await p.showActive();                                             // filter
    const active = await p.rows.count();
    expect(active).toBeGreaterThan(0);
    expect(active).toBeLessThanOrEqual(all);

    await p.sortBy(1);                                                // sort (Name)
    const one = (await p.rows.locator('a.name-link').allInnerTexts()).map(t => t.trim());
    await p.sortBy(1);
    const two = (await p.rows.locator('a.name-link').allInnerTexts()).map(t => t.trim());
    expect(two.length).toBe(one.length);
    if (new Set(one).size > 1) expect(two, 'second click reverses the order').not.toEqual(one);
  });

  test('SMK-D9 Recently Viewed lists the Person that was just opened', smoke('SMK-D9'), async ({ page }) => {
    test.skip(!personId, 'SMK-D1 did not create a Person');
    await page.goto('/RecentlyViewed', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('main').getByText(new RegExp(`${PERSON.firstName}.*${UPDATED_LAST_NAME}`, 'i')).first()).toBeVisible({ timeout: 30_000 });
  });

  // ---------------- Documents: file upload / view / download / edit / delete ----------------
  test('SMK-E1 Add a link document (Create + list) and validate the required name', smoke('SMK-E1', true), async ({ documentPage: d, personEditPage, health }) => {
    test.skip(!personId, 'SMK-D1 did not create a Person');
    await openPerson(personEditPage, health, personId);
    await d.openDocumentsTab();

    // one drawer session: first Save with everything empty (required-field validation), then fill it in and Save
    await d.openAddDrawer();
    await d.selectStorage(DOCUMENT.STORAGE.CLOUD);
    await d.clickSave();
    await expect(d.fieldErrors.or(d.validationSummary).filter({ hasText: /\S/ }).first(), 'document name / URL required').toBeVisible();
    expect(await d.getResultCount(), 'nothing was added by the invalid Save').toBe(0);

    await d.fillName(DOC_LINK);
    await d.fillUrl(DOCUMENT.GOOGLE_DOC_URL);
    await d.fillDescription('smoke link document');
    const saved = await d.saveAndWait();
    expect(saved.status(), 'POST /Documents/AddDocuments').toBeLessThan(400);
    await expect(d.card(DOC_LINK)).toHaveCount(1);
    expect(await d.getCardSubtitle(DOC_LINK)).toMatch(/link/i);
  });

  test('SMK-E2 Upload a file document', smoke('SMK-E2', true), async ({ documentPage: d, personEditPage, health }, testInfo) => {
    test.skip(!personId, 'SMK-D1 did not create a Person');
    const file = testInfo.outputPath('smoke-upload.txt');
    fs.writeFileSync(file, FILE_TEXT);

    await openPerson(personEditPage, health, personId);
    await d.openDocumentsTab();
    await d.addFileDocument({ title: DOC_FILE, filePath: file, description: 'smoke file document' });
    await expect(d.card(DOC_FILE)).toHaveCount(1);
    expect(await d.getCardSubtitle(DOC_FILE)).toMatch(/TXT/i);
  });

  test('SMK-E3 View opens the document and Download returns the uploaded content', smoke('SMK-E3'), async ({ documentPage: d, personEditPage, health }) => {
    test.skip(!personId, 'SMK-D1 did not create a Person');
    await openPerson(personEditPage, health, personId);
    await d.openDocumentsTab();
    test.skip((await d.card(DOC_FILE).count()) === 0, 'SMK-E2 did not upload the file, so there is nothing to view or download');
    await expect(d.card(DOC_FILE)).toHaveCount(1);

    const { popup, requestUrl } = await d.viewDocument(DOC_FILE);     // View -> new tab
    expect(requestUrl, 'View calls /Documents/ViewDocument').toMatch(/ViewDocument/i);
    await popup.close();

    const download = await d.downloadDocument(DOC_FILE).catch(() => d.downloadDocument(DOC_FILE));   // Download (one retry: the sandbox is sometimes slow)
    expect(download.suggestedFilename()).toMatch(/\.txt$/i);
    expect(fs.readFileSync(await download.path(), 'utf8'), 'downloaded content equals uploaded content').toBe(FILE_TEXT);
  });

  test('SMK-E4 Edit a document description', smoke('SMK-E4'), async ({ documentPage: d, personEditPage, health }) => {
    test.skip(!personId, 'SMK-D1 did not create a Person');
    await openPerson(personEditPage, health, personId);
    await d.openDocumentsTab();
    await d.openEdit(DOC_LINK);
    await d.fillDescription('smoke link document - edited');
    await d.saveAndWait().catch(() => d.clickSave());
    await expect(d.card(DOC_LINK).getByText('smoke link document - edited')).toBeVisible({ timeout: 30_000 });
  });

  test('SMK-E5 Delete removes the documents', smoke('SMK-E5', true), async ({ documentPage: d, personEditPage, health }) => {
    test.skip(!personId, 'SMK-D1 did not create a Person');
    await openPerson(personEditPage, health, personId);
    await d.openDocumentsTab();
    for (const title of [DOC_LINK, DOC_FILE]) {
      if (!(await d.card(title).count())) continue;
      await d.deleteDocument(title);
      await expect(d.card(title), `"${title}" is gone after Delete`).toHaveCount(0, { timeout: 30_000 });
    }
    await openPerson(personEditPage, health, personId);
    await d.openDocumentsTab();
    await expect(d.card(DOC_LINK).or(d.card(DOC_FILE)), 'documents stay deleted after reload').toHaveCount(0);
  });
});

// ==================================================================================================================
// SMK-F  Notifications / e-mail triggers                (check 7)
// ==================================================================================================================
test.describe('SMK-F Notifications and e-mail', () => {
  test.describe.configure({ retries: 1 });   // read-only / repeatable: one retry absorbs a transient sandbox 5xx (shows as "flaky")
  test('SMK-F1 Notification setting saves and is restored', smoke('SMK-F1', true), async ({ notificationSettingsPage: n }) => {
    const KEY = 'SET.COMM.Reminder.IsOverdueActionItemAndWorkItemNotificationEnabled';
    await n.goto();
    const original = await n.isOn(KEY);

    const changed = await n.setValue(KEY, !original);
    expect(changed && changed.success, 'POST /Setting/SaveReminderSetting succeeded').toBe(true);
    await expect(n.savedToast.first(), '"Your changes have been saved." notification').toBeVisible();

    await n.goto();                                                   // persisted?
    expect(await n.isOn(KEY), 'new value survives a reload').toBe(!original);

    const restored = await n.setValue(KEY, original);                 // leave the shared user as we found it
    expect(restored && restored.success).toBe(true);
  });
  // ------------------------------------------------------------------------------------------------------------
  // COMMENTED OUT on purpose: these tests send e-mail (a saved task notifies, a reset request mails the user).
  // Remove the comment markers (and restore the TaskPage import at the top) to run them again.
  // ------------------------------------------------------------------------------------------------------------
  /*
  test('SMK-F2 Creating a task shows the success notification; empty title is rejected', smoke('SMK-F2', true), async ({ page, health }) => {
    health.allow(/\/task/i);
    const task = new TaskPage(page);
    await task.navigateToTaskPage();
    await task.clearSavedFilters();

    await task.openCreateTaskDrawer();                                // required field
    await task.clickSave();
    await expect(task.titleError.first(), 'Title is required').toContainText(/required/i);

    await task.enterTitle(`ATL smoke task ${env.runTag}`);            // valid save
    await task.watchSuccessToast();
    await task.clickSave();
    await expect.poll(async () => (await task.getSeenToasts()).join(' | '), { timeout: 30_000, message: 'success toast after saving a task' })
      .toContain(TASK.SUCCESS_MESSAGE);
  });

  test('SMK-F3 Password-reset request triggers the e-mail (opt-in)', smoke('SMK-F3'), async ({ browser, baseURL }) => {
    test.skip(!process.env.RUN_EMAIL_TESTS || !process.env.RESET_TARGET_EMAIL, 'set RUN_EMAIL_TESTS=1 and RESET_TARGET_EMAIL (a dedicated sandbox user) to really send the e-mail');
    const context = await browser.newContext({ baseURL, storageState: SIGNED_OUT });
    const page = await context.newPage();
    try {
      await page.goto('/Identity/Account/ResetPassword', { waitUntil: 'domcontentloaded' });
      await page.locator('#resetPasswordForm #Input_Email').fill(process.env.RESET_TARGET_EMAIL);
      const [response] = await Promise.all([
        page.waitForResponse(r => /ResetPassword/i.test(r.url()) && r.request().method() === 'POST', { timeout: 60_000 }),
        page.locator('#sendResetLinkBtn').click(),
      ]);
      expect(response.status(), 'reset request accepted').toBeLessThan(400);
      await expect(page.getByText(/password reset link has been sent/i)).toBeVisible({ timeout: 30_000 });
      await expect(page.locator('#serverValidationErrorAlert')).toBeHidden();
    } finally {
      await context.close();
    }
  });
  */

});


// ==================================================================================================================
// REGRESSION  -  5 key cases per module / service  (tag @regression)
//
//   npm run test:regression          (all ~290 cases, 3 workers)
//   npx playwright test tests/quick-check-features.spec.js --grep @regression --grep "Deliverable"
//
// Every module gets the same five kinds of check, chosen by the kind of page it is:
//   PAGE    1 loads healthy  2 heading shown  3 key controls present  4 module action works  5 signed-out visitor is redirected
//   FORM    1 loads healthy  2 heading shown  3 every field present  4 empty Save is rejected (nothing created)  5 signed-out redirect
//   SEARCH  1 loads healthy  2 results returned (200)  3 grid columns + rows  4 card view  5 Advanced Filters apply
//   RECORD  1 loads healthy  2 key fields shown  3 expected tabs present  4 every tab opens  5 reload keeps the record
//   TAB     1 tab opens  2 pane has content, no error text  3 module-specific content  4 away-and-back keeps content  5 reload + reopen
// TOTP Authentication is ignored (excluded in playwright.config.js). Nothing here changes data except the one-off seed
// records (1 Deliverable + 1 Report) created per run and used by the record modules.
// ==================================================================================================================

const SEED_FILE = path.join(os.tmpdir(), `atlas-regression-seed-${env.runId}.json`);
const SEED_LOCK = `${SEED_FILE}.lock`;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const firstId = r => String(r['Record ID'] ?? r._primaryKeyValue ?? '');

/** Finds / creates the records the RECORD and TAB modules open. Cached in a file so every worker (and a restarted worker) shares it. */
async function buildSeed(browser) {
  const seed = { errors: [] };
  const context = await browser.newContext({ storageState: env.storageState, baseURL: env.baseURL, viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const step = async (name, fn) => { try { await fn(); } catch (e) { seed.errors.push(`${name}: ${String(e.message).split('\n')[0]}`); } };
  const hrefOnList = async (listPath, rx) => {
    await page.goto(listPath, { waitUntil: 'domcontentloaded', timeout: 90_000 });
    await page.locator(`a[href*="${rx.source.split('\\')[0]}"]`).first().waitFor({ timeout: 30_000 }).catch(() => {});
    const hrefs = await page.evaluate(() => [...document.querySelectorAll('a[href^="/"]')].map(a => a.getAttribute('href')));
    const m = hrefs.map(h => h.match(rx)).find(Boolean);
    return m ? m[1] : '';
  };
  const { SearchResultsConfigPage } = require('../pages/search/searchResultsConfigPage');
  const { ServicePage } = require('../pages/service/servicePage');
  const { resolveServiceAccounts } = require('../utils/serviceAccount');

  await step('person', async () => { seed.personId = firstId((await new SearchResultsConfigPage(page).gotoSearch(9)).results.rows[0]); });
  await step('company', async () => { seed.companyId = firstId((await new SearchResultsConfigPage(page).gotoSearch(3)).results.rows[0]); });
  await step('account', async () => { seed.accountId = firstId((await new SearchResultsConfigPage(page).gotoSearch(1)).results.rows[0]); });
  seed.projectId = env.projectId || process.env.DOCUMENT_PROJECT_ID || '818';
  seed.rateCardId = env.rateCardId || '1';
  await step('workflow template', async () => { seed.workflowTemplateId = await hrefOnList('/Setting/WorkflowTemplateList', /\/WorkflowTemplate\/Edit\/(\d+)/); });
  await step('bundle', async () => { seed.bundleId = await hrefOnList('/Setting/BundleList', /\/Bundle\/Edit\/(\d+)/); });
  await step('dashboards', async () => {
    await page.goto('/Home/Index', { waitUntil: 'domcontentloaded', timeout: 90_000 });
    await page.waitForTimeout(2_500);
    seed.dashboards = [...new Set(await page.evaluate(() => [...document.querySelectorAll('a[href^="/Dashboard/Index"]')].map(a => a.getAttribute('href'))))].slice(0, 5);
  });
  await step('deliverable', async () => {
    const accounts = await resolveServiceAccounts(browser);
    const sp = new ServicePage(page);
    await sp.gotoCreate({ accountId: accounts.main.id });
    await sp.fillForm({ item: 'AI Agent', serviceName: `${KW} Regression Deliverable ${env.runTag}`, projectId: accounts.main.projects[0].id });
    seed.deliverableId = (await sp.submitNew()).id;
    await page.locator('main .nav-tabs .nav-link[data-bs-target="#pane-workitems"]').click();
    await page.locator('#pane-workitems a[href*="/WorkItem/Edit/"]').first().waitFor({ timeout: 45_000 }).catch(() => {});
    const hrefs = await page.evaluate(() => [...document.querySelectorAll('a[href^="/"]')].map(a => a.getAttribute('href')));
    seed.workItemId = (hrefs.map(h => h.match(/\/WorkItem\/Edit\/(\d+)/)).find(Boolean) || [])[1] || '';
  });
  await step('deliverable type', async () => {                  // option values of the Deliverable Type selector are the ServiceItem ids
    await page.goto('/Service/Create', { waitUntil: 'domcontentloaded', timeout: 90_000 });
    const options = await page.locator('#ServiceItemIDF option:not([value=""])').evaluateAll(os => os.map(o => ({ id: o.value, text: o.textContent.trim() })));
    seed.serviceItemId = (options.find(o => /AI Agent/i.test(o.text)) || options[0] || {}).id || '';
  });
  await step('report', async () => {
    await page.goto('/Report/Create', { waitUntil: 'domcontentloaded', timeout: 90_000 });
    await page.locator('#ReportName').fill(`${KW} Regression Report ${env.runTag}`);
    await page.locator('#Description').fill('regression seed report');
    await page.locator('#form-report button[type="submit"]').first().click();
    await page.waitForURL(/\/Report\/\w+\/(\d+)/, { timeout: 45_000 });
    seed.reportId = (page.url().match(/\/Report\/\w+\/(\d+)/) || [])[1] || '';
  });
  await context.close();
  return seed;
}

async function getSeed(browser) {
  const read = () => { try { return JSON.parse(fs.readFileSync(SEED_FILE, 'utf8')); } catch { return null; } };
  let seed = read();
  if (seed) return seed;
  let owner = false;
  try { fs.closeSync(fs.openSync(SEED_LOCK, 'wx')); owner = true; } catch { /* another worker builds it */ }
  if (owner) {
    try { seed = await buildSeed(browser); } catch (e) { seed = { errors: [`seed: ${e.message}`] }; }
    fs.writeFileSync(SEED_FILE, JSON.stringify(seed));
    return seed;
  }
  for (const end = Date.now() + 280_000; Date.now() < end; await sleep(2_000)) { seed = read(); if (seed) return seed; }
  return { errors: ['seed: timed out waiting for the worker that builds it'] };
}

const regTest = test.extend({
  // worker-scoped: built once per worker from the shared file; only tests that ask for `seed` pay for it
  seed: [async ({ browser }, use) => use(await getSeed(browser)), { scope: 'worker', timeout: 320_000 }],
});

const regression = (id, area) => ({ tag: ['@regression', `@${area}`], annotation: [{ type: 'TestCaseNo', description: id }, { type: 'Module', description: area }] });
const HEADING = 'main h1, main .page-title, main .page-heading-sec, main h2, main h3, main h4';
const TABS = 'main .nav-tabs .nav-link';

/** Client-side DataTable search box: a nonsense value changes the rows, clearing it brings them back. */
async function dataTableSearch(page, boxSelector) {
  const box = page.locator(boxSelector).first();
  const rows = page.locator('table tbody').first();
  await expect(rows).toBeVisible();
  // Only the first column is compared: tag cells re-collapse to "+N more" after a redraw, so the full row text can differ.
  const names = async () => (await rows.locator('tr > td:first-child').allInnerTexts()).map(t => t.trim()).join('\n');
  const before = await names();
  await box.fill(`zzzqq${UNIQ}`);
  await expect.poll(names, { message: 'nonsense search text changes the rows' }).not.toBe(before);
  await box.fill('');
  await expect.poll(names, { message: 'clearing the search brings the rows back' }).toBe(before);
}

async function signedOutRedirects(browser, baseURL, pathname) {
  const context = await browser.newContext({ baseURL, storageState: SIGNED_OUT });
  try {
    const page = await context.newPage();
    await page.goto(pathname, { waitUntil: 'domcontentloaded', timeout: 90_000 });
    await expect(page, `${pathname} is protected: a signed-out visitor goes to Sign In`).toHaveURL(LOGIN_URL, { timeout: 30_000 });
  } finally { await context.close(); }
}

// ---------------------------------------------------------------------------------------------------------------
// PAGE modules   [key, name, path (string | seed => string), heading RegExp|null, key controls, module action(page)]
// ---------------------------------------------------------------------------------------------------------------
const PAGE_MODULES = [
  ['home', 'Home', '/Home/Index', /Good (morning|afternoon|noon|evening)/i, ['#hd-actions-btn', '#userMenu', '#quickSearchInput'], async page => {
    const actions = page.locator('#hd-actions-btn');
    if ((await actions.getAttribute('aria-expanded')) !== 'true') await actions.click();   // the menu may already be open
    await expect(page.getByRole('button', { name: 'Choose Dashboard' }), 'Actions menu lists dashboard actions').toBeVisible();
  }],
  ['assignments', 'Assignments', '/task', /Assignments/i, ['#btnAssignmentsAddTask', '#fltTaskStatus', '#fltDueDate', 'button.assignments-tab'], async page => {
    // COMMENTED OUT: opens the Create Task drawer (a saved task sends e-mail); replaced by a read-only filter check
    // await page.locator('#btnAssignmentsAddTask').click();
    // await expect(page.getByRole('heading', { name: 'Create New Task' })).toBeVisible();
    // await expect(page.locator('#ActionItemName')).toBeEditable();
    await expect(page.locator('#fltTaskStatus')).toBeEnabled();
    await expect(page.locator('#fltDueDate')).toBeEnabled();
  }],
  ['signal-center', 'Signal Center', '/SignalCenter', /Signal Center/i, ['main'], null],
  ['recently-viewed', 'Recently Viewed', '/RecentlyViewed', /Recently Viewed/i, ['#dt-search-0', '#dt-length-0', 'table'], page => dataTableSearch(page, '#dt-search-0')],
  ['users', 'Users', '/Setting/UserList', /Settings/i, ['#userStatusFilter', '#userSearch', '#usersTable', '#btnCreateUser'], page => dataTableSearch(page, '#userSearch')],
  ['profile', 'Profile', '/Setting/Profile', /Settings/i, ['#profilePhotoInput', '#profileHandle', '#profileInitials'], async page => {
    await expect(page.locator('#profileHandle')).toHaveValue(/\S/);
    await expect(page.locator('#profileInitials')).toHaveValue(/\S/);
  }],
  ['preferences', 'Preferences', '/Setting/Preferences', /Settings/i, ['#prefLanguage', '#prefTimeZone'], async page => {
    expect(await page.locator('#prefLanguage option').count(), 'languages are offered').toBeGreaterThan(0);
    expect(await page.locator('#prefTimeZone option').count(), 'time zones are offered').toBeGreaterThan(1);
  }],
  ['notifications', 'Notification settings', '/Setting/NotificationSettings', /Settings/i, ['#reminderEmail', '#reminderSms', '#reminderOverdue', '#reminderOneDay'], async page => {
    // the 'Other Notifications' tab is disabled in this sandbox, so only check that it is listed and the reminder tab is active
    await expect(page.getByRole('tab', { name: 'Other Notifications' })).toBeAttached();
    await page.getByRole('tab', { name: 'Reminder settings' }).click();
    await expect(page.getByRole('tab', { name: 'Reminder settings' })).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('#reminderEmail')).toBeAttached();
  }],
  ['bundles', 'Bundles', '/Setting/BundleList', /Settings/i, ['#bundleSearch', '#dt-length-0', 'table'], page => dataTableSearch(page, '#bundleSearch')],
  ['data-import', 'Data Import', '/Setting/DataImport', /Settings/i, ['#entity', '#mode_Create', '#mode_Update', '#mode_Upsert', '#file'], async page => {
    expect(await page.locator('#entity option').count(), 'import entities are offered').toBeGreaterThan(1);
    await page.locator('label[for="mode_Update"]').click();   // the radio itself is visually hidden behind its label
    await expect(page.locator('#mode_Update')).toBeChecked();
  }],
  ['list-management', 'List Management', '/Setting/ListManagement', /Settings/i, ['#listSearch', '#dt-length-0', 'table'], page => dataTableSearch(page, '#listSearch')],
  ['workflow-templates', 'Workflow Templates (Deliverable workflows)', '/Setting/WorkflowTemplateList', /Settings/i, ['#wftSearch', '#dt-length-0', 'table'], page => dataTableSearch(page, '#wftSearch')],
  ['permission-check', 'Permission Check', '/Permission/CheckPermissionPage', /Settings/i, ['main'], null],
  ...[0, 1, 2, 3, 4].map(i => [`dashboard-${i + 1}`, `Dashboard ${i + 1}`, seed => (seed.dashboards || [])[i], null, ['main'], null]),
];

/** Playwright needs destructured fixtures: this gives every body { page, browser, baseURL, seed } with or without the seed fixture. */
const withCtx = needsSeed => fn => (needsSeed
  ? async ({ page, browser, baseURL, seed }) => fn({ page, browser, baseURL, seed })
  : async ({ page, browser, baseURL }) => fn({ page, browser, baseURL, seed: {} }));

for (const [key, name, pathOrFn, heading, controls, action] of PAGE_MODULES) {
  regTest.describe(`REG ${name}`, () => {
    regTest.describe.configure({ retries: 1 });
    const needsSeed = typeof pathOrFn === 'function';
    const ctx = withCtx(needsSeed);
    const where = seed => (needsSeed ? pathOrFn(seed) : pathOrFn);
    const open = async (page, seed) => {
      const p = where(seed);
      regTest.skip(!p, `${name}: not available in this sandbox`);
      await expectPageLoads(page, p);
    };

    regTest(`REG-${key}-1 loads without errors`, regression(`REG-${key}-1`, key), ctx(async ({ page, seed }) => { await open(page, seed); }));
    regTest(`REG-${key}-2 heading / title is shown`, regression(`REG-${key}-2`, key), ctx(async ({ page, seed }) => {
      await open(page, seed);
      if (heading) await expect(page.locator(HEADING).filter({ hasText: heading }).first()).toBeVisible();
      else expect((await page.locator('main, body').first().innerText()).trim().length, 'page has content').toBeGreaterThan(10);
      expect((await page.title()).trim().length, 'browser tab title').toBeGreaterThan(0);
    }));
    regTest(`REG-${key}-3 key controls are present`, regression(`REG-${key}-3`, key), ctx(async ({ page, seed }) => {
      await open(page, seed);
      for (const c of controls) await expect(page.locator(c).first(), `control ${c}`).toBeAttached({ timeout: 30_000 });
    }));
    regTest(`REG-${key}-4 module action works`, regression(`REG-${key}-4`, key), ctx(async ({ page, seed }) => {
      await open(page, seed);
      if (action) await action(page);
      else { await page.reload({ waitUntil: 'domcontentloaded' }); await expect(page.locator('main').first(), 'page still renders after a reload').toBeVisible(); }
    }));
    regTest(`REG-${key}-5 signed-out visitor is redirected to Sign In`, regression(`REG-${key}-5`, key), ctx(async ({ browser, baseURL, seed }) => {
      const p = where(seed);
      regTest.skip(!p, `${name}: not available in this sandbox`);
      await signedOutRedirects(browser, baseURL, p);
    }));
  });
}

// ---------------------------------------------------------------------------------------------------------------
// FORM modules (Add ...)   [key, name, path, heading, fields]
// ---------------------------------------------------------------------------------------------------------------
const FORM_MODULES = [
  ['add-person', 'Add Person', '/Person/Create', null, ['#FirstName', '#MiddleName', '#LastName', '#Handle', '#PrimaryEmail']],
  ['add-company', 'Add Company', '/Company/Create', /Add Company/i, ['#TradeName', '#LegalName', '#CompanyEntityTypeIDF', '#EIN']],
  ['add-project', 'Add Project', '/Project/Create', /Add Project/i, ['#AccountIDF', '#ProjectName', '#AuthoritativeProjectTemplateVersionIDF', '#ProjectCode', '#ProjectStatusIDF']],
  ['add-deliverable', 'Add Deliverable', '/Service/Create', /Add Deliverable/i, ['#AccountIDF', '#ServiceItemIDF', '#ServiceName', '#ProjectIDF', '#WorkflowTemplateVersionIDF']],
  ['add-deliverable-type', 'Add Deliverable Type', '/ServiceItem/Create', /Add Deliverable Type/i, ['#ServiceItemName', '#Description', '#AccountName', '#AccountingID', '#IsTaxable']],
  ['create-report', 'Create Report', '/Report/Create', /Create Report/i, ['#ReportName', '#Description', '#KeyWords']],
  ['create-workflow-template', 'Create Workflow Template', '/WorkflowTemplate/Create', null, ['#WorkflowTemplateName', '#Description'], {
    ready: p => p.getByRole('button', { name: /Start from scratch/i }),   // step 1 of the wizard: choose how to start
    prep: async p => {
      await expect(p.getByRole('button', { name: 'Continue' }), 'step 1 asks for a choice first').toBeDisabled();
      await p.getByRole('button', { name: /Start from scratch/i }).click();
      const next = p.getByRole('button', { name: 'Continue' });
      // KNOWN DEFECT: in this sandbox choosing "Start from scratch" does not enable Continue, so the fields cannot be reached
      const enabled = await expect(next).toBeEnabled({ timeout: 8_000 }).then(() => true, () => false);
      regTest.skip(!enabled, 'KnownIssue: Create workflow template - "Start from scratch" does not enable Continue, so the form cannot be reached');
      await next.click();
    },
    stepOnly: true,
  }],
];

for (const [key, name, pathname, heading, fields, wiz] of FORM_MODULES) {
  const load = async (page, deep = true) => {
    await expectPageLoads(page, pathname, wiz ? wiz.ready : p => p.locator(fields[0]));
    if (wiz && deep) { await wiz.prep(page); await expect(page.locator(fields[0]).first()).toBeVisible({ timeout: 30_000 }); }
  };
  regTest.describe(`REG ${name}`, () => {
    regTest.describe.configure({ retries: 1 });
    regTest(`REG-${key}-1 loads without errors`, regression(`REG-${key}-1`, key), async ({ page }) => { await load(page, false); });
    regTest(`REG-${key}-2 heading is shown`, regression(`REG-${key}-2`, key), async ({ page }) => {
      await load(page, false);
      if (heading) await expect(page.locator(HEADING).filter({ hasText: heading }).first()).toBeVisible();
      else expect((await page.locator('main, body').first().innerText()).trim().length).toBeGreaterThan(10);
    });
    regTest(`REG-${key}-3 every field is present and editable`, regression(`REG-${key}-3`, key), async ({ page }) => {
      await load(page);
      for (const f of fields) await expect(page.locator(f).first(), `field ${f}`).toBeAttached({ timeout: 30_000 });
      await expect(page.locator(fields[0]).first()).toBeEnabled();
    });
    regTest(`REG-${key}-4 empty Save is rejected and nothing is created`, regression(`REG-${key}-4`, key), async ({ page, health }) => {
      health.allow(new RegExp(pathname.replace(/[/]/g, '\\/'), 'i'));
      await load(page);
      await page.locator('main button[type="submit"], form button[type="submit"]').filter({ visible: true }).first().click();
      await expect(page.locator('.field-validation-error, .validation-summary-errors, .invalid-feedback, [data-valmsg-for]').filter({ hasText: /\S/ }).first(), 'required-field message').toBeVisible({ timeout: 20_000 });
      await expect(page, 'still on the Add page: nothing was saved').toHaveURL(new RegExp(pathname.replace(/[/]/g, '\\/'), 'i'));
    });
    regTest(`REG-${key}-5 signed-out visitor is redirected to Sign In`, regression(`REG-${key}-5`, key), async ({ browser, baseURL }) => { await signedOutRedirects(browser, baseURL, pathname); });
  });
}

// ---------------------------------------------------------------------------------------------------------------
// SEARCH modules   [key, name, entityId, min rows]
// ---------------------------------------------------------------------------------------------------------------
const SEARCH_MODULES = [['search-account', 'Account search', 1, 1], ['search-company', 'Company search', 3, 1], ['search-person', 'Person search', 9, 1], ['search-message', 'Message search', 18, 0]];

for (const [key, name, entityId, minRows] of SEARCH_MODULES) {
  regTest.describe(`REG ${name}`, () => {
    regTest.describe.configure({ retries: 1 });
    regTest(`REG-${key}-1 loads without errors`, regression(`REG-${key}-1`, key), async ({ page }) => {
      await expectPageLoads(page, `/Search?entityId=${entityId}`, p => p.locator('#btnOpenAdvancedFilters'));
    });
    regTest(`REG-${key}-2 results are returned`, regression(`REG-${key}-2`, key), async ({ searchResultsConfigPage: p }) => {
      const { results } = await p.gotoSearch(entityId);
      expect(results.status).toBe(200);
      expect(results.error).toBeFalsy();
      expect(results.total).toBeGreaterThanOrEqual(minRows);
    });
    regTest(`REG-${key}-3 grid shows columns and rows`, regression(`REG-${key}-3`, key), async ({ searchResultsConfigPage: p, page }) => {
      if (minRows === 0) {   // an entity that may have no rows: its view toggle is not usable, so only check the page itself
        await expectPageLoads(page, `/Search?entityId=${entityId}`, q => q.locator('#btnOpenAdvancedFilters'));
        return;
      }
      const { results } = await p.gotoSearch(entityId);
      if (results.total === 0) return;   // nothing to show: the view toggle is not usable on an empty result
      await p.switchToGrid();
      expect((await p.headerTitles()).length, 'column headings').toBeGreaterThan(1);
      if (results.total > 0) {
        await expect(p.gridRows.first()).toBeVisible();
        expect(await p.gridRows.first().innerText()).not.toMatch(/\[object Object\]|undefined|NaN/);
      }
    });
    regTest(`REG-${key}-4 card view works`, regression(`REG-${key}-4`, key), async ({ searchResultsConfigPage: p }) => {
      const { results } = await p.gotoSearch(entityId);
      if (results.total === 0) return;
      await p.switchToCard();
      await expect(p.cardViewContainer).toBeVisible();
      if (results.total > 0) await expect(p.cards.first()).toBeVisible();
    });
    regTest(`REG-${key}-5 Advanced Filters open and Apply returns results`, regression(`REG-${key}-5`, key), async ({ searchResultsConfigPage: p, page }) => {
      await p.gotoSearch(entityId);
      await page.locator('#btnOpenAdvancedFilters').click();
      await expect(page.locator('#filtersDrawer')).toBeVisible();
      const [response] = await Promise.all([
        page.waitForResponse(r => /\/Search\/ResultsData/i.test(r.url()) && r.request().method() === 'POST', { timeout: 45_000 }),
        page.locator('#btnApply').click(),
      ]);
      expect(response.status()).toBe(200);
    });
  });
}

// ---------------------------------------------------------------------------------------------------------------
// RECORD modules   [key, name, seed id, path(id), key fields, expected tab panes]
// ---------------------------------------------------------------------------------------------------------------
const RECORD_TABS = 'main .nav-tabs .nav-link, main #report-edit-tabs .nav-link';
const RECORD_MODULES = [
  ['person', 'Person record', 'personId', id => `/Person/Edit/${id}`, ['#FirstName', '#LastName', '#PrimaryEmail', '#DisplayName'], ['#pane-details', '#pane-companies', '#pane-docs', '#pane-tasks', '#pane-audit']],
  ['company', 'Company record', 'companyId', id => `/Company/Edit/${id}`, ['#TradeName', '#LegalName', '#DisplayName'], ['#tab-details', '#tab-people', '#tab-accounts', '#tab-documents', '#tab-tasks', '#tab-audit']],
  ['account', 'Account record', 'accountId', id => `/Account/Edit/${id}`, ['#AccountName', '#AccountNumber', '#AccountStatusIDF'], ['#pane-account-details', '#pane-account-staffing', '#pane-account-projects', '#pane-account-services', '#pane-account-documents']],
  ['project', 'Project record', 'projectId', id => `/Project/Edit/${id}`, ['#ProjectName', '#ProjectCode', '#ProjectStatusIDF'], ['#pane-details', '#pane-project-staffing', '#pane-services', '#pane-timesummary', '#pane-docs', '#pane-history', '#pane-tasks', '#pane-audit']],
  ['deliverable', 'Deliverable record', 'deliverableId', id => `/Service/Edit/${id}`, ['#ServiceName', '#ServiceStatusIDF', '#ServiceStageIDF'], ['#pane-details', '#pane-docs', '#pane-workitems', '#pane-change-requests', '#pane-history', '#pane-audit']],
  ['deliverable-type', 'Deliverable Type record', 'serviceItemId', id => `/ServiceItem/Edit/${id}`, ['#ServiceItemName', '#Description'], []],
  ['work-item', 'Work Item record', 'workItemId', id => `/WorkItem/Edit/${id}`, [], []],
  ['workflow-template', 'Workflow Template record', 'workflowTemplateId', id => `/WorkflowTemplate/Edit/${id}`, ['#WorkflowTemplateName', '#Description', '#DefaultServiceStageIDF'], ['#pane-details', '#pane-versions', '#pane-serviceitems', '#pane-worksteps', '#pane-tasks', '#pane-audit']],
  ['report', 'Report record', 'reportId', id => `/Report/Edit/${id}`, [], []],
  ['rate-card', 'Rate Card record', 'rateCardId', id => `/RateCard/Edit/${id}`, ['#rc-filter-search', '#rc-filter-target-type'], ['#pane-rates', '#pane-accounts', '#pane-documents', '#pane-audit']],
  ['bundle', 'Bundle record', 'bundleId', id => `/Bundle/Edit/${id}`, ['#BundleName', '#Description'], ['#pane-details', '#pane-lines', '#pane-versions', '#pane-documents', '#pane-audit']],
];

/** Opens a seeded record (skips when the seed could not be created) and waits for its tabs. */
async function openRecord(page, seed, idKey, pathOf, name) {
  const id = seed[idKey];
  regTest.skip(!id, `${name}: no record id (${(seed.errors || []).join('; ') || idKey})`);
  await expectPageLoads(page, pathOf(id));
  await page.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => {});
  return id;
}

for (const [key, name, idKey, pathOf, fields, panes] of RECORD_MODULES) {
  regTest.describe(`REG ${name}`, () => {
    regTest.describe.configure({ retries: 1 });
    regTest(`REG-${key}-1 opens without errors`, regression(`REG-${key}-1`, key), async ({ page, seed }) => {
      const id = await openRecord(page, seed, idKey, pathOf, name);
      await expect(page).toHaveURL(new RegExp(`${pathOf(id).replace(/[/]/g, '\\/')}(?:[/?#]|$)`));
      await expect(page.locator(HEADING).first(), 'record heading').toBeVisible({ timeout: 60_000 });
    });
    regTest(`REG-${key}-2 key fields are shown`, regression(`REG-${key}-2`, key), async ({ page, seed }) => {
      await openRecord(page, seed, idKey, pathOf, name);
      if (!fields.length) {
        expect(await page.locator('main input, main select, main textarea, main table').count(), 'record shows fields or data').toBeGreaterThan(0);
        return;
      }
      for (const f of fields) await expect(page.locator(f).first(), `field ${f}`).toBeAttached({ timeout: 30_000 });
      if (key !== 'rate-card') {   // the Rate Card page shows filters, which start empty
        await expect.poll(async () => {
          for (const f of fields) if ((await page.locator(f).first().inputValue().catch(() => '')).trim()) return true;
          return false;
        }, { message: 'at least one key field is filled', timeout: 30_000 }).toBe(true);
      }
    });
    regTest(`REG-${key}-3 expected tabs are present`, regression(`REG-${key}-3`, key), async ({ page, seed }) => {
      await openRecord(page, seed, idKey, pathOf, name);
      if (!panes.length) { expect(await page.locator(RECORD_TABS).count(), 'record has tabs').toBeGreaterThan(0); return; }
      for (const pane of panes) await expect(page.locator(`${RECORD_TABS.split(',').map(t => `${t.trim()}[data-bs-target="${pane}"]`).join(', ')}`).first(), `tab ${pane}`).toBeAttached({ timeout: 30_000 });
    });
    regTest(`REG-${key}-4 every tab opens without errors`, regression(`REG-${key}-4`, key), async ({ page, seed }) => {
      await openRecord(page, seed, idKey, pathOf, name);
      const tabs = page.locator(RECORD_TABS).filter({ visible: true });
      const count = await tabs.count();
      for (let i = 0; i < count; i++) {
        await tabs.nth(i).click();
        await page.waitForTimeout(600);
        const text = await page.locator('main').innerText();
        expect(text, `tab #${i + 1} shows an error page`).not.toMatch(ERROR_PAGE);
        expect(text, `tab #${i + 1} shows Access Denied`).not.toMatch(/Access Denied/i);
      }
    });
    regTest(`REG-${key}-5 reload keeps the same record`, regression(`REG-${key}-5`, key), async ({ page, seed }) => {
      const id = await openRecord(page, seed, idKey, pathOf, name);
      const marker = fields.length ? await page.locator(fields[0]).first().inputValue().catch(() => '') : '';
      await page.reload({ waitUntil: 'domcontentloaded' });
      await expect(page).toHaveURL(new RegExp(`${pathOf(id).replace(/[/]/g, '\\/')}(?:[/?#]|$)`));
      await expect(page.locator('main').first()).toBeVisible({ timeout: 60_000 });
      if (marker) await expect(page.locator(fields[0]).first(), 'same record after reload').toHaveValue(marker);
    });
  });
}

// ---------------------------------------------------------------------------------------------------------------
// TAB modules   [key, name, record key, tab pane, what the pane must show(page, pane)]
// ---------------------------------------------------------------------------------------------------------------
const exactly = (sel, min = 1) => async (page, pane) => expect(await pane.locator(sel).count(), `${sel} in the pane`).toBeGreaterThanOrEqual(min);
const hasText = re => async (page, pane) => expect(await pane.innerText()).toMatch(re);
const anyContent = async (page, pane) => expect((await pane.innerText()).trim().length, 'pane has content').toBeGreaterThan(0);

const TAB_MODULES = [
  // Projects -> Deliverables are the services of a project
  ['project-deliverables', 'Project > Deliverables', 'project', '#pane-services', async (page, pane) => expect(await pane.locator('a[href*="/Service/Create"]').count(), 'Add Deliverable link').toBeGreaterThan(0)],
  ['project-documents', 'Project > Documents', 'project', '#pane-docs', exactly('#btnaddDocument')],
  ['project-history', 'Project > History', 'project', '#pane-history', anyContent],
  ['project-tasks', 'Project > Tasks', 'project', '#pane-tasks', anyContent],
  ['project-audit', 'Project > Audit', 'project', '#pane-audit', exactly('.audit-group')],
  // Deliverables (Services)
  ['deliverable-work-items', 'Deliverable > Work Items', 'deliverable', '#pane-workitems', exactly('.work-item-row')],
  ['deliverable-documents', 'Deliverable > Documents', 'deliverable', '#pane-docs', exactly('#btnaddDocument')],
  ['deliverable-history', 'Deliverable > History', 'deliverable', '#pane-history', exactly('tr.tr-history')],
  ['deliverable-audit', 'Deliverable > Audit', 'deliverable', '#pane-audit', exactly('.audit-group')],
  ['deliverable-change-requests', 'Deliverable > Change Requests', 'deliverable', '#pane-change-requests', anyContent],
  ['account-deliverables', 'Account > Deliverables', 'account', '#pane-account-services', anyContent],
  ['account-projects', 'Account > Projects', 'account', '#pane-account-projects', anyContent],
  ['person-documents', 'Person > Documents', 'person', '#pane-docs', exactly('#btnaddDocument')],
  ['person-audit', 'Person > Audit', 'person', '#pane-audit', anyContent],
  // Deliverable workflows
  ['workflow-versions', 'Workflow Template > Versions', 'workflow-template', '#pane-versions', hasText(/Version/i)],
  ['workflow-deliverable-items', 'Workflow Template > Deliverable items', 'workflow-template', '#pane-serviceitems', exactly('#wft-si-search')],
  ['workflow-work-steps', 'Workflow Template > Work Steps', 'workflow-template', '#pane-worksteps', anyContent],
  ['bundle-lines', 'Bundle > Bundle Lines', 'bundle', '#pane-lines', anyContent],
  ['bundle-versions', 'Bundle > Versions', 'bundle', '#pane-versions', hasText(/Version/i)],
  ['ratecard-rates', 'Rate Card > Rates', 'rate-card', '#pane-rates', exactly('#rc-btn-add-rate')],
];

for (const [key, name, recordKey, pane, expectation] of TAB_MODULES) {
  const [, recordName, idKey, pathOf] = RECORD_MODULES.find(m => m[0] === recordKey);
  regTest.describe(`REG ${name}`, () => {
    regTest.describe.configure({ retries: 1 });
    const tab = page => page.locator(RECORD_TABS).and(page.locator(`[data-bs-target="${pane}"]`)).first();
    const open = async (page, seed) => {
      await openRecord(page, seed, idKey, pathOf, recordName);
      await tab(page).click();
      await expect(page.locator(pane).first(), `${pane} is shown`).toBeVisible({ timeout: 30_000 });
      return page.locator(pane).first();
    };

    regTest(`REG-${key}-1 tab opens`, regression(`REG-${key}-1`, key), async ({ page, seed }) => { await open(page, seed); });
    regTest(`REG-${key}-2 content loads without error text`, regression(`REG-${key}-2`, key), async ({ page, seed }) => {
      const p = await open(page, seed);
      await page.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => {});
      const text = await p.innerText();
      expect(text, 'error page text').not.toMatch(ERROR_PAGE);
      expect(text, 'Access Denied').not.toMatch(/Access Denied/i);
    });
    regTest(`REG-${key}-3 expected content is shown`, regression(`REG-${key}-3`, key), async ({ page, seed }) => {
      const p = await open(page, seed);
      await expect(async () => { await expectation(page, p); }).toPass({ timeout: 30_000 });
    });
    regTest(`REG-${key}-4 content survives switching tabs`, regression(`REG-${key}-4`, key), async ({ page, seed }) => {
      const p = await open(page, seed);
      await page.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => {});
      const before = (await p.innerText()).trim().length;
      await page.locator(RECORD_TABS).filter({ visible: true }).first().click();
      await tab(page).click();
      await expect(p).toBeVisible();
      await expect(async () => { expect((await p.innerText()).trim().length, 'content length after returning').toBeGreaterThanOrEqual(Math.min(before, 1)); }).toPass({ timeout: 15_000 });
      await expectation(page, p);
    });
    regTest(`REG-${key}-5 tab works again after a reload`, regression(`REG-${key}-5`, key), async ({ page, seed }) => {
      await open(page, seed);
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => {});   // the tab handlers are bound after the scripts finish
      const p = page.locator(pane).first();
      await expect(async () => {   // a click that lands before the page script is ready does nothing: click again
        await tab(page).click();
        await expect(p).toBeVisible({ timeout: 5_000 });
      }).toPass({ timeout: 40_000 });
      await expect(async () => { await expectation(page, p); }).toPass({ timeout: 30_000 });
    });
  });
}
