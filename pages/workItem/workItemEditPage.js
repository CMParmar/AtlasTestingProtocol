const { expect } = require('@playwright/test');
const { WorkItemsPage } = require('../service/workItemsPage');

const EDIT = /\/WorkItem\/Edit\/\d+/i;
const SAVE_DRAWER = /\/WorkItem\/AddEditWorkItem/i;

/**
 * View & Edit Work Item (62277, module TASK). A Work Item is edited in two places of the sandbox:
 *
 * 1. Work Item page  /WorkItem/Edit/{id}
 *    header: title, status badge, Clock in (main a.clock-in[data-clockin-workitemid]) - while clocked in it is replaced by
 *      Clock out (main a.clockout-stop[data-workitemid]); Account / Project / Deliverable deep links
 *    tabs: #pane-details, #pane-timesummary, #pane-history, #pane-audit
 *    form #form-workitem (POST /WorkItem/Edit/{id}): #WorkItemName, #AssignedPersonIDF, #WorkItemStatusIDF, #Description,
 *      #DueDate, #CompletedDateAtUtc (disabled, system set), #EstimatedHours, Save #SaveWorkItem, Cancel (a.action-btn)
 *    Actions (#actionsDropdown) -> Delete Work Item (#workItemSoftDelete) -> confirmation #btnSoftDeleteConfirm
 *    deleted record: banner "This work item was deleted on ..." with Restore (.btn-restore) -> #btnRestoreConfirm;
 *      every field disabled, no Save, status badge "Deleted"
 *    Time Summary: three tiles (Estimated Hours / My Hours / Actual Hours) and #workitem-time-entries-table
 *    History: #pane-history tr.tr-history (Title = status, Justification, Date, User initials)
 *
 * 2. Work item drawer on the Deliverable's Work Items tab (/Service/Edit/{id}): same fields plus Role (#StaffRoleIDF) and the
 *    signed-in Person's personal reminder (#btnOpenWorkItemReminder opens #workItemReminderOverlay: #reminderDayInput,
 *    #reminderOneDayBefore, #reminderTimeSelect (15-minute slots, value "HH:mm"), #btnReminderApply, #btnReminderCancel,
 *    #btnRemoveWorkItemReminder -> confirmation #btnReminderRemoveConfirm). The chosen reminder is kept in the hidden
 *    #ReminderDateTimeLocal ("YYYY-MM-DDTHH:mm", local time) and saved with the drawer (#btnSaveWorkItem, POST
 *    /WorkItem/AddEditWorkItem). The reminder exists only in the drawer.
 *
 * The confirmation's "do not ask again" boxes (#reminderRemoveDontAskAgain) are never ticked: they would suppress the
 * dialog permanently for the shared test user.
 */
class WorkItemEditPage extends WorkItemsPage {
  constructor(page) {
    super(page);
    // ---- Work Item page
    this.form = page.locator('#form-workitem');
    this.name = this.form.locator('#WorkItemName');
    this.assignee = this.form.locator('#AssignedPersonIDF');
    this.status = this.form.locator('#WorkItemStatusIDF');
    this.description = this.form.locator('#Description');
    this.dueDate = this.form.locator('#DueDate');
    this.completedDate = page.locator('#CompletedDateAtUtc');
    this.estimatedHours = this.form.locator('#EstimatedHours');
    this.save = page.locator('#SaveWorkItem');
    this.cancel = page.locator('#form-workitem a.action-btn');
    this.statusBadge = page.locator('main .page-heading-sec .badges').first();
    this.clockIn = page.locator('main a.clock-in[data-clockin-workitemid]');
    this.clockOut = page.locator('main a.clockout-stop');
    this.actions = page.locator('main #actionsDropdown');
    this.deleteItem = page.locator('#workItemSoftDelete');
    this.deleteConfirm = page.locator('#btnSoftDeleteConfirm');
    this.restoreButton = page.locator('main .btn-restore');
    this.restoreConfirm = page.locator('#btnRestoreConfirm');
    this.accountHeaderLink = page.locator('main a[href^="/Account/Edit/"]').first();
    this.projectHeaderLink = page.locator('main a[href^="/Project/Edit/"]').first();
    this.deliverableLink = page.locator('main a[href^="/Service/Edit/"]').first();
    this.pageTabs = page.locator('main .nav-tabs [data-bs-target]');
    this.timeTiles = page.locator('#pane-timesummary .rounded-4');
    this.timeRows = page.locator('#workitem-time-entries-table tbody tr');
    this.historyRows = page.locator('#pane-history tr.tr-history');
    this.validationErrors = page.locator('#form-workitem .field-validation-error, #form-workitem span.text-danger');
    // ---- clock out drawer
    this.clockOutForm = page.locator('#slideOutPanel.is-open #formClockOut');
    this.clockOutSave = page.locator('#btnSaveClockOut');
    this.clockInCancel = page.locator('#btnCancelClockIn');
    this.clockInBlockedContinue = page.locator('#clockInBlockedContinue');
    // ---- reminder (drawer)
    this.reminderButton = this.drawer.locator('#btnOpenWorkItemReminder');
    this.reminderClear = this.drawer.locator('#btnClearWorkItemReminder');
    this.reminderValue = this.drawer.locator('#ReminderDateTimeLocal');
    this.overlay = page.locator('#workItemReminderOverlay');
    this.reminderDay = this.overlay.locator('#reminderDayInput');
    this.reminderTime = this.overlay.locator('#reminderTimeSelect');
    this.oneDayBefore = this.overlay.locator('#reminderOneDayBefore');
    this.reminderApply = this.overlay.locator('#btnReminderApply');
    this.reminderCancel = this.overlay.locator('#btnReminderCancel');
    this.reminderRemove = this.overlay.locator('#btnRemoveWorkItemReminder');
    this.reminderRemoveConfirm = page.locator('#btnReminderRemoveConfirm');
  }

  static editPath(id) {
    return `/WorkItem/Edit/${id}`;
  }

  // ================================================================== create (drawer on the Deliverable)
  /**
   * Creates a work item on the Deliverable through the Work Items tab (+ -> drawer -> Save) and returns its id.
   * fields: { name, role (label, default: first role), status (default Not Started), estimatedHours, description, dueDate, assignee }
   */
  async createWorkItem(serviceId, fields) {
    await this.openWorkItems(serviceId);
    const f = this.workItemForm;
    // the + Work Item button does nothing until the tab's scripts are ready: click until the drawer opens
    await expect(async () => {
      if (!(await f.locator('#WorkItemName').isVisible())) await this.page.locator('#pane-workitems button[onclick*="CreateWorkItem"]').click({ timeout: 5_000 });
      await expect(f.locator('#WorkItemName'), 'Create work item drawer').toBeVisible({ timeout: 5_000 });
    }).toPass({ timeout: 45_000, intervals: [1_000] });
    await this.page.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => {});
    if (fields.role) await f.locator('#StaffRoleIDF').selectOption({ label: fields.role }, { force: true });
    else await f.locator('#StaffRoleIDF').selectOption({ index: 1 }, { force: true });
    await this.fillDrawer(fields);
    if (!(await f.locator('#WorkItemStatusIDF').inputValue())) await f.locator('#WorkItemStatusIDF').selectOption({ label: 'Not Started' }, { force: true });
    const json = await this.saveDrawer();
    return json.data.workItemID;
  }

  async fillDrawer({ name, description, estimatedHours, dueDate, status, assignee }) {
    const f = this.workItemForm;
    if (name !== undefined) await f.locator('#WorkItemName').fill(name);
    if (description !== undefined) await f.locator('#Description').fill(description);
    if (estimatedHours !== undefined) await f.locator('#EstimatedHours').fill(String(estimatedHours));
    if (dueDate !== undefined) await f.locator('#DueDate').fill(dueDate);
    if (status) await f.locator('#WorkItemStatusIDF').selectOption({ label: status }, { force: true });
    if (assignee) await f.locator('#AssignedPersonIDF').selectOption({ label: assignee }, { force: true });
  }

  /** Saves the open drawer (POST /WorkItem/AddEditWorkItem); returns the JSON ({ success, message, data: { workItemID } }). */
  async saveDrawer() {
    const [response] = await Promise.all([
      this.page.waitForResponse(r => r.request().method() === 'POST' && SAVE_DRAWER.test(r.url()), { timeout: 30_000 }),
      this.saveWorkItemButton.click(),
    ]);
    const json = await response.json().catch(() => ({}));
    expect(response.status(), 'Work item saved (HTTP)').toBeLessThan(400);
    expect(json.success, `Work item saved: ${json.message || ''}`).toBe(true);
    await expect(this.drawer, 'Drawer closes after Save').toHaveCount(0, { timeout: 30_000 }).catch(() => {});
    return json;
  }

  /** Opens the drawer of work item `id` on the Deliverable's Work Items tab. */
  async openWorkItemDrawer(serviceId, id) {
    await this.openWorkItems(serviceId);
    await this.page.locator(`#pane-workitems tr.work-item-row[data-workitem-id="${id}"] td`).nth(1).click();
    await expect(this.workItemForm.locator('#WorkItemName'), 'Work item drawer').toBeVisible({ timeout: 30_000 });
    await expect(this.workItemForm.locator('#WorkItemID')).toHaveValue(String(id));
    await this.page.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => {});
  }

  rowById(id) {
    return this.page.locator(`#pane-workitems tr.work-item-row[data-workitem-id="${id}"]`);
  }

  // ================================================================== reminder (drawer)
  async openReminder() {
    await this.reminderButton.click();
    await expect(this.overlay, 'Reminder pop-up').toBeVisible({ timeout: 10_000 });
  }

  /** Text on the reminder button: "Set a reminder" or "M/D/YYYY, h:mm AM". */
  async reminderText() {
    return (await this.reminderButton.innerText()).replace(/\s+/g, ' ').trim();
  }

  /** Chooses day ("YYYY-MM-DD") and time ("HH:mm", a 15-minute slot) in the open pop-up and applies them. */
  async chooseReminder(day, time) {
    await this.reminderDay.fill(day);
    if (time) await this.reminderTime.selectOption(time);
    await this.reminderApply.click();
  }

  /** Error text shown in the reminder pop-up ('' when none). */
  async reminderError() {
    if (!(await this.overlay.isVisible())) return '';
    const m = (await this.overlay.innerText()).match(/Select a reminder date and time in the future\.?/i);
    return m ? m[0] : '';
  }

  /** Remove Reminder in the pop-up + Yes on the confirmation (the "don't ask again" box stays off). */
  async removeReminder() {
    if (!(await this.overlay.isVisible())) await this.openReminder();
    await this.reminderRemove.click();
    await expect(this.reminderRemoveConfirm, 'Remove reminder confirmation').toBeVisible({ timeout: 10_000 });
    await this.reminderRemoveConfirm.click();
    await expect(this.reminderRemoveConfirm).toBeHidden({ timeout: 10_000 });
  }

  // ================================================================== Work Item page
  async gotoWorkItem(id) {
    const response = await this.page.goto(WorkItemEditPage.editPath(id), { waitUntil: 'load', timeout: 90_000 });
    await this.page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {});
    return response;
  }

  async expectWorkItemOpen(id) {
    await expect(this.page).toHaveURL(new RegExp(`/WorkItem/Edit/${id}`, 'i'));
    await expect(this.name, 'Work Item Name on the Work Item page').toBeVisible({ timeout: 30_000 });
  }

  /** Header status badge text (e.g. "Not Started", "Deleted"). */
  async headerStatus() {
    return (await this.statusBadge.innerText()).replace(/\s+/g, ' ').trim();
  }

  /** Page title (the Work Item name in the header). */
  async headerTitle() {
    return (await this.page.title()).replace(/^WI:\s*/, '').trim();
  }

  async selectedText(select) {
    return (await select.inputValue()) ? (await select.locator('option:checked').innerText()).trim() : '';
  }

  async pageValues() {
    return {
      name: await this.name.inputValue(),
      assignee: await this.selectedText(this.assignee),
      status: await this.selectedText(this.status),
      description: await this.description.inputValue(),
      dueDate: await this.dueDate.inputValue(),
      completedDate: await this.completedDate.inputValue(),
      estimatedHours: await this.estimatedHours.inputValue(),
    };
  }

  async fillPage({ name, description, estimatedHours, dueDate, status, assignee }) {
    if (name !== undefined) await this.name.fill(name);
    if (description !== undefined) await this.description.fill(description);
    if (estimatedHours !== undefined) await this.estimatedHours.fill(String(estimatedHours));
    if (dueDate !== undefined) await this.dueDate.fill(dueDate);
    if (status) await this.status.selectOption({ label: status }, { force: true });
    if (assignee) await this.assignee.selectOption({ label: assignee }, { force: true });
  }

  /** Save on the Work Item page (POST /WorkItem/Edit/{id}); returns { status, location, url } after the redirect settles. */
  async savePage() {
    const [response] = await Promise.all([
      this.page.waitForResponse(r => r.request().method() === 'POST' && EDIT.test(r.url()), { timeout: 30_000 }),
      this.save.click(),
    ]);
    await this.page.waitForLoadState('load');
    await this.page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {});
    return { status: response.status(), location: response.headers().location || '', url: this.page.url() };
  }

  async openTab(pane) {
    await this.page.locator(`main .nav-tabs [data-bs-target="#pane-${pane}"]`).click();
    await expect(this.page.locator(`#pane-${pane}`)).toBeVisible({ timeout: 15_000 });
    await this.page.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => {});
  }

  /** { 'Estimated Hours': '5h', 'My Hours': '0h', 'Actual Hours': '0h' } of the Time Summary tab. */
  async timeSummary() {
    await this.openTab('timesummary');
    return this.timeTiles.evaluateAll(tiles => Object.fromEntries(tiles.map(t => {
      const label = t.querySelector('.small')?.textContent.trim() || '';
      const value = t.querySelector('.h4')?.textContent.trim() || '';
      return [label, value];
    })));
  }

  /** Rows of the time entries table ([] when "No time entries to display."). */
  async timeEntries() {
    await this.openTab('timesummary');
    return this.timeRows.evaluateAll(rows => rows
      .filter(r => !r.querySelector('td.dt-empty'))
      .map(r => {
        const td = [...r.querySelectorAll('td')].map(c => c.textContent.replace(/\s+/g, ' ').trim());
        return { person: td[0], date: td[1], startEnd: td[2], duration: td[3], billable: !!r.querySelector('input[type=checkbox]:checked') };
      }));
  }

  /** [{ state, date, user }] of the History tab, newest first. */
  async history() {
    await this.openTab('history');
    return this.historyRows.evaluateAll(rows => rows.map(r => {
      const td = [...r.querySelectorAll('td')].map(c => c.textContent.replace(/\s+/g, ' ').trim());
      return { type: r.getAttribute('data-history-type'), state: td[1], justification: td[2], date: td[3], user: td[4] };
    }));
  }

  /** Text of the Audit tab. */
  async auditText() {
    await this.openTab('audit');
    await this.page.waitForTimeout(1_000); // the audit grids render after the tab is shown
    return (await this.page.locator('#pane-audit').innerText()).replace(/\s+/g, ' ');
  }

  // ================================================================== soft delete / restore
  async softDelete() {
    await this.actions.click();
    await this.deleteItem.click();
    await this.confirmAndPost(this.deleteConfirm, /\/WorkItem\/Delete\/\d+/i, 'Delete Work Item');
  }

  async restore() {
    // right after the delete redirect the page ignores the restore confirmation (no POST); a fresh load restores normally
    await this.page.reload({ waitUntil: 'load' });
    await this.page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {});
    await this.restoreButton.click();
    await this.confirmAndPost(this.restoreConfirm, /\/WorkItem\/Restore\/\d+/i, 'Restore Work Item');
  }

  /**
   * Presses a confirmation button that submits a form (full page POST + redirect). The dialog fades in, so a click during
   * the animation can be lost: clicks until the POST is sent, without waiting on the navigation inside the click.
   */
  async confirmAndPost(button, urlPattern, what) {
    await expect(button, `${what} confirmation`).toBeVisible({ timeout: 10_000 });
    let posted = false;
    const onRequest = r => { if (r.method() === 'POST' && urlPattern.test(r.url())) posted = true; };
    this.page.on('request', onRequest);
    try {
      await expect(async () => {
        if (!posted) await button.click({ timeout: 3_000, noWaitAfter: true }).catch(() => {});
        expect(posted, `${what} posted`).toBe(true);
      }).toPass({ timeout: 30_000, intervals: [1_000] });
    } finally {
      this.page.off('request', onRequest);
    }
    await this.page.waitForURL(/\/WorkItem\/Edit\/\d+/i, { timeout: 60_000, waitUntil: 'load' }).catch(() => {});
    await this.page.waitForLoadState('load');
    await this.page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {});
    await expect(button, `${what} dialog closed`).toBeHidden({ timeout: 30_000 });
  }

  async deletedBanner() {
    const banner = this.page.locator('main').getByText(/This work item was deleted on/i).first();
    return (await banner.count()) ? (await banner.innerText()).replace(/\s+/g, ' ').trim() : '';
  }

  // ================================================================== clock (62509 / 62510)
  /** Active TimeClock of the signed-in user ({ workItemId, ... } or null). */
  async activeClock() {
    const r = await this.page.request.get('/TimeClock/GetActiveTimeClock', { headers: { 'X-Requested-With': 'XMLHttpRequest' } });
    const json = await r.json().catch(() => ({}));
    return json.data || null;
  }

  /** Clock in from the Work Item page; continues past the "Work item is blocked" warning (e.g. a Draft project). */
  async clockInHere() {
    const [response] = await Promise.all([
      this.page.waitForResponse(r => /\/TimeClock\/ClockIn/i.test(r.url()), { timeout: 30_000 }),
      this.clockIn.click(),
    ]);
    const first = await response.json().catch(() => ({}));
    let warning = '';
    if (first.clockInBlocked) {
      warning = (first.blockingMessages || []).join(' ');
      await expect(this.clockInBlockedContinue, 'Work item is blocked warning').toBeVisible({ timeout: 15_000 });
      await this.clockInBlockedContinue.click();
    }
    await expect(this.clockOut, 'Clock out replaces Clock in').toBeVisible({ timeout: 30_000 });
    return { warning };
  }

  /** Clock out from the Work Item page: opens the Clock Out drawer and saves it. Returns the JSON of POST /TimeClock/ClockOut. */
  async clockOutHere() {
    await this.clockOut.click();
    await expect(this.clockOutForm, 'Clock Out drawer').toBeVisible({ timeout: 30_000 });
    const [response] = await Promise.all([
      this.page.waitForResponse(r => r.request().method() === 'POST' && /\/TimeClock\/ClockOut/i.test(r.url()), { timeout: 30_000 }),
      this.clockOutSave.click(),
    ]);
    const json = await response.json().catch(() => ({}));
    await expect(this.clockIn, 'Clock in is offered again').toBeVisible({ timeout: 30_000 });
    return json;
  }

  /** Cleanup: discards an open clock of the signed-in user (Clock Out drawer -> Cancel clock in), if any. */
  async discardActiveClock() {
    const active = await this.activeClock();
    if (!active || !active.workItemId) return;
    await this.gotoWorkItem(active.workItemId);
    if (!(await this.clockOut.isVisible())) return;
    await this.clockOut.click();
    await expect(this.clockOutForm).toBeVisible({ timeout: 30_000 });
    await this.clockInCancel.click();
    await this.page.locator('.modal.show button.btn-primary').first().click({ timeout: 5_000 }).catch(() => {});
    await this.page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {});
  }
}

module.exports = { WorkItemEditPage };
