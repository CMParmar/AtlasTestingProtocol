const { test, expect } = require('../fixtures/fixtures');
const { MODULE, DATA, MESSAGES, cases: c } = require('../testData/clockOutData');
const { resolveServiceAccounts } = require('../utils/serviceAccount');
const { resolveProjectAccount } = require('../utils/projectAccount');
const { ServiceEditPage } = require('../pages/service/serviceEditPage');
const { ProjectPage } = require('../pages/project/projectPage');
const { ProjectEditPage } = require('../pages/project/projectEditPage');
const { env } = require('../utils/testData');
const { tcDetails, tcTitle, applyAllureLabels, knownDefect, recordTestValues, recordUrl } = require('../utils/testCase');

/**
 * Clock Out (TASK, use case 62510, docs/62510 Clock Out.md): the user ends the running TimeClock from the "Clock Out" control of a Project
 * (header of /Project/Edit/{id}) or of a Work Item (Work Items tab of a Deliverable). The control opens the drawer "Clock Out" (#formClockOut:
 * Task Date, Start Task, End Task, Duration, Internal Note, Billable, "Work Item Complete"); Save posts /TimeClock/ClockOut.
 * Locators were taken from the live sandbox (see pages/timeclock/clockOutPage.js).
 *
 * Seeds are created once (beforeAll): a Deliverable "AI Agent" (its first Work Item is ready) and an Active project. Every test starts its own
 * clock (Clock In 62509) and saves its time entry on a random past day (the sandbox refuses overlapping entries); a clock a test leaves running
 * is discarded afterwards (CancelClockIn: no time entry). NO CLEANUP: saved time entries stay in the sandbox.
 *
 * Not automated (skipped with the reason): TC-3 (two active clocks cannot be created), TC-4 / TC-8 / TC-11 / TC-23 (the drawer saves whole minutes: an
 * entry below the 60 s minimum cannot be saved), TC-6 / TC-20 / TC-21 (rounding / rate card, future cycle), TC-12 / TC-13 (second user).
 * Known defects: TC-19 (the server accepts an End Task in the future), TC-22 (the Project Audit tab shows no TimeClock row).
 * One clock can run per user, so the file runs its tests in order on one worker.
 */

/** { deliverable: { id, workItems[] }, active: {id, url}, mainAccountId, projectAccountId } created in beforeAll. */
let seed;
/** Work item ids / project ids of this run: only clocks on these are discarded after a test. */
const ownedWorkItems = new Set();
const ownedProjects = new Set();

test.beforeAll(async ({ browser }) => {
  test.setTimeout(420_000);
  const services = await resolveServiceAccounts(browser);
  const account = await resolveProjectAccount(browser);
  const context = await browser.newContext({ storageState: env.storageState, baseURL: env.baseURL, viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  try {
    const sp = new ServiceEditPage(page);
    const record = await sp.createDeliverable({ accountId: services.main.id, ...DATA.deliverable });
    await sp.openSavedTab('workitems');
    await page.locator('#pane-workitems tr.work-item-row').first().waitFor({ state: 'visible', timeout: 30_000 });
    const workItems = await page.locator('#pane-workitems tr.work-item-row').evaluateAll(rows => rows.map(r => r.getAttribute('data-workitem-id')));
    workItems.forEach(id => ownedWorkItems.add(id));

    const projectPage = new ProjectPage(page);
    const projectEditPage = new ProjectEditPage(page);
    await projectPage.gotoCreate(account.id);
    await projectPage.fillForm({ projectName: DATA.project('Active').projectName, accountId: account.id, details: {} });
    const active = await projectPage.submitNew();
    await projectEditPage.expectEditOpen();
    ownedProjects.add(String(active.id));
    seed = { deliverable: { id: record.id, url: record.url, workItems }, active, mainAccountId: services.main.id, projectAccountId: account.id };
  } finally {
    await context.close();
  }
});

/** Discards a clock the test left running on one of this run's targets (never a clock of someone else's work). */
test.afterEach(async ({ clockInPage: ci }) => {
  const active = await ci.activeClock().catch(() => null);
  if (!active) return;
  if (ownedWorkItems.has(String(active.workItemId)) || ownedProjects.has(String(active.projectId))) await ci.discardClock(active.timeClockId);
});

/** Labels the test, flags a known defect and skips while another clock of the user is running. */
async function begin(ci, testCase, testInfo) {
  await applyAllureLabels(testCase, MODULE);
  knownDefect(testInfo, testCase);
  const running = await ci.activeClock();
  test.skip(running !== null && !ownedWorkItems.has(String(running.workItemId)) && !ownedProjects.has(String(running.projectId)),
    'Another clock of the signed-in user is running (one clock per user): run the spec again when it is stopped');
  if (running) await ci.discardClock(running.timeClockId);
}

/** Clocks in to the seed Project (Clock In 62509) and opens the Clock Out drawer. Returns the clock ({ timeClockId, startTimeUtc, ... }). */
async function clockInProjectAndOpen(ci, co, testInfo) {
  await ci.gotoProject(seed.active.id);
  await recordUrl(testInfo, seed.active.url, `Project #${seed.active.id}`);
  const answer = await test.step('Clock In to the Project', () => ci.clockInProject(seed.active.id));
  expect(answer.success, `the server answered: ${JSON.stringify(answer)}`).toBe(true);
  await expect(co.stopProjectLink(seed.active.id), 'Clock Out control shown').toBeVisible();
  await test.step('Click Clock Out', () => co.openClockOutForm(co.stopProjectLink(seed.active.id)));
  return answer.data;
}

/** Clocks in to the seed Deliverable's first (ready) Work Item and opens the Clock Out drawer. Returns { workItemId, clock }. */
async function clockInWorkItemAndOpen(ci, co, testInfo) {
  await ci.gotoWorkItems(seed.deliverable.id);
  const items = await ci.workItems();
  await recordUrl(testInfo, seed.deliverable.url, 'Deliverable');
  const workItemId = items[DATA.readyIndex].id;
  await recordTestValues(testInfo, { 'Work Item': workItemId });
  const answer = await test.step('Clock In to the ready Work Item', () => ci.clockInWorkItem(workItemId));
  expect(answer.success, `the server answered: ${JSON.stringify(answer)}`).toBe(true);
  await test.step('Click Clock Out', () => co.openClockOutForm(co.stopWorkItemLink(workItemId)));
  return { workItemId, clock: answer.data };
}

/** A saved time entry as the Time Entry drawer (View & Edit TimeClock, 62437) shows it. */
async function savedEntry(te, timeClockId) {
  await te.openEntry(timeClockId);
  const values = await te.values();
  await te.closeDrawer();
  return values;
}

test.describe('Time Clock - Clock Out (62510)', () => {
  test.describe.configure({ mode: 'default', timeout: 300_000 });

  // ================= MF-1 .. MF-7 happy path =================
  test(tcTitle(c.normalClockOut), tcDetails(c.normalClockOut, MODULE), async ({ clockInPage: ci, clockOutPage: co, timeClockEditPage: te }, testInfo) => {
    await begin(ci, c.normalClockOut, testInfo);
    const clock = await clockInProjectAndOpen(ci, co, testInfo);
    const slot = DATA.slots.normal;
    await recordTestValues(testInfo, { 'Start / End': `${slot.start} - ${slot.end}` });
    const answer = await test.step('MF-3 / MF-7: Save on a free past day', () => co.saveOnFreeSlot(slot));
    expect(answer.success, `the server answered: ${JSON.stringify(answer)}`).toBe(true);
    expect(answer.data.message, 'success message').toMatch(MESSAGES.clockedOut);
    expect(answer.data.timeClockId, 'the running clock was updated').toBe(clock.timeClockId);
    expect(answer.data.autoDeleted, 'the entry is kept').toBe(false);
    expect(answer.data.durationMinutes, 'DurationMinutes = End - Start').toBe(slot.minutes);
    await expect(co.alerts.filter({ hasText: MESSAGES.clockedOut }).first(), 'success message shown').toBeVisible();
    await expect(ci.clockInProjectLink(seed.active.id), 'the Clock Out control became Clock In').toBeVisible();
    expect(await co.activeClock(), 'no clock is running any more').toBeNull();
    const entry = await savedEntry(te, clock.timeClockId);
    expect(entry.start, 'saved Start').toBe(slot.start);
    expect(entry.end, 'saved End').toBe(slot.end);
    expect(entry.duration, 'saved Duration').toBe('00:45:00');
    expect(entry.date, 'saved Task Date').toBe(answer.day);
  });

  test(tcTitle(c.noActiveRecord), tcDetails(c.noActiveRecord, MODULE), async ({ clockInPage: ci, clockOutPage: co }, testInfo) => {
    await begin(ci, c.noActiveRecord, testInfo);
    await ci.gotoProject(seed.active.id);
    await expect(ci.clockInProjectLink(seed.active.id).first(), 'no clock runs: Clock In is offered').toBeVisible();
    await expect(co.stopProjectLink(seed.active.id), 'no Clock Out control').toHaveCount(0);
    const form = await co.clockOutFormAnswer();
    expect(form.success, 'the Clock Out form is refused').toBe(false);
    expect(form.noActiveSession, 'noActiveSession').toBe(true);
    expect(form.message, 'rejection message').toMatch(MESSAGES.noActiveSession);
    expect(await co.activeClock(), 'no clock was created').toBeNull();
  });

  test.skip(tcTitle(c.multipleActive), tcDetails(c.multipleActive, MODULE), async () => { /* a second active clock cannot be created */ });
  test.skip(tcTitle(c.belowMinimum), tcDetails(c.belowMinimum, MODULE), async () => { /* the drawer saves whole minutes */ });

  test(tcTitle(c.notesStored), tcDetails(c.notesStored, MODULE), async ({ clockInPage: ci, clockOutPage: co, timeClockEditPage: te }, testInfo) => {
    await begin(ci, c.notesStored, testInfo);
    const clock = await clockInProjectAndOpen(ci, co, testInfo);
    await recordTestValues(testInfo, { 'Internal Note': DATA.notes });
    const answer = await co.saveOnFreeSlot({ ...DATA.slots.normal, notes: DATA.notes });
    expect(answer.success, `the server answered: ${JSON.stringify(answer)}`).toBe(true);
    await ci.gotoProject(seed.active.id);
    const entry = await savedEntry(te, clock.timeClockId);
    expect(entry.notes, 'the stored Internal Note').toBe(DATA.notes);
  });

  test.skip(tcTitle(c.roundingAtClockOut), tcDetails(c.roundingAtClockOut, MODULE), async () => { /* 62488 is a future cycle */ });

  // ================= MF-6 minimum duration =================
  test(tcTitle(c.durationEqualsMinimum), tcDetails(c.durationEqualsMinimum, MODULE), async ({ clockInPage: ci, clockOutPage: co, timeClockEditPage: te }, testInfo) => {
    await begin(ci, c.durationEqualsMinimum, testInfo);
    const clock = await clockInProjectAndOpen(ci, co, testInfo);
    const answer = await co.saveOnFreeSlot(DATA.slots.minimum);
    expect(answer.success, `the server answered: ${JSON.stringify(answer)}`).toBe(true);
    expect(answer.data.autoDeleted, 'an entry of exactly the minimum duration is NOT soft deleted').toBe(false);
    expect(answer.data.durationMinutes, 'DurationMinutes').toBe(DATA.slots.minimum.minutes);
    const entry = await savedEntry(te, clock.timeClockId);
    expect(entry.duration, 'the entry is kept').toBe('00:01:00');
  });

  test.skip(tcTitle(c.durationBelowMinimum), tcDetails(c.durationBelowMinimum, MODULE), async () => { /* the drawer saves whole minutes */ });

  // ================= BR-10 maximum duration =================
  test(tcTitle(c.maxDurationExceeded), tcDetails(c.maxDurationExceeded, MODULE), async ({ clockInPage: ci, clockOutPage: co }, testInfo) => {
    await begin(ci, c.maxDurationExceeded, testInfo);
    await clockInProjectAndOpen(ci, co, testInfo);
    const answer = await co.saveOnFreeSlot(DATA.slots.tooLong);
    expect(answer.success, 'a 13 hour entry is refused').toBe(false);
    expect(answer.message, 'max duration message').toMatch(MESSAGES.maxDuration);
    expect(await co.nextAlert(), 'the message is shown').toMatch(MESSAGES.maxDuration);
    expect(await co.activeClock(), 'the clock keeps running').not.toBeNull();
  });

  // ================= MF-5 InternalNotes =================
  test(tcTitle(c.notesNormalDuration), tcDetails(c.notesNormalDuration, MODULE), async ({ clockInPage: ci, clockOutPage: co, timeClockEditPage: te }, testInfo) => {
    await begin(ci, c.notesNormalDuration, testInfo);
    const clock = await clockInProjectAndOpen(ci, co, testInfo);
    await recordTestValues(testInfo, { 'Internal Note': DATA.multilineNotes });
    const answer = await co.saveOnFreeSlot({ ...DATA.slots.normal, notes: DATA.multilineNotes });
    expect(answer.success, `the server answered: ${JSON.stringify(answer)}`).toBe(true);
    await ci.gotoProject(seed.active.id);
    const entry = await savedEntry(te, clock.timeClockId);
    expect(entry.notes.replace(/\r\n/g, '\n'), 'the stored Internal Note (two lines)').toBe(DATA.multilineNotes);
  });

  test.skip(tcTitle(c.notesShortDuration), tcDetails(c.notesShortDuration, MODULE), async () => { /* the drawer saves whole minutes */ });

  // ================= permissions =================
  test.skip(tcTitle(c.permissionClockOut), tcDetails(c.permissionClockOut, MODULE), async () => { /* needs a user without the permission */ });
  test.skip(tcTitle(c.permissionWorkItemHidden), tcDetails(c.permissionWorkItemHidden, MODULE), async () => { /* needs a user without PERM.TASK.WorkItem.UpdateStatus */ });

  // ================= MF-7 Work Item =================
  test(tcTitle(c.workItemClockOutOpen), tcDetails(c.workItemClockOutOpen, MODULE), async ({ clockInPage: ci, clockOutPage: co }, testInfo) => {
    await begin(ci, c.workItemClockOutOpen, testInfo);
    const { workItemId, clock } = await clockInWorkItemAndOpen(ci, co, testInfo);
    expect((await co.values()).workItemId, 'the form belongs to the Work Item').toBe(workItemId);
    const answer = await co.saveOnFreeSlot({ ...DATA.slots.normal, markComplete: false });
    expect(answer.success, `the server answered: ${JSON.stringify(answer)}`).toBe(true);
    expect(answer.data.timeClockId, 'the running clock was updated').toBe(clock.timeClockId);
    expect(String(answer.data.workItemId), 'the entry is on the Work Item').toBe(workItemId);
    expect(answer.data.workItemCompleted, 'the Work Item stays open').toBe(false);
    await expect(ci.clockInWorkItemLink(workItemId), 'the Clock Out control became Clock In').toBeVisible();
  });

  test(tcTitle(c.markWorkItemComplete), tcDetails(c.markWorkItemComplete, MODULE), async ({ clockInPage: ci, clockOutPage: co }, testInfo) => {
    await begin(ci, c.markWorkItemComplete, testInfo);
    const { workItemId } = await clockInWorkItemAndOpen(ci, co, testInfo);
    await expect(co.markComplete, 'the user has PERM.TASK.WorkItem.UpdateStatus: the checkbox is shown').toBeVisible();
    await expect(co.markComplete, 'off by default').not.toBeChecked();
    const answer = await co.saveOnFreeSlot({ ...DATA.slots.normal, markComplete: true });
    expect(answer.success, `the server answered: ${JSON.stringify(answer)}`).toBe(true);
    expect(answer.data.workItemCompleted, 'workItemCompleted').toBe(true);
    await ci.gotoWorkItems(seed.deliverable.id);
    expect(await co.workItemStatus(workItemId), 'the Work Item is Completed on the Work Items tab').toMatch(/completed/i);
  });

  // ================= BR-1 End captured at the click =================
  test(tcTitle(c.endTimeCaptured), tcDetails(c.endTimeCaptured, MODULE), async ({ clockInPage: ci, clockOutPage: co }, testInfo) => {
    await begin(ci, c.endTimeCaptured, testInfo);
    await clockInProjectAndOpen(ci, co, testInfo);
    const opened = await co.values();
    expect(Math.abs(Date.parse(opened.endUtc) - Date.now()), 'ClockOutEndTimeUtc is the moment Clock Out was clicked (within 3 minutes)').toBeLessThan(3 * 60_000);
    await co.page.waitForTimeout(4_000);
    const later = await co.values();
    expect(later.endUtc, 'the captured End moment does not drift while the form is open').toBe(opened.endUtc);
    expect(later.end, 'End Task is unchanged').toBe(opened.end);
  });

  // ================= BR-11 / BR-12 time validation =================
  test(tcTitle(c.startEqualsEnd), tcDetails(c.startEqualsEnd, MODULE), async ({ clockInPage: ci, clockOutPage: co }, testInfo) => {
    await begin(ci, c.startEqualsEnd, testInfo);
    await clockInProjectAndOpen(ci, co, testInfo);
    const answer = await co.saveOnFreeSlot({ start: '03:00', end: '03:00' });
    expect(answer.success, 'Start = End is refused').toBe(false);
    expect(answer.message, 'rejection message').toMatch(MESSAGES.sameTime);
    expect(await co.nextAlert(), 'the message is shown').toMatch(MESSAGES.sameTime);
    expect(await co.activeClock(), 'the clock keeps running').not.toBeNull();
  });

  test(tcTitle(c.endBeforeStart), tcDetails(c.endBeforeStart, MODULE), async ({ clockInPage: ci, clockOutPage: co }, testInfo) => {
    await begin(ci, c.endBeforeStart, testInfo);
    await clockInProjectAndOpen(ci, co, testInfo);
    const answer = await co.saveOnFreeSlot({ start: '03:30', end: '03:00' });
    expect(answer.success, `End earlier than Start is refused: ${JSON.stringify(answer)}`).toBe(false);
    expect(await co.activeClock(), 'the clock keeps running').not.toBeNull();
  });

  test(tcTitle(c.startInFuture), tcDetails(c.startInFuture, MODULE), async ({ clockInPage: ci, clockOutPage: co }, testInfo) => {
    await begin(ci, c.startInFuture, testInfo);
    await clockInProjectAndOpen(ci, co, testInfo);
    const { maxAllowed } = await co.values();
    const tomorrow = co.shiftedNow(maxAllowed, 24 * 60).day;
    await recordTestValues(testInfo, { 'Task Date': tomorrow });
    const answer = await co.postClockOut({ TimeEntryDate: tomorrow, StartTimeAtUtc: '00:20', EndTimeAtUtc: '00:30' });
    expect(answer.success, 'an entry that starts tomorrow is refused').toBe(false);
    expect(answer.message, 'rejection message').toMatch(MESSAGES.startFuture);
    expect(await co.activeClock(), 'the clock keeps running').not.toBeNull();
  });

  test(tcTitle(c.endInFuture), tcDetails(c.endInFuture, MODULE), async ({ clockInPage: ci, clockOutPage: co }, testInfo) => {
    await begin(ci, c.endInFuture, testInfo);
    await clockInProjectAndOpen(ci, co, testInfo);
    const { maxAllowed } = await co.values();
    const future = co.shiftedNow(maxAllowed, 1);
    test.skip(future.day !== maxAllowed.split('T')[0], 'The current time is within 1 minute of midnight');
    await recordTestValues(testInfo, { 'End Task': future.time });
    const answer = await co.postClockOut({ EndTimeAtUtc: future.time });
    // an entry the server accepted ends 1 minute ahead: wait it out so it cannot overlap the next test's clock in
    if (answer.success) await co.page.waitForTimeout(65_000);
    expect(answer.success, `an End Task in the future is refused: ${JSON.stringify(answer)}`).toBe(false);
  });

  // ================= MF-4 rounding / billing (future cycle) =================
  test.skip(tcTitle(c.billableMinutes), tcDetails(c.billableMinutes, MODULE), async () => { /* 62488 is a future cycle */ });
  test.skip(tcTitle(c.noRateCardLine), tcDetails(c.noRateCardLine, MODULE), async () => { /* 62451 is a future cycle */ });

  // ================= BR-8 / BR-9 audit and Recently Viewed =================
  test(tcTitle(c.auditOnClockOut), tcDetails(c.auditOnClockOut, MODULE), async ({ clockInPage: ci, clockOutPage: co }, testInfo) => {
    await begin(ci, c.auditOnClockOut, testInfo);
    await clockInProjectAndOpen(ci, co, testInfo);
    const answer = await co.saveOnFreeSlot(DATA.slots.normal);
    expect(answer.success, 'clock out').toBe(true);
    await ci.gotoProject(seed.active.id);
    expect(await ci.auditText(), 'the Project Audit tab shows the TimeClock update').toMatch(/TimeClock/i);
  });

  test.skip(tcTitle(c.auditOnSoftDelete), tcDetails(c.auditOnSoftDelete, MODULE), async () => { /* the drawer saves whole minutes */ });

  test(tcTitle(c.recentlyViewed), tcDetails(c.recentlyViewed, MODULE), async ({ clockInPage: ci, clockOutPage: co }, testInfo) => {
    await begin(ci, c.recentlyViewed, testInfo);
    await clockInProjectAndOpen(ci, co, testInfo);
    const before = await co.recentlyViewed();
    expect(before.links.length, 'Recently Viewed lists records').toBeGreaterThan(0);
    const answer = await co.saveOnFreeSlot(DATA.slots.normal);
    expect(answer.success, 'clock out').toBe(true);
    const after = await co.recentlyViewed();
    expect(after.links, 'same records in the same order').toEqual(before.links);
    expect(after.dates, 'same viewed-at times').toEqual(before.dates);
  });

  // ================= BR-2 one active session / BR-7 deleted row =================
  test(tcTitle(c.oneActiveSession), tcDetails(c.oneActiveSession, MODULE), async ({ clockInPage: ci, clockOutPage: co }, testInfo) => {
    await begin(ci, c.oneActiveSession, testInfo);
    const clock = await clockInProjectAndOpen(ci, co, testInfo);
    const active = await co.activeClock();
    expect(active, 'exactly one active clock').not.toBeNull();
    expect((await co.values()).timeClockId, 'the form is bound to the running clock').toBe(String(active.timeClockId));
    const answer = await co.saveOnFreeSlot(DATA.slots.normal);
    expect(answer.success, `the server answered: ${JSON.stringify(answer)}`).toBe(true);
    expect(answer.data.timeClockId, 'the running clock was ended').toBe(clock.timeClockId);
  });

  test(tcTitle(c.deletedRecord), tcDetails(c.deletedRecord, MODULE), async ({ clockInPage: ci, clockOutPage: co }, testInfo) => {
    await begin(ci, c.deletedRecord, testInfo);
    const clock = await clockInProjectAndOpen(ci, co, testInfo);
    await test.step('The clock is cancelled (soft deleted) while the form is open', async () => {
      expect(await ci.discardClock(clock.timeClockId), 'CancelClockIn').toBe(true);
    });
    const answer = await co.saveOnFreeSlot(DATA.slots.normal);
    expect(answer.success, `the Clock Out of a deleted clock is refused: ${JSON.stringify(answer)}`).toBe(false);
    expect(answer.message, 'rejection message').toMatch(MESSAGES.noActiveSession);
    expect(await co.activeClock(), 'no clock is running').toBeNull();
  });

  // ================= sandbox behaviours =================
  test(tcTitle(c.cancelClockIn), tcDetails(c.cancelClockIn, MODULE), async ({ clockInPage: ci, clockOutPage: co }, testInfo) => {
    await begin(ci, c.cancelClockIn, testInfo);
    await clockInProjectAndOpen(ci, co, testInfo);
    const answer = await co.cancelClockIn();
    expect(answer.success, `the server answered: ${JSON.stringify(answer)}`).toBe(true);
    expect(answer.data.message, 'cancel message').toMatch(MESSAGES.cancelled);
    expect(await co.activeClock(), 'no clock is running').toBeNull();
    await ci.gotoProject(seed.active.id);
    await expect(ci.clockInProjectLink(seed.active.id).first(), 'Clock In is offered again').toBeVisible();
  });

  test(tcTitle(c.drawerDefaults), tcDetails(c.drawerDefaults, MODULE), async ({ clockInPage: ci, clockOutPage: co }, testInfo) => {
    await begin(ci, c.drawerDefaults, testInfo);
    await clockInProjectAndOpen(ci, co, testInfo);
    const v = await co.values();
    expect(v.dateCaption, 'Task Date defaults to today').toMatch(/today/i);
    expect(v.start, 'Start Task').toMatch(/^\d{2}:\d{2}$/);
    expect(v.end, 'End Task').toMatch(/^\d{2}:\d{2}$/);
    expect(v.duration, 'Duration').toMatch(/^\d{2}:\d{2}:\d{2}$/);
    expect(v.notes, 'Internal Note is empty').toBe('');
    expect(v.billable, 'Billable is on').toBe(true);
    expect(v.markCompleteShown, '"Work Item Complete" checkbox is shown').toBe(true);
    expect(v.markComplete, '"Work Item Complete" is off by default').toBe(false);
    await expect(co.saveButton, 'Save').toBeVisible();
    await expect(co.cancelClockInButton, 'Cancel Clock In').toBeVisible();
  });

  test(tcTitle(c.maxDurationBoundary), tcDetails(c.maxDurationBoundary, MODULE), async ({ clockInPage: ci, clockOutPage: co }, testInfo) => {
    await begin(ci, c.maxDurationBoundary, testInfo);
    await clockInProjectAndOpen(ci, co, testInfo);
    const answer = await co.saveOnFreeSlot(DATA.slots.maximum);
    expect(answer.success, `a 12 hour entry is accepted: ${JSON.stringify(answer)}`).toBe(true);
    expect(answer.data.durationMinutes, 'DurationMinutes').toBe(DATA.slots.maximum.minutes);
  });

  test(tcTitle(c.overlapRejected), tcDetails(c.overlapRejected, MODULE), async ({ clockInPage: ci, clockOutPage: co }, testInfo) => {
    await begin(ci, c.overlapRejected, testInfo);
    await clockInProjectAndOpen(ci, co, testInfo);
    const first = await co.saveOnFreeSlot(DATA.slots.normal);
    expect(first.success, `the first entry: ${JSON.stringify(first)}`).toBe(true);
    await ci.gotoProject(seed.active.id);
    const second = await test.step('A second clock out overlapping the first entry', async () => {
      const clock = await ci.clockInProject(seed.active.id);
      expect(clock.success, `the second Clock In: ${JSON.stringify(clock)}`).toBe(true);
      await co.openClockOutForm(co.stopProjectLink(seed.active.id));
      await co.fillSlot({ day: first.day, start: '03:15', end: '03:30' });
      return co.save();
    });
    expect(second.success, 'the overlapping entry is refused').toBe(false);
    expect(second.message, 'overlap message').toMatch(MESSAGES.overlap);
    expect(await co.activeClock(), 'the clock keeps running').not.toBeNull();
  });
});
