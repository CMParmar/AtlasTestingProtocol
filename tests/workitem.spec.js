const { test, expect } = require('../fixtures/fixtures');
const { MODULE, MESSAGES, STATUS, cases: c, NOT_AUTOMATED, wiName, inDays, mdy, futureWeek, slots } = require('../testData/workItemData');
const { tcDetails, tcTitle, knownDefectFor, recordTestValues, applyAllureLabels } = require('../utils/testCase');
const { seedDeliverable, newWorkItem } = require('../utils/workItemSeed');
const { WorkItemEditPage } = require('../pages/workItem/workItemEditPage');
const { env } = require('../utils/testData');

/**
 * Use case 62277 View & Edit Work Item - all automated test cases in one file.
 * One describe block per area (View, Edit, Status, Reminder, Delete/Restore, Clock/Time Summary). Each block creates its own
 * Deliverable in beforeAll and every test creates its own work item on it, so the blocks can run in parallel.
 * The Clock/Time Summary block runs serially (the clock belongs to the signed-in user). NO CLEANUP.
 */

/**
 * Use case 62277 View & Edit Work Item - MF-1 Load Work Item page.
 * Work Item page: /WorkItem/Edit/{id}; the Deliverable's Work Items tab opens the same work item in a drawer.
 * One Deliverable is created for this file (beforeAll); every test creates its own work item on it. NO CLEANUP.
 */

test.describe('Work Item - View Work Item (62277 MF-1)', () => {
  let deliverable;

  test.describe.configure({ mode: 'default' });

  test.beforeAll(async ({ browser }) => {
    test.setTimeout(240_000);
    deliverable = await seedDeliverable(browser, 'View');
  });

  test.beforeEach(async ({}, testInfo) => knownDefectFor(testInfo, c));

  const start = (wp, testInfo, tc, fields) => newWorkItem(test, wp, testInfo, { module: MODULE, tc, deliverable, fields });

  test(tcTitle(c.loadPage), tcDetails(c.loadPage, MODULE), async ({ workItemEditPage: wp }, testInfo) => {
    const d = c.loadPage.data;
    const dueDate = inDays(d.dueDateIn);
    const { id, name } = await start(wp, testInfo, c.loadPage, { description: d.description, estimatedHours: d.estimatedHours, dueDate });

    await test.step('Open the Work Item page', async () => {
      await wp.gotoWorkItem(id);
      await wp.expectWorkItemOpen(id);
    });
    await test.step('Core fields show the stored values', async () => {
      const v = await wp.pageValues();
      expect(v.name, 'Work Item Name').toBe(name);
      expect(v.status, 'Status').toBe(STATUS.notStarted);
      expect(v.description, 'Description').toBe(d.description);
      expect(Number(v.estimatedHours), 'Estimated Hours').toBe(Number(d.estimatedHours));
      expect(v.dueDate, 'Due Date').toBe(dueDate);
      expect(v.assignee, 'Assigned to (none yet)').toBe('');
      expect(await wp.headerStatus(), 'Status badge in the header').toBe(STATUS.notStarted);
      expect(await wp.headerTitle(), 'Page title').toBe(name);
    });
    await test.step('Account, Project and Deliverable are links to the parent records', async () => {
      await expect(wp.accountHeaderLink, 'Account link').toHaveAttribute('href', `/Account/Edit/${deliverable.account.id}`);
      await expect(wp.accountHeaderLink).toHaveText(deliverable.account.name);
      await expect(wp.projectHeaderLink, 'Project link').toHaveAttribute('href', `/Project/Edit/${deliverable.project.id}`);
      await expect(wp.deliverableLink, 'Deliverable link').toHaveAttribute('href', `/Service/Edit/${deliverable.serviceId}`);
      await expect(wp.deliverableLink).toHaveText(deliverable.serviceName);
    });
  });

  test(tcTitle(c.loadFromService), tcDetails(c.loadFromService, MODULE), async ({ workItemEditPage: wp }, testInfo) => {
    const d = c.loadFromService.data;
    const { id, name } = await start(wp, testInfo, c.loadFromService, { estimatedHours: d.estimatedHours });

    await test.step('The Deliverable lists the work item; its title links to the Work Item page', async () => {
      await wp.openWorkItems(deliverable.serviceId);
      const row = wp.rowById(id);
      await expect(row, 'Work item row on the Deliverable').toHaveCount(1);
      await expect(row.locator('a.work-item-page-link')).toHaveAttribute('href', `/WorkItem/Edit/${id}`);
      await expect(row.locator('a.work-item-page-link')).toHaveText(name);
    });
    await test.step('The drawer shows the same values', async () => {
      await wp.openWorkItemDrawer(deliverable.serviceId, id);
      const v = await wp.workItemValues();
      expect(v.name).toBe(name);
      expect(v.status).toBe(STATUS.notStarted);
      expect(Number(v.estimatedHours)).toBe(Number(d.estimatedHours));
      expect(v.serviceId, 'Drawer belongs to the Deliverable').toBe(String(deliverable.serviceId));
    });
  });

  test(tcTitle(c.noReminder), tcDetails(c.noReminder, MODULE), async ({ workItemEditPage: wp }, testInfo) => {
    const { id } = await start(wp, testInfo, c.noReminder);
    await wp.openWorkItemDrawer(deliverable.serviceId, id);
    expect(await wp.reminderText(), 'Reminder button').toBe('Set a reminder');
    await expect(wp.reminderValue, 'No reminder value').toHaveValue('');
    await expect(wp.reminderClear, 'No remove (x) button').toBeHidden();
  });

  test(tcTitle(c.notFound), tcDetails(c.notFound, MODULE), async ({ workItemEditPage: wp }, testInfo) => {
    await applyAllureLabels(c.notFound, MODULE);
    const response = await wp.gotoWorkItem(c.notFound.data.id);
    const status = response ? response.status() : 0;
    const onError = /\/Error|NotFound|AccessDenied/i.test(wp.page.url());
    testInfo.annotations.push({ type: 'Observed', description: `HTTP ${status}, ${wp.page.url()}` });
    expect(status >= 400 || onError, `Not found handled (HTTP ${status}, ${wp.page.url()})`).toBe(true);
    await expect(wp.name, 'No Work Item form').toHaveCount(0);
  });

  test(tcTitle(c.assigneeList), tcDetails(c.assigneeList, MODULE), async ({ workItemEditPage: wp }, testInfo) => {
    const { id } = await start(wp, testInfo, c.assigneeList);
    await wp.gotoWorkItem(id);
    const people = await wp.assignee.locator('option:not([value=""])').allInnerTexts();
    expect(people.length, 'People offered').toBeGreaterThan(0);
    const me = (await wp.page.locator('#userMenu').innerText()).replace(/\s+/g, ' ').trim();
    expect(people.map(p => p.trim()).some(p => me.includes(p)), `Signed-in user (${me}) is offered`).toBe(true);
  });

  test(tcTitle(c.statusEditable), tcDetails(c.statusEditable, MODULE), async ({ workItemEditPage: wp }, testInfo) => {
    const { id } = await start(wp, testInfo, c.statusEditable);
    await wp.gotoWorkItem(id);
    await expect(wp.status, 'Status editable').toBeEnabled();
    const offered = (await wp.status.locator('option:not([value=""])').allInnerTexts()).map(s => s.trim());
    expect(offered).toEqual(expect.arrayContaining(Object.values(STATUS)));
  });

  test(tcTitle(c.clockInShown), tcDetails(c.clockInShown, MODULE), async ({ workItemEditPage: wp }, testInfo) => {
    const { id } = await start(wp, testInfo, c.clockInShown);
    await wp.gotoWorkItem(id);
    await expect(wp.clockIn.or(wp.clockOut), 'Clock in (or Clock out while the user is clocked in here)').toBeVisible();
    await expect(wp.clockIn).toHaveAttribute('data-clockin-workitemid', String(id));
  });

  test(tcTitle(c.completedReadOnly), tcDetails(c.completedReadOnly, MODULE), async ({ workItemEditPage: wp }, testInfo) => {
    const { id } = await start(wp, testInfo, c.completedReadOnly);
    await wp.gotoWorkItem(id);
    await expect(wp.completedDate, 'Completed date read-only').toBeDisabled();
    await expect(wp.completedDate).toHaveValue('');
  });

  test(tcTitle(c.pageTabs), tcDetails(c.pageTabs, MODULE), async ({ workItemEditPage: wp }, testInfo) => {
    const { id } = await start(wp, testInfo, c.pageTabs);
    await wp.gotoWorkItem(id);
    const targets = await wp.pageTabs.evaluateAll(els => els.map(e => e.getAttribute('data-bs-target')));
    expect(targets).toEqual(expect.arrayContaining(['#pane-details', '#pane-timesummary', '#pane-history', '#pane-audit']));
    await wp.actions.click();
    await expect(wp.deleteItem, 'Delete Work Item under Actions').toBeVisible();
    await expect(wp.restoreButton, 'No Restore on an active work item').toHaveCount(0);
  });

  for (const [id, title, reason] of NOT_AUTOMATED.view) {
    test.skip(`WI-${id} - ${title}`, { annotation: { type: 'Not automated', description: reason } }, async () => {});
  }
});

/**
 * Use case 62277 View & Edit Work Item - MF-3 Edit core Work Item fields (generic save / validation / audit of 62382).
 * Two edit surfaces: the Work Item page (/WorkItem/Edit/{id}, Save posts /WorkItem/Edit/{id}) and the work item drawer of the
 * Deliverable (Save posts /WorkItem/AddEditWorkItem). The page Save is a known defect (it lands on /Error/Error), so its cases
 * carry `defect` in testData/workItemData.js and the drawer case checks the same fields.
 * One Deliverable is created for this file (beforeAll); every test creates its own work item on it. NO CLEANUP.
 */

test.describe('Work Item - Edit Work Item (62277 MF-3)', () => {
  let deliverable;

  test.describe.configure({ mode: 'default' });

  test.beforeAll(async ({ browser }) => {
    test.setTimeout(240_000);
    deliverable = await seedDeliverable(browser, 'Edit');
  });

  test.beforeEach(async ({ page }, testInfo) => {
    knownDefectFor(testInfo, c);
    page.on('dialog', d => d.accept().catch(() => {}));
  });

  const start = (wp, testInfo, tc, fields) => newWorkItem(test, wp, testInfo, { module: MODULE, tc, deliverable, fields });
  const me = async page => (await page.locator('#userMenu').innerText()).replace(/\s+/g, ' ').trim();
  /** Label of the assignee option that is the signed-in user. */
  async function myOption(wp, select) {
    const name = await me(wp.page);
    const options = (await select.locator('option:not([value=""])').allInnerTexts()).map(s => s.trim());
    const mine = options.find(o => name.includes(o));
    expect(mine, `Signed-in user "${name}" is offered as assignee`).toBeTruthy();
    return mine;
  }

  /** Save on the Work Item page must stay on the record and confirm the save. */
  async function savePageOk(wp, id) {
    const result = await wp.savePage();
    expect(result.url, `Save stays on the Work Item (redirect: ${result.location})`).toMatch(new RegExp(`/WorkItem/Edit/${id}`, 'i'));
    await expect(wp.page.locator('body'), 'Save confirmation').toContainText(MESSAGES.saved);
  }

  // ------------------------------------------------------------------ Work Item page
  test(tcTitle(c.editNamePage), tcDetails(c.editNamePage, MODULE), async ({ workItemEditPage: wp }, testInfo) => {
    const { id, name } = await start(wp, testInfo, c.editNamePage);
    const newName = `${name} Renamed`;
    await wp.gotoWorkItem(id);
    await wp.name.fill(newName);
    await savePageOk(wp, id);
    await wp.gotoWorkItem(id);
    await expect(wp.name, 'New name stored').toHaveValue(newName);
    await recordTestValues(testInfo, { name: newName });
  });

  test(tcTitle(c.editAllPage), tcDetails(c.editAllPage, MODULE), async ({ workItemEditPage: wp }, testInfo) => {
    const d = c.editAllPage.data;
    const dueDate = inDays(d.dueDateIn);
    const { id } = await start(wp, testInfo, c.editAllPage);
    await wp.gotoWorkItem(id);
    const assignee = await myOption(wp, wp.assignee);
    await wp.fillPage({ description: d.description, estimatedHours: d.estimatedHours, dueDate, assignee });
    await savePageOk(wp, id);
    await wp.gotoWorkItem(id);
    const v = await wp.pageValues();
    expect(v.description).toBe(d.description);
    expect(Number(v.estimatedHours)).toBe(Number(d.estimatedHours));
    expect(v.dueDate).toBe(dueDate);
    expect(v.assignee).toBe(assignee);
  });

  // ------------------------------------------------------------------ drawer
  test(tcTitle(c.editDrawer), tcDetails(c.editDrawer, MODULE), async ({ workItemEditPage: wp }, testInfo) => {
    const d = c.editDrawer.data;
    const dueDate = inDays(d.dueDateIn);
    const { id, name } = await start(wp, testInfo, c.editDrawer);
    const newName = `${name} Renamed`;
    let assignee;
    await test.step('Edit every core field in the drawer and save', async () => {
      await wp.openWorkItemDrawer(deliverable.serviceId, id);
      assignee = await myOption(wp, wp.workItemForm.locator('#AssignedPersonIDF'));
      await wp.fillDrawer({ name: newName, description: d.description, estimatedHours: d.estimatedHours, dueDate, assignee });
      const json = await wp.saveDrawer();
      expect(json.message).toBe(MESSAGES.saved);
    });
    await test.step('The Deliverable list shows the new name', async () => {
      await wp.openWorkItems(deliverable.serviceId);
      await expect(wp.rowById(id).locator('a.work-item-page-link')).toHaveText(newName);
    });
    await test.step('The Work Item page shows every new value', async () => {
      await wp.gotoWorkItem(id);
      const v = await wp.pageValues();
      expect(v.name).toBe(newName);
      expect(v.description).toBe(d.description);
      expect(Number(v.estimatedHours)).toBe(Number(d.estimatedHours));
      expect(v.dueDate).toBe(dueDate);
      expect(v.assignee).toBe(assignee);
    });
    await recordTestValues(testInfo, { name: newName, description: d.description, estimatedHours: d.estimatedHours, dueDate });
  });

  test(tcTitle(c.clearDue), tcDetails(c.clearDue, MODULE), async ({ workItemEditPage: wp }, testInfo) => {
    const { id } = await start(wp, testInfo, c.clearDue, { dueDate: inDays(c.clearDue.data.dueDateIn) });
    await wp.openWorkItemDrawer(deliverable.serviceId, id);
    await wp.fillDrawer({ dueDate: '' });
    await wp.saveDrawer();
    await wp.gotoWorkItem(id);
    await expect(wp.dueDate, 'Due date cleared').toHaveValue('');
  });

  // ------------------------------------------------------------------ validation (Work Item page, client side)
  async function expectRejected(wp, id, message) {
    let posted = false;
    const onRequest = r => { if (r.method() === 'POST' && /\/WorkItem\/Edit\//i.test(r.url())) posted = true; };
    wp.page.on('request', onRequest);
    await wp.save.click();
    await expect(wp.validationErrors.filter({ hasText: message }).first(), `"${message}"`).toBeVisible();
    await wp.page.waitForTimeout(1_000);
    wp.page.off('request', onRequest);
    expect(posted, 'Nothing posted').toBe(false);
    await expect(wp.page).toHaveURL(new RegExp(`/WorkItem/Edit/${id}`, 'i'));
  }

  test(tcTitle(c.nameRequired), tcDetails(c.nameRequired, MODULE), async ({ workItemEditPage: wp }, testInfo) => {
    const { id, name } = await start(wp, testInfo, c.nameRequired);
    await wp.gotoWorkItem(id);
    await wp.name.fill('');
    await expectRejected(wp, id, MESSAGES.titleRequired);
    await wp.gotoWorkItem(id);
    await expect(wp.name, 'Stored name unchanged').toHaveValue(name);
  });

  test(tcTitle(c.hoursNegative), tcDetails(c.hoursNegative, MODULE), async ({ workItemEditPage: wp }, testInfo) => {
    const { id } = await start(wp, testInfo, c.hoursNegative, { estimatedHours: '3' });
    await wp.gotoWorkItem(id);
    await wp.estimatedHours.fill('-1');
    await expectRejected(wp, id, MESSAGES.hoursMin);
    await wp.gotoWorkItem(id);
    expect(Number(await wp.estimatedHours.inputValue()), 'Stored hours unchanged').toBe(3);
  });

  test(tcTitle(c.hoursLetters), tcDetails(c.hoursLetters, MODULE), async ({ workItemEditPage: wp }, testInfo) => {
    const { id } = await start(wp, testInfo, c.hoursLetters);
    await wp.gotoWorkItem(id);
    await wp.estimatedHours.fill('');
    await wp.estimatedHours.pressSequentially('abcE');
    expect(await wp.estimatedHours.inputValue(), 'No letters in Estimated Hours').toBe('');
  });

  test(tcTitle(c.cancelEdit), tcDetails(c.cancelEdit, MODULE), async ({ workItemEditPage: wp }, testInfo) => {
    const { id, name } = await start(wp, testInfo, c.cancelEdit);
    await wp.gotoWorkItem(id);
    await wp.name.fill(wiName('Discarded'));
    await wp.cancel.click();
    await wp.page.waitForLoadState('load');
    await wp.gotoWorkItem(id);
    await expect(wp.name, 'Stored name shown').toHaveValue(name);
  });

  // ------------------------------------------------------------------ audit
  test(tcTitle(c.audit), tcDetails(c.audit, MODULE), async ({ workItemEditPage: wp }, testInfo) => {
    const d = c.audit.data;
    const { id, name } = await start(wp, testInfo, c.audit, { estimatedHours: d.estimatedHours });
    const newName = `${name} Audited`;
    await wp.openWorkItemDrawer(deliverable.serviceId, id);
    await wp.fillDrawer({ name: newName, estimatedHours: d.newHours });
    await wp.saveDrawer();
    await wp.gotoWorkItem(id);
    const audit = await wp.auditText();
    testInfo.annotations.push({ type: 'Observed', description: audit.slice(0, 500) });
    expect(audit, 'Name change audited').toMatch(new RegExp(`WorkItemName\\s+${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s+${newName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`));
    expect(audit, 'Estimated hours change audited').toMatch(new RegExp(`EstimatedHours\\s+${d.estimatedHours}\\S*\\s+${d.newHours}`));
    // user menu reads "<initials> <First> <Last> <role>"
    const fullName = (await me(wp.page)).split(' ').slice(1, 3).join(' ');
    expect(audit, 'Changed by the signed-in user').toContain(`changed by ${fullName}`);
  });

  for (const [id, title, reason] of NOT_AUTOMATED.edit) {
    test.skip(`WI-${id} - ${title}`, { annotation: { type: 'Not automated', description: reason } }, async () => {});
  }
});

/**
 * Use case 62277 View & Edit Work Item - MF-12 status history and BR-4 Completed date.
 * Status is changed in the Deliverable work item drawer (the Work Item page Save is a known defect, see the Edit block)
 * and checked on the Work Item page: Completed date field, History tab (tr.tr-history, data-history-type="Status") and Audit tab.
 * Completed is the terminal status (the sandbox treats Skipped as non-terminal: it sets no Completed date).
 * One Deliverable is created for this file (beforeAll); every test creates its own work item on it. NO CLEANUP.
 */

test.describe('Work Item - Status and Completed Date (62277 MF-12, BR-4)', () => {
  let deliverable;

  test.describe.configure({ mode: 'default' });

  test.beforeAll(async ({ browser }) => {
    test.setTimeout(240_000);
    deliverable = await seedDeliverable(browser, 'Status');
  });

  test.beforeEach(async ({}, testInfo) => knownDefectFor(testInfo, c));

  const start = (wp, testInfo, tc, fields) => newWorkItem(test, wp, testInfo, { module: MODULE, tc, deliverable, fields });

  async function changeStatus(wp, id, status) {
    await test.step(`Change the status to ${status} and save`, async () => {
      await wp.openWorkItemDrawer(deliverable.serviceId, id);
      await wp.fillDrawer({ status });
      await wp.saveDrawer();
      await wp.gotoWorkItem(id);
      expect(await wp.selectedText(wp.status), 'Status stored').toBe(status);
    });
  }

  test(tcTitle(c.statusHistory), tcDetails(c.statusHistory, MODULE), async ({ workItemEditPage: wp }, testInfo) => {
    const { to } = c.statusHistory.data;
    const { id } = await start(wp, testInfo, c.statusHistory);
    await wp.gotoWorkItem(id);
    const before = (await wp.history()).filter(h => h.type === 'Status');
    await changeStatus(wp, id, to);
    const after = (await wp.history()).filter(h => h.type === 'Status');
    testInfo.annotations.push({ type: 'Observed', description: JSON.stringify(after) });
    expect(after.length, 'One status history row added').toBe(before.length + 1);
    const newest = after.find(h => h.state === to);
    expect(newest, `History row for "${to}"`).toBeTruthy();
    const today = new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    expect(newest.date, 'Changed today').toBe(today);
    expect(newest.user, 'Changed by the signed-in user (initials)').not.toBe('');
    expect(after.some(h => h.state === STATUS.notStarted), 'Initial status still listed').toBe(true);
  });

  test(tcTitle(c.noStatusNoHistory), tcDetails(c.noStatusNoHistory, MODULE), async ({ workItemEditPage: wp }, testInfo) => {
    const { id, name } = await start(wp, testInfo, c.noStatusNoHistory);
    await wp.gotoWorkItem(id);
    const before = (await wp.history()).filter(h => h.type === 'Status').length;
    await wp.openWorkItemDrawer(deliverable.serviceId, id);
    await wp.fillDrawer({ name: `${name} Renamed`, dueDate: inDays(10) });
    await wp.saveDrawer();
    await wp.gotoWorkItem(id);
    expect((await wp.history()).filter(h => h.type === 'Status').length, 'No status history row added').toBe(before);
  });

  test(tcTitle(c.completedSet), tcDetails(c.completedSet, MODULE), async ({ workItemEditPage: wp }, testInfo) => {
    const { id } = await start(wp, testInfo, c.completedSet);
    await changeStatus(wp, id, STATUS.completed);
    await expect(wp.completedDate, 'Completed date = today').toHaveValue(inDays(0));
    expect(await wp.headerStatus()).toBe(STATUS.completed);
    await recordTestValues(testInfo, { status: STATUS.completed, completedDate: inDays(0) });
  });

  test(tcTitle(c.completedCleared), tcDetails(c.completedCleared, MODULE), async ({ workItemEditPage: wp }, testInfo) => {
    const { id } = await start(wp, testInfo, c.completedCleared);
    await changeStatus(wp, id, STATUS.completed);
    await expect(wp.completedDate).toHaveValue(inDays(0));
    await changeStatus(wp, id, STATUS.inProgress);
    await expect(wp.completedDate, 'Completed date cleared').toHaveValue('');
  });

  test(tcTitle(c.statusAudit), tcDetails(c.statusAudit, MODULE), async ({ workItemEditPage: wp }, testInfo) => {
    const { id } = await start(wp, testInfo, c.statusAudit);
    await changeStatus(wp, id, STATUS.completed);
    const audit = await wp.auditText();
    expect(audit, 'Status change audited').toMatch(new RegExp(`WorkItemStatusIDF\\s+${STATUS.notStarted}\\s+${STATUS.completed}`));
    expect(audit, 'Completed date audited').toContain('CompletedDateAtUtc');
  });

  for (const [id, title, reason] of NOT_AUTOMATED.status) {
    test.skip(`WI-${id} - ${title}`, { annotation: { type: 'Not automated', description: reason } }, async () => {});
  }
});

/**
 * Use case 62277 View & Edit Work Item - personal Work Item reminder (MF-2, MF-2.1, MF-2.5, BR-5..BR-9, AF-1).
 * The reminder is only offered in the work item drawer of the Deliverable's Work Items tab: Reminder -> pop-up (day, 15-minute
 * time slot, "Remind me 1 day before due date") -> Apply, then Save on the drawer. Times are the browser's local time.
 * One Deliverable is created for this file (beforeAll); every test creates its own work item on it. NO CLEANUP.
 */

test.describe('Work Item - Personal Reminder (62277 MF-2)', () => {
  let deliverable;

  test.describe.configure({ mode: 'default' });

  test.beforeAll(async ({ browser }) => {
    test.setTimeout(240_000);
    deliverable = await seedDeliverable(browser, 'Reminder');
  });

  test.beforeEach(async ({ page }, testInfo) => {
    knownDefectFor(testInfo, c);
    // leaving the drawer unsaved (reload) raises the native "unsaved changes" prompt: leave the page
    page.on('dialog', d => d.accept().catch(() => {}));
  });

  const start = (wp, testInfo, tc, fields) => newWorkItem(test, wp, testInfo, { module: MODULE, tc, deliverable, fields });
  const local = (day, time) => `${day}T${time}`;

  /** Opens the drawer, applies the reminder and saves the drawer. */
  async function setReminder(wp, id, day, time) {
    await test.step(`Set the reminder to ${day} ${time} and save`, async () => {
      await wp.openWorkItemDrawer(deliverable.serviceId, id);
      await wp.openReminder();
      await wp.chooseReminder(day, time);
      await expect(wp.overlay, 'Pop-up closes on Apply').toBeHidden();
      await expect(wp.reminderValue).toHaveValue(local(day, time));
      await wp.saveDrawer();
    });
  }

  /** Re-opens the drawer and checks the saved reminder ("" = none). */
  async function expectSavedReminder(wp, id, day, time) {
    await test.step(day ? `Re-opened work item shows the reminder ${day} ${time}` : 'Re-opened work item shows no reminder', async () => {
      await wp.openWorkItemDrawer(deliverable.serviceId, id);
      if (!day) {
        expect(await wp.reminderText()).toBe(MESSAGES.noReminder);
        await expect(wp.reminderValue).toHaveValue('');
        return;
      }
      await expect(wp.reminderValue).toHaveValue(local(day, time));
      expect(await wp.reminderText(), 'Reminder button shows the day').toContain(mdy(day));
    });
  }

  // ------------------------------------------------------------------ MF-2 set / change
  test(tcTitle(c.setReminder), tcDetails(c.setReminder, MODULE), async ({ workItemEditPage: wp }, testInfo) => {
    const d = c.setReminder.data;
    const { id } = await start(wp, testInfo, c.setReminder);
    const day = inDays(d.dayIn);
    await setReminder(wp, id, day, d.time);
    await expectSavedReminder(wp, id, day, d.time);
    await expect(wp.reminderClear, 'Remove (x) offered once a reminder exists').toBeVisible();
    await recordTestValues(testInfo, { reminder: local(day, d.time) });
  });

  test(tcTitle(c.changeReminder), tcDetails(c.changeReminder, MODULE), async ({ workItemEditPage: wp }, testInfo) => {
    const { first, second } = c.changeReminder.data;
    const { id } = await start(wp, testInfo, c.changeReminder);
    await setReminder(wp, id, inDays(first.dayIn), first.time);
    await setReminder(wp, id, inDays(second.dayIn), second.time);
    await expectSavedReminder(wp, id, inDays(second.dayIn), second.time);
  });

  test(tcTitle(c.notAssigned), tcDetails(c.notAssigned, MODULE), async ({ workItemEditPage: wp }, testInfo) => {
    const d = c.notAssigned.data;
    const { id } = await start(wp, testInfo, c.notAssigned);
    await wp.openWorkItemDrawer(deliverable.serviceId, id);
    expect((await wp.workItemValues()).assignee, 'Work item assigned to nobody').toBe('');
    await wp.closeDrawer();
    await setReminder(wp, id, inDays(d.dayIn), d.time);
    await expectSavedReminder(wp, id, inDays(d.dayIn), d.time);
  });

  test(tcTitle(c.oneReminder), tcDetails(c.oneReminder, MODULE), async ({ workItemEditPage: wp }, testInfo) => {
    const { values } = c.oneReminder.data;
    const { id } = await start(wp, testInfo, c.oneReminder);
    for (const v of values) await setReminder(wp, id, inDays(v.dayIn), v.time);
    const last = values[values.length - 1];
    await expectSavedReminder(wp, id, inDays(last.dayIn), last.time);
  });

  // ------------------------------------------------------------------ BR-9 independence from the due date
  test(tcTitle(c.afterDue), tcDetails(c.afterDue, MODULE), async ({ workItemEditPage: wp }, testInfo) => {
    const d = c.afterDue.data;
    const { id } = await start(wp, testInfo, c.afterDue, { dueDate: inDays(d.dueIn) });
    await setReminder(wp, id, inDays(d.dayIn), d.time);
    await expectSavedReminder(wp, id, inDays(d.dayIn), d.time);
  });

  test(tcTitle(c.onAndBeforeDue), tcDetails(c.onAndBeforeDue, MODULE), async ({ workItemEditPage: wp }, testInfo) => {
    const d = c.onAndBeforeDue.data;
    const { id } = await start(wp, testInfo, c.onAndBeforeDue, { dueDate: inDays(d.dueIn) });
    await setReminder(wp, id, inDays(d.onDay.dayIn), d.onDay.time);
    await expectSavedReminder(wp, id, inDays(d.onDay.dayIn), d.onDay.time);
    await wp.closeDrawer();
    await setReminder(wp, id, inDays(d.before.dayIn), d.before.time);
    await expectSavedReminder(wp, id, inDays(d.before.dayIn), d.before.time);
  });

  test(tcTitle(c.noDueDate), tcDetails(c.noDueDate, MODULE), async ({ workItemEditPage: wp }, testInfo) => {
    const d = c.noDueDate.data;
    const { id } = await start(wp, testInfo, c.noDueDate);
    await wp.openWorkItemDrawer(deliverable.serviceId, id);
    await wp.openReminder();
    await expect(wp.overlay, 'Pop-up says there is no due date').toContainText('No due date set');
    await wp.reminderCancel.click();
    await wp.closeDrawer();
    await setReminder(wp, id, inDays(d.dayIn), d.time);
    await expectSavedReminder(wp, id, inDays(d.dayIn), d.time);
  });

  // ------------------------------------------------------------------ BR-8 / AF-1 future time
  test(tcTitle(c.pastReminder), tcDetails(c.pastReminder, MODULE), async ({ workItemEditPage: wp }, testInfo) => {
    const d = c.pastReminder.data;
    const day = inDays(d.dayIn);
    const { id } = await start(wp, testInfo, c.pastReminder);
    await wp.openWorkItemDrawer(deliverable.serviceId, id);
    await wp.openReminder();
    await wp.chooseReminder(day, d.time);
    await expect(wp.overlay, 'Pop-up stays open').toBeVisible();
    expect(await wp.reminderError(), 'Reminder Time Must Be in the Future').toBe(MESSAGES.reminderPast);
    await expect(wp.reminderDay, 'Entered day is kept').toHaveValue(day);
    await expect(wp.reminderValue, 'Nothing applied').toHaveValue('');
  });

  test(tcTitle(c.earlierToday), tcDetails(c.earlierToday, MODULE), async ({ workItemEditPage: wp }, testInfo) => {
    const { id } = await start(wp, testInfo, c.earlierToday);
    await wp.openWorkItemDrawer(deliverable.serviceId, id);
    await wp.openReminder();
    const { past } = slots();
    await wp.chooseReminder(past.day, past.time);
    expect(await wp.reminderError(), `Slot ${past.day} ${past.time} is not in the future`).toBe(MESSAGES.reminderPast);
    await expect(wp.reminderValue).toHaveValue('');
  });

  test(tcTitle(c.nextSlot), tcDetails(c.nextSlot, MODULE), async ({ workItemEditPage: wp }, testInfo) => {
    const { id } = await start(wp, testInfo, c.nextSlot);
    const { next } = slots();
    await setReminder(wp, id, next.day, next.time);
    await expectSavedReminder(wp, id, next.day, next.time);
  });

  test(tcTitle(c.changeToPast), tcDetails(c.changeToPast, MODULE), async ({ workItemEditPage: wp, page }, testInfo) => {
    const { first, past } = c.changeToPast.data;
    const { id } = await start(wp, testInfo, c.changeToPast);
    await setReminder(wp, id, inDays(first.dayIn), first.time);
    await wp.openWorkItemDrawer(deliverable.serviceId, id);
    await wp.openReminder();
    await wp.chooseReminder(inDays(past.dayIn), past.time);
    expect(await wp.reminderError()).toBe(MESSAGES.reminderPast);
    await wp.reminderCancel.click();
    await expect(wp.reminderValue, 'Applied value unchanged').toHaveValue(local(inDays(first.dayIn), first.time));
    await page.reload({ waitUntil: 'load' });
    await expectSavedReminder(wp, id, inDays(first.dayIn), first.time);
  });

  test(tcTitle(c.unsaved), tcDetails(c.unsaved, MODULE), async ({ workItemEditPage: wp, page }, testInfo) => {
    const d = c.unsaved.data;
    const { id } = await start(wp, testInfo, c.unsaved);
    await wp.openWorkItemDrawer(deliverable.serviceId, id);
    await wp.openReminder();
    await wp.chooseReminder(inDays(d.dayIn), d.time);
    await expect(wp.reminderValue).toHaveValue(local(inDays(d.dayIn), d.time));
    await test.step('Leave without saving the drawer', () => page.reload({ waitUntil: 'load' }));
    await expectSavedReminder(wp, id, '');
  });

  test(tcTitle(c.cancelPopup), tcDetails(c.cancelPopup, MODULE), async ({ workItemEditPage: wp }, testInfo) => {
    const { first, changed } = c.cancelPopup.data;
    const { id } = await start(wp, testInfo, c.cancelPopup);
    await setReminder(wp, id, inDays(first.dayIn), first.time);
    await wp.openWorkItemDrawer(deliverable.serviceId, id);
    const before = await wp.reminderText();
    await wp.openReminder();
    await wp.reminderDay.fill(inDays(changed.dayIn));
    await wp.reminderCancel.click();
    await expect(wp.overlay).toBeHidden();
    await expect(wp.reminderValue).toHaveValue(local(inDays(first.dayIn), first.time));
    expect(await wp.reminderText()).toBe(before);
  });

  // ------------------------------------------------------------------ MF-2.1 one day before the due date
  test(tcTitle(c.dayBefore), tcDetails(c.dayBefore, MODULE), async ({ workItemEditPage: wp }, testInfo) => {
    const w = futureWeek();
    const expected = [
      ['Tuesday', w.tue, w.mon], ['Wednesday', w.wed, w.tue], ['Thursday', w.thu, w.wed], ['Friday', w.fri, w.thu],
      ['Saturday', w.sat, w.fri], ['Sunday', w.sun, w.fri], ['Monday', w.mon, w.prevFri],
    ];
    const { id } = await start(wp, testInfo, c.dayBefore);
    await wp.openWorkItemDrawer(deliverable.serviceId, id);
    const observed = [];
    for (const [weekday, due, reminderDay] of expected) {
      await test.step(`Due ${weekday} ${due} -> reminder ${reminderDay}`, async () => {
        await wp.workItemForm.locator('#DueDate').fill(due);
        await wp.openReminder();
        if (await wp.oneDayBefore.isChecked()) await wp.oneDayBefore.uncheck();
        await wp.oneDayBefore.check();
        const got = await wp.reminderDay.inputValue();
        observed.push(`${weekday} ${due} -> ${got}`);
        expect.soft(got, `Due date on a ${weekday}`).toBe(reminderDay);
        await wp.oneDayBefore.uncheck();
        await wp.reminderCancel.click();
        await expect(wp.overlay).toBeHidden();
      });
    }
    testInfo.annotations.push({ type: 'Observed', description: observed.join('; ') });
  });

  test(tcTitle(c.dayBeforeReadOnly), tcDetails(c.dayBeforeReadOnly, MODULE), async ({ workItemEditPage: wp }, testInfo) => {
    const w = futureWeek();
    const { id } = await start(wp, testInfo, c.dayBeforeReadOnly, { dueDate: w.wed });
    await wp.openWorkItemDrawer(deliverable.serviceId, id);
    await wp.openReminder();
    const readOnly = () => wp.reminderDay.evaluate(e => e.disabled || e.readOnly || e.getAttribute('aria-readonly') === 'true');
    await wp.oneDayBefore.check();
    expect(await readOnly(), 'Reminder day read-only while checked').toBe(true);
    await wp.oneDayBefore.uncheck();
    expect(await readOnly(), 'Reminder day editable after unchecking').toBe(false);
  });

  test(tcTitle(c.dayBeforeSaved), tcDetails(c.dayBeforeSaved, MODULE), async ({ workItemEditPage: wp }, testInfo) => {
    const w = futureWeek();
    const { time } = c.dayBeforeSaved.data;
    const { id } = await start(wp, testInfo, c.dayBeforeSaved, { dueDate: w.wed });
    await wp.openWorkItemDrawer(deliverable.serviceId, id);
    await wp.openReminder();
    await wp.oneDayBefore.check();
    await wp.reminderTime.selectOption(time);
    await wp.reminderApply.click();
    await expect(wp.overlay).toBeHidden();
    await expect(wp.reminderValue).toHaveValue(local(w.tue, time));
    await wp.saveDrawer();
    await expectSavedReminder(wp, id, w.tue, time);
  });

  // ------------------------------------------------------------------ MF-2.5 remove
  test(tcTitle(c.removeReminder), tcDetails(c.removeReminder, MODULE), async ({ workItemEditPage: wp }, testInfo) => {
    const { first } = c.removeReminder.data;
    const { id } = await start(wp, testInfo, c.removeReminder);
    await setReminder(wp, id, inDays(first.dayIn), first.time);
    await wp.openWorkItemDrawer(deliverable.serviceId, id);
    await wp.removeReminder();
    expect(await wp.reminderText(), 'Drawer shows no reminder').toBe(MESSAGES.noReminder);
    await wp.saveDrawer();
    await expectSavedReminder(wp, id, '');
  });

  test(tcTitle(c.removeUnsaved), tcDetails(c.removeUnsaved, MODULE), async ({ workItemEditPage: wp, page }, testInfo) => {
    const { first } = c.removeUnsaved.data;
    const { id } = await start(wp, testInfo, c.removeUnsaved);
    await setReminder(wp, id, inDays(first.dayIn), first.time);
    await wp.openWorkItemDrawer(deliverable.serviceId, id);
    await wp.removeReminder();
    await test.step('Leave without saving the drawer', () => page.reload({ waitUntil: 'load' }));
    await expectSavedReminder(wp, id, inDays(first.dayIn), first.time);
  });

  test(tcTitle(c.removeThenSet), tcDetails(c.removeThenSet, MODULE), async ({ workItemEditPage: wp }, testInfo) => {
    const { first, second } = c.removeThenSet.data;
    const { id } = await start(wp, testInfo, c.removeThenSet);
    await setReminder(wp, id, inDays(first.dayIn), first.time);
    await wp.openWorkItemDrawer(deliverable.serviceId, id);
    await wp.removeReminder();
    await wp.saveDrawer();
    await setReminder(wp, id, inDays(second.dayIn), second.time);
    await expectSavedReminder(wp, id, inDays(second.dayIn), second.time);
  });

  for (const [id, title, reason] of NOT_AUTOMATED.reminder) {
    test.skip(`WI-${id} - ${title}`, { annotation: { type: 'Not automated', description: reason } }, async () => {});
  }
});

/**
 * Use case 62277 View & Edit Work Item - MF-10 soft delete and MF-11 restore.
 * Work Item page: Actions -> Delete Work Item -> "Delete Work Item?" (#btnSoftDeleteConfirm); the deleted record shows
 * "This work item was deleted on ..." with Restore this Work item (.btn-restore -> #btnRestoreConfirm).
 * One Deliverable is created for this file (beforeAll); every test creates its own work item on it.
 * The work items stay soft deleted or restored in the sandbox (NO CLEANUP).
 */

test.describe('Work Item - Soft Delete and Restore (62277 MF-10, MF-11)', () => {
  let deliverable;

  test.describe.configure({ mode: 'default' });

  test.beforeAll(async ({ browser }) => {
    test.setTimeout(240_000);
    deliverable = await seedDeliverable(browser, 'Delete');
  });

  test.beforeEach(async ({}, testInfo) => knownDefectFor(testInfo, c));

  const start = (wp, testInfo, tc, fields) => newWorkItem(test, wp, testInfo, { module: MODULE, tc, deliverable, fields });

  async function expectDeleted(wp) {
    expect(await wp.deletedBanner(), 'Deleted banner').toMatch(MESSAGES.deleted);
    expect(await wp.headerStatus(), 'Status badge').toBe('Deleted');
    for (const [what, control] of [['Name', wp.name], ['Due Date', wp.dueDate], ['Estimated Hours', wp.estimatedHours]]) {
      await expect(control, `${what} read-only`).toBeDisabled();
    }
    await expect(wp.save, 'No Save on a deleted work item').toHaveCount(0);
    await expect(wp.restoreButton, 'Restore offered').toBeVisible();
  }

  test(tcTitle(c.softDelete), tcDetails(c.softDelete, MODULE), async ({ workItemEditPage: wp }, testInfo) => {
    const { id } = await start(wp, testInfo, c.softDelete);
    await wp.gotoWorkItem(id);
    await wp.softDelete();
    await expect(wp.page).toHaveURL(new RegExp(`/WorkItem/Edit/${id}`, 'i'));
    await expectDeleted(wp);
    await test.step('Still deleted after reopening', async () => {
      await wp.gotoWorkItem(id);
      await expectDeleted(wp);
    });
  });

  test(tcTitle(c.deleteHidden), tcDetails(c.deleteHidden, MODULE), async ({ workItemEditPage: wp }, testInfo) => {
    const { id } = await start(wp, testInfo, c.deleteHidden);
    await wp.openWorkItems(deliverable.serviceId);
    await expect(wp.rowById(id), 'Listed before the delete').toHaveCount(1);
    await wp.gotoWorkItem(id);
    await wp.softDelete();
    await wp.openWorkItems(deliverable.serviceId);
    await expect(wp.rowById(id), 'Not listed after the delete').toHaveCount(0);
  });

  test(tcTitle(c.deleteGoBack), tcDetails(c.deleteGoBack, MODULE), async ({ workItemEditPage: wp }, testInfo) => {
    const { id } = await start(wp, testInfo, c.deleteGoBack);
    await wp.gotoWorkItem(id);
    await wp.actions.click();
    await wp.deleteItem.click();
    await expect(wp.deleteConfirm).toBeVisible();
    await wp.page.locator('.modal.show [data-bs-dismiss="modal"]').filter({ visible: true }).first().click();
    await expect(wp.deleteConfirm).toBeHidden();
    await wp.gotoWorkItem(id);
    expect(await wp.deletedBanner(), 'Not deleted').toBe('');
    expect(await wp.headerStatus()).toBe(STATUS.notStarted);
  });

  test(tcTitle(c.restore), tcDetails(c.restore, MODULE), async ({ workItemEditPage: wp }, testInfo) => {
    const { id } = await start(wp, testInfo, c.restore);
    await wp.gotoWorkItem(id);
    await wp.softDelete();
    await wp.restore();
    await expect(wp.page.locator('body'), 'Restore confirmation').toContainText(MESSAGES.saved);
    expect(await wp.deletedBanner(), 'No deleted banner').toBe('');
    expect(await wp.headerStatus(), 'Status before the delete').toBe(STATUS.notStarted);
    await expect(wp.name, 'Editable again').toBeEnabled();
    await expect(wp.save, 'Save offered again').toBeVisible();
    await wp.openWorkItems(deliverable.serviceId);
    await expect(wp.rowById(id), 'Back on the Deliverable').toHaveCount(1);
  });

  test(tcTitle(c.restoreNotOffered), tcDetails(c.restoreNotOffered, MODULE), async ({ workItemEditPage: wp }, testInfo) => {
    const { id } = await start(wp, testInfo, c.restoreNotOffered);
    await wp.gotoWorkItem(id);
    await expect(wp.restoreButton, 'No Restore on an active work item').toHaveCount(0);
  });

  test(tcTitle(c.restoreKeeps), tcDetails(c.restoreKeeps, MODULE), async ({ workItemEditPage: wp }, testInfo) => {
    const d = c.restoreKeeps.data;
    const day = inDays(d.reminder.dayIn);
    const { id, name } = await start(wp, testInfo, c.restoreKeeps, { estimatedHours: d.estimatedHours });
    await test.step('Set a reminder', async () => {
      await wp.openWorkItemDrawer(deliverable.serviceId, id);
      await wp.openReminder();
      await wp.chooseReminder(day, d.reminder.time);
      await wp.saveDrawer();
    });
    await wp.gotoWorkItem(id);
    await wp.softDelete();
    await wp.restore();
    const v = await wp.pageValues();
    expect(v.name).toBe(name);
    expect(Number(v.estimatedHours)).toBe(Number(d.estimatedHours));
    await wp.openWorkItemDrawer(deliverable.serviceId, id);
    await expect(wp.reminderValue, 'Reminder kept').toHaveValue(`${day}T${d.reminder.time}`);
  });

  for (const [id, title, reason] of NOT_AUTOMATED.deleteRestore) {
    test.skip(`WI-${id} - ${title}`, { annotation: { type: 'Not automated', description: reason } }, async () => {});
  }
});

/**
 * Use case 62277 View & Edit Work Item - MF-8 Clock In / Clock Out (62509 / 62510) and the Time Summary tab.
 * Clock in on the Work Item page; the sandbox may warn "Work item is blocked" (e.g. the project is Draft) and the test
 * continues past it. Clock out opens the Clock Out drawer (#formClockOut) which is saved as filled in.
 * The clock belongs to the signed-in user, so this file runs SERIALLY and always discards an open clock afterwards.
 * A clock shorter than a minute may be dropped by the sandbox, so the clock-out waits ~65 s after the clock in.
 * One Deliverable is created for this file (beforeAll). NO CLEANUP of work items / time entries.
 */

test.describe('Work Item - Clock and Time Summary (62277 MF-8)', () => {
  let deliverable;
  let clocked;   // { id, name } of the work item clocked into by TC-87 and used by TC-88 / TC-95

  test.describe.configure({ mode: 'serial', timeout: 300_000 });

  test.beforeAll(async ({ browser }) => {
    test.setTimeout(240_000);
    deliverable = await seedDeliverable(browser, 'Time');
  });

  test.afterAll(async ({ browser }) => {
    const context = await browser.newContext({ storageState: env.storageState, baseURL: env.baseURL, viewport: { width: 1440, height: 900 } });
    try {
      await new WorkItemEditPage(await context.newPage()).discardActiveClock();
    } finally {
      await context.close();
    }
  });

  test.beforeEach(async ({}, testInfo) => knownDefectFor(testInfo, c));

  const start = (wp, testInfo, tc, fields) => newWorkItem(test, wp, testInfo, { module: MODULE, tc, deliverable, fields });

  test(tcTitle(c.emptySummary), tcDetails(c.emptySummary, MODULE), async ({ workItemEditPage: wp }, testInfo) => {
    const { id } = await start(wp, testInfo, c.emptySummary, { estimatedHours: c.emptySummary.data.estimatedHours });
    await wp.gotoWorkItem(id);
    const tiles = await wp.timeSummary();
    testInfo.annotations.push({ type: 'Observed', description: JSON.stringify(tiles) });
    expect(tiles['Estimated Hours'], 'Estimated Hours').toBe(`${c.emptySummary.data.estimatedHours}h`);
    expect(tiles['My Hours'], 'My Hours').toBe('0h');
    expect(tiles['Actual Hours'], 'Actual Hours').toBe('0h');
    expect(await wp.timeEntries(), 'No time entries').toEqual([]);
    await expect(wp.page.locator('#pane-timesummary')).toContainText('No time entries to display.');
  });

  test(tcTitle(c.clockIn), tcDetails(c.clockIn, MODULE), async ({ workItemEditPage: wp }, testInfo) => {
    await test.step('No clock is open for the user', () => wp.discardActiveClock());
    clocked = await start(wp, testInfo, c.clockIn, { estimatedHours: c.clockIn.data.estimatedHours });
    await wp.gotoWorkItem(clocked.id);
    const { warning } = await wp.clockInHere();
    if (warning) testInfo.annotations.push({ type: 'Observed', description: `Clock-in warning (continued): ${warning}` });
    const active = await wp.activeClock();
    expect(active && active.workItemId, 'Active clock is this work item').toBe(Number(clocked.id));
    await expect(wp.clockOut, 'Clock out offered').toBeVisible();
    clocked.clockedInAt = Date.now();
  });

  test(tcTitle(c.clockOut), tcDetails(c.clockOut, MODULE), async ({ workItemEditPage: wp }) => {
    await applyAllureLabels(c.clockOut, MODULE);
    test.skip(!clocked || !clocked.clockedInAt, 'TC-87 did not clock in');
    const wait = 65_000 - (Date.now() - clocked.clockedInAt);
    if (wait > 0) await test.step(`Wait ${Math.round(wait / 1000)} s so the entry lasts over a minute`, () => wp.page.waitForTimeout(wait));
    await wp.gotoWorkItem(clocked.id);
    const json = await wp.clockOutHere();
    expect(json.success, 'Clock out saved').toBe(true);
    expect(json.data && json.data.autoDeleted, 'Entry kept (not auto-deleted)').toBe(false);
    await expect(wp.page.locator('body')).toContainText(MESSAGES.clockedOut);
    expect(await wp.activeClock(), 'No active clock').toBeNull();
  });

  test(tcTitle(c.entryListed), tcDetails(c.entryListed, MODULE), async ({ workItemEditPage: wp }, testInfo) => {
    await applyAllureLabels(c.entryListed, MODULE);
    test.skip(!clocked || !clocked.clockedInAt, 'TC-87 did not clock in');
    await wp.gotoWorkItem(clocked.id);
    const entries = await wp.timeEntries();
    testInfo.annotations.push({ type: 'Observed', description: JSON.stringify(entries) });
    expect(entries.length, 'One time entry').toBe(1);
    const me = (await wp.page.locator('#userMenu').innerText()).replace(/\s+/g, ' ').trim();
    expect(me, 'Entry of the signed-in user').toContain(entries[0].person.replace(/^[A-Z]{2}\s*/, ''));
    expect(entries[0].startEnd, 'Start and end time recorded').toMatch(/\d{1,2}:\d{2}\s?[AP]M\s*[–-]\s*\d{1,2}:\d{2}\s?[AP]M/);
    expect(entries[0].billable, 'Billable (default)').toBe(true);
  });

  test(tcTitle(c.notRealTime), tcDetails(c.notRealTime, MODULE), async ({ workItemEditPage: wp, context }, testInfo) => {
    await applyAllureLabels(c.notRealTime, MODULE);
    const { id } = await start(wp, testInfo, { ...c.notRealTime, data: { label: 'NotRealTime' } });
    await wp.gotoWorkItem(id);
    expect(await wp.timeEntries(), 'No entries when the page is opened').toEqual([]);
    const other = new WorkItemEditPage(await context.newPage());
    try {
      await test.step('Clock in on the same work item in another tab', async () => {
        await other.gotoWorkItem(id);
        await other.clockInHere();
      });
      await wp.page.waitForTimeout(3_000);
      expect(await wp.timeEntries(), 'Open page not refreshed').toEqual([]);
      await wp.page.reload({ waitUntil: 'load' });
      expect((await wp.timeEntries()).length, 'Entry shown after reload').toBe(1);
    } finally {
      await other.discardActiveClock().catch(() => {});
      await other.page.close();
    }
  });

  for (const [id, title, reason] of NOT_AUTOMATED.time) {
    test.skip(`WI-${id} - ${title}`, { annotation: { type: 'Not automated', description: reason } }, async () => {});
  }
});
