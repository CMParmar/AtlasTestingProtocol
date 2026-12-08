const { expect } = require('@playwright/test');
const { WorkItemsPage } = require('./workItemsPage');

const SAVE_URL = /\/WorkItem\/AddEditWorkItem/i;
const isSavePost = r => r.request().method() === 'POST' && SAVE_URL.test(r.url());

/**
 * Create Work Item (spec 62493, module TASK) - a manual work item added to a Deliverable (Service).
 * Extends WorkItemsPage (Deliverable /Service/Edit/{id} -> Work Items tab, work item drawer).
 *
 * Sandbox (observed):
 *   "+ Work Item" (#pane-workitems button[onclick*="CreateWorkItem"]) calls openWorkItemDrawer('/WorkItem/CreateWorkItem?ServiceID={id}').
 *   The GET returns the drawer HTML, or JSON { success:false, message } which the page shows as a warning toast
 *   (.toast-container .toast-message) without opening the drawer:
 *     Completed (terminal) Deliverable -> "Work Items cannot be added to a Service in a terminal state."
 *     unknown / non-numeric / empty ServiceID -> "Service not found."
 *   Drawer "Add Work Item" (#slideOutPanel.is-open #formWorkItem, no #WorkItemID): Role * #StaffRoleIDF ("Select"),
 *   Assigned to #AssignedPersonIDF ("Select"), Work Item Name * #WorkItemName (maxlength 250), Description #Description
 *   (maxlength 500), Status * #WorkItemStatusIDF (default "Not Started"), Estimated Hours #EstimatedHours (number, min 0),
 *   Due Date #DueDate (date), hidden #ServiceIDF / #WorkItemTypeIDF. No workflow step field.
 *   Client validation (jQuery unobtrusive, span[data-valmsg-for]): "Title is required", "Role is required",
 *   "Status is required", "Estimated Hours must be 0 or greater" - nothing is posted while one is shown.
 *   Closing the drawer with entered values asks first (#dirtyRecordWarningModal "Unsaved Changes": Cancel /
 *   Continue Without Saving); leaving the page with them raises the browser's beforeunload prompt.
 *   Save #btnSaveWorkItem -> POST /WorkItem/AddEditWorkItem -> JSON { success, message, workItemsHtml }; the drawer closes,
 *   a success toast is shown and the Work Items grid is refreshed in place (no page reload).
 *   Work item page /WorkItem/Edit/{id}: header (Deliverable link), History tab (#status-history-table tr.tr-history:
 *   icon, State, Justification, Date [data-order = UTC time], User initials) and Audit tab (.audit-group: "Date: ...
 *   changed by <user>", rows Field / Old Value / New Value / Action).
 */
class CreateWorkItemPage extends WorkItemsPage {
  constructor(page) {
    super(page);
    this.addWorkItemButton = page.locator('#pane-workitems button[onclick*="CreateWorkItem"]').first();
    this.drawerTitle = this.drawer.locator('.right-drawer__title');
    this.toasts = page.locator('.toast-container .toast-message');
    this.userName = page.locator('#userMenu .user-name').first();
    this.f = {
      name: this.workItemForm.locator('#WorkItemName'),
      description: this.workItemForm.locator('#Description'),
      role: this.workItemForm.locator('#StaffRoleIDF'),
      assignee: this.workItemForm.locator('#AssignedPersonIDF'),
      status: this.workItemForm.locator('#WorkItemStatusIDF'),
      estimatedHours: this.workItemForm.locator('#EstimatedHours'),
      dueDate: this.workItemForm.locator('#DueDate'),
      serviceId: this.workItemForm.locator('#ServiceIDF'),
      workItemId: this.workItemForm.locator('#WorkItemID'),
    };
  }

  /** Name of the signed-in user (user menu). */
  async currentUser() {
    return ((await this.userName.textContent().catch(() => '')) || '').replace(/\s+/g, ' ').trim();
  }

  // ------------------------------------------------------------------ Add Work Item drawer
  /** MF-1: Deliverable -> Work Items tab -> "+ Work Item"; waits for the Add Work Item drawer. */
  async openAdd(serviceId) {
    await this.openWorkItems(serviceId);
    await expect(async () => {
      if (!(await this.drawer.count())) await this.addWorkItemButton.click({ timeout: 5_000 });
      await expect(this.f.name, 'Add Work Item drawer').toBeVisible({ timeout: 10_000 });
    }).toPass({ timeout: 60_000, intervals: [2_000, 5_000] });
    await expect(this.f.status, 'Status list loaded').toBeAttached();
  }

  /** "+ Work Item" on a Deliverable that refuses it: returns { message, toast, drawerOpened } (the GET's JSON message). */
  async tryOpenAdd(serviceId) {
    await this.openWorkItems(serviceId);
    await expect(this.addWorkItemButton, '"+ Work Item" button').toBeVisible({ timeout: 30_000 });
    const [response] = await Promise.all([
      this.page.waitForResponse(r => /\/WorkItem\/CreateWorkItem/i.test(r.url()), { timeout: 60_000 }),
      this.addWorkItemButton.click(),
    ]);
    const json = await response.json().catch(() => null);
    const toast = await this.toasts.filter({ visible: true }).last().innerText({ timeout: 15_000 }).catch(() => '');
    await this.page.waitForTimeout(1_000);
    return {
      status: response.status(), success: json ? !!json.success : true, message: (json && json.message) || '',
      toast: toast.replace(/\s+/g, ' ').trim(), drawerOpened: (await this.drawer.count()) > 0 && (await this.f.name.isVisible().catch(() => false)),
    };
  }

  /** The Add Work Item request for any ServiceID (the same GET "+ Work Item" makes). Returns { status, isDrawer, success, message }. */
  async requestAdd(serviceId) {
    const r = await this.page.request.get(`/WorkItem/CreateWorkItem?ServiceID=${encodeURIComponent(serviceId)}`,
      { headers: { 'X-Requested-With': 'XMLHttpRequest' } });
    const text = await r.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* drawer HTML */ }
    return { status: r.status(), isDrawer: !json && /id="formWorkItem"/.test(text), success: json ? !!json.success : null, message: (json && json.message) || '' };
  }

  /** Every control of the open drawer: { title, name, description, role, assignee, status, estimatedHours, dueDate, serviceId, workItemId }. */
  async drawerValues() {
    const selected = async sel => ((await sel.inputValue().catch(() => '')) ? (await sel.locator('option:checked').innerText()).trim() : '');
    return {
      title: (await this.drawerTitle.innerText().catch(() => '')).trim(),
      name: await this.f.name.inputValue(),
      description: await this.f.description.inputValue(),
      role: await selected(this.f.role),
      assignee: await selected(this.f.assignee),
      status: await selected(this.f.status),
      estimatedHours: await this.f.estimatedHours.inputValue(),
      dueDate: await this.f.dueDate.inputValue(),
      serviceId: await this.f.serviceId.inputValue(),
      workItemId: (await this.f.workItemId.count()) ? await this.f.workItemId.inputValue() : '',
    };
  }

  /** Field ids rendered in the drawer form (visible + hidden). */
  async drawerFieldIds() {
    return this.workItemForm.locator('input[name], select[name], textarea[name]').evaluateAll(es => es.map(e => e.id || e.name));
  }

  /** Option texts of a drawer list (without "Select"). */
  async options(key) {
    return (await this.f[key].locator('option').evaluateAll(os => os.filter(o => o.value).map(o => o.text.replace(/\s+/g, ' ').trim())));
  }

  /** Captions of the drawer fields: { WorkItemName: 'Work Item Name *', ... }. */
  async captions() {
    return this.workItemForm.locator('label.form-label[for]').evaluateAll(ls => Object.fromEntries(ls.map(l => [l.getAttribute('for'), l.textContent.replace(/\s+/g, ' ').trim()])));
  }

  /**
   * MF-4: enters the given values. name / description / estimatedHours / dueDate: text ('' clears);
   * role / assignee / status: option text ('' = "Select").
   */
  async fill(data) {
    for (const [key, value] of Object.entries(data)) {
      if (value === undefined) continue;
      const control = this.f[key];
      if (!control) throw new Error(`Unknown work item field "${key}"`);
      if (['role', 'assignee', 'status'].includes(key)) {
        await control.selectOption(value === '' ? '' : { label: value }, { force: true });
      } else if (key === 'name' && value.length > 250) {
        // typed key by key: the browser applies maxlength="250" like a user typing
        await control.fill('');
        await control.pressSequentially(value, { delay: 0 });
      } else {
        await control.fill(String(value));
      }
    }
  }

  /** MF-5 / MF-6: Save; waits for the POST. Returns { status, success, message, json, toast }. */
  async save() {
    const [response] = await Promise.all([
      this.page.waitForResponse(isSavePost, { timeout: 90_000 }),
      this.saveWorkItemButton.click(),
    ]);
    const json = await response.json().catch(() => ({}));
    const toast = await this.toasts.filter({ visible: true }).last().innerText({ timeout: 10_000 }).catch(() => '');
    return { status: response.status(), success: !!json.success, message: json.message || '', json, toast: toast.replace(/\s+/g, ' ').trim() };
  }

  /** Save for a validation case: clicks Save and reports whether a POST was sent within `quietMs`. Returns { posted, errors }. */
  async trySave(quietMs = 4_000) {
    let posted = false;
    const onRequest = r => { if (r.method() === 'POST' && SAVE_URL.test(r.url())) posted = true; };
    this.page.on('request', onRequest);
    try {
      await this.saveWorkItemButton.click();
      await this.page.waitForTimeout(quietMs);
    } finally {
      this.page.off('request', onRequest);
    }
    return { posted, errors: await this.drawerErrors() };
  }

  /** Visible validation messages of the drawer: { WorkItemName: 'Title is required', ... }. */
  async drawerErrors() {
    return this.workItemForm.locator('span[data-valmsg-for]').evaluateAll(ss => Object.fromEntries(ss
      .map(s => [s.getAttribute('data-valmsg-for'), s.textContent.replace(/\s+/g, ' ').trim()]).filter(([, t]) => t)));
  }

  /**
   * Closes the drawer without saving. With entered values the app asks first (#dirtyRecordWarningModal "Unsaved Changes"):
   * "Continue Without Saving" (data-action="continue") is chosen. Returns true when that prompt was shown.
   */
  async discard() {
    let prompted = false;
    await expect(async () => {
      if (await this.dirtyModal.isVisible().catch(() => false)) {
        prompted = true;
        await this.dirtyModal.locator('.modal-footer [data-action="continue"]').click({ timeout: 3_000 });
      } else if (await this.drawer.count()) {
        await this.drawer.locator('[data-drawer-close], .right-drawer__close').first().click({ timeout: 3_000 });
        if (await this.dirtyModal.waitFor({ state: 'visible', timeout: 2_000 }).then(() => true, () => false)) {
          prompted = true;
          await this.dirtyModal.locator('.modal-footer [data-action="continue"]').click({ timeout: 3_000 });
        }
      }
      await expect(this.drawer).toHaveCount(0, { timeout: 3_000 });
      await expect(this.dirtyModal).toBeHidden({ timeout: 3_000 });
    }).toPass({ timeout: 30_000, intervals: [1_000] });
    return prompted;
  }

  // ------------------------------------------------------------------ Work Items grid
  /** Rows of the Work Items tab: [{ id, name, description, role, effort, dueDate, status, assignee }]. */
  async gridRows() {
    return this.rows.evaluateAll(rows => rows.map(r => {
      const td = [...r.querySelectorAll('td')].map(c => c.textContent.replace(/\s+/g, ' ').trim());
      const toggle = r.querySelector('.work-item-status-dropdown [data-bs-toggle="dropdown"]');
      const dash = t => (t === '—' || t === '-' ? '' : t);
      return {
        id: r.getAttribute('data-workitem-id'), name: td[0], description: dash(td[1] || ''), role: td[2] || '', effort: td[3] || '',
        dueDate: dash(td[4] || ''), status: toggle ? toggle.textContent.replace(/\s+/g, ' ').trim() : dash(td[5] || ''), assignee: dash(td[6] || ''),
      };
    }));
  }

  /** True when a grid title shows `name` (a long title may be shortened with an ellipsis). */
  static sameName(shown, name) {
    if (shown === name) return true;
    const cut = (shown || '').replace(/(…|\.\.\.)\s*$/, '').trim();
    return cut.length >= 40 && cut !== shown && name.startsWith(cut);
  }

  /** The grid row of `name` once it is listed (re-reads for up to 60 s; reopen: re-open the Deliverable each round). */
  async waitForRow(serviceId, name, { reopen = true } = {}) {
    let row;
    await expect(async () => {
      if (reopen) await this.openWorkItems(serviceId);
      row = (await this.gridRows()).find(w => CreateWorkItemPage.sameName(w.name, name));
      expect(row, `"${name}" listed on the Work Items tab`).toBeTruthy();
    }).toPass({ timeout: 60_000, intervals: [2_000, 5_000] });
    return row;
  }

  /** Number of rows of the Work Items tab (after opening it). */
  async countRows(serviceId) {
    await this.openWorkItems(serviceId);
    return (await this.gridRows()).length;
  }

  /** Opens the saved work item (grid row `workItemId`) in the drawer, reads every value and closes it. */
  async savedValues(serviceId, name, workItemId) {
    await this.openWorkItems(serviceId);
    if (workItemId) {
      // the description cell opens the drawer (the title cell holds the clock-in link)
      await this.rows.and(this.page.locator(`[data-workitem-id="${workItemId}"]`)).locator('td').nth(1).click();
      await expect(this.workItemForm, 'Work item drawer').toBeVisible({ timeout: 30_000 });
      await expect(this.f.name).toHaveValue(name, { timeout: 15_000 });
    } else {
      await this.openWorkItem(name);
    }
    const values = await this.drawerValues();
    await this.discard();
    return values;
  }

  // ------------------------------------------------------------------ work item page (/WorkItem/Edit/{id})
  async openRecordPage(workItemId) {
    await this.openRecord(`/WorkItem/Edit/${workItemId}`);
    await expect(this.page.locator('#pane-details'), 'Work item page').toBeAttached({ timeout: 30_000 });
  }

  /** Header text of the work item page (Account, Project, Deliverable). */
  async recordHeader() {
    return (await this.page.locator('main').first().innerText()).split(/\n+/).slice(0, 20).map(t => t.trim()).filter(Boolean).join(' | ');
  }

  /** Deliverable link of the work item page: { text, href }. */
  async deliverableLink() {
    const link = this.page.locator('main a[href*="/Service/Edit/"]').first();
    if (!(await link.count())) return { text: '', href: '' };
    return { text: (await link.innerText()).trim(), href: (await link.getAttribute('href')) || '' };
  }

  /** History tab rows: [{ type, state, justification, dateUtc, user }]. */
  async workItemHistory() {
    await this.page.locator('main .nav-tabs [data-bs-target="#pane-history"]').click();
    await expect(this.page.locator('#pane-history')).toBeVisible({ timeout: 15_000 });
    return this.page.locator('#status-history-table tbody tr.tr-history').evaluateAll(rows => rows.map(r => {
      const td = [...r.querySelectorAll('td')];
      const dateCell = r.querySelector('td[data-order]');
      return {
        type: r.getAttribute('data-history-type') || '',
        state: (td[1] ? td[1].textContent : '').replace(/\s+/g, ' ').trim(),
        justification: (td[2] ? td[2].textContent : '').replace(/\s+/g, ' ').trim(),
        dateUtc: dateCell ? dateCell.getAttribute('data-order') : '',
        user: ((r.querySelector('.message-avatar') || {}).textContent || '').trim(),
      };
    }));
  }

  /** Audit tab groups: [{ date, user, changes: [{ field, oldValue, newValue, action }] }]. */
  async auditGroups() {
    await this.page.locator('main .nav-tabs [data-bs-target="#pane-audit"]').click();
    await expect(this.page.locator('#pane-audit')).toBeVisible({ timeout: 15_000 });
    // the change tables are paged (10 rows): show every row so none is left out of the DOM
    await this.page.evaluate(() => {
      try {
        const $ = window.jQuery;
        document.querySelectorAll('#pane-audit table.audit-changes-table').forEach(t => {
          if ($ && $.fn.dataTable && $.fn.dataTable.isDataTable(t)) $(t).DataTable().page.len(-1).draw();
        });
      } catch { /* not a DataTable: every row is already in the DOM */ }
    });
    return this.page.locator('#pane-audit .audit-group').evaluateAll(gs => gs.map(g => {
      const spans = [...g.querySelectorAll(':scope > div:first-child span')].map(s => s.textContent.replace(/\s+/g, ' ').trim());
      return {
        date: spans[1] || '', user: spans[3] || '',
        changes: [...g.querySelectorAll('tbody tr')].map(tr => [...tr.querySelectorAll('td')].map(td => td.textContent.replace(/\s+/g, ' ').trim()))
          .map(([field, oldValue, newValue, action]) => ({ field, oldValue, newValue, action })),
      };
    }));
  }
}

module.exports = { CreateWorkItemPage };
