// Page object for Fire Scenario (use case 62350, module COMM): what the user SEES when a Scenario fires and Xselera returns a
// UI message -- the formatted error message of an error scenario (AF-4: unknown / forbidden record -> "Access Denied" page)
// and an inline message returned on a form (Add Person, no name / email). Locators were taken from the live sandbox pages.
// Rules from BasePage apply: locators in the constructor, no assertions here -- methods act or return values; the spec asserts.

const { BasePage } = require('../basePage');
const { ROUTE } = require('../../testData/fireScenarioData');

const clean = s => (s || '').replace(/\s+/g, ' ').trim();

class FireScenarioPage extends BasePage {
  /** @param {import('@playwright/test').Page} page */
  constructor(page) {
    super(page);

    // ---- Error message page (Access Denied) --------------------------
    this.messageContainer = page.locator('.access-denied-container');
    this.messageImage = this.messageContainer.locator('img');
    this.messageHeading = this.messageContainer.locator('h2.text-primary');
    this.messageParagraphs = this.messageContainer.locator('p');

    // ---- App shell that must stay usable after the message -----------
    this.sidebar = page.locator('aside.sidebar');
    this.sandboxBannerText = page.locator('.env-sandbox-banner');

    // ---- Inline message on Add Person (/Person/Create) ---------------
    this.firstName = page.locator('#FirstName');
    this.lastName = page.locator('#LastName');
    this.email = page.locator('#PrimaryEmail');
    this.addPersonButton = page.locator('main button[type="submit"].btn-primary').first();   // by type: the caption is localized per user
    this.inlineMessage = page.locator('span.field-validation-error').filter({ hasText: /\S/ });
    // -----------------------------------------------------------------
  }

  /** Opens a record that does not exist for this user (fires the error scenario) and waits for the message page. */
  async openUnknownRecord(entity, id = ROUTE.UNKNOWN_ID) {
    await this.openRecord(`/${entity}/Edit/${id}`);
    await this.messageContainer.waitFor({ state: 'visible' });
  }

  async openMessagePage() {
    await this.open(ROUTE.ACCESS_DENIED);
    await this.messageContainer.waitFor({ state: 'visible' });
  }

  async reload() {
    await this.page.reload({ waitUntil: 'domcontentloaded' });
    await this.messageContainer.waitFor({ state: 'visible' });
  }

  async openAddPerson() {
    await this.open(ROUTE.ADD_PERSON);
    await this.addPersonButton.waitFor({ state: 'visible' });
  }

  /** Submits the empty Add Person form and waits for the message returned for it. */
  async submitEmptyPerson() {
    await this.addPersonButton.click();
    await this.inlineMessage.first().waitFor({ state: 'visible' });
  }

  async messageHeadingText() {
    return clean(await this.messageHeading.innerText());
  }

  /** The explanatory lines under the heading, trimmed. */
  async messageLines() {
    return (await this.messageParagraphs.allInnerTexts()).map(clean).filter(Boolean);
  }

  /** All text of the message block (heading + lines) in one string. */
  async messageText() {
    return clean(await this.messageContainer.innerText());
  }

  async inlineMessageText() {
    return clean(await this.inlineMessage.first().innerText());
  }

  /** Visible text of the whole page, used to prove no technical details leak into the message. */
  async pageText() {
    return clean(await this.page.locator('body').innerText());
  }

  /** Follows a sidebar link back into the application (the initiating flow continues after the message). */
  async goToRecentlyViewed() {
    await this.open(ROUTE.PROTECTED);
    await this.userMenuIcon.waitFor({ state: 'visible' });
  }
}

module.exports = { FireScenarioPage };
