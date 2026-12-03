const { expect } = require('@playwright/test');
const { WorkItemsPage } = require('./workItemsPage');

/**
 * Work item readiness (spec 63072 Calculate WorkItem Readiness Flags) as shown on a Deliverable (Service):
 * /Service/Edit/{id} -> Work Items tab. Extends WorkItemsPage (rows, drawer, status update).
 *
 * Sandbox (observed):
 *   Each row tr.work-item-row[data-workitem-id] carries the readiness icon .assignments-status[aria-label] with a
 *   traffic light span[data-display-state]:
 *     NotReadyToStart  "Not ready to start"   isReadyToStart = 0
 *     ReadyToStart     "Ready to start"       isReadyToStart = 1, isReadyToComplete = 0
 *     ReadyToComplete  "Ready to complete"    isReadyToStart = 1, isReadyToComplete = 1
 *   A Completed work item shows the "Completed" icon instead (no traffic light). The current status is the toggle of the
 *   inline status dropdown (.work-item-status-dropdown): Not Started, In Progress, On Hold, Completed, Skipped.
 *   "+ Work Item" (button[onclick*="CreateWorkItem"]) opens the work item drawer (#formWorkItem: WorkItemName *,
 *   StaffRoleIDF *, WorkItemStatusIDF * (default Not Started), AssignedPersonIDF, Description, EstimatedHours, DueDate)
 *   -> POST /WorkItem/AddEditWorkItem. Such a work item is not part of the workflow.
 */
const STATE = { notReady: 'NotReadyToStart', readyToStart: 'ReadyToStart', readyToComplete: 'ReadyToComplete' };

class WorkItemReadinessPage extends WorkItemsPage {
  constructor(page) {
    super(page);
    this.addWorkItemButton = page.locator('#pane-workitems button[onclick*="CreateWorkItem"]').first();
    this.pageErrors = page.locator('#alert-js-error .alert, main .alert-danger').filter({ visible: true });
  }

  /** Every work item of the open Work Items tab: [{ id, name, status, state, label }]. */
  async readinessStates() {
    // the Work Items tab re-renders (and the page may still be reloading) right after it opens: a read during that
    // navigation fails with "Execution context was destroyed", so it is retried once the page has settled
    let result = [];
    await expect(async () => {
      await this.page.waitForLoadState('domcontentloaded');
      result = await this.readRows();
    }).toPass({ timeout: 30_000, intervals: [1_000, 2_000] });
    return result;
  }

  async readRows() {
    return this.rows.evaluateAll(rows => rows.map(r => {
      const icon = r.querySelector('.assignments-status');
      const light = r.querySelector('[data-display-state]');
      const toggle = r.querySelector('.work-item-status-dropdown [data-bs-toggle="dropdown"]');
      const td = [...r.querySelectorAll('td')].map(c => c.textContent.replace(/\s+/g, ' ').trim());
      return {
        id: r.getAttribute('data-workitem-id'),
        name: td[0],
        status: toggle ? toggle.textContent.replace(/\s+/g, ' ').trim() : '',
        state: light ? light.getAttribute('data-display-state') : '',
        label: icon ? (icon.getAttribute('aria-label') || icon.getAttribute('title') || '') : '',
      };
    }));
  }

  /** { status, state, label } of one work item ('' fields when it is not listed). */
  async readinessOf(name) {
    return (await this.readinessStates()).find(w => w.name === name) || { name, status: '', state: '', label: '' };
  }

  /**
   * Re-opens the Deliverable until `name` shows `expected` (readiness is recalculated after the save) and returns the
   * last reading. stableMs: for an expectation that is already met at once (e.g. "still not ready"), read once more
   * after that pause so a late recalculation is not missed.
   */
  async waitForState(serviceId, name, expected, { timeout = 60_000, stableMs = 0 } = {}) {
    let last = {};
    await expect.poll(async () => {
      await this.openWorkItems(serviceId);
      last = await this.readinessOf(name);
      return last.state;
    }, { timeout, intervals: [2_000, 3_000, 5_000] }).toBe(expected).catch(() => {});
    if (stableMs && last.state === expected) {
      await this.page.waitForTimeout(stableMs);
      await this.openWorkItems(serviceId);
      last = await this.readinessOf(name);
    }
    return last;
  }

  /** Sets the status of a work item (drawer) unless it already has it. Returns the previous status. */
  async ensureStatus(serviceId, name, status) {
    await this.openWorkItems(serviceId);
    const before = (await this.readinessOf(name)).status;
    if (before !== status) {
      await this.updateWorkItem(name, { status });
      await this.openWorkItems(serviceId);
      await expect.poll(async () => (await this.readinessOf(name)).status, { message: `"${name}" -> ${status}`, timeout: 30_000 }).toBe(status);
    }
    return before;
  }

  /** "+ Work Item" on the Deliverable: a work item outside the workflow. Returns { id, name }. */
  async addWorkItem(serviceId, { workItemName, staffRole, estimatedHours, description }) {
    await this.openWorkItems(serviceId);
    await this.addWorkItemButton.click();
    await expect(this.workItemForm, 'Work item drawer').toBeVisible({ timeout: 30_000 });
    const f = this.workItemForm;
    await f.locator('#WorkItemName').fill(workItemName);
    if (description) await f.locator('#Description').fill(description);
    await f.locator('#StaffRoleIDF').selectOption({ label: staffRole }, { force: true });
    if (estimatedHours) await f.locator('#EstimatedHours').fill(String(estimatedHours));
    const [response] = await Promise.all([
      this.page.waitForResponse(r => r.request().method() === 'POST' && /\/WorkItem\/AddEditWorkItem/i.test(r.url()), { timeout: 60_000 }),
      this.saveWorkItemButton.click(),
    ]);
    const json = await response.json().catch(() => ({}));
    expect(response.status(), `Work item "${workItemName}" saved`).toBeLessThan(400);
    if (json && json.success === false) throw new Error(`Work item "${workItemName}" not saved: ${json.message || ''}`);
    await expect(this.drawer, 'Drawer closes after Save').toHaveCount(0, { timeout: 30_000 }).catch(() => this.closeDrawer().catch(() => {}));
    await this.openWorkItems(serviceId);
    let item;
    await expect.poll(async () => { item = await this.readinessOf(workItemName); return !!item.id; },
      { message: `"${workItemName}" listed`, timeout: 30_000 }).toBe(true);
    return { id: item.id, name: workItemName };
  }
}

module.exports = { WorkItemReadinessPage, STATE };
