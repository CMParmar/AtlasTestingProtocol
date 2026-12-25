const { BasePage } = require('../basePage');

const CLOCK_OUT = /\/TimeClock\/ClockOut/i;
const CANCEL_CLOCK_IN = /\/TimeClock\/CancelClockIn/i;
const AJAX = { 'X-Requested-With': 'XMLHttpRequest' };

const pad = n => String(n).padStart(2, '0');

/**
 * Clock Out (use case 62510, module TASK). The sandbox ends the running clock of the signed-in user from the "Clock Out" control that
 * replaces Clock In once a clock runs:
 *   - Project   : a.clockout-stop[data-projectid="{id}"]   in the header of /Project/Edit/{id}
 *   - Work Item : a.clockout-stop[data-workitemid="{id}"]  on the Deliverable's Work Items tab (#pane-workitems)
 *   - the page header also carries #clockout-timer (running time) and #clockout-btn (Clock Out)
 * The control loads the Clock Out form with GET /TimeClock/GetClockOutForm into the right-hand drawer #slideOutPanel (is-open), form #formClockOut,
 * which posts to POST /TimeClock/ClockOut:
 *   - Task Date  : #timeEntryDateDisplay (click [data-date-display-trigger] to reveal the editor #timeEntryDateEdit; default "Today")
 *   - Start Task : #StartTimeAtUtc (type=time, local time, whole minutes)   - End Task : #EndTimeAtUtc (type=time, preset to the moment the form opened)
 *   - Duration   : #DurationMinutes (hh:mm:ss)  - Internal Note : #InternalNotes  - Billable switch : #IsBillable
 *   - "Work Item Complete" checkbox #MarkWorkItemComplete (off by default)  - Save : #btnSaveClockOut  - "Cancel Clock In" : #btnCancelClockIn
 *   - hidden: TimeClockID, WorkItemIDF, ClockOutEndTimeUTC (the moment the form opened), _MaxAllowedDateTime
 * The JSON answer is { success, data{ autoDeleted, message, timeClockId, workItemId, durationMinutes, workItemCompleted, completedDate, ... } } or
 * { success:false, message }. With no running clock GetClockOutForm answers { success:false, noActiveSession:true, message }.
 * The sandbox refuses overlapping time entries of the user (per day), so tests book their entry on a random past day (see saveOnFreeSlot).
 * No assertions here - methods act or return values; specs assert.
 */
class ClockOutPage extends BasePage {
  /** @param {import('@playwright/test').Page} page */
  constructor(page) {
    super(page);

    // ---- header clock ----
    this.headerTimer = page.locator('#clockout-timer');
    this.headerClockOut = page.locator('#clockout-btn');

    // ---- Clock Out drawer ----
    this.drawer = page.locator('#slideOutPanel.is-open');
    this.form = page.locator('#slideOutPanel.is-open #formClockOut');
    this.drawerTitle = page.locator('#slideOutPanel.is-open .right-drawer__title');
    this.drawerClose = page.locator('#slideOutPanel .right-drawer__close');
    this.dateTrigger = page.locator('#formClockOut [data-date-display-trigger]');
    this.dateDisplay = page.locator('#formClockOut #timeEntryDateDisplay');
    this.dateEdit = page.locator('#formClockOut #timeEntryDateEdit');
    this.startTime = page.locator('#formClockOut #StartTimeAtUtc');
    this.endTime = page.locator('#formClockOut #EndTimeAtUtc');
    this.duration = page.locator('#formClockOut #DurationMinutes');
    this.internalNotes = page.locator('#formClockOut #InternalNotes');
    this.billable = page.locator('#formClockOut #IsBillable');
    this.markComplete = page.locator('#formClockOut #MarkWorkItemComplete');
    this.saveButton = page.locator('#btnSaveClockOut');
    this.cancelClockInButton = page.locator('#btnCancelClockIn');
    this.timeRangeError = page.locator('#clockOutTimeRangeValidation');
    this.fieldErrors = page.locator('#formClockOut .field-validation-error, #clockOutTimeRangeValidation');

    // ---- Work Items tab ----
    this.workItemRows = page.locator('#pane-workitems tr.work-item-row');

    // ---- messages ----
    this.alerts = page.locator('.toast.show, .alert:visible');
  }

  // ---------------------------------------------------------------- locators by target

  stopProjectLink(projectId) {
    return this.page.locator(`a.clockout-stop[data-projectid="${projectId}"]`);
  }

  stopWorkItemLink(workItemId) {
    return this.page.locator(`a.clockout-stop[data-workitemid="${workItemId}"]`);
  }

  workItemRow(workItemId) {
    return this.page.locator(`#pane-workitems tr.work-item-row[data-workitem-id="${workItemId}"]`);
  }

  // ---------------------------------------------------------------- the drawer

  /** Clicks a Clock Out control and waits for the form to be shown (GET /TimeClock/GetClockOutForm). */
  async openClockOutForm(stopLink) {
    await stopLink.first().click();
    await this.form.waitFor({ state: 'visible', timeout: 30_000 });
    await this.saveButton.waitFor({ state: 'visible', timeout: 15_000 });
  }

  /** Every control of the open form as shown. */
  async values() {
    return {
      title: (await this.drawerTitle.innerText()).trim(),
      date: await this.dateEdit.inputValue(),
      dateCaption: (await this.dateDisplay.innerText()).trim(),
      start: await this.startTime.inputValue(),
      end: await this.endTime.inputValue(),
      duration: await this.duration.inputValue(),
      notes: await this.internalNotes.inputValue(),
      billable: await this.billable.isChecked(),
      markCompleteShown: await this.markComplete.isVisible(),
      markComplete: await this.markComplete.isChecked(),
      timeClockId: await this.form.locator('input[name="TimeClockID"]').inputValue(),
      workItemId: await this.form.locator('input[name="WorkItemIDF"]').inputValue(),
      endUtc: await this.form.locator('#ClockOutEndTimeUTC').inputValue(),
      maxAllowed: await this.form.locator('#_MaxAllowedDateTime').inputValue(),
    };
  }

  /** Task Date (yyyy-mm-dd): reveals the date editor first when it is still collapsed. */
  async setDate(isoDate) {
    if (!(await this.dateEdit.isVisible())) await this.dateTrigger.click();
    await this.dateEdit.fill(isoDate);
  }

  async setStart(hhmm) { await this.startTime.fill(hhmm); }

  async setEnd(hhmm) { await this.endTime.fill(hhmm); }

  async setNotes(text) { await this.internalNotes.fill(text); }

  async setBillable(on) { await this.billable.setChecked(on, { force: true }); }

  async setMarkComplete(on) { await this.markComplete.setChecked(on); }

  /** Task Date + Start + End in one go. */
  async fillSlot({ day, start, end }) {
    await this.setDate(day);
    await this.setStart(start);
    await this.setEnd(end);
  }

  /** A random day (yyyy-mm-dd) 30 .. 5000 days back: entries of the user may not overlap, so every test books a day of its own. */
  randomPastDay() {
    const d = new Date(Date.now() - (30 + Math.floor(Math.random() * 5000)) * 86_400_000);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

  /** The form's "current minute" (_MaxAllowedDateTime, e.g. 2026-12-08T18:32) plus `minutes`, as { day, time } in local time. */
  shiftedNow(maxAllowed, minutes) {
    const [datePart, timePart] = maxAllowed.split('T');
    const [y, mo, d] = datePart.split('-').map(Number);
    const [h, mi] = timePart.split(':').map(Number);
    const t = new Date(y, mo - 1, d, h, mi + minutes);
    return { day: `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())}`, time: `${pad(t.getHours())}:${pad(t.getMinutes())}` };
  }

  /** Clicks Save and returns the server's answer (parsed JSON of POST /TimeClock/ClockOut). */
  async save() {
    const [response] = await Promise.all([
      this.page.waitForResponse(r => r.request().method() === 'POST' && CLOCK_OUT.test(r.url()), { timeout: 30_000 }),
      this.saveButton.click(),
    ]);
    return response.json();
  }

  /**
   * Saves the open form on a random past day (random day each attempt; an overlap with an existing entry is retried on another day).
   * `notes` / `billable` / `markComplete` are applied when given. Returns the server's answer plus { day }.
   */
  async saveOnFreeSlot({ start = '03:00', end = '03:45', notes, billable, markComplete } = {}) {
    let answer;
    let day;
    for (let attempt = 0; attempt < 15; attempt++) {
      day = this.randomPastDay();
      await this.fillSlot({ day, start, end });
      if (notes !== undefined) await this.setNotes(notes);
      if (billable !== undefined) await this.setBillable(billable);
      if (markComplete !== undefined) await this.setMarkComplete(markComplete);
      answer = await this.save();
      if (answer.success || !/overlap/i.test(answer.message || '')) break;
    }
    return { ...answer, day };
  }

  /** Clicks "Cancel Clock In" of the open form and returns the server's answer (POST /TimeClock/CancelClockIn). */
  async cancelClockIn() {
    const [response] = await Promise.all([
      this.page.waitForResponse(r => r.request().method() === 'POST' && CANCEL_CLOCK_IN.test(r.url()), { timeout: 30_000 }),
      this.cancelClockInButton.click(),
    ]);
    return response.json();
  }

  async closeDrawer() {
    await this.drawerClose.first().click();
    await this.drawer.waitFor({ state: 'hidden', timeout: 15_000 }).catch(() => {});
  }

  /** Waits for the app's message and returns every visible one joined with " | ". */
  async nextAlert() {
    await this.alerts.first().waitFor({ state: 'visible', timeout: 10_000 }).catch(() => {});
    await this.page.waitForTimeout(400);
    return (await this.alerts.allInnerTexts()).map(t => t.replace(/\s+/g, ' ').trim()).filter(Boolean).join(' | ');
  }

  // ---------------------------------------------------------------- server state / requests the UI cannot build

  /** The signed-in user's running clock as the server reports it, or null. */
  async activeClock() {
    const response = await this.page.request.get('/TimeClock/GetActiveTimeClock', { headers: AJAX });
    return (await response.json()).data || null;
  }

  /** What GET /TimeClock/GetClockOutForm answers while NO clock runs: { success:false, noActiveSession:true, message }. */
  async clockOutFormAnswer() {
    const response = await this.page.request.get('/TimeClock/GetClockOutForm', { headers: { RequestType: 'AJAX' } });
    return response.json().catch(async () => ({ html: true }));
  }

  /**
   * POSTs the OPEN form to /TimeClock/ClockOut the way the page script does, with `overrides` replacing form fields (for values the UI's own
   * validation would not let through, e.g. a Task Date in the future). Returns the server's answer.
   */
  async postClockOut(overrides = {}) {
    return this.page.evaluate(async over => {
      const fd = new FormData(document.querySelector('#formClockOut'));
      Object.entries(over).forEach(([k, v]) => fd.set(k, v));
      const r = await fetch('/TimeClock/ClockOut', { method: 'POST', body: fd, headers: { RequestType: 'AJAX' }, credentials: 'same-origin' });
      return r.json();
    }, overrides);
  }

  /** Recently Viewed as the server lists it: { links[], dates[] } in list order. */
  async recentlyViewed() {
    const html = await (await this.page.request.get('/RecentlyViewed')).text();
    return {
      links: [...html.matchAll(/href="(\/(?:Project|Service|WorkItem|Account|Company|Person)\/Edit\/\d+)"/g)].map(m => m[1]),
      dates: html.match(/\d{1,2}\/\d{1,2}\/\d{4} \d{1,2}:\d{2}:\d{2} [AP]M/g) || [],
    };
  }

  /** Status of a work item (6th column of its row: Not Started / In Progress / Completed ...) on the open Work Items tab. */
  async workItemStatus(workItemId) {
    return (await this.workItemRow(workItemId).locator('td').nth(5).innerText()).replace(/\s+/g, ' ').trim();
  }
}

module.exports = { ClockOutPage };
