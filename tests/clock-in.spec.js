const { test, expect } = require('../fixtures/fixtures');
const { MODULE, DATA, MESSAGES, cases: c } = require('../testData/clockInData');
const { resolveServiceAccounts } = require('../utils/serviceAccount');
const { resolveProjectAccount } = require('../utils/projectAccount');
const { ServiceEditPage } = require('../pages/service/serviceEditPage');
const { ProjectPage } = require('../pages/project/projectPage');
const { ProjectEditPage } = require('../pages/project/projectEditPage');
const { env } = require('../utils/testData');
const { tcDetails, tcTitle, applyAllureLabels, knownDefect, recordTestValues, recordUrl } = require('../utils/testCase');

/**
 * Clock In (TASK, use case 62509, docs/62509 Clock In.md): a user clocks in to a Work Item (Work Items tab of a Deliverable) or directly
 * to a Project (header of /Project/Edit/{id}). Blocked targets raise the "Work item is blocked" / "Project clock-in warning" dialog
 * (#clockInBlockedModal) - the response is set by SET.TASK.TimeClock.BlockedWorkItemResponse / BlockedProjectResponse.
 * Locators were taken from the live sandbox (see pages/timeclock/clockInPage.js).
 *
 * Seeds are created once (beforeAll): a Deliverable "AI Agent" (10 work items: the first is ready, the rest wait for a prerequisite), an Active
 * project and a Completed project. Tests that change a Deliverable (complete a work item, cancel the Service) create their own.
 * NO CLEANUP: records stay in the sandbox. Every clock a test starts is discarded afterwards (CancelClockIn: no time entry is left).
 *
 * The sandbox user resolves "Warning Only" for both settings (there is no screen to change them): when the dialog offers no
 * "Continue anyway" the warning tests skip. Not automated (skipped with the reason): T-4, T-6, T-7, T-10, T-12 (second user / database),
 * T-19 .. T-21, T-25 .. T-29 (Prevent / Require Business Rule Override / scope / unresolved setting).
 * Known defects: T-11 (the Audit tab of the Project shows no TimeClock insert), T-30 (the losing simultaneous request is refused with a raw database exception text).
 * One clock can run per user, so the file runs its tests in order on one worker.
 */

/** { deliverable: { id, workItems[] }, active: {id, url}, completed: {id, url}, mainAccountId, projectAccountId } created in beforeAll. */
let seed;
/** Work item ids / project ids of this run: only clocks on these are discarded after a test. */
const ownedWorkItems = new Set();
const ownedProjects = new Set();

async function createProject(browser, accountId, label, status) {
  const context = await browser.newContext({ storageState: env.storageState, baseURL: env.baseURL, viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  try {
    const projectPage = new ProjectPage(page);
    const projectEditPage = new ProjectEditPage(page);
    await projectPage.gotoCreate(accountId);
    await projectPage.fillForm({ projectName: DATA.project(label).projectName, accountId, details: {} });
    const record = await projectPage.submitNew();
    await projectEditPage.expectEditOpen();
    if (status) {
      await projectEditPage.update({ projectStatus: status });
      await projectEditPage.save();
    }
    ownedProjects.add(String(record.id));
    return record;
  } finally {
    await context.close();
  }
}

test.beforeAll(async ({ browser }) => {
  test.setTimeout(420_000);
  const services = await resolveServiceAccounts(browser);
  const account = await resolveProjectAccount(browser);
  const context = await browser.newContext({ storageState: env.storageState, baseURL: env.baseURL, viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  let deliverable;
  try {
    const sp = new ServiceEditPage(page);
    const record = await sp.createDeliverable({ accountId: services.main.id, ...DATA.deliverable });
    await sp.openSavedTab('workitems');
    await page.locator('#pane-workitems tr.work-item-row').first().waitFor({ state: 'visible', timeout: 30_000 });
    const workItems = await page.locator('#pane-workitems tr.work-item-row').evaluateAll(rows => rows.map(r => r.getAttribute('data-workitem-id')));
    workItems.forEach(id => ownedWorkItems.add(id));
    deliverable = { id: record.id, url: record.url, workItems };
  } finally {
    await context.close();
  }
  const active = await createProject(browser, account.id, 'Active');
  const completed = await createProject(browser, account.id, 'Completed', 'Completed');
  seed = { deliverable, active, completed, mainAccountId: services.main.id, projectAccountId: account.id };
});

/** Discards a clock the test left running on one of this run's targets (never a clock of someone else's work). */
test.afterEach(async ({ clockInPage: p }) => {
  const active = await p.activeClock().catch(() => null);
  if (!active) return;
  if (ownedWorkItems.has(String(active.workItemId)) || ownedProjects.has(String(active.projectId))) await p.discardClock(active.timeClockId);
});

/** Labels the test, flags a known defect and skips while another clock of the user is running. */
async function begin(p, testCase, testInfo) {
  await applyAllureLabels(testCase, MODULE);
  knownDefect(testInfo, testCase);
  const running = await p.activeClock();
  test.skip(running !== null && !ownedWorkItems.has(String(running.workItemId)) && !ownedProjects.has(String(running.projectId)),
    'Another clock of the signed-in user is running (one clock per user): run the spec again when it is stopped');
  if (running) await p.discardClock(running.timeClockId);
}

/** The shared Deliverable's Work Items tab; returns { ready, notReady, last } ids. */
async function openSeedWorkItems(p, testInfo) {
  await p.gotoWorkItems(seed.deliverable.id);
  const items = await p.workItems();
  await recordUrl(testInfo, p.page.url(), 'Deliverable');
  return { ready: items[DATA.readyIndex].id, notReady: items[DATA.notReadyIndex].id, last: items[DATA.lastIndex].id, items };
}

/** The warning dialog must offer "Continue anyway" (effective response Warning Only); otherwise the case skips. */
function requireWarningOnly(details, what) {
  test.skip(!details.canContinue, `The effective ${what} response is not "Warning Only" (the dialog offers no "Continue anyway")`);
}

/** Creates a Deliverable of its own (used by the tests that change it) and opens its Work Items tab. */
async function seedOwnDeliverable(sp, p, testInfo, tc, label) {
  const record = await test.step(`Seed: Deliverable "${label}"`, () => sp.createDeliverable({ accountId: seed.mainAccountId, item: DATA.deliverable.item, serviceName: `${DATA.deliverable.serviceName} ${label}` }));
  await sp.expectEditOpen();
  await p.gotoWorkItems(record.id);
  const items = await p.workItems();
  items.forEach(i => ownedWorkItems.add(i.id));
  await recordUrl(testInfo, record.url, 'Deliverable');
  await recordTestValues(testInfo, { serviceName: `${DATA.deliverable.serviceName} ${label}` });
  return { id: record.id, items };
}

/** Creates an Active project of its own on the project Account and opens it; the test puts it On Hold when it needs to. */
async function seedOnHoldProject(projectPage, projectEditPage, testInfo) {
  return test.step('Seed: project', async () => {
    const values = DATA.project('OnHold');
    await projectPage.gotoCreate(seed.projectAccountId);
    await projectPage.fillForm({ projectName: values.projectName, accountId: seed.projectAccountId, details: {} });
    const record = await projectPage.submitNew();
    await projectEditPage.expectEditOpen();
    ownedProjects.add(String(record.id));
    await recordUrl(testInfo, record.url, `Project #${record.id}`);
    await recordTestValues(testInfo, { 'Project Name': values.projectName });
    return record;
  });
}

test.describe('Time Clock - Clock In (62509)', () => {
  test.describe.configure({ mode: 'default', timeout: 300_000 });

  // ================= MF-1 .. MF-4 happy path =================
  test(tcTitle(c.clockInWorkItem), tcDetails(c.clockInWorkItem, MODULE), async ({ clockInPage: p }, testInfo) => {
    await begin(p, c.clockInWorkItem, testInfo);
    const { ready } = await openSeedWorkItems(p, testInfo);
    await recordTestValues(testInfo, { 'Work Item': ready });
    const answer = await test.step('MF-1 / MF-2: click Clock In on the ready Work Item', () => p.clockInWorkItem(ready));
    expect(answer.success, `the server answered: ${JSON.stringify(answer)}`).toBe(true);
    expect(String(answer.data.workItemId), 'TimeClock.WorkItemIDF').toBe(ready);
    await test.step('MF-3 / MF-4: success message and Clock Out control', async () => {
      expect(await p.nextToast(), 'success message').toMatch(MESSAGES.clockedIn);
      await expect(p.stopWorkItemLink(ready), 'the Clock In link became Clock Out').toBeVisible();
    });
    const active = await p.activeClock();
    expect(active, 'an active TimeClock exists').not.toBeNull();
    expect(String(active.workItemId), 'the active TimeClock is on the Work Item').toBe(ready);
  });

  test(tcTitle(c.clockInProject), tcDetails(c.clockInProject, MODULE), async ({ clockInPage: p }, testInfo) => {
    await begin(p, c.clockInProject, testInfo);
    await p.gotoProject(seed.active.id);
    await recordUrl(testInfo, seed.active.url, `Project #${seed.active.id}`);
    const answer = await test.step('Click Clock In in the Project header', () => p.clockInProject(seed.active.id));
    expect(answer.success, `the server answered: ${JSON.stringify(answer)}`).toBe(true);
    expect(String(answer.data.projectId), 'TimeClock.ProjectIDF').toBe(String(seed.active.id));
    expect(answer.data.workItemId, 'TimeClock.WorkItemIDF stays empty').toBeNull();
    expect(await p.nextToast(), 'success message').toMatch(MESSAGES.clockedIn);
    await expect(p.stopProjectLink(seed.active.id), 'the Clock In link became Clock Out').toBeVisible();
    const active = await p.activeClock();
    expect(String(active.projectId), 'active clock is on the Project').toBe(String(seed.active.id));
    expect(active.workItemId, 'no Work Item').toBeNull();
  });

  // ================= AF-1 .. AF-3 =================
  test(tcTitle(c.alreadyClockedIn), tcDetails(c.alreadyClockedIn, MODULE), async ({ clockInPage: p }, testInfo) => {
    await begin(p, c.alreadyClockedIn, testInfo);
    const { ready, notReady } = await openSeedWorkItems(p, testInfo);
    const first = await p.clockInWorkItem(ready);
    expect(first.success, 'the first clock in').toBe(true);
    const [toWorkItem, toProject] = await test.step('A second clock in to a Work Item and to a Project', () =>
      p.postClockIn(`workItemId=${notReady}&confirmBlockedClockIn=true`, `workItemId=null&projectId=${seed.active.id}`));
    expect(toWorkItem.success, 'second clock in (Work Item)').toBe(false);
    expect(toWorkItem.message, 'rejection message').toMatch(MESSAGES.alreadyClockedIn);
    expect(toProject.success, 'second clock in (Project)').toBe(false);
    expect(toProject.message, 'rejection message').toMatch(MESSAGES.alreadyClockedIn);
    const active = await p.activeClock();
    expect(active.timeClockId, 'the first clock keeps running').toBe(first.data.timeClockId);
  });

  test.skip(tcTitle(c.permissionDenied), tcDetails(c.permissionDenied, MODULE), async () => { /* needs a user without the permission */ });

  test(tcTitle(c.invalidWorkItem), tcDetails(c.invalidWorkItem, MODULE), async ({ clockInPage: p }, testInfo) => {
    await begin(p, c.invalidWorkItem, testInfo);
    await p.gotoProject(seed.active.id);
    const [answer] = await p.postClockIn('workItemId=99999999');
    expect(answer.success, 'refused').toBe(false);
    expect(answer.message, 'Invalid WorkItem message').toMatch(MESSAGES.workItemMissing);
    expect(await p.activeClock(), 'no clock was created').toBeNull();
  });

  test.skip(tcTitle(c.insertError), tcDetails(c.insertError, MODULE), async () => { /* a database failure cannot be provoked */ });

  // ================= system generated values =================
  test.skip(tcTitle(c.manualFlag), tcDetails(c.manualFlag, MODULE), async () => { /* isManualEntry is not shown by any screen */ });

  test(tcTitle(c.startTimeSystem), tcDetails(c.startTimeSystem, MODULE), async ({ clockInPage: p }, testInfo) => {
    await begin(p, c.startTimeSystem, testInfo);
    await p.gotoProject(seed.active.id);
    const supplied = '2001-01-01T00:00:00Z';
    await recordTestValues(testInfo, { 'Supplied startTimeUtc': supplied });
    const [answer] = await p.postClockIn(`workItemId=null&projectId=${seed.active.id}&startTimeUtc=${supplied}`);
    expect(answer.success, `the server answered: ${JSON.stringify(answer)}`).toBe(true);
    const start = Date.parse(answer.data.startTimeUtc);
    expect(Math.abs(Date.now() - start), 'StartTimeUtc is the current time (within 5 minutes)').toBeLessThan(5 * 60_000);
    expect(start, 'the supplied start time was ignored').toBeGreaterThan(Date.parse(supplied));
  });

  test(tcTitle(c.concurrentAttempt), tcDetails(c.concurrentAttempt, MODULE), async ({ clockInPage: p }, testInfo) => {
    await begin(p, c.concurrentAttempt, testInfo);
    const { ready } = await openSeedWorkItems(p, testInfo);
    const answers = await p.postClockIn(`workItemId=${ready}`, `workItemId=null&projectId=${seed.active.id}`);
    expect(answers.filter(a => a.success), `exactly one request succeeds: ${JSON.stringify(answers)}`).toHaveLength(1);
    expect(await p.activeClock(), 'one active TimeClock').not.toBeNull();
  });

  test(tcTitle(c.concurrentMessage), tcDetails(c.concurrentMessage, MODULE), async ({ clockInPage: p }, testInfo) => {
    await begin(p, c.concurrentMessage, testInfo);
    const { ready } = await openSeedWorkItems(p, testInfo);
    const answers = await p.postClockIn(`workItemId=${ready}`, `workItemId=null&projectId=${seed.active.id}`);
    const refused = answers.find(a => !a.success);
    expect(refused, `one request is refused: ${JSON.stringify(answers)}`).toBeDefined();
    expect(refused.message, 'the refused request says "already clocked in"').toMatch(MESSAGES.alreadyClockedIn);
  });

  test.skip(tcTitle(c.personAssigned), tcDetails(c.personAssigned, MODULE), async () => { /* PersonIDF is not shown by any screen */ });

  test(tcTitle(c.auditOnParent), tcDetails(c.auditOnParent, MODULE), async ({ clockInPage: p }, testInfo) => {
    await begin(p, c.auditOnParent, testInfo);
    await p.gotoProject(seed.active.id);
    const answer = await p.clockInProject(seed.active.id);
    expect(answer.success, 'clock in').toBe(true);
    await p.gotoProject(seed.active.id);
    expect(await p.auditText(), 'the Project Audit tab shows the TimeClock insert').toMatch(/TimeClock/i);
  });

  test.skip(tcTitle(c.inaccessibleWorkItem), tcDetails(c.inaccessibleWorkItem, MODULE), async () => { /* needs a second user with a limited scope */ });

  // ================= BR-12 / BR-13 / AF-5 blocked Work Item =================
  test(tcTitle(c.notReadyWarning), tcDetails(c.notReadyWarning, MODULE), async ({ clockInPage: p }, testInfo) => {
    await begin(p, c.notReadyWarning, testInfo);
    const { notReady, items } = await openSeedWorkItems(p, testInfo);
    expect(items[DATA.notReadyIndex].readiness, 'the Work Item is "Not ready to start"').toMatch(/not ready to start/i);
    await p.clockInWorkItemLink(notReady).click();
    const dialog = await p.blockedDetails();
    requireWarningOnly(dialog, 'Work Item');
    expect(dialog.title, 'dialog title').toBe(MESSAGES.workItemTitle);
    expect(dialog.message, 'dialog message names the Work Item').toContain(items[DATA.notReadyIndex].title);
    expect(dialog.message, 'dialog message').toMatch(MESSAGES.workItemMessage);
    expect(dialog.reasons.join('\n'), 'the blocking condition').toMatch(MESSAGES.notReady);
    expect(dialog.reasons.join('\n'), 'the prerequisite Work Item is named').toContain(items[DATA.readyIndex].title);
    expect(dialog.cancelCaption, 'Cancel button').toBe(MESSAGES.cancelCaption);
    await expect(p.blockedContinue, 'Continue anyway button').toHaveText(MESSAGES.continueCaption);
    expect(await p.activeClock(), 'no clock yet').toBeNull();
    await p.cancelBlocked();
  });

  test(tcTitle(c.notReadyCancel), tcDetails(c.notReadyCancel, MODULE), async ({ clockInPage: p }, testInfo) => {
    await begin(p, c.notReadyCancel, testInfo);
    const { notReady } = await openSeedWorkItems(p, testInfo);
    await p.clockInWorkItemLink(notReady).click();
    await p.blockedDetails();
    await p.cancelBlocked();
    await expect(p.clockInWorkItemLink(notReady), 'the Work Item can still be clocked in').toBeVisible();
    expect(await p.activeClock(), 'no clock was started').toBeNull();
  });

  test(tcTitle(c.notReadyContinue), tcDetails(c.notReadyContinue, MODULE), async ({ clockInPage: p }, testInfo) => {
    await begin(p, c.notReadyContinue, testInfo);
    const { last } = await openSeedWorkItems(p, testInfo);
    await recordTestValues(testInfo, { 'Work Item': last });
    await p.clockInWorkItemLink(last).click();
    requireWarningOnly(await p.blockedDetails(), 'Work Item');
    const answer = await p.continueAnyway();
    expect(answer.success, `the server answered: ${JSON.stringify(answer)}`).toBe(true);
    expect(String(answer.data.workItemId), 'TimeClock.WorkItemIDF').toBe(last);
    await expect(p.stopWorkItemLink(last), 'Clock Out control shown').toBeVisible();
    expect(String((await p.activeClock()).workItemId), 'the clock runs on the blocked Work Item').toBe(last);
  });

  test(tcTitle(c.workItemStatusBlocked), tcDetails(c.workItemStatusBlocked, MODULE), async ({ clockInPage: p, cancelServicePage: sp }, testInfo) => {
    await begin(p, c.workItemStatusBlocked, testInfo);
    const own = await seedOwnDeliverable(sp, p, testInfo, c.workItemStatusBlocked, 'WI Status');
    const first = own.items[DATA.readyIndex].id;
    await test.step('Complete the first Work Item', async () => {
      await sp.tryChangeWorkItemStatus(first, 'Completed');
      await p.gotoWorkItems(own.id);
    });
    await p.clockInWorkItemLink(first).click();
    const dialog = await p.blockedDetails();
    requireWarningOnly(dialog, 'Work Item');
    expect(dialog.reasons.join('\n'), 'the Work Item status condition').toMatch(MESSAGES.workItemStatus('Completed'));
    await p.cancelBlocked();
    expect(await p.activeClock(), 'no clock was started').toBeNull();
  });

  test(tcTitle(c.serviceStatusBlocked), tcDetails(c.serviceStatusBlocked, MODULE), async ({ clockInPage: p, cancelServicePage: sp }, testInfo) => {
    await begin(p, c.serviceStatusBlocked, testInfo);
    const own = await seedOwnDeliverable(sp, p, testInfo, c.serviceStatusBlocked, 'Service Status');
    await test.step('Cancel the Deliverable', async () => {
      await sp.gotoEdit(own.id);
      await sp.cancelService();
      await p.gotoWorkItems(own.id);
    });
    await p.clockInWorkItemLink(own.items[DATA.readyIndex].id).click();
    const dialog = await p.blockedDetails();
    requireWarningOnly(dialog, 'Work Item');
    expect(dialog.reasons.join('\n'), 'the parent service status condition').toMatch(MESSAGES.serviceStatus('Canceled'));
    await p.cancelBlocked();
    expect(await p.activeClock(), 'no clock was started').toBeNull();
  });

  test(tcTitle(c.allConditionsListed), tcDetails(c.allConditionsListed, MODULE), async ({ clockInPage: p, cancelServicePage: sp }, testInfo) => {
    await begin(p, c.allConditionsListed, testInfo);
    const own = await seedOwnDeliverable(sp, p, testInfo, c.allConditionsListed, 'All Conditions');
    const first = own.items[DATA.readyIndex].id;
    await test.step('Complete the first Work Item, then cancel the Deliverable', async () => {
      await sp.tryChangeWorkItemStatus(first, 'Completed');
      await sp.gotoEdit(own.id);
      await sp.cancelService();
      await p.gotoWorkItems(own.id);
    });
    await p.clockInWorkItemLink(first).click();
    const dialog = await p.blockedDetails();
    requireWarningOnly(dialog, 'Work Item');
    const text = dialog.reasons.join('\n');
    expect(text, 'Work Item status condition').toMatch(MESSAGES.workItemStatus('Completed'));
    expect(text, 'parent service status condition').toMatch(MESSAGES.serviceStatus('Canceled'));
    expect(dialog.reasons.length, 'one entry per blocking condition').toBeGreaterThanOrEqual(2);
    await p.cancelBlocked();
  });

  test(tcTitle(c.projectOnHoldWorkItem), tcDetails(c.projectOnHoldWorkItem, MODULE), async ({ clockInPage: p, cancelServicePage: sp, projectPage, projectEditPage }, testInfo) => {
    await begin(p, c.projectOnHoldWorkItem, testInfo);
    const project = await seedOnHoldProject(projectPage, projectEditPage, testInfo);
    const record = await test.step('Seed: Deliverable on the project', () =>
      sp.createDeliverable({ accountId: seed.projectAccountId, item: DATA.deliverable.item, projectId: project.id, serviceName: `${DATA.deliverable.serviceName} OnHold` }));
    await p.gotoWorkItems(record.id);
    const items = await p.workItems();
    items.forEach(i => ownedWorkItems.add(i.id));
    await test.step('Put the project On Hold', async () => {
      await projectEditPage.gotoEdit(project.id);
      await projectEditPage.update({ projectStatus: 'On Hold' });
      await projectEditPage.save();
      await p.gotoWorkItems(record.id);
    });
    await p.clockInWorkItemLink(items[DATA.readyIndex].id).click();
    const dialog = await p.blockedDetails();
    requireWarningOnly(dialog, 'Work Item');
    expect(dialog.reasons.join('\n'), 'the parent project status condition').toMatch(MESSAGES.parentProjectStatus('On Hold'));
    await p.cancelBlocked();
    expect(await p.activeClock(), 'no clock was started').toBeNull();
  });

  test(tcTitle(c.projectOnHoldDirect), tcDetails(c.projectOnHoldDirect, MODULE), async ({ clockInPage: p, projectPage, projectEditPage }, testInfo) => {
    await begin(p, c.projectOnHoldDirect, testInfo);
    const project = await seedOnHoldProject(projectPage, projectEditPage, testInfo);
    await test.step('Put the project On Hold', async () => {
      await projectEditPage.update({ projectStatus: 'On Hold' });
      await projectEditPage.save();
    });
    await p.gotoProject(project.id);
    await p.clockInProjectLink(project.id).first().click();
    const dialog = await p.blockedDetails();
    requireWarningOnly(dialog, 'Project');
    expect(dialog.title, 'dialog title').toBe(MESSAGES.projectTitle);
    expect(dialog.reasons.join('\n'), 'the Project status condition').toMatch(MESSAGES.projectStatus('On Hold'));
    await p.cancelBlocked();
    expect(await p.activeClock(), 'no clock was started').toBeNull();
  });

  // ================= BR-12 Prevent / Require Business Rule Override (not automated) =================
  for (const tcase of [c.workItemPrevented, c.workItemOverride, c.workItemOverrideDenied, c.projectPrevented, c.projectOverride, c.projectOverrideDenied, c.settingScope, c.settingUnresolved]) {
    test.skip(tcTitle(tcase), tcDetails(tcase, MODULE), async () => { /* the settings have no screen in the sandbox: see the case description */ });
  }

  // ================= BR-14 / BR-15 / AF-6 blocked Project =================
  test(tcTitle(c.projectBlockedWarning), tcDetails(c.projectBlockedWarning, MODULE), async ({ clockInPage: p }, testInfo) => {
    await begin(p, c.projectBlockedWarning, testInfo);
    await p.gotoProject(seed.completed.id);
    await recordUrl(testInfo, seed.completed.url, `Project #${seed.completed.id} (Completed)`);
    await p.clockInProjectLink(seed.completed.id).first().click();
    const dialog = await p.blockedDetails();
    requireWarningOnly(dialog, 'Project');
    expect(dialog.title, 'dialog title').toBe(MESSAGES.projectTitle);
    expect(dialog.message, 'dialog message').toMatch(MESSAGES.projectMessage);
    expect(dialog.reasons.join('\n'), 'the Project status condition').toMatch(MESSAGES.projectStatus('Completed'));
    expect(dialog.cancelCaption, 'Cancel button').toBe(MESSAGES.cancelCaption);
    await expect(p.blockedContinue, 'Continue anyway button').toHaveText(MESSAGES.continueCaption);
    expect(await p.activeClock(), 'no clock yet').toBeNull();
    await p.cancelBlocked();
  });

  test(tcTitle(c.projectBlockedCancel), tcDetails(c.projectBlockedCancel, MODULE), async ({ clockInPage: p }, testInfo) => {
    await begin(p, c.projectBlockedCancel, testInfo);
    await p.gotoProject(seed.completed.id);
    await p.clockInProjectLink(seed.completed.id).first().click();
    await p.blockedDetails();
    await p.cancelBlocked();
    await expect(p.clockInProjectLink(seed.completed.id).first(), 'the Project can still be clocked in').toBeVisible();
    expect(await p.activeClock(), 'no clock was started').toBeNull();
  });

  test(tcTitle(c.projectBlockedContinue), tcDetails(c.projectBlockedContinue, MODULE), async ({ clockInPage: p }, testInfo) => {
    await begin(p, c.projectBlockedContinue, testInfo);
    await p.gotoProject(seed.completed.id);
    await p.clockInProjectLink(seed.completed.id).first().click();
    requireWarningOnly(await p.blockedDetails(), 'Project');
    const answer = await p.continueAnyway();
    expect(answer.success, `the server answered: ${JSON.stringify(answer)}`).toBe(true);
    expect(String(answer.data.projectId), 'TimeClock.ProjectIDF').toBe(String(seed.completed.id));
    expect(answer.data.workItemId, 'TimeClock.WorkItemIDF stays empty').toBeNull();
    await expect(p.stopProjectLink(seed.completed.id), 'Clock Out control shown').toBeVisible();
  });
});
