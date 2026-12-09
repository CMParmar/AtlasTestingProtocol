const { BasePage } = require('../basePage');

const CLOCK_IN = /\/TimeClock\/ClockIn/i;
const AJAX = { 'X-Requested-With': 'XMLHttpRequest' };

/**
 * Clock In (use case 62509, module TASK). The sandbox lets a user clock in to a Work Item or directly to a Project:
 *   - Work Item : a.clock-in[data-clockin-workitemid="{id}"] on the Deliverable's Work Items tab (#pane-workitems) -> POST /TimeClock/ClockIn?workItemId={id}
 *   - Project   : a.clock-in[data-clockin-projectid="{id}"] in the header of /Project/Edit/{id}            -> POST /TimeClock/ClockIn?workItemId=null&projectId={id}
 * The JSON answer is { success, data{timeClockId, workItemId, workItemName, projectId, projectName, startTimeUtc} } or
 *   { success:false, message }                                                (e.g. "You're already clocked in ...", unknown Work Item)
 *   { success:false, clockInBlocked:true, isProject, canContinue, response, targetName, blockingMessages[] }  (BR-12 / BR-14)
 *   { success:false, requiresOverride:true, ... }                             (Require Business Rule Override: 62529 popup #businessRuleOverrideModal)
 * "Blocked" dialog #clockInBlockedModal (loaded on demand from /TimeClock/GetClockInBlockedModal): #clockInBlockedTitle, #clockInBlockedMessage,
 * #clockInBlockedList li (one per blocking condition), #clockInBlockedContinue ("Continue anyway", only for Warning Only), #clockInBlockedCancel
 * (Cancel / Close). A successful clock in shows the toast "You've clocked In successfully." and swaps the link into a.clockout-stop.
 * The running clock of the signed-in user is read with GET /TimeClock/GetActiveTimeClock -> { success, data: null | {...} }.
 *
 * The effective values of SET.TASK.TimeClock.BlockedWorkItemResponse / BlockedProjectResponse have no screen in the sandbox: the response the
 * server sends is in `response` ("Warning Only" today). Buttons / links are located by id, class and data attributes, never by caption.
 * No assertions here - methods act or return values; specs assert.
 */
class ClockInPage extends BasePage {
  /** @param {import('@playwright/test').Page} page */
  constructor(page) {
    super(page);

    // ---- Work Items tab of a Deliverable ----
    this.workItemsTab = page.locator('main .nav-tabs .nav-link[data-bs-target="#pane-workitems"]');
    this.workItemRows = page.locator('#pane-workitems tr.work-item-row');
    this.stopLinks = page.locator('a.clockout-stop');

    // ---- Project page ----
    this.projectStatus = page.locator('#ProjectStatusIDF');
    this.auditTab = page.locator('main .nav-tabs .nav-link[data-bs-target="#pane-audit"]');
    this.auditPane = page.locator('#pane-audit');

    // ---- Clock-In Blocked dialog (AF-5 / AF-6) ----
    this.blockedDialog = page.locator('#clockInBlockedModal.show');
    this.blockedTitle = page.locator('#clockInBlockedTitle');
    this.blockedMessage = page.locator('#clockInBlockedMessage');
    this.blockedReasons = page.locator('#clockInBlockedList li');
    this.blockedContinue = page.locator('#clockInBlockedContinue');
    this.blockedCancel = page.locator('#clockInBlockedCancel');

    // ---- Business Rule Override popup (Require Business Rule Override, 62529) ----
    this.overrideDialog = page.locator('#businessRuleOverrideModal.show');

    // ---- Header clock + toasts ----
    this.headerTimer = page.locator('#clockout-timer');
    this.toasts = page.locator('.toast.show, .alert:visible');
  }

  // ---------------------------------------------------------------- navigation

  async gotoProject(projectId) {
    await this.openRecord(`/Project/Edit/${projectId}`, { timeout: 90_000 });
    await this.clockInProjectLink(projectId).or(this.stopLinks.first()).first().waitFor({ state: 'visible', timeout: 60_000 });
    await this.page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {});
  }

  /** Opens the Deliverable and its Work Items tab. */
  async gotoWorkItems(serviceId) {
    await this.openRecord(`/Service/Edit/${serviceId}`, { timeout: 90_000 });
    await this.workItemsTab.click();
    await this.workItemRows.first().waitFor({ state: 'visible', timeout: 30_000 });
    await this.page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {});
  }

  /** Work items of the open Work Items tab: [{ id, title, readiness }] in list order (readiness = aria-label of the status icon). */
  async workItems() {
    return this.workItemRows.evaluateAll(rows => rows.map(r => ({
      id: r.getAttribute('data-workitem-id'),
      title: r.querySelector('.work-item-page-link')?.innerText.trim() || '',
      readiness: r.querySelector('.assignments-status')?.getAttribute('aria-label') || '',
    })));
  }

  // ---------------------------------------------------------------- locators by target

  clockInWorkItemLink(workItemId) {
    return this.page.locator(`a.clock-in[data-clockin-workitemid="${workItemId}"]`);
  }

  clockInProjectLink(projectId) {
    return this.page.locator(`a.clock-in[data-clockin-projectid="${projectId}"]`);
  }

  stopWorkItemLink(workItemId) {
    return this.page.locator(`a.clockout-stop[data-workitemid="${workItemId}"]`);
  }

  stopProjectLink(projectId) {
    return this.page.locator(`a.clockout-stop[data-projectid="${projectId}"]`);
  }

  // ---------------------------------------------------------------- clock in

  /** Clicks a Clock In link and returns the server's answer (parsed JSON of POST /TimeClock/ClockIn). */
  async clickClockIn(link) {
    const [response] = await Promise.all([
      this.page.waitForResponse(r => r.request().method() === 'POST' && CLOCK_IN.test(r.url()), { timeout: 30_000 }),
      link.click(),
    ]);
    return response.json();
  }

  clockInWorkItem(workItemId) {
    return this.clickClockIn(this.clockInWorkItemLink(workItemId));
  }

  clockInProject(projectId) {
    return this.clickClockIn(this.clockInProjectLink(projectId).first());
  }

  /** The blocked dialog is open: answers "Continue anyway" and returns the server's answer to the confirmed re-submit. */
  async continueAnyway() {
    const [response] = await Promise.all([
      this.page.waitForResponse(r => r.request().method() === 'POST' && CLOCK_IN.test(r.url()), { timeout: 30_000 }),
      this.blockedContinue.click(),
    ]);
    return response.json();
  }

  /** What the open blocked dialog shows: { title, message, reasons[], canContinue, cancelCaption }. */
  async blockedDetails() {
    await this.blockedDialog.waitFor({ state: 'visible', timeout: 15_000 });
    return {
      title: (await this.blockedTitle.innerText()).trim(),
      message: (await this.blockedMessage.innerText()).trim(),
      reasons: (await this.blockedReasons.allInnerTexts()).map(t => t.trim()),
      canContinue: await this.blockedContinue.isVisible(),
      cancelCaption: (await this.blockedCancel.innerText()).trim(),
    };
  }

  async cancelBlocked() {
    await this.blockedCancel.click();
    await this.blockedDialog.waitFor({ state: 'hidden', timeout: 15_000 });
  }

  /** Waits for the app's toast / alert and returns every visible message joined with " | ". */
  async nextToast() {
    await this.toasts.first().waitFor({ state: 'visible', timeout: 10_000 }).catch(() => {});
    await this.page.waitForTimeout(400);
    return (await this.toasts.allInnerTexts()).map(t => t.replace(/\s+/g, ' ').trim()).filter(Boolean).join(' | ');
  }

  // ---------------------------------------------------------------- server state

  /** The signed-in user's running clock as the server reports it, or null. */
  async activeClock() {
    const response = await this.page.request.get('/TimeClock/GetActiveTimeClock', { headers: AJAX });
    const body = await response.json();
    return body.data || null;
  }

  /**
   * POSTs /TimeClock/ClockIn the way the page script does (the browser's own session) for requests the UI cannot build: an unknown
   * Work Item, or two requests at the same moment. `queries` = list of query strings; the answers come back in the same order.
   */
  async postClockIn(...queries) {
    return this.page.evaluate(qs => Promise.all(qs.map(async q => {
      const r = await fetch(`/TimeClock/ClockIn?${q}`, { method: 'POST', headers: { RequestType: 'AJAX' }, credentials: 'same-origin' });
      return r.json();
    })), queries);
  }

  /** Ends the running clock WITHOUT leaving a time entry (POST /TimeClock/CancelClockIn, what "Cancel Clock In" of the Clock Out drawer calls). */
  async discardClock(timeClockId) {
    const response = await this.page.request.post(`/TimeClock/CancelClockIn?timeClockId=${timeClockId}`, { headers: { RequestType: 'AJAX' } });
    return (await response.json().catch(() => ({}))).success === true;
  }

  /** Project Status select: option texts. */
  async setProjectStatus(statusText) {
    await this.projectStatus.selectOption({ label: statusText }, { force: true });
  }

  /** Text of the open Audit tab (newest rows first). */
  async auditText() {
    await this.auditTab.click();
    await this.auditPane.waitFor({ state: 'visible', timeout: 15_000 });
    await this.page.waitForTimeout(1_000);
    return (await this.auditPane.innerText()).replace(/\s+/g, ' ');
  }
}

module.exports = { ClockInPage };
