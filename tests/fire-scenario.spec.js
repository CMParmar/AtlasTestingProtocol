// Fire Scenario (use case 62350, COMM): a triggered Scenario calls Xselera and the returned UI message is shown at once.
// Runs signed in (storageState) as USER_EMAIL. READ-ONLY: opens non-existent records and submits an empty Add Person form;
// nothing is created. Not automated (no UI): AF-1 missing / disabled Scenario, AF-2 / AF-3 Xselera failure after one retry,
// the Xeo staff notification, asynchronous channels -- see testData/fireScenarioData.js.

const { test, expect } = require('../fixtures/fixtures');
const { MODULE, ROUTE, ENTITY, ACCESS_DENIED_URL, TEXT, TECHNICAL, cases: c } = require('../testData/fireScenarioData');
const { tcDetails, tcTitle, applyAllureLabels, recordTestValues } = require('../utils/testCase');

test.describe('Fire Scenario (62350)', () => {
  // ---- AF-4 / MF-4: error scenario message for an unknown record ------------------
  for (const [tc, entity] of [[c.personUnknown, ENTITY.PERSON], [c.companyUnknown, ENTITY.COMPANY], [c.projectUnknown, ENTITY.PROJECT], [c.reportUnknown, ENTITY.REPORT]]) {
    test(tcTitle(tc), tcDetails(tc, MODULE), async ({ fireScenarioPage: p, page }, testInfo) => {
      await applyAllureLabels(tc, MODULE);
      await recordTestValues(testInfo, { 'Opened': `/${entity}/Edit/${ROUTE.UNKNOWN_ID}` });
      await p.openUnknownRecord(entity);
      await expect(page).toHaveURL(ACCESS_DENIED_URL);
      await expect(p.messageHeading).toHaveText(TEXT.heading);
      await expect(p.messageContainer).toContainText(TEXT.line1);
    });
  }

  test(tcTitle(c.messageStructure), tcDetails(c.messageStructure, MODULE), async ({ fireScenarioPage: p }) => {
    await applyAllureLabels(c.messageStructure, MODULE);
    await p.openUnknownRecord(ENTITY.PERSON);
    await expect(p.messageImage).toBeVisible();
    await expect(p.messageImage).toHaveAttribute('alt', TEXT.heading);
    expect(await p.messageHeadingText()).toBe(TEXT.heading);
    expect(await p.messageLines()).toEqual([TEXT.line1, TEXT.line2]);
  });

  test(tcTitle(c.noTechnicalDetails), tcDetails(c.noTechnicalDetails, MODULE), async ({ fireScenarioPage: p }) => {
    await applyAllureLabels(c.noTechnicalDetails, MODULE);
    await p.openUnknownRecord(ENTITY.PERSON);
    expect(await p.pageText()).not.toMatch(TECHNICAL);
  });

  // ---- MF-5 control returns to the application -------------------------------------
  test(tcTitle(c.appShellKept), tcDetails(c.appShellKept, MODULE), async ({ fireScenarioPage: p }) => {
    await applyAllureLabels(c.appShellKept, MODULE);
    await p.openUnknownRecord(ENTITY.COMPANY);
    await expect(p.sidebar).toBeVisible();
    await expect(p.userMenuIcon).toBeVisible();
  });

  test(tcTitle(c.continueAfter), tcDetails(c.continueAfter, MODULE), async ({ fireScenarioPage: p, page }) => {
    await applyAllureLabels(c.continueAfter, MODULE);
    await p.openUnknownRecord(ENTITY.PROJECT);
    await p.goToRecentlyViewed();
    await expect(page).toHaveURL(new RegExp(ROUTE.PROTECTED, 'i'));
    await expect(p.messageContainer).toHaveCount(0);
  });

  test(tcTitle(c.repeatable), tcDetails(c.repeatable, MODULE), async ({ fireScenarioPage: p }) => {
    await applyAllureLabels(c.repeatable, MODULE);
    await p.openUnknownRecord(ENTITY.PERSON);
    const first = await p.messageText();
    await p.openUnknownRecord(ENTITY.PERSON);
    expect(await p.messageText()).toBe(first);
  });

  test(tcTitle(c.reloadKeeps), tcDetails(c.reloadKeeps, MODULE), async ({ fireScenarioPage: p }) => {
    await applyAllureLabels(c.reloadKeeps, MODULE);
    await p.openUnknownRecord(ENTITY.PERSON);
    const before = await p.messageText();
    await p.reload();
    expect(await p.messageText()).toBe(before);
    expect(before).toMatch(/\S/);
  });

  test(tcTitle(c.directMessagePage), tcDetails(c.directMessagePage, MODULE), async ({ fireScenarioPage: p }) => {
    await applyAllureLabels(c.directMessagePage, MODULE);
    await p.openMessagePage();
    await expect(p.messageHeading).toHaveText(TEXT.heading);
    expect(await p.messageLines()).toEqual([TEXT.line1, TEXT.line2]);
  });

  // ---- MF-4 inline message returned for a form ---------------------------------------
  test(tcTitle(c.inlineMessage), tcDetails(c.inlineMessage, MODULE), async ({ fireScenarioPage: p, page }) => {
    await applyAllureLabels(c.inlineMessage, MODULE);
    await p.openAddPerson();
    await p.submitEmptyPerson();
    await expect(page).toHaveURL(new RegExp(ROUTE.ADD_PERSON, 'i'));
    expect(await p.inlineMessageText()).toBe(TEXT.inline);
  });

  test(tcTitle(c.inlineNoSave), tcDetails(c.inlineNoSave, MODULE), async ({ fireScenarioPage: p, page }) => {
    await applyAllureLabels(c.inlineNoSave, MODULE);
    await p.openAddPerson();
    await p.submitEmptyPerson();
    await expect(page).toHaveURL(new RegExp(`${ROUTE.ADD_PERSON}$`, 'i'));
    await expect(p.recordAddedMessage.filter({ hasText: /record has been added/i })).toHaveCount(0);
  });

  test(tcTitle(c.inlineClears), tcDetails(c.inlineClears, MODULE), async ({ fireScenarioPage: p }, testInfo) => {
    await applyAllureLabels(c.inlineClears, MODULE);
    await recordTestValues(testInfo, { 'First Name typed': 'Scenario' });
    await p.openAddPerson();
    await p.submitEmptyPerson();
    await p.firstName.fill('Scenario');
    await expect(p.firstName).toHaveValue('Scenario');
    await expect(p.addPersonButton).toBeEnabled();
  });
});
