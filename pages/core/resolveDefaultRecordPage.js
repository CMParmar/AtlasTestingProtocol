// Resolve Effective Default Record (use case 62203, module SETT): the default RowID of a list (ListRegistry) is resolved with the
// precedence User -> Account -> Global from CORE.DefaultSelection (docs/62203 Resolve Effective Default Record.md).
// Rules from BasePage apply: locators in the constructor, no assertions here.
//
// Sandbox (observed with the sandbox user):
//   - this use case has NO screen and NO endpoint of its own: GET /defaults/{id}, /Defaults, /DefaultSelection, /Setting/DefaultSelection,
//     /ListRegistry and /Core/DefaultSelection all answer 404; DefaultSelection / usysListRegistry are database tables
//   - the only visible result of a resolved default is a pre-selected value on a form:
//       Service Create     /Service/Create       #ServiceStatusIDF  "Deliverable Status" -> Active
//       Person Create      /Person/Create        radios #new_phone_phoneType_1..4 (shared name is not the id) (Fax, Landline, Mobile, VoIP) -> Mobile (#3)
//       Preferences        /Setting/Preferences  #prefLanguage, #prefTimeZone, radios Is24HourTimeFormat (value True / False)
//     lists with no default stay on the "Select" placeholder (value ""): Project Create #ProjectStatusIDF, #AccountIDF, #DefaultBillingTypeIDF
//   - the "default" radios of Deliverable Type (default_N, name DefaultBillingTypeId) belong to that record, not to DefaultSelection

const { BasePage } = require('../basePage');

class ResolveDefaultRecordPage extends BasePage {
  /** @param {import('@playwright/test').Page} page */
  constructor(page) {
    super(page);

    // ---- Service Create ------------------------------------------------------------------
    this.serviceStatus = page.locator('#ServiceStatusIDF');

    // ---- Person Create (phone type radios, caption read from the label) ------------------
    this.phoneTypes = page.locator('input[id^="new_phone_phoneType_"]');
    this.phoneTypeChecked = page.locator('input[id^="new_phone_phoneType_"]:checked');

    // ---- Project Create (lists with no default) ------------------------------------------
    this.projectStatus = page.locator('#ProjectStatusIDF');
    this.projectAccount = page.locator('#AccountIDF');
    this.projectBillingType = page.locator('#DefaultBillingTypeIDF');

    // ---- Preferences ---------------------------------------------------------------------
    this.language = page.locator('#prefLanguage');
    this.timeZone = page.locator('#prefTimeZone');
    this.timeFormats = page.locator('input[name="Is24HourTimeFormat"]');
    this.timeFormatChecked = page.locator('input[name="Is24HourTimeFormat"]:checked');
  }

  /** Opens a form that shows resolved defaults and waits for its first control. */
  async openForm(path, readyLocator) {
    await this.open(path);
    await readyLocator.first().waitFor({ state: 'attached', timeout: 30_000 });
  }

  /** HTTP status of a GET to a path (used to prove the use case has no screen / endpoint). */
  async statusOf(path) {
    const response = await this.page.goto(path, { waitUntil: 'domcontentloaded' });
    return response ? response.status() : 0;
  }

  /** Selected option of a <select>: { value, text, options: [texts] }. */
  async selected(select) {
    return select.evaluate(el => ({
      value: el.value,
      text: el.selectedIndex >= 0 ? el.options[el.selectedIndex].text.trim() : '',
      options: [...el.options].map(o => o.text.trim()),
    }));
  }

  /** Caption of the checked phone type radio, '' when none is checked. */
  async checkedPhoneType() {
    if (!(await this.phoneTypeChecked.count())) return '';
    const id = await this.phoneTypeChecked.first().getAttribute('id');
    return (await this.page.locator(`label[for="${id}"]`).first().innerText()).trim();
  }

  /** Captions of every phone type radio, in page order. */
  async phoneTypeCaptions() {
    return this.phoneTypes.evaluateAll(els => els.map(el => ((document.querySelector(`label[for="${el.id}"]`) || {}).innerText || '').trim()));
  }
}

module.exports = { ResolveDefaultRecordPage };
