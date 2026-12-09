const { test, expect } = require('../fixtures/fixtures');
const { MODULE, MISSING_PATHS, PATHS, EXPECTED, redCases: c, notAutomated: na } = require('../testData/resolveDefaultRecordData');
const { tcDetails, tcTitle, applyAllureLabels } = require('../utils/testCase');

/**
 * Use case 62203 - Resolve Effective Default Record (module SETT). The use case has no screen or endpoint: the effective default
 * (User -> Account -> Global from DefaultSelection) is only visible as the value a form pre-selects.
 *
 * 6 automated cases (TC_RED_001 - TC_RED_006, read-only): the routes do not exist, Deliverable Status / Phone Type / Preferences show
 * their resolved default, lists without a default stay on "Select", and the answer is the same on every read.
 * Not automated (12 cases, TC_RED_007 - TC_RED_018, reasons in testData/resolveDefaultRecordData.js): precedence, the REST contract,
 * validation, conflicts, stale rows, guardrails, bulk import, delete / cache and the permission.
 *
 * Nothing is created: no cleanup needed. Runs in parallel (every case only reads).
 */

test.describe('Settings - Resolve Effective Default Record (62203)', () => {
  // ================================================================== out of scope today
  test(tcTitle(c.noEndpoint), tcDetails(c.noEndpoint, MODULE), async ({ resolveDefaultRecordPage: red }) => {
    await applyAllureLabels(c.noEndpoint, MODULE);
    for (const path of MISSING_PATHS) {
      await test.step(`${path} does not exist`, async () => {
        expect(await red.statusOf(path), `${path} status`).toBe(404);
      });
    }
  });

  // ================================================================== MF-2 / MF-3 resolved defaults
  test(tcTitle(c.serviceStatusDefault), tcDetails(c.serviceStatusDefault, MODULE), async ({ resolveDefaultRecordPage: red }) => {
    await applyAllureLabels(c.serviceStatusDefault, MODULE);
    await red.openForm(PATHS.serviceCreate, red.serviceStatus);
    const status = await red.selected(red.serviceStatus);
    await test.step('Deliverable Status is pre-selected', async () => {
      expect(status.text, 'Deliverable Status').toBe(EXPECTED.serviceStatus);
    });
    await test.step('The other statuses are still offered', async () => {
      expect(status.options.length, 'status options').toBeGreaterThan(2);
      expect(status.options, 'status options').toContain(EXPECTED.serviceStatus);
    });
  });

  test(tcTitle(c.phoneTypeDefault), tcDetails(c.phoneTypeDefault, MODULE), async ({ resolveDefaultRecordPage: red }) => {
    await applyAllureLabels(c.phoneTypeDefault, MODULE);
    await red.openForm(PATHS.personCreate, red.phoneTypes);
    await test.step('Fax, Landline, Mobile and VoIP are offered', async () => {
      expect(await red.phoneTypeCaptions(), 'phone types').toEqual(EXPECTED.phoneTypes);
    });
    await test.step('Exactly one is checked: Mobile', async () => {
      await expect(red.phoneTypeChecked, 'checked phone types').toHaveCount(1);
      expect(await red.checkedPhoneType(), 'checked phone type').toBe(EXPECTED.phoneType);
    });
  });

  test(tcTitle(c.preferencesDefaults), tcDetails(c.preferencesDefaults, MODULE), async ({ resolveDefaultRecordPage: red }) => {
    await applyAllureLabels(c.preferencesDefaults, MODULE);
    await red.openForm(PATHS.preferences, red.language);
    for (const [label, select] of [['Language', red.language], ['Time zone', red.timeZone]]) {
      await test.step(`${label} shows a value from its list`, async () => {
        const chosen = await red.selected(select);
        expect(chosen.text, `${label} selected`).not.toBe('');
        expect(chosen.options, `${label} options`).toContain(chosen.text);
      });
    }
    await test.step('Exactly one time format is checked', async () => {
      await expect(red.timeFormats, 'time-format choices').toHaveCount(2);
      await expect(red.timeFormatChecked, 'checked time formats').toHaveCount(1);
    });
  });

  // ================================================================== A3-1 no default
  test(tcTitle(c.noDefaultPlaceholder), tcDetails(c.noDefaultPlaceholder, MODULE), async ({ resolveDefaultRecordPage: red }) => {
    await applyAllureLabels(c.noDefaultPlaceholder, MODULE);
    await red.openForm(PATHS.projectCreate, red.projectStatus);
    for (const [label, select] of [['Account', red.projectAccount], ['Project Status', red.projectStatus], ['Default Billing Type', red.projectBillingType]]) {
      await test.step(`${label} has no default`, async () => {
        expect((await red.selected(select)).value, `${label} value`).toBe(EXPECTED.placeholderValue);
      });
    }
  });

  // ================================================================== A8-1 determinism
  test(tcTitle(c.stableAcrossReloads), tcDetails(c.stableAcrossReloads, MODULE), async ({ resolveDefaultRecordPage: red }) => {
    await applyAllureLabels(c.stableAcrossReloads, MODULE);
    for (let load = 1; load <= 3; load++) {
      await test.step(`Load ${load}: Deliverable Status and Phone Type`, async () => {
        await red.openForm(PATHS.serviceCreate, red.serviceStatus);
        expect((await red.selected(red.serviceStatus)).text, 'Deliverable Status').toBe(EXPECTED.serviceStatus);
        await red.openForm(PATHS.personCreate, red.phoneTypes);
        expect(await red.checkedPhoneType(), 'Phone Type').toBe(EXPECTED.phoneType);
      });
    }
  });

  // ================================================================== not automated
  for (const tc of Object.values(na)) {
    test.skip(tcTitle(tc), tcDetails(tc, MODULE), async () => { /* see the case description */ });
  }
});
