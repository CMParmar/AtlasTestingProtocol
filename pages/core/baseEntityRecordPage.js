// Base Add, View or Update Entity Record (62382): the behaviour every entity detail page shares - Add / Edit mode,
// read-only fields, dirty-record tracking, Save, audit entries (62456), Recently Viewed and the Audit tab.
// The entity-specific forms are the verified Person / Company page objects (composed here, not copied), so the same
// flows run on any entity registered in ENTITIES. Rules from BasePage apply: locators in the constructor, no assertions.

const { expect } = require('@playwright/test');
const { BasePage } = require('../basePage');
const { PersonEditPage } = require('../person/personEditPage');
const { CompanyEditPage } = require('../company/companyEditPage');

/** Entities the base behaviour is exercised on. `edit` is the record page, `field` a text field every record has. */
const ENTITIES = {
  Person: { createPath: '/Person/Create', editRe: /\/Person\/Edit\/(\d+)/, editPath: id => `/Person/Edit/${id}`, field: 'LastName', saveKey: 'person' },
  Company: { createPath: '/Company/Create', editRe: /\/Company\/Edit\/(\d+)/, editPath: id => `/Company/Edit/${id}`, field: 'LegalName', saveKey: 'company' },
};

class BaseEntityRecordPage extends BasePage {
  constructor(page) {
    super(page);
    this.person = new PersonEditPage(page);
    this.company = new CompanyEditPage(page);

    // ---- Audit tab (CORE.AuditEntry, 62456): one .audit-group per save ("Date: ... changed by <user>") + a Field / Old / New / Action table ----
    this.auditPane = page.locator('main .audit-control').filter({ visible: true }).first();   // pane id differs per entity (#pane-audit on Person)
    this.auditGroups = page.locator('main .audit-group');
    this.auditRows = page.locator('main table.audit-changes-table tbody tr').filter({ hasNot: page.locator('td.dt-empty') });
    // ---- success alert after Save (CORE-2) ----
    this.successAlert = page.locator('.alert-success').filter({ visible: true }).first();
    // ---- unsaved-changes modal (CORE-1) ----
    this.dirtyModalBody = this.dirtyModal.locator('.modal-body');
  }

  /** The page object of an entity ("Person" | "Company"). */
  entity(name) {
    return name === 'Company' ? this.company : this.person;
  }

  /** Creates a record of `name` from `data` and returns { url, id } (Add mode, MF-4 insert). */
  async seed(name, data) {
    return name === 'Company' ? this.company.createCompany(data) : this.person.createPerson(data);
  }

  /** Opens the record and lets the page finish loading: dirty tracking only sees edits made after its scripts have initialised. */
  async gotoEdit(name, id) {
    await this.entity(name).gotoEdit(id);
    await this.page.waitForLoadState('load').catch(() => {});
    await this.page.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => {});
    await this.page.waitForTimeout(1_000);
  }

  /** The text field every record of the entity has (Person: Last Name, Company: Legal Name). */
  fieldOf(name) {
    return name === 'Company' ? this.company.legalName : this.person.lastName;
  }

  saveButtonOf(name) {
    return this.entity(name).saveButton;
  }

  async save(name) {
    await this.entity(name).save();
  }

  // ---- fields (MF-1) ----

  /** Ids of the visible text inputs / selects / textareas of the form. */
  async visibleFieldIds() {
    return this.page.locator('main input, main select, main textarea').evaluateAll(els => els
      .filter(e => e.offsetParent && e.type !== 'hidden' && e.id && !/^(dt-length|new_phone|Addresses_)/.test(e.id))
      .map(e => e.id));
  }

  /** Ids of the visible fields that are read-only or disabled (isReadOnly = 1). */
  async readOnlyFieldIds() {
    return this.page.locator('main input, main select, main textarea').evaluateAll(els => els
      .filter(e => e.offsetParent && e.type !== 'hidden' && e.id && (e.readOnly || e.disabled) && !/^(dt-length|new_phone|Addresses_)/.test(e.id))
      .map(e => e.id));
  }

  /** Types into a field the way a user does (fires input / change so dirty tracking sees it). */
  async typeInto(locator, value) {
    await locator.fill(value);
    await locator.press('Tab');
  }

  // ---- Audit tab (MF-4) ----

  async openAudit() {
    await this.tab('Audit').click();
    await this.auditPane.waitFor({ state: 'visible' });
    await expect(this.auditRows.first(), 'audit rows loaded').toBeVisible({ timeout: 20_000 });
  }

  /** Every audit row of the tab: [{ field, oldValue, newValue, action }] (all pages of the table are not read: first page only). */
  async auditEntries() {
    return this.auditRows.evaluateAll(trs => trs.map(tr => {
      const c = [...tr.querySelectorAll('td')].map(td => td.textContent.replace(/\s+/g, ' ').trim());
      return { field: c[0] || '', oldValue: c[1] || '', newValue: c[2] || '', action: c[3] || '' };
    }));
  }

  /** "Date: ... changed by <user>" headers, newest first. */
  async auditHeaders() {
    return this.auditGroups.evaluateAll(gs => gs.map(g => (g.querySelector('.mb-2') || g).textContent.replace(/\s+/g, ' ').trim()));
  }

  // ---- Recently Viewed (MF-5) ----

  /** Record links of the user's Recently Viewed list, newest first, read from /RecentlyViewed with the session cookies. */
  async recentlyViewedHrefs() {
    const res = await this.page.context().request.get('/RecentlyViewed');
    const html = await res.text();
    return [...html.matchAll(/href="(\/[A-Za-z]+\/Edit\/\d+)"/g)].map(m => m[1]);
  }

  // ---- dirty-record tracking (MF-2, MF-7) ----

  /** Clicks a sidebar link and returns the CORE-1 text when the app's warning modal appears ('' when it does not). */
  async dirtyWarningText() {
    await this.leaveLink.click();
    const shown = await this.dirtyModal.waitFor({ state: 'visible', timeout: 8_000 }).then(() => true, () => false);
    return shown ? (await this.dirtyModalBody.innerText()).replace(/\s+/g, ' ').trim() : '';
  }

  async cancelWarning() {
    const button = this.dirtyModal.locator('.modal-footer [data-action="cancel"]');
    await expect(async () => {
      if (await this.dirtyModal.isVisible()) await button.click({ timeout: 3_000 });
      await expect(this.dirtyModal).toBeHidden({ timeout: 3_000 });
    }).toPass({ timeout: 20_000 });
  }

  async continueWithoutSaving() {
    await this.dirtyModal.locator('.modal-footer [data-action="continue"]').click();
  }
}

module.exports = { BaseEntityRecordPage, ENTITIES };
