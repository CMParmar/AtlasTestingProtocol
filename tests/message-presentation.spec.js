const { test, expect } = require('../fixtures/fixtures');
const { MODULE, TEXT, messageCases: c } = require('../testData/messagePresentationData');
const { tcDetails, tcTitle, applyAllureLabels, knownDefectFor, recordTestValues, recordCreated, recordUrl } = require('../utils/testCase');

/**
 * 62727 User-Facing Message Presentation Standard - observed on the Report screens (/Report/Edit/{id}).
 *
 *   TC_MSG_001 - 008  modal dialogs: title / body / actions, dismiss action, backdrop, blocking, focus, never stacked
 *   TC_MSG_009 - 011  routine success: not a modal, readable without colour, transient (toast behaviour)
 *
 * Not automated (cannot be reached in the sandbox): push notifications, snackbars, business rule override prompts
 * and the Ok-only "Draft Cannot Be Abandoned" dialog.
 * Every test builds its own report first (testData/messagePresentationData.js). ONE WORKER, in file order. NO CLEANUP.
 */

const allCases = Object.fromEntries(Object.values(c).map(tc => [tc.id, tc]));
const historyText = s => (s.history.length ? s.history.join(' > ') : 'draft only');

test.describe('Message Presentation Standard (62727)', () => {
  test.describe.configure({ mode: 'default', timeout: 600_000 });
  test.beforeEach(async ({}, testInfo) => knownDefectFor(testInfo, allCases));

  /** Builds the test's report (Create Report -> query -> version history) and opens it. */
  async function start(mp, testInfo, tc) {
    await applyAllureLabels(tc, MODULE);
    const s = tc.seed;
    await recordTestValues(testInfo, { 'Report Name': s.reportName, Setup: historyText(s) });
    const record = await mp.createReport(s);
    const [draft] = await mp.cards();
    expect(await mp.defineQuery(record.id, draft.versionId, s.sql), 'Setup: query saved').toBe('Query saved.');
    for (const action of s.history) {
      await mp.openReport(record.id);
      if (action === 'publish') {
        expect((await mp.publishDisplayed()).message, 'Setup: published').toMatch(/published/i);
      } else {
        await mp.openCreateDraft();
        await mp.confirmCreateDraft();
      }
    }
    const cards = await mp.reloadCards(record.id);
    await recordCreated(testInfo, MODULE, tc, {
      reportName: s.reportName, description: s.description, keywords: s.keywords, setup: historyText(s),
      versionStatus: mp.constructor.summary(cards), versionNumber: String(cards[cards.length - 1].number),
    }, record);
    await recordUrl(testInfo, record.url, `Report #${record.id}`);
    await mp.openReport(record.id);
    return record;
  }

  /** The "title / body / primary action / dismiss action" rules of the Modal Dialog pattern. */
  function expectModalShape(info, { primary }) {
    expect(info.title, 'title').toMatch(/\S/);
    expect(info.body, 'body').toMatch(/\S/);
    expect(info.actions.length, `actions: ${info.actions.join(' | ')}`).toBeGreaterThanOrEqual(2);
    expect(info.actions.some(a => primary.test(a)), `primary action with a clear caption (${info.actions.join(' | ')})`).toBe(true);
    expect(info.hasDismiss, `a cancel / dismiss action (${info.actions.join(' | ')})`).toBe(true);
    expect(info.backdrop, 'the dialog sits above the page on a backdrop').toBeGreaterThan(0);
  }

  // ================================================================== modal dialogs
  test(tcTitle(c.abandonModal), tcDetails(c.abandonModal, MODULE), async ({ messagePresentationPage: mp }, testInfo) => {
    await start(mp, testInfo, c.abandonModal);
    const info = await mp.dialogInfo(await mp.openAbandon().then(i => i.modal));
    expectModalShape(info, { primary: /abandon|continue|confirm|yes/i });
    expect(await mp.modalCount(), 'one dialog').toBe(1);
  });

  test(tcTitle(c.deleteModal), tcDetails(c.deleteModal, MODULE), async ({ messagePresentationPage: mp }, testInfo) => {
    await start(mp, testInfo, c.deleteModal);
    const info = await mp.dialogInfo((await mp.openDelete()).modal);
    expectModalShape(info, { primary: /delete|continue|confirm|yes/i });
    expect(await mp.modalCount(), 'one dialog').toBe(1);
  });

  test(tcTitle(c.publishModal), tcDetails(c.publishModal, MODULE), async ({ messagePresentationPage: mp }, testInfo) => {
    await start(mp, testInfo, c.publishModal);
    await mp.pressPublishDisplayed();
    const info = await mp.dialogInfo(mp.publishDraftModal);
    expectModalShape(info, { primary: /publish|continue|confirm|yes/i });
    expect(await mp.modalCount(), 'one dialog').toBe(1);
  });

  test(tcTitle(c.draftModal), tcDetails(c.draftModal, MODULE), async ({ messagePresentationPage: mp }, testInfo) => {
    await start(mp, testInfo, c.draftModal);
    await mp.openCreateDraft();
    const info = await mp.dialogInfo(mp.createDraftModal);
    expectModalShape(info, { primary: /continue|edit|confirm|yes/i });
    expect(await mp.modalCount(), 'one dialog').toBe(1);
  });

  test(tcTitle(c.keyModal), tcDetails(c.keyModal, MODULE), async ({ messagePresentationPage: mp }, testInfo) => {
    await start(mp, testInfo, c.keyModal);
    await mp.fill({ reportKey: `PWMSG${Date.now()}` });
    await mp.clickSave();
    const info = await mp.dialogInfo(mp.keyModal);
    expect(info.title).toBe(TEXT.keyTitle);
    expectModalShape(info, { primary: /save|continue|confirm|yes/i });
    expect(await mp.modalCount(), 'one dialog').toBe(1);
    await mp.keyGoBack.click(); // nothing is saved
  });

  test(tcTitle(c.modalBlocks), tcDetails(c.modalBlocks, MODULE), async ({ messagePresentationPage: mp }, testInfo) => {
    await start(mp, testInfo, c.modalBlocks);
    await mp.openAbandon();
    expect(await mp.blocksPage(mp.tabButton('All Versions')), 'the tab behind the dialog cannot be clicked').toBe(true);
    expect(await mp.blocksPage(mp.saveButton), 'Save behind the dialog cannot be clicked').toBe(true);
  });

  test(tcTitle(c.modalFocus), tcDetails(c.modalFocus, MODULE), async ({ messagePresentationPage: mp, page }, testInfo) => {
    await start(mp, testInfo, c.modalFocus);
    const { modal } = await mp.openAbandon();
    const info = await mp.dialogInfo(modal);
    expect(info.focusInside, 'focus moves into the dialog when it opens').toBe(true);
    expect(info.role === 'dialog' || info.ariaModal === 'true', `dialog exposed to assistive technology (role="${info.role}", aria-modal="${info.ariaModal}")`).toBe(true);
    await mp.dismiss(modal);
    const stillInside = await modal.evaluate(m => m.contains(document.activeElement));
    expect(stillInside, 'focus leaves the closed dialog').toBe(false);
    await expect(page.locator('body')).toBeVisible();
  });

  test(tcTitle(c.modalDismiss), tcDetails(c.modalDismiss, MODULE), async ({ messagePresentationPage: mp }, testInfo) => {
    await start(mp, testInfo, c.modalDismiss);
    const { modal } = await mp.openAbandon();
    expect(await mp.modalCount(), 'exactly one blocking dialog while open').toBe(1);
    await mp.dismiss(modal);
    expect(await mp.modalCount(), 'no dialog after Go Back').toBe(0);
    await expect(mp.backdrop, 'backdrop removed').toHaveCount(0);
  });

  // ================================================================== routine success
  /** Edits the keywords and saves; returns once the success message is visible. */
  async function saveOnce(mp) {
    await mp.fill({ keywords: `${Date.now()} presentation` });
    await mp.clickSave();
    await expect(mp.successFlash, 'save answers with a success message').toBeVisible({ timeout: 60_000 });
  }

  test(tcTitle(c.saveNotModal), tcDetails(c.saveNotModal, MODULE), async ({ messagePresentationPage: mp }, testInfo) => {
    await start(mp, testInfo, c.saveNotModal);
    await saveOnce(mp);
    expect(await mp.modalCount(), 'no dialog for a routine success').toBe(0);
    expect((await mp.passiveMessage()).text).toContain(TEXT.saved);
    expect(await mp.blocksPage(mp.tabButton('All Versions')), 'the page stays usable').toBe(false);
  });

  test(tcTitle(c.saveReadable), tcDetails(c.saveReadable, MODULE), async ({ messagePresentationPage: mp }, testInfo) => {
    await start(mp, testInfo, c.saveReadable);
    await saveOnce(mp);
    const m = await mp.passiveMessage();
    expect(m.text, 'message carries text, not only colour').toMatch(/\S{3,}/);
    expect(['alert', 'status'].includes(m.role) || m.live !== '', `exposed to assistive technology (role="${m.role}", aria-live="${m.live}")`).toBe(true);
  });

  test(tcTitle(c.saveTransient), tcDetails(c.saveTransient, MODULE), async ({ messagePresentationPage: mp }, testInfo) => {
    await start(mp, testInfo, c.saveTransient);
    await saveOnce(mp);
    const seconds = await mp.lifetimeSeconds(TEXT.toastMaxSeconds * 1000);
    testInfo.annotations.push({ type: 'Observed', description: seconds === null ? `still visible after ${TEXT.toastMaxSeconds}s` : `disappeared after ${seconds}s` });
    expect(seconds, `a routine success message disappears on its own (still visible after ${TEXT.toastMaxSeconds}s)`).not.toBeNull();
  });
});
