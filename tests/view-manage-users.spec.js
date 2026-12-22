// Use case 62332 - View and Manage Users (Settings -> Users, /Setting/UserList).
// Runs signed in (storageState) as the admin USER_EMAIL. READ-ONLY: filters, searches, sorts and navigates; Create User stops at
// the dialog / Create Person page and Manage Access is only opened, so nothing is created or changed.
// Not automated: permission denied (AF-1 menu hidden, AF-2 view / AF-5 action denied dialogs - need a second user without
// User:List / User:Manage), search persistence (Generic Search Record use case), the Reset Credentials / Manage Access
// sub-use cases themselves (62294 / 62316), Create User execution (62284).

const { test, expect } = require('../fixtures/fixtures');
const { env } = require('../utils/testData');
const { MODULE, ROUTE, TEXT, STATUS, DEFAULT_PAGE_SIZE, cases: c } = require('../testData/viewManageUsersData');
const { tcDetails, tcTitle, applyAllureLabels, recordTestValues } = require('../utils/testCase');

const ADMIN_EMAIL = env.userEmail.toLowerCase();
const noMatchText = `zzz-no-user-${env.runTag}`;

// Application defect confirmed on the sandbox (2026-12-10): the Users list now opens on Status = "All" (use case MF-2: "Active").
// The two tests that check the default are expected failures so the run stays green while the bug is open; Playwright reports
// "expected to fail but passed" as soon as the app is fixed - then delete this helper. Run with SHOW_DEFECTS=true to see them as failures.
const knownDefaultDefect = () => test.fail(process.env.SHOW_DEFECTS !== 'true', 'Known defect: the Status filter defaults to "All", the use case says "Active"');

test.describe('View and Manage Users (62332)', () => {
  test.beforeEach(async ({ userListPage: p }) => {
    await p.openUsers();
  });

  // ---- MF-1 / MF-2 entry and defaults ---------------------------------------
  test(tcTitle(c.menuEntry), tcDetails(c.menuEntry, MODULE), async ({ userListPage: p, page }) => {
    await applyAllureLabels(c.menuEntry, MODULE);
    await p.open('/Person');
    await p.openFromSettingsMenu();
    await expect(page).toHaveURL(new RegExp(`${ROUTE.userList}(?:[/?#]|$)`));
    await expect(p.heading).toHaveText(TEXT.heading);
    await expect(p.usersNavItem).toHaveClass(/active/);
  });

  test(tcTitle(c.defaultFilter), tcDetails(c.defaultFilter, MODULE), async ({ userListPage: p }) => {
    await applyAllureLabels(c.defaultFilter, MODULE);
    knownDefaultDefect();
    await expect(p.statusFilter).toHaveValue(STATUS.active);
    await expect(p.searchInput).toHaveValue('');
    expect((await p.statuses()).length).toBeGreaterThan(0);
    expect(new Set(await p.statuses())).toEqual(new Set([TEXT.active]));
  });

  // ---- MF-3 list content ---------------------------------------------------------
  test(tcTitle(c.columns), tcDetails(c.columns, MODULE), async ({ userListPage: p }) => {
    await applyAllureLabels(c.columns, MODULE);
    await expect(p.headerTitles).toHaveText([...TEXT.columns, '']);
    await expect(p.resultsCount).toHaveText(TEXT.resultsLabel);
    await expect(p.searchInput).toHaveAttribute('placeholder', TEXT.searchPlaceholder);
  });

  test(tcTitle(c.rowContent), tcDetails(c.rowContent, MODULE), async ({ userListPage: p }) => {
    await applyAllureLabels(c.rowContent, MODULE);
    await p.showActive();
    const row = p.rows.first();
    await expect(p.nameLink(row)).toHaveAttribute('href', /^\/Person\/Edit\/\d+$/);
    await expect(p.nameLink(row)).not.toHaveText('');
    expect(await row.getAttribute('data-email')).toContain('@');
    await expect(p.statusCell(row)).toHaveText(TEXT.active);
    await expect(p.actionsButton(row)).toBeVisible();
  });

  test(tcTitle(c.resultsCount), tcDetails(c.resultsCount, MODULE), async ({ userListPage: p }, testInfo) => {
    await applyAllureLabels(c.resultsCount, MODULE);
    await p.setPageSize('All');
    const total = await p.resultsTotal();
    await recordTestValues(testInfo, { 'Results shown': total });
    await expect(p.rows).toHaveCount(total);
  });

  // ---- MF-4 Person link --------------------------------------------------------------
  test(tcTitle(c.personLink), tcDetails(c.personLink, MODULE), async ({ userListPage: p, page }, testInfo) => {
    await applyAllureLabels(c.personLink, MODULE);
    await p.search(env.userEmail);
    const row = p.rowByEmail(env.userEmail);
    await expect(row).toHaveCount(1);
    const name = (await p.nameLink(row).innerText()).trim();
    const href = await p.nameLink(row).getAttribute('href');
    await recordTestValues(testInfo, { User: name, Link: href });
    await p.nameLink(row).click();
    await expect(page).toHaveURL(ROUTE.personEdit);
    expect(new URL(page.url()).pathname).toBe(href);
  });

  // ---- MF-2 Status filter ------------------------------------------------------------
  test(tcTitle(c.filterInactive), tcDetails(c.filterInactive, MODULE), async ({ userListPage: p }, testInfo) => {
    await applyAllureLabels(c.filterInactive, MODULE);
    await p.showActive();
    const activeTotal = await p.resultsTotal();
    await p.selectStatus(STATUS.inactive);
    await expect.poll(async () => { const s = await p.statuses(); return s.length > 0 && s.every(x => x === TEXT.inactive); }).toBe(true);
    const inactiveTotal = await p.resultsTotal();
    await recordTestValues(testInfo, { 'Active results': activeTotal, 'In active results': inactiveTotal });
    expect(inactiveTotal).not.toBe(activeTotal);
  });

  test(tcTitle(c.filterAll), tcDetails(c.filterAll, MODULE), async ({ userListPage: p }, testInfo) => {
    await applyAllureLabels(c.filterAll, MODULE);
    await p.showActive();
    const activeTotal = await p.resultsTotal();
    await p.selectStatus(STATUS.inactive);
    await expect.poll(() => p.statuses().then(s => s.every(x => x === TEXT.inactive))).toBe(true);
    const inactiveTotal = await p.resultsTotal();
    await p.selectStatus(STATUS.all);
    await expect.poll(() => p.resultsTotal()).toBe(activeTotal + inactiveTotal);
    await p.setPageSize('All');
    await expect.poll(async () => new Set(await p.statuses()).size).toBe(2);
    await recordTestValues(testInfo, { Active: activeTotal, 'In active': inactiveTotal, All: activeTotal + inactiveTotal });
  });

  test(tcTitle(c.statusOptions), tcDetails(c.statusOptions, MODULE), async ({ userListPage: p }) => {
    await applyAllureLabels(c.statusOptions, MODULE);
    await expect(p.statusFilter.locator('option')).toHaveText(TEXT.statusOptions);
  });

  // ---- MF-3 search (Generic Search Record) ---------------------------------------------
  test(tcTitle(c.searchEmail), tcDetails(c.searchEmail, MODULE), async ({ userListPage: p }, testInfo) => {
    await applyAllureLabels(c.searchEmail, MODULE);
    await recordTestValues(testInfo, { 'Search text': env.userEmail });
    await p.search(env.userEmail);
    await expect(p.resultsCount).toHaveText('Results: 1');
    await expect(p.rows).toHaveCount(1);
    expect((await p.emails())[0]).toBe(ADMIN_EMAIL);
  });

  test(tcTitle(c.searchName), tcDetails(c.searchName, MODULE), async ({ userListPage: p }, testInfo) => {
    await applyAllureLabels(c.searchName, MODULE);
    await p.search(env.userEmail);
    await expect(p.rows).toHaveCount(1);
    const name = (await p.nameLink(p.rows.first()).innerText()).trim();
    const part = name.split(/\s+/)[0].toUpperCase();   // opposite letter case on purpose
    await recordTestValues(testInfo, { 'User name': name, 'Search text': part });
    await p.search(part);
    await expect.poll(() => p.emails()).toContain(ADMIN_EMAIL);
    await p.setPageSize('All');
    const hits = await p.rows.evaluateAll(rs => rs.map(r => `${r.dataset.name} ${r.dataset.email}`));
    expect(hits.length).toBeGreaterThan(0);
    for (const h of hits) expect(h).toContain(part.toLowerCase());
  });

  test(tcTitle(c.searchNoMatch), tcDetails(c.searchNoMatch, MODULE), async ({ userListPage: p }, testInfo) => {
    await applyAllureLabels(c.searchNoMatch, MODULE);
    await recordTestValues(testInfo, { 'Search text': noMatchText });
    await p.search(noMatchText);
    await expect(p.noResults).toHaveText(TEXT.noResults);
    await expect(p.resultsCount).toHaveText('Results: 0');
    await expect(p.rows).toHaveCount(0);
  });

  test(tcTitle(c.searchClear), tcDetails(c.searchClear, MODULE), async ({ userListPage: p }) => {
    await applyAllureLabels(c.searchClear, MODULE);
    const total = await p.resultsTotal();
    await p.search(noMatchText);
    await expect(p.noResults).toBeVisible();
    await p.clearSearch();
    await expect(p.noResults).toBeHidden();
    await expect(p.resultsCount).toHaveText(`Results: ${total}`);
    await expect(p.rows).toHaveCount(Math.min(total, DEFAULT_PAGE_SIZE));
  });

  test(tcTitle(c.searchWithStatus), tcDetails(c.searchWithStatus, MODULE), async ({ userListPage: p }) => {
    await applyAllureLabels(c.searchWithStatus, MODULE);
    await p.selectStatus(STATUS.inactive);
    await p.search(env.userEmail);
    await expect(p.resultsCount).toHaveText('Results: 0');
    await expect(p.noResults).toBeVisible();
    await p.selectStatus(STATUS.all);
    await expect(p.resultsCount).toHaveText('Results: 1');
    expect((await p.emails())[0]).toBe(ADMIN_EMAIL);
  });

  // ---- sorting and paging ------------------------------------------------------------------
  test(tcTitle(c.sortName), tcDetails(c.sortName, MODULE), async ({ userListPage: p }) => {
    await applyAllureLabels(c.sortName, MODULE);
    await p.setPageSize('All');
    const cmp = (a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' });
    const asc = await p.names();
    expect(asc.length).toBeGreaterThan(1);
    expect(asc).toEqual([...asc].sort(cmp));
    await p.sortBy(1);
    await expect.poll(async () => (await p.names())[0]).toBe(asc[asc.length - 1]);
    const desc = await p.names();
    expect(desc).toEqual([...desc].sort((a, b) => cmp(b, a)));
  });

  test(tcTitle(c.sortEmail), tcDetails(c.sortEmail, MODULE), async ({ userListPage: p }) => {
    await applyAllureLabels(c.sortEmail, MODULE);
    await p.setPageSize('All');
    // The server sorts character by character, ignoring case (a digit sorts before "@": shrenik114@... before shrenik@...).
    // localeCompare would put "@" before digits, so compare ordinally.
    const cmp = (a, b) => { const x = a.toLowerCase(), y = b.toLowerCase(); return x < y ? -1 : x > y ? 1 : 0; };
    await p.sortBy(2);
    await expect.poll(async () => { const e = await p.emails(); return JSON.stringify(e) === JSON.stringify([...e].sort(cmp)); }).toBe(true);
    await p.sortBy(2);
    await expect.poll(async () => { const e = await p.emails(); return JSON.stringify(e) === JSON.stringify([...e].sort((a, b) => cmp(b, a))); }).toBe(true);
  });

  test(tcTitle(c.pagination), tcDetails(c.pagination, MODULE), async ({ userListPage: p }, testInfo) => {
    await applyAllureLabels(c.pagination, MODULE);
    const total = await p.resultsTotal();
    test.skip(total <= DEFAULT_PAGE_SIZE, 'Needs more than 10 active users');
    await expect(p.rows).toHaveCount(DEFAULT_PAGE_SIZE);
    const first = await p.emails();
    await p.nextPage.click();
    await expect.poll(async () => (await p.emails())[0]).not.toBe(first[0]);
    const second = await p.emails();
    expect(second.filter(e => first.includes(e))).toEqual([]);
    await p.setPageSize('All');
    await expect(p.rows).toHaveCount(total);
    await recordTestValues(testInfo, { 'Active users': total });
  });

  // ---- MF-6 Create User scenario --------------------------------------------------------------
  test(tcTitle(c.createDialog), tcDetails(c.createDialog, MODULE), async ({ userListPage: p }) => {
    await applyAllureLabels(c.createDialog, MODULE);
    await expect(p.createUserButton).toBeEnabled();
    await p.createUserButton.click();
    await expect(p.createDialog).toBeVisible();
    await expect(p.createDialogTitle).toHaveText(TEXT.createDialogTitle);
    await expect(p.createDialogMessage).toHaveText(TEXT.createDialogMessage);
    await expect(p.addPersonButton).toBeVisible();
    await expect(p.createCancelButton).toBeVisible();
  });

  test(tcTitle(c.createAddPerson), tcDetails(c.createAddPerson, MODULE), async ({ userListPage: p, page }) => {
    await applyAllureLabels(c.createAddPerson, MODULE);
    await p.createUserButton.click();
    await p.addPersonButton.click();
    await expect(page).toHaveURL(new RegExp(`${ROUTE.createPerson}(?:[/?#]|$)`));
    await expect(page).toHaveTitle(TEXT.createPersonTitle);
  });

  test(tcTitle(c.createCancel), tcDetails(c.createCancel, MODULE), async ({ userListPage: p, page }) => {
    await applyAllureLabels(c.createCancel, MODULE);
    await p.createUserButton.click();
    await expect(p.createDialog).toBeVisible();
    await p.createCancelButton.click();
    await expect(p.createDialog).toHaveCount(0);
    await expect(page).toHaveURL(new RegExp(`${ROUTE.userList}(?:[/?#]|$)`));
    await expect(p.heading).toHaveText(TEXT.heading);
  });

  // ---- MF-5 / MF-7 / MF-8 row actions ----------------------------------------------------------------
  test(tcTitle(c.manageAccess), tcDetails(c.manageAccess, MODULE), async ({ userListPage: p, page }, testInfo) => {
    await applyAllureLabels(c.manageAccess, MODULE);
    await p.search(env.userEmail);
    const row = p.rowByEmail(env.userEmail);
    await expect(row).toHaveCount(1);
    const name = (await p.nameLink(row).innerText()).trim();
    await recordTestValues(testInfo, { User: name });
    await p.actionsButton(row).click();
    await expect(p.manageAccessItem(row)).toHaveText(TEXT.actionManageAccess);
    await expect(p.manageAccessItem(row)).toHaveAttribute('href', /^\/Person\/ManageAccess\/\d+$/);
    await p.manageAccessItem(row).click();
    await expect(page).toHaveURL(ROUTE.manageAccess);
    await expect(p.manageAccessHeading).toContainText(`${TEXT.manageAccessHeadingPrefix} ${name}`);
    await expect(p.resetAccessButton).toBeVisible();
  });

  // ---- MF-9 return from a sub-use case; fresh visit ---------------------------------------------------------
  test(tcTitle(c.statePreserved), tcDetails(c.statePreserved, MODULE), async ({ userListPage: p, page }, testInfo) => {
    await applyAllureLabels(c.statePreserved, MODULE);
    const text = 'idb.bz';
    await p.selectStatus(STATUS.all);
    await p.search(text);
    await expect(p.resultsCount).toHaveText(TEXT.resultsLabel);
    const total = await p.resultsTotal();
    await recordTestValues(testInfo, { 'Search text': text, Results: total });
    await p.nameLink(p.rows.first()).click();
    await expect(page).toHaveURL(ROUTE.personEdit);
    await page.goBack();
    await p.ready();
    await expect(p.statusFilter).toHaveValue(STATUS.all);
    await expect(p.searchInput).toHaveValue(text);
    await expect(p.resultsCount).toHaveText(`Results: ${total}`);
  });

  test(tcTitle(c.freshReset), tcDetails(c.freshReset, MODULE), async ({ userListPage: p }) => {
    await applyAllureLabels(c.freshReset, MODULE);
    knownDefaultDefect();
    await p.selectStatus(STATUS.all);
    await p.search('idb.bz');
    await p.openUsers();
    await expect(p.statusFilter).toHaveValue(STATUS.active);
    await expect(p.searchInput).toHaveValue('');
  });
});
