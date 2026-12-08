// View Lifecycle History (spec 62594, module CORE): the History tab of a Project (/Project/Edit/{id}), a Deliverable =
// Service (/Service/Edit/{id}) and a Work Item (/WorkItem/Edit/{id}). Sandbox (observed):
//   - Tab: main .nav-tabs [data-bs-target="#pane-history"] -> .status-history-control[data-control="StatusHistory"] with the
//     table #status-history-table (DataTables). Rows tr.tr-history[data-history-type="Status" | "Stage"]: icon cell
//     (span.svg[title] "Status" / "Stage"), State, Justification ("—" when none), Date (td[data-order] = UTC time to the second,
//     shown as "Dec 1"), User (.message-avatar initials). Rows carry no edit / delete control.
//   - Sort: the Date header (th "Date", aria-sort) - newest first when the page opens; a click flips it (client side only:
//     nothing is sent to the server).
//   - Deliverable only: view mode radios input[name="statusHistoryViewMode"] Stage / Status / Both (#status-history-<value>,
//     "Both" checked when the page opens); the choice filters the table rows (DataTables search). Projects and Work Items
//     have no view mode control and only Status rows.
//   - Paged by 10 rows ("Rows per page"): showAllRows() sets 100 so every record is in the DOM.
//   - A record the user cannot open (unknown id) redirects to /Identity/Account/AccessDenied ("Access Denied").
// No assertions here -- methods act or return values; specs assert.

const { BasePage } = require('../basePage');

const PATHS = { project: id => `/Project/Edit/${id}`, service: id => `/Service/Edit/${id}`, workItem: id => `/WorkItem/Edit/${id}` };

class LifecycleHistoryPage extends BasePage {
  /** @param {import('@playwright/test').Page} page */
  constructor(page) {
    super(page);
    this.historyTab = page.locator('main .nav-tabs [data-bs-target="#pane-history"], main .nav-tabs [href="#pane-history"]').first();
    this.historyPane = page.locator('#pane-history');
    this.historyControl = page.locator('#pane-history .status-history-control');
    this.historyTable = page.locator('#status-history-table');
    this.historyBodyRows = page.locator('#status-history-table tbody tr.tr-history');
    this.dateHeader = page.locator('#status-history-table thead th').filter({ hasText: /^\s*Date\s*$/ }).first();
    this.viewModeRadios = page.locator('#pane-history input[name="statusHistoryViewMode"]');
    this.pageLength = page.locator('#pane-history .dt-length select');
    this.accessDeniedHeading = page.getByText(/access denied/i).first();
  }

  // ---- Opening -------------------------------------------------------------

  /** Opens the record page of `kind` ('project' | 'service' | 'workItem'). Returns the HTTP status. */
  async openEntity(kind, id) {
    const path = PATHS[kind](id);
    let status = 0;
    const onResponse = r => { if (r.request().isNavigationRequest() && r.url().includes(path)) status = r.status(); };
    this.page.on('response', onResponse);
    try {
      await this.openRecord(path, { timeout: 120_000 });
    } finally {
      this.page.off('response', onResponse);
    }
    await this.page.locator('main').first().waitFor({ state: 'visible', timeout: 60_000 }).catch(() => {});
    return status;
  }

  /** History tab -> waits for the table and its sort (DataTables initialises when the tab is shown). */
  async openHistory() {
    await this.historyTab.click();
    await this.historyTable.waitFor({ state: 'visible', timeout: 30_000 });
    await this.page.waitForFunction(() => !!document.querySelector('#status-history-table thead th[aria-sort]'), null, { timeout: 15_000 }).catch(() => {});
    await this.page.waitForTimeout(300);
  }

  /** openEntity + openHistory. */
  async openEntityHistory(kind, id) {
    await this.openEntity(kind, id);
    await this.openHistory();
  }

  /** Reloads the record page and reopens the History tab. */
  async reloadHistory() {
    await this.page.reload({ waitUntil: 'domcontentloaded', timeout: 120_000 });
    await this.openHistory();
  }

  /** "Rows per page" 100, so every lifecycle record is listed. */
  async showAllRows() {
    if (await this.pageLength.count()) {
      await this.pageLength.selectOption('100', { force: true }).catch(() => {});
      await this.page.waitForTimeout(300);
    }
  }

  // ---- Reading -------------------------------------------------------------

  /** The listed lifecycle records, top to bottom: [{ type, state, justification, dateUtc, dateText, user, iconTitle, controls }]. */
  async historyEntries() {
    return this.historyBodyRows.evaluateAll(rows => rows
      .filter(r => r.style.display !== 'none' && (r.offsetParent !== null || r.getClientRects().length))
      .map(r => {
        const td = [...r.querySelectorAll(':scope > td')];
        const dateCell = r.querySelector('td[data-order]');
        const icon = r.querySelector('.td-history-icon span[title]');
        const text = el => (el ? el.textContent.replace(/\s+/g, ' ').trim() : '');
        return {
          type: r.getAttribute('data-history-type') || '',
          state: text(td[1]),
          justification: text(td[2]),
          dateUtc: dateCell ? dateCell.getAttribute('data-order') : '',
          dateText: text(dateCell),
          user: text(r.querySelector('.message-avatar')),
          iconTitle: icon ? icon.getAttribute('title') : '',
          controls: r.querySelectorAll('button, a[href], input, select, textarea, [contenteditable="true"]').length,
        };
      }));
  }

  /** aria-sort of the Date header: 'descending' | 'ascending' | ''. */
  async dateSort() {
    return (await this.dateHeader.getAttribute('aria-sort').catch(() => '')) || '';
  }

  /** Clicks the Date header and waits until its sort changes. Returns the new sort and whether a request was sent. */
  async flipDateSort() {
    const before = await this.dateSort();
    let requested = false;
    const onRequest = r => { if (!/\.(js|css|png|svg|woff2?)(\?|$)|session\/extend|\/hubs\//i.test(r.url())) requested = true; };
    this.page.on('request', onRequest);
    try {
      await this.dateHeader.click();
      await this.page.waitForFunction(b => {
        const th = [...document.querySelectorAll('#status-history-table thead th')].find(t => t.textContent.trim() === 'Date');
        return th && (th.getAttribute('aria-sort') || '') !== b;
      }, before, { timeout: 10_000 }).catch(() => {});
      await this.page.waitForTimeout(1_000);
    } finally {
      this.page.off('request', onRequest);
    }
    return { sort: await this.dateSort(), requested };
  }

  /** Sorts by Date in `direction` ('descending' | 'ascending'), clicking at most twice. */
  async sortByDate(direction) {
    for (let i = 0; i < 2 && (await this.dateSort()) !== direction; i++) await this.flipDateSort();
    return this.dateSort();
  }

  /** View mode radios: [{ value, label, checked }] ([] on Projects and Work Items). */
  async viewModes() {
    return this.viewModeRadios.evaluateAll(rs => rs.map(r => ({
      value: r.value, checked: r.checked,
      label: ((document.querySelector(`label[for="${r.id}"]`) || {}).textContent || '').replace(/\s+/g, ' ').trim(),
    })));
  }

  /** Chooses the view mode 'Stage' | 'Status' | 'Both' (clicks its label like a user). */
  async chooseViewMode(value) {
    await this.page.locator(`#pane-history label[for="status-history-${value.toLowerCase()}"]`).click();
    await this.page.waitForFunction(v => document.querySelector(`#status-history-${v.toLowerCase()}`)?.checked, value, { timeout: 10_000 });
    await this.page.waitForTimeout(500);
  }

  /** True when the app showed its Access Denied page instead of the record. */
  async isAccessDenied() {
    return /AccessDenied/i.test(this.page.url()) || (await this.accessDeniedHeading.isVisible().catch(() => false));
  }

  /** Text of the main area (Access Denied explanation). */
  async mainText() {
    return ((await this.page.locator('main').first().innerText().catch(() => '')) || '').replace(/\s+/g, ' ').trim();
  }
}

module.exports = { LifecycleHistoryPage, HISTORY_PATHS: PATHS };
