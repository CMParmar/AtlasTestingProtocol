const { expect } = require('@playwright/test');
const { WorkItemsPage } = require('./workItemsPage');

/**
 * Change Service Workflow (use case 63073) - single Deliverable (Service) change / removal and the bulk change of a
 * workflow template. Extends WorkItemsPage (Deliverable /Service/Edit/{id}: Work Items tab, work item drawer, Change
 * Workflow pop-up helpers).
 *
 * Sandbox (observed, js/changeServiceWorkflow.js and js/changeServiceWorkflowBulk.js):
 *   Deliverable Actions (#actionsDropdown): Change Workflow (#btnChangeWorkflow, always) and Remove Workflow
 *     (#btnRemoveWorkflow, only while the Deliverable has a workflow).
 *   Change Workflow pop-up #modalChangeServiceWorkflow, title #cswWizardTitle:
 *     step "select"  "Change workflow template (<current>)", the templates the Deliverable may change to
 *                    (GET /Service/ChangeWorkflowSelectTemplates), Cancel / Continue (#cswBtnContinue)
 *     step "confirm" "Confirm Workflow Change": #cswCurrentWorkflow, #cswNewWorkflow ("Name, v.n"), info #cswConfirmInfoText
 *                    ("Selecting this workflow will create {n} new work items. ..."), error #cswConfirmError,
 *                    Go Back (#cswBtnGoBack) / Cancel / Save (#cswBtnSave -> POST /Service/ChangeWorkflow
 *                    { serviceID, selectedWorkflowTemplateID } -> JSON { success, message, validityFailure }).
 *     On success the pop-up closes and the message is shown in the page alert #alert-js-success.
 *   Remove Workflow: no confirmation; POST /Service/RemoveWorkflow?serviceId= -> JSON; a toast, then the page reloads.
 *   Signals (button in the Deliverable header): the Deliverable's conversation (#slideOutPanel), message cards
 *     .message-card .message-text (e.g. "Dharit Mehta updated workflow to <template> version 2.", author "Xeo").
 *   Workflow template /WorkflowTemplate/Edit/{id}: Actions (#wftActionsDropdown) -> "Update Workflow for multiple services"
 *     (#btnUpdateWorkflowMultipleServices) -> #modalBulkChangeWorkflow "Update '<template>' for multiple services":
 *     GET /WorkflowTemplate/BulkChangeWorkflowPreview (eligible rows only: Service / Status / Reason / Current Version),
 *     Cancel / Confirm update (#bcwBtnConfirm -> POST /WorkflowTemplate/BulkChangeWorkflow { workflowTemplateID,
 *     serviceIds }); errors in #bcwError; the result message in the page alert #alert-js-success.
 */
class ChangeServiceWorkflowPage extends WorkItemsPage {
  constructor(page) {
    super(page);
    this.cswTitle = page.locator('#cswWizardTitle');
    this.cswSelectStep = page.locator('#modalChangeServiceWorkflow [data-csw-step="select"]');
    this.cswConfirmStep = page.locator('#modalChangeServiceWorkflow [data-csw-step="confirm"]');
    this.cswGoBack = page.locator('#cswBtnGoBack');
    this.cswCurrent = page.locator('#cswCurrentWorkflow');
    this.cswNew = page.locator('#cswNewWorkflow');
    this.successAlert = page.locator('#alert-js-success');
    this.layoutAlerts = page.locator('#alert-js-error, #alert-js-warning, #alert-js-success, #alert-js-info');
    this.toasts = page.locator('.toast-container .toast-message');
    this.signalsButton = page.locator('main').getByRole('button', { name: 'Signals' });
    this.conversationPanel = page.locator('#slideOutPanel.is-open');
    this.messageTexts = this.conversationPanel.locator('.message-card .message-text');
    // workflow template page - bulk change
    this.wftActions = page.locator('#wftActionsDropdown');
    this.bulkItem = page.locator('#btnUpdateWorkflowMultipleServices');
    this.bulkModal = page.locator('#modalBulkChangeWorkflow');
    this.bulkTitle = page.locator('#bcwModalTitle');
    this.bulkTable = page.locator('#bcwTableHost');
    this.bulkConfirmButton = page.locator('#bcwBtnConfirm');
    this.bulkError = page.locator('#bcwError');
  }

  // ------------------------------------------------------------------ Deliverable Actions (MF-1)
  /** Opens the Actions menu and returns which workflow commands it shows: { change, remove }. */
  async workflowActions() {
    await expect(async () => {
      if (!(await this.changeWorkflowItem.isVisible())) await this.actionsButton.click({ timeout: 5_000 });
      await expect(this.changeWorkflowItem).toBeVisible({ timeout: 3_000 });
    }).toPass({ timeout: 30_000, intervals: [1_000] });
    const actions = { change: await this.changeWorkflowItem.isVisible(), remove: await this.removeWorkflowItem.isVisible() };
    await this.page.keyboard.press('Escape').catch(() => {});
    return actions;
  }

  /** The workflow shown for the Deliverable after (re)loading it: "Name, v.n" or "—". */
  async reloadedWorkflow(serviceId) {
    await this.openWorkItems(serviceId);
    return this.currentWorkflow();
  }

  // ------------------------------------------------------------------ Change Workflow pop-up (MF-2)
  /** Title of the open pop-up step. */
  async popupTitle() {
    return (await this.cswTitle.innerText()).replace(/\s+/g, ' ').trim();
  }

  /** The confirmation step: { title, current, next, info }. */
  async confirmation() {
    await expect(this.cswConfirmStep, 'Confirmation step').toBeVisible({ timeout: 15_000 });
    return {
      title: await this.popupTitle(),
      current: (await this.cswCurrent.inputValue()).trim(),
      next: (await this.cswNew.inputValue()).trim(),
      info: (await this.cswInfo.innerText().catch(() => '')).replace(/\s+/g, ' ').trim(),
    };
  }

  /** Go Back on the confirmation step: the template list is shown again. */
  async goBackToList() {
    await this.cswGoBack.click();
    await expect(this.cswSelectStep, 'Template list shown again').toBeVisible({ timeout: 15_000 });
    await expect(this.cswConfirmStep).toBeHidden();
  }

  /**
   * Save on the confirmation step. Returns { status, success, message, json, shown, error } - `shown` is the page alert
   * after a successful change, `error` the pop-up error / validity message after a refusal. Does not navigate.
   */
  async saveChangeResult() {
    const [response] = await Promise.all([
      this.page.waitForResponse(r => r.request().method() === 'POST' && /\/Service\/ChangeWorkflow(\?|$)/i.test(r.url()), { timeout: 120_000 }),
      this.cswSave.click(),
    ]);
    const json = await response.json().catch(() => ({}));
    let shown = '';
    let error = '';
    if (json.success) {
      await expect(this.cswModal, 'Pop-up closes after Save').toBeHidden({ timeout: 30_000 });
      shown = await this.alertText();
    } else {
      await this.page.waitForTimeout(1_000);
      error = (await this.page.locator('#cswConfirmError:not(.d-none), .modal.show .modal-body').filter({ visible: true })
        .allInnerTexts().catch(() => [])).map(t => t.replace(/\s+/g, ' ').trim()).filter(Boolean).join(' | ');
    }
    return { status: response.status(), success: !!json.success, message: json.message || '', json, shown, error };
  }

  /** Text of the layout alerts (success / error / warning / info), waited for up to `timeout`. */
  async alertText(timeout = 15_000) {
    let text = '';
    await expect.poll(async () => {
      text = (await this.layoutAlerts.locator('.alert').filter({ visible: true }).allInnerTexts().catch(() => []))
        .map(t => t.replace(/\s+/g, ' ').trim()).filter(Boolean).join(' | ');
      return text;
    }, { timeout, intervals: [300, 500, 1_000] }).not.toBe('').catch(() => {});
    return text;
  }

  /** Change Workflow -> template -> Continue -> Save. Returns { preview, confirm, result }. */
  async changeTo(templateName) {
    await this.openChangeWorkflow();
    const preview = await this.previewChange(templateName);
    const confirm = await this.confirmation();
    const result = await this.saveChangeResult();
    return { preview, confirm, result };
  }

  /**
   * Posts a workflow change the way the pop-up does (same URL, body and anti-forgery header) for a template the pop-up
   * does not offer - checks that the server itself refuses it. Returns the JSON.
   */
  async postChange(serviceId, templateId) {
    return this.page.evaluate(async ({ serviceId, templateId }) => {
      const tokenInput = document.querySelector('#form-service input[name="__RequestVerificationToken"]') || document.querySelector('input[name="__RequestVerificationToken"]');
      const res = await fetch('/Service/ChangeWorkflow', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', RequestVerificationToken: tokenInput ? tokenInput.value : '', 'X-Requested-With': 'XMLHttpRequest' },
        body: JSON.stringify({ serviceID: Number(serviceId), selectedWorkflowTemplateID: Number(templateId) }),
      });
      let json = {};
      try { json = await res.json(); } catch { json = { success: false, message: `HTTP ${res.status} (not a JSON reply)` }; }
      return { status: res.status, ...json };
    }, { serviceId, templateId });
  }

  // ------------------------------------------------------------------ Remove Workflow (MF-5)
  /** Actions -> Remove Workflow. Returns { status, success, message, json, toast } and waits for the reloaded page. */
  async removeWorkflow(serviceId) {
    await expect(async () => {
      if (!(await this.removeWorkflowItem.isVisible())) await this.actionsButton.click({ timeout: 5_000 });
      await expect(this.removeWorkflowItem).toBeVisible({ timeout: 3_000 });
    }).toPass({ timeout: 30_000, intervals: [1_000] });
    const toast = this.toasts.filter({ visible: true }).first().innerText({ timeout: 15_000 }).catch(() => '');
    const [response] = await Promise.all([
      this.page.waitForResponse(r => r.request().method() === 'POST' && /\/Service\/RemoveWorkflow/i.test(r.url()), { timeout: 120_000 }),
      this.removeWorkflowItem.click(),
    ]);
    const json = await response.json().catch(() => ({}));
    const toastText = (await toast).replace(/\s+/g, ' ').trim();
    await this.page.waitForLoadState('load').catch(() => {});
    await this.openWorkItems(serviceId);
    return { status: response.status(), success: !!json.success, message: json.message || '', json, toast: toastText };
  }

  // ------------------------------------------------------------------ conversation (BR-15)
  /** Opens Signals on the Deliverable and returns the message texts (newest first), then closes the panel. */
  async conversationMessages() {
    await this.signalsButton.first().click();
    await expect(this.conversationPanel, 'Conversation panel').toBeVisible({ timeout: 30_000 });
    await this.page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {});
    await this.messageTexts.first().waitFor({ state: 'visible', timeout: 15_000 }).catch(() => {});
    const texts = (await this.messageTexts.allInnerTexts()).map(t => t.replace(/\s+/g, ' ').trim());
    await this.conversationPanel.locator('[data-drawer-close], .right-drawer__close').first().click().catch(() => {});
    await expect(this.conversationPanel).toHaveCount(0, { timeout: 15_000 }).catch(() => {});
    return texts;
  }

  /** Re-opens the Deliverable until its conversation holds `expected` (automation may lag), up to 90 s. Returns the texts. */
  async waitForConversationMessage(serviceId, expected) {
    let texts = [];
    await expect.poll(async () => {
      await this.gotoEdit(serviceId);
      texts = await this.conversationMessages();
      return texts.includes(expected);
    }, { timeout: 90_000, intervals: [5_000, 10_000] }).toBe(true).catch(() => {});
    return texts;
  }

  // ------------------------------------------------------------------ bulk change (MF-3, MF-4)
  /**
   * Opens the template and Actions -> Update Workflow for multiple services. Returns { title, rows, preview, empty }:
   * rows = [{ service, serviceId, status, reason, version }] as listed, preview = the eligibility JSON.
   */
  async openBulk(templateId) {
    await this.page.goto(`/WorkflowTemplate/Edit/${templateId}`, { waitUntil: 'domcontentloaded' });
    await expect(this.wftActions, 'Template Actions').toBeVisible({ timeout: 45_000 });
    await expect(async () => {
      if (!(await this.bulkItem.isVisible())) await this.wftActions.click({ timeout: 5_000 });
      await expect(this.bulkItem).toBeVisible({ timeout: 3_000 });
    }).toPass({ timeout: 30_000, intervals: [1_000] });
    const [response] = await Promise.all([
      this.page.waitForResponse(r => /\/WorkflowTemplate\/BulkChangeWorkflowPreview/i.test(r.url()), { timeout: 120_000 }),
      this.bulkItem.click(),
    ]);
    const preview = await response.json().catch(() => ({}));
    await expect(this.bulkModal, 'Bulk pop-up').toBeVisible({ timeout: 15_000 });
    await expect(this.bulkTable.locator('table, p').first()).not.toHaveText(/Loading/i, { timeout: 30_000 });
    await expect(this.bulkModal).toHaveClass(/\bshow\b/, { timeout: 10_000 });
    const rows = await this.bulkTable.locator('tbody tr').evaluateAll(trs => trs.map(tr => {
      const td = [...tr.querySelectorAll('td')].map(c => c.textContent.replace(/\s+/g, ' ').trim());
      const link = tr.querySelector('a[href^="/Service/Edit/"]');
      return { service: td[0], serviceId: link ? link.getAttribute('href').split('/').pop() : '', status: td[1], reason: td[2], version: td[3] };
    }));
    const empty = rows.length ? '' : (await this.bulkTable.innerText()).replace(/\s+/g, ' ').trim();
    return { title: (await this.bulkTitle.innerText()).replace(/\s+/g, ' ').trim(), rows, preview, empty, confirmEnabled: await this.bulkConfirmButton.isEnabled() };
  }

  /** Confirm update in the open bulk pop-up. Returns { status, success, json, shown, error }. */
  async confirmBulk() {
    const [response] = await Promise.all([
      this.page.waitForResponse(r => r.request().method() === 'POST' && /\/WorkflowTemplate\/BulkChangeWorkflow(\?|$)/i.test(r.url()), { timeout: 300_000 }),
      this.bulkConfirmButton.click(),
    ]);
    const json = await response.json().catch(() => ({}));
    let shown = '';
    let error = '';
    if (json.success) {
      await expect(this.bulkModal, 'Bulk pop-up closes').toBeHidden({ timeout: 30_000 });
      shown = await this.alertText();
    } else {
      error = (await this.bulkError.innerText().catch(() => '')).trim();
    }
    return { status: response.status(), success: !!json.success, json, shown, error };
  }

  /** Cancel in the open bulk pop-up (retried: a click during the fade-in is lost). */
  async cancelBulk() {
    await expect(async () => {
      if (await this.bulkModal.isVisible()) await this.bulkModal.locator('.modal-footer [data-bs-dismiss="modal"]').click({ timeout: 3_000 });
      await expect(this.bulkModal).toBeHidden({ timeout: 3_000 });
    }).toPass({ timeout: 30_000, intervals: [1_000] });
  }
}

module.exports = { ChangeServiceWorkflowPage };
