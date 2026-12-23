const { expect } = require('@playwright/test');

/**
 * "+ Add Phone Number" slide-out drawer (shared by Person and Company forms).
 * The drawer clones the hidden template, so live fields carry a "slideout_" id prefix.
 */
class PhoneDrawer {
  /** @param {import('@playwright/test').Page} page */
  constructor(page) {
    this.page = page;
    // on a saved record that already has a phone the button reads "+ Add another phone number"
    this.openButton = page.locator('button.add-phone-btn').filter({ visible: true }).first();   // by class: the caption is localized per user
    this.numberInput = page.locator('#slideout_new_phone_numberRaw');
    this.continueButton = page.locator('#slideout_new_phone_continue_btn');
    this.extensionInput = page.locator('#slideout_new_phone_extension');
    this.countrySelect = page.locator('#slideout_new_phone_countryId');   // hidden <select> behind Select2
    this.error = page.locator('#slideout_new_phone_error');                // parser / length message of the drawer
  }

  /** Opens the drawer (retries: the click can land before the page script binds the handler). */
  async open() {
    await expect(async () => {
      if (!(await this.numberInput.isVisible())) await this.openButton.click();
      await expect(this.numberInput).toBeVisible({ timeout: 2_000 });
    }).toPass({ timeout: 20_000 });
  }

  /** Picks the country by ISO alpha-2 (Select2 is driven through jQuery so the app's change handler runs). */
  async selectCountry(iso) {
    await this.countrySelect.evaluate((el, code) => {
      const opt = [...el.options].find(o => o.dataset.iso === code);
      if (!opt) throw new Error(`country ${code} is not in the drawer's list`);
      const $ = window.jQuery;
      if ($) $(el).val(opt.value).trigger('change');
      else { el.value = opt.value; el.dispatchEvent(new Event('change', { bubbles: true })); }
    }, iso);
  }

  /** ISO alpha-2 of the country selected in the drawer. */
  async selectedCountryIso() {
    return this.countrySelect.evaluate(el => el.options[el.selectedIndex]?.dataset.iso || '');
  }

  /**
   * Every phone the form carries, from its PhoneNumbers[i].* inputs (the values posted on save and rendered
   * back on /Person/Edit/{id}). PhoneTypeIDF is the checked radio.
   */
  async formPhones() {
    return this.page.evaluate(() => {
      const rows = {};
      for (const el of document.querySelectorAll('form [name^="PhoneNumbers["]')) {
        const [, i, field] = el.name.match(/^PhoneNumbers\[(\d+)\]\.(\w+)$/) || [];
        if (!field) continue;
        const row = (rows[i] ||= { index: Number(i) });
        if (el.type === 'radio') { if (el.checked) row[field] = el.value; }
        else if (el.type === 'checkbox') row[field] = el.checked;
        else row[field] = el.value;
      }
      return Object.values(rows).filter(r => String(r.IsDeleted) !== 'true').sort((a, b) => a.index - b.index);
    });
  }

  typeOption(type) {
    // radios are visually hidden Bootstrap .btn-check inputs - click their label
    // the radio ids are numbered (_1.._4), so the label is picked by its text
    return this.page.locator('label[for^="slideout_new_phone_phoneType_"]').filter({ hasText: new RegExp(`^\\s*${type}\\s*$`, 'i') });
  }

  /** Text of the phone as copied back to the main form ("+1 2025550143"). */
  addedPhone(number) {
    return this.page.locator('form').getByText(number.replace(/\D/g, '') || number).first();
  }

  /** Opens the drawer, fills it and clicks Continue - no assertion on the outcome. */
  async fillAndContinue(phone) {
    await this.open();
    // on a slow page the drawer script can reset the field after the fill ("Phone number is required"): fill until it sticks
    // (only for numbers with digits: the negative tests type empty / non-numeric input on purpose, which the field rejects)
    await expect(async () => {
      await this.numberInput.fill(phone.number);
      if (/\d/.test(phone.number)) await expect(this.numberInput).toHaveValue(/\d/, { timeout: 1_500 });
    }).toPass({ timeout: 15_000 });
    await this.typeOption(phone.type || 'Mobile').click();
    // the Ext. field is shown for Landline / VoIP only (choosing another type clears it), so fill it after the type
    if (phone.extension !== undefined) await this.extensionInput.fill(phone.extension);
    // the number is parsed with the selected country (DefaultCountry when none is given). Picking it after the number:
    // a country change re-validates at once, and on an empty field that check races the typing ("Phone number is required.")
    if (phone.country) {
      await this.selectCountry(phone.country);
      await expect(this.continueButton).toBeEnabled({ timeout: 10_000 }).catch(() => {});   // stays disabled if still invalid
    }
    await clickContinue(this.continueButton);
  }

  /** @param {{ number: string, type?: 'Mobile'|'Landline'|'Fax'|'VoIP', country?: string, extension?: string }} phone */
  async add(phone) {
    await this.fillAndContinue(phone);
    await expect(this.addedPhone(phone.number)).toBeVisible();
  }
}

/**
 * Clicks a drawer's Continue button. The app sometimes validates as you type and disables
 * Continue for invalid input - that is already a rejection, so a disabled button is not an error.
 */
async function clickContinue(button) {
  try {
    await button.click({ timeout: 5_000 });
  } catch (e) {
    if (await button.isDisabled()) return;
    throw e;
  }
}

module.exports = { PhoneDrawer, clickContinue };
