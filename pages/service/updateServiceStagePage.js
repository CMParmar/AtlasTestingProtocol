const { expect } = require('@playwright/test');
const { WorkItemReadinessPage } = require('./workItemReadinessPage');
const { SIGN_IN } = require('../../utils/constants');

const EDIT = /\/Service\/Edit\/\d+/i;

/**
 * Update Service.ServiceStage domain use case (62610, module SERV) as reached from the UI. The use case has no screen of its
 * own; it runs whenever a Deliverable (Service) stage changes:
 *   - Explicit stage update: View & Edit Service (/Service/Edit/{id}) of a Deliverable WITHOUT a workflow template:
 *     Deliverable Stage (#ServiceStageIDF) is editable and required ("Deliverable Stage is required") -> Save.
 *   - Derived stage evaluation: a Deliverable WITH a workflow template: #ServiceStageIDF is disabled; the stage follows the
 *     work items of the workflow steps (each step carries a Service Stage). Changing a work item status (drawer
 *     #WorkItemStatusIDF -> POST /WorkItem/AddEditWorkItem) re-evaluates the stage.
 *   - Every stage change adds a "Stage" record to the History tab (ServiceStageHistory), attributed to the user (initials).
 *
 * Sandbox (observed 2026-12-02):
 *   Stages: Requested, Planning, Design, In Progress, Waiting, Development, Awaiting Sandbox Deployment, Review,
 *   Delivered (data-is-terminal="true"). Work item statuses: Not Started, In Progress, On Hold (open); Completed, Skipped
 *   (data-is-terminal="true"). The edit form #form-service posts to /Service/Edit/{id} with hidden ServiceID and the
 *   concurrency token ServiceTS.
 *   e.g. Deliverable 64115 (Kickoff Planning / Build Development / Review / Sign-off Review): Kickoff Completed moved the
 *   stage Planning -> Development and History listed the Development record under the user's initials.
 *   No "system generated" marker is shown in the History tab.
 *
 * Extends WorkItemReadinessPage -> WorkItemsPage -> ServiceEditPage -> ServicePage: the inherited members (stage, status,
 * save, pick, valueText, historyRows, validationErrors, fieldError, ensureStatus, addWorkItem, ...) are reused, and every
 * member added here has its own name (stage...).
 * No assertions about the use case here -- methods act or return values; specs assert.
 */
class UpdateServiceStagePage extends WorkItemReadinessPage {
  constructor(page) {
    super(page);
    this.serviceForm = page.locator('#form-service');
    this.serviceIdField = page.locator('#form-service input[name="ServiceID"]');
    this.stageRequiredError = page.locator('[data-valmsg-for="ServiceStageIDF"]').filter({ visible: true, hasText: /\S/ });
    this.pageAlerts = page.locator('main .alert-danger, main .validation-summary-errors, #alert-js-error .alert, .toast-error, .toast.bg-danger')
      .filter({ visible: true });
  }

  // ------------------------------------------------------------------ reading the Deliverable

  /**
   * An unhandled server error (e.g. a stage id that does not exist) makes the app answer "Something went wrong, and we signed
   * you out" and the shared test user stays signed out for a few minutes - the next navigation (also of the next test) lands
   * on the error page. Opens the Deliverable until the edit page is shown again, so a check after such a request can run.
   * Returns true when the edit page is shown, false when the user is still signed out after `timeout` (a sandbox problem,
   * not a failure of the case: the caller skips the test).
   */
  async ensureSession(serviceId, { timeout = 300_000 } = {}) {
    return expect.poll(async () => {
      await this.page.goto(this.constructor.editPath(serviceId), { waitUntil: 'domcontentloaded', timeout: 60_000 }).catch(() => {});
      return this.onEditPage() && (await this.serviceName.waitFor({ state: 'visible', timeout: 10_000 }).then(() => true, () => false));
    }, { timeout, intervals: [1_000, 10_000, 15_000] }).toBe(true).then(() => true, () => false);
  }

  /** Opens the Deliverable and returns its current stage text. */
  async stageOf(serviceId) {
    await this.gotoEdit(serviceId);
    return this.valueText(this.stage);
  }

  /** { stage, status, locked, workflow } of the open Deliverable (workflow = the current workflow shown on the Work Items tab config). */
  async stageState() {
    return {
      stage: await this.valueText(this.stage),
      status: await this.valueText(this.status),
      locked: await this.stage.isDisabled(),
      // the page config shows a dash ("—") instead of a workflow name when the Deliverable has none
      workflow: ((await this.currentWorkflow().catch(() => '')) || '').trim().replace(/^[—–-]$/, ''),
    };
  }

  /** Stage options offered on the open Deliverable: [{ id, name, terminal, selected }]. */
  async stageChoices() {
    return this.stage.locator('option:not([value=""])').evaluateAll(os => os.map(o => ({
      id: o.value, name: o.text.trim(), terminal: o.getAttribute('data-is-terminal') === 'true', selected: o.selected,
    })));
  }

  /**
   * Re-opens the Deliverable until its stage is `expected` (the derived stage is written after the work item save) and returns
   * the last stage read. stableMs: for an expectation already met (e.g. "stays Planning"), read again after that pause so a
   * late re-evaluation is not missed.
   */
  async waitForStage(serviceId, expected, { timeout = 60_000, stableMs = 0 } = {}) {
    let last = '';
    await expect.poll(async () => (last = await this.stageOf(serviceId)), { timeout, intervals: [2_000, 3_000, 5_000] })
      .toBe(expected).catch(() => {});
    if (stableMs && last === expected) {
      await this.page.waitForTimeout(stableMs);
      last = await this.stageOf(serviceId);
    }
    return last;
  }

  // ------------------------------------------------------------------ explicit stage update (no workflow)

  /** Opens the Deliverable, picks the stage (when different, or always with force) and saves. Returns { before, after, http }. */
  async changeStage(serviceId, stageText, { force = false } = {}) {
    await this.gotoEdit(serviceId);
    const before = await this.valueText(this.stage);
    let http = 0;
    if (force || before !== stageText) {
      await this.pick(this.stage, { text: stageText });
      http = await this.save();
    }
    return { before, after: await this.stageOf(serviceId), http };
  }

  /**
   * Save for a negative test: clicks Save and waits for the POST answer or a client-side validation message.
   * Returns { posted, http, url, location, validation, alerts }.
   */
  async attemptStageSave() {
    let response = null;
    const onResponse = r => { if (r.request().method() === 'POST' && /\/Service\/Edit\//i.test(r.url())) response = r; };
    this.page.on('response', onResponse);
    try {
      await this.saveButton.click();
      await expect.poll(async () => !!response || (await this.stageRequiredError.count()) > 0, { timeout: 30_000 }).toBe(true).catch(() => {});
      if (response) {
        await this.page.waitForLoadState('load').catch(() => {});
        await this.page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {});
      }
    } finally {
      this.page.off('response', onResponse);
    }
    const validation = (await this.stageRequiredError.allInnerTexts().catch(() => [])).map(t => t.trim()).filter(Boolean);
    return {
      posted: !!response,
      http: response ? response.status() : 0,
      location: response ? (response.headers().location || '') : '',
      url: this.page.url(),
      signedOut: await this.page.getByText(SIGN_IN.UNHANDLED_PATTERN).isVisible().catch(() => false),
      validation,
      alerts: (await this.pageAlerts.allInnerTexts().catch(() => [])).map(t => t.replace(/\s+/g, ' ').trim()).filter(Boolean),
    };
  }

  /** Adds a stage option that no ServiceStage has (DOM only) and selects it - an invalid RequestedServiceStageID. */
  async injectStageOption(value, text) {
    await this.stage.evaluate((s, [v, t]) => {
      const o = document.createElement('option');
      o.value = v; o.text = t;
      s.appendChild(o);
      s.value = v;
      s.dispatchEvent(new Event('change', { bubbles: true }));
    }, [String(value), text]);
    return this.stage.inputValue();
  }

  /** Points the open edit form at another ServiceID (hidden ServiceID and the form action) - an invalid ServiceID. */
  async retargetForm(serviceId) {
    await this.serviceForm.evaluate((f, id) => {
      f.action = f.action.replace(/\/Service\/Edit\/\d+/i, `/Service/Edit/${id}`);
      const hidden = f.querySelector('input[name="ServiceID"]');
      if (hidden) hidden.value = id;
    }, String(serviceId));
    return this.serviceForm.evaluate(f => ({ action: f.action, serviceId: (f.querySelector('input[name="ServiceID"]') || {}).value || '' }));
  }

  /** True while the page is a Deliverable edit page. */
  onEditPage() {
    return EDIT.test(this.page.url());
  }
}

module.exports = { UpdateServiceStagePage };
