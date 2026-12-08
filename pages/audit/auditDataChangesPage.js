// Audit Data Changes (62456, module CORE): every data change is written to CORE.ActivityLog (one per request) and
// CORE.AuditEntry (one per changed field). The only place the sandbox shows them is the "Audit" tab of a record
// (Person /Person/Edit/{id}, Company /Company/Edit/{id}). Sandbox (observed):
//   - Tab: main button.nav-link "Audit" -> .audit-control[data-control="Audit"].
//   - One .audit-group per ActivityLog, newest first: header "Date: MM/DD/YYYY hh:mm:ss AM|PM changed by <user>" (.mb-2) and a
//     table.audit-changes-table (DataTables) Field | Old Value | New Value | Action, sorted by Field ascending, 10 rows per page
//     (the "Rows per page" select and the pager only appear when the group has more than 10 rows).
//   - Actions seen: Added (insert, old value empty), Updated, SoftDelete (Archive), Restore. Archive: Actions menu
//     (#actionsDropdown) -> #ddlActionArchive (no confirmation); an archived record shows .js-archived-banner with
//     #btnArchiveRestore. Archive / Restore write one row: ArchivedAtUtc (SoftDelete: new = timestamp; Restore: old = timestamp).
// Locators sit in the constructor; methods act or return values and make no assertions (the spec asserts).

const { expect } = require('@playwright/test');
const { BasePage } = require('../basePage');
const { BaseEntityRecordPage } = require('../core/baseEntityRecordPage');

class AuditDataChangesPage extends BasePage {
  /** @param {import('@playwright/test').Page} page */
  constructor(page) {
    super(page);
    this.record = new BaseEntityRecordPage(page);   // seed / gotoEdit / typeInto / save / openAudit (Person + Company forms)
    this.person = this.record.person;
    this.company = this.record.company;

    // ---- Audit tab ----
    this.auditTab = page.locator('main button.nav-link', { hasText: 'Audit' }).filter({ visible: true }).first();
    this.auditPane = this.record.auditPane;
    this.auditGroups = page.locator('main .audit-group');
    this.editControls = page.locator('main .audit-control').locator('input:not([type="hidden"]):not(.dt-input), textarea, button:not(.page-link), a.btn, [contenteditable="true"]');

    // ---- Archive / Restore ----
    this.actionsMenu = page.locator('#actionsDropdown');
    this.archiveAction = page.locator('#ddlActionArchive');
    this.archivedBanner = page.locator('.js-archived-banner');
    this.restoreButton = page.locator('#btnArchiveRestore');
  }

  // ---- Audit tab ----

  /** Opens the Audit tab of the open record and waits for its first group. */
  async openAudit() {
    await this.record.openAudit();
  }

  /** Opens the record and its Audit tab. */
  async openRecordAudit(name, id) {
    await this.record.gotoEdit(name, id);
    await this.openAudit();
  }

  /** Number of audit groups (= ActivityLog rows of the record) shown now. */
  async groupCount() {
    return this.auditGroups.count();
  }

  /**
   * Every group, newest first: [{ header, date, user, rows: [{ field, oldValue, newValue, action }] }].
   * Shows every row of a group first when the group has more than one page ("Rows per page" -> 100).
   */
  async groups() {
    const n = await this.auditGroups.count();
    for (let i = 0; i < n; i++) await this.showAllRows(i);
    return this.auditGroups.evaluateAll(gs => gs.map(g => {
      const header = (g.querySelector('.mb-2') || g).textContent.replace(/\s+/g, ' ').trim();
      const m = header.match(/Date:\s*(.*?)\s+changed by\s+(.*)$/i) || [];
      const rows = [...g.querySelectorAll('tbody tr')].filter(tr => !tr.querySelector('td.dt-empty')).map(tr => {
        const c = [...tr.querySelectorAll('td')].map(td => td.textContent.replace(/\s+/g, ' ').trim());
        return { field: c[0] || '', oldValue: c[1] || '', newValue: c[2] || '', action: c[3] || '' };
      });
      return { header, date: m[1] || '', user: m[2] || '', rows };
    }));
  }

  /** Rows of one group as shown on its current page. */
  async pageRows(index = 0) {
    return this.auditGroups.nth(index).locator('tbody tr').evaluateAll(trs => trs.map(tr => {
      const c = [...tr.querySelectorAll('td')].map(td => td.textContent.replace(/\s+/g, ' ').trim());
      return { field: c[0] || '', oldValue: c[1] || '', newValue: c[2] || '', action: c[3] || '' };
    }));
  }

  /** Sets the group's "Rows per page" to 100 when the select is shown (groups of 10 rows or fewer have none). */
  async showAllRows(index = 0) {
    const select = this.auditGroups.nth(index).locator('select.form-select').first();
    if (await select.isVisible().catch(() => false)) {
      await select.selectOption('100');
      await this.page.waitForTimeout(300);
    }
  }

  /** "Rows per page" choices of a group ([] when the group has no such select). */
  rowsPerPageOptions(index = 0) {
    return this.auditGroups.nth(index).locator('select.form-select option').allInnerTexts();
  }

  /** Pager "Next" of a group (only present when the group has more than one page). */
  nextPage(index = 0) {
    return this.auditGroups.nth(index).locator('.page-link.next');
  }

  /** Clicks the Field column header of a group (inverts its sort). */
  async sortByField(index = 0) {
    await this.auditGroups.nth(index).locator('thead th').first().locator('.dt-column-title').click();
  }

  /** Field names of one group as shown on its current page, top to bottom. */
  async fieldOrder(index = 0) {
    return (await this.pageRows(index)).map(r => r.field);
  }

  /** aria-sort of the group's Field header ("ascending" | "descending"). */
  async fieldSort(index = 0) {
    return this.auditGroups.nth(index).locator('thead th').first().getAttribute('aria-sort');
  }

  // ---- changing a record ----

  /** Edits the given Person fields (keys of PersonEditPage: firstName, middleName, lastName, handle, email) and saves. */
  async updatePerson(values) {
    await this.person.updateForm(values);
    for (const key of Object.keys(values)) await this.person[key].press('Tab');
    await this.person.save();
  }

  /** Types an invalid e-mail and clicks Save; waits for the app's answer (saved or validation message). */
  async tryUpdatePersonEmail(value, expectedMessage) {
    await this.record.typeInto(this.person.email, value);
    return this.person.trySave(expectedMessage);
  }

  // ---- Archive / Restore (SoftDelete / Restore actions) ----

  /** Person Actions -> Archive. The app archives at once and reloads the record page. */
  async archive() {
    await this.actionsMenu.click();
    await this.archiveAction.click();
    await expect(this.archivedBanner, 'archived banner').toBeVisible({ timeout: 30_000 });
  }

  /** Restore button of the archived banner. */
  async restore() {
    await this.restoreButton.click();
    await expect(this.archivedBanner, 'archived banner gone').toBeHidden({ timeout: 30_000 });
  }

  /** Today as the Audit headers print it (MM/DD/YYYY, browser's local date). */
  async todayAsShown() {
    return this.page.evaluate(() => {
      const d = new Date();
      const p = n => String(n).padStart(2, '0');
      return `${p(d.getMonth() + 1)}/${p(d.getDate())}/${d.getFullYear()}`;
    });
  }
}

module.exports = { AuditDataChangesPage };
