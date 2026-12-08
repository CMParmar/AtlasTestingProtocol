const { test, expect } = require('../fixtures/fixtures');
const { MODULE, PHONE_TYPE, STATUS_PENDING, apiCases: a, uiCases: u } = require('../testData/parsePhoneData');
const { tcDetails, tcTitle, applyAllureLabels, knownDefectFor, recordTestValues, recordCreated } = require('../utils/testCase');

/**
 * 62244 Parse Raw Phone Number (docs/62244 Parse Raw Phone Number.md).
 *
 * API group: the server parser (POST /api/PhoneNumber/ParseToE164, libphonenumber) - every MF-2 rule, A1-1, A2-1,
 * A6-1 and the permission note, table-driven; nothing is created.
 * UI group: the "+ Add Phone Number" drawer on Add Person; the person is saved and the stored PhoneNumbers[i].* values
 * (NumberE164, CountryIDF, PhoneTypeIDF, Extension, IsPrimary, IsSMSCapable, PhoneVerificationStatusIDF) are read back
 * from /Person/Edit/{id}. People created here are NOT deleted.
 *
 * Not automated: A4-1 (the drawer has no Unsubscribe control), A5-1 (verification workflow), SortOrder, audit
 * metadata columns (SignInIDF / DateCreated are not exposed on the page) and bulk import (out of scope).
 */

const PARSE_URL = '/api/PhoneNumber/ParseToE164';

const parse = (request, rawPhoneNumber, countryCode) =>
  request.post(PARSE_URL, { data: { rawPhoneNumber, countryCode }, maxRedirects: 0 });

/** Compares one parser answer with the expected result of a data row. */
function expectParsed(body, expected, label) {
  expect(body.isValid, `${label}: isValid`).toBe(expected.isValid);
  if (expected.isValid) {
    expect(body.e164Number, `${label}: NumberE164`).toBe(expected.e164Number);
    expect(body.isoAlpha2, `${label}: resolved country`).toBe(expected.isoAlpha2);
    expect(String(body.nationalNumber), `${label}: national number`).toBe(String(expected.nationalNumber));
    expect(body.ext || '', `${label}: extension`).toBe(expected.ext);
    expect(body.e164Number, `${label}: E.164 shape`).toMatch(/^\+[1-9]\d{6,14}$/);
  } else {
    expect(body.e164Number || '', `${label}: NumberE164 must stay empty`).toBe('');
    if (expected.errorMessage instanceof RegExp) expect(body.errorMessage, `${label}: message`).toMatch(expected.errorMessage);
    else expect(body.errorMessage, `${label}: message`).toBe(expected.errorMessage);
  }
}

test.describe('Parse Raw Phone Number (62244) - parser', () => {
  test.beforeEach(async ({}, testInfo) => knownDefectFor(testInfo, a));

  for (const tc of Object.values(a).filter(c => c !== a.requiresSignIn)) {
    test(tcTitle(tc), tcDetails(tc, MODULE), async ({ request }, testInfo) => {
      await applyAllureLabels(tc, MODULE);
      await recordTestValues(testInfo, Object.fromEntries(tc.inputs.map(([raw, cc], i) => [`Input ${i + 1}`, `"${raw}" read as ${cc || '(none)'}`])));
      for (const [raw, cc, expected] of tc.inputs) {
        await test.step(`Parse "${raw}" with country ${cc}`, async () => {
          const res = await parse(request, raw, cc);
          expect(res.status(), 'HTTP status').toBe(200);
          const body = await res.json();
          testInfo.annotations.push({ type: 'Observed', description: `"${raw}" (${cc}) -> ${JSON.stringify(body)}` });
          expectParsed(body, expected, `"${raw}" (${cc})`);
        });
      }
    });
  }

  test(tcTitle(a.requiresSignIn), tcDetails(a.requiresSignIn, MODULE), async ({ playwright, baseURL }, testInfo) => {
    const tc = a.requiresSignIn;
    await applyAllureLabels(tc, MODULE);
    const [[raw, cc]] = tc.inputs;
    await recordTestValues(testInfo, { Input: `"${raw}" read as ${cc}`, Session: 'none (signed out)' });
    const anonymous = await playwright.request.newContext({ baseURL, storageState: { cookies: [], origins: [] } });
    try {
      const res = await parse(anonymous, raw, cc);
      const text = await res.text();
      testInfo.annotations.push({ type: 'Observed', description: `HTTP ${res.status()}: ${text.slice(0, 200)}` });
      expect(res.status(), 'anonymous call must be refused (401/403 or redirect to sign-in)').not.toBe(200);
      expect(text, 'no parse result for an anonymous caller').not.toContain('e164Number');
    } finally {
      await anonymous.dispose();
    }
  });
});

test.describe('Parse Raw Phone Number (62244) - Add Phone Number drawer', () => {
  test.beforeEach(async ({ personPage }, testInfo) => {
    knownDefectFor(testInfo, u);
    await personPage.gotoCreate();
  });

  /** Adds each phone through the drawer and waits until the form carries it. */
  async function addPhones(personPage, phones) {
    const drawer = personPage.phoneDrawer;
    for (const [i, phone] of phones.entries()) {
      await test.step(`Add phone ${i + 1}: "${phone.number}" (${phone.type}${phone.country ? `, ${phone.country}` : ''})`, async () => {
        await drawer.fillAndContinue(phone);
        await expect.poll(async () => (await drawer.formPhones()).length, { message: `phone ${i + 1} added to the form`, timeout: 20_000 }).toBe(i + 1);
        await personPage.closeDrawerIfOpen();
      });
    }
  }

  /** Fills the name, adds the phones, saves; returns the stored phones read back from /Person/Edit/{id}. */
  async function createWithPhones(personPage, page, testInfo, tc, phones) {
    await recordTestValues(testInfo, { ...tc.person, ...Object.fromEntries(phones.map((p, i) => [`Phone ${i + 1}`, `${p.number} (${p.type}${p.country ? ', ' + p.country : ''})`])) });
    await personPage.fillForm(tc.person);
    await addPhones(personPage, phones);
    await test.step('Save the person', async () => {
      await personPage.submit();
      await recordCreated(testInfo, MODULE, tc, tc.person, { url: page.url(), id: personPage.recordIdFromUrl() });
    });
    await expect(page).toHaveURL(/\/Person\/Edit\/\d+/);
    await page.reload();   // read what the server stored, not what the create page posted
    await expect(personPage.firstName).toHaveValue(tc.person.firstName);
    const stored = await personPage.phoneDrawer.formPhones();
    testInfo.annotations.push({ type: 'Observed', description: `Stored: ${JSON.stringify(stored)}` });
    await testInfo.attach('saved-record', { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' });
    return stored;
  }

  /** Stored phones match tc.stored (only the keys given per phone are compared). */
  function expectStored(stored, expected) {
    expect(stored, 'number of stored phones').toHaveLength(expected.length);
    expected.forEach((e, i) => {
      const s = stored[i];
      const n = `phone ${i + 1}`;
      expect(s.NumberE164, `${n}: NumberE164`).toBe(e.e164);
      if (e.countryId) expect(s.CountryIDF, `${n}: CountryIDF`).toBe(e.countryId);
      if (e.type) expect(s.PhoneTypeIDF, `${n}: PhoneTypeIDF = ${e.type}`).toBe(PHONE_TYPE[e.type]);
      if (e.isPrimary) expect(s.IsPrimary, `${n}: IsPrimary`).toBe(e.isPrimary);
      if (e.extension !== undefined) expect(s.Extension, `${n}: Extension`).toBe(e.extension);
      if (e.smsCapable !== undefined) expect(s.IsSMSCapable, `${n}: IsSMSCapable`).toBe(e.smsCapable);
      expect(Number(s.PhoneNumberID), `${n}: PhoneNumberID assigned`).toBeGreaterThan(0);
    });
  }

  const header = (page, text) => page.locator('.phone-display-header').filter({ hasText: text });

  // ================= MF-1 .. MF-7 =================

  test(tcTitle(u.happyPath), tcDetails(u.happyPath, MODULE), async ({ personPage, page }, testInfo) => {
    const tc = u.happyPath;
    await applyAllureLabels(tc, MODULE);
    const stored = await createWithPhones(personPage, page, testInfo, tc, tc.phones);
    expectStored(stored, tc.stored);
    expect(stored[0].PhoneVerificationStatusIDF, 'PhoneVerificationStatusIDF = Pending').toBe(STATUS_PENDING);
    await expect(header(page, /Primary Phone Number/i), 'shown as the primary number').toHaveCount(1);
    await expect(personPage.phoneText('9702366339'), 'number shown on the record').toBeVisible();
  });

  test(tcTitle(u.rawKept), tcDetails(u.rawKept, MODULE), async ({ personPage, page }, testInfo) => {
    const tc = u.rawKept;
    await applyAllureLabels(tc, MODULE);
    const stored = await createWithPhones(personPage, page, testInfo, tc, tc.phones);
    expect(stored[0].NumberRaw, 'NumberRaw = text as entered').toBe(tc.phones[0].number);
  });

  for (const tc of [u.plusPrefixUi, u.explicitCountryUi, u.extensionX, u.extensionExt]) {
    test(tcTitle(tc), tcDetails(tc, MODULE), async ({ personPage, page }, testInfo) => {
      await applyAllureLabels(tc, MODULE);
      expectStored(await createWithPhones(personPage, page, testInfo, tc, tc.phones), tc.stored);
    });
  }

  test(tcTitle(u.secondNotPrimary), tcDetails(u.secondNotPrimary, MODULE), async ({ personPage, page }, testInfo) => {
    const tc = u.secondNotPrimary;
    await applyAllureLabels(tc, MODULE);
    expectStored(await createWithPhones(personPage, page, testInfo, tc, tc.phones), tc.stored);
    await expect(header(page, /Primary Phone Number/i), 'one primary number').toHaveCount(1);
    await expect(header(page, /Alternate Phone Number/i), 'one alternate number').toHaveCount(1);
  });

  // ================= A1-1 / A2-1 / extension length =================

  for (const tc of [u.invalidUi, u.unknownCodeUi, u.extensionFieldTooLong]) {
    test(tcTitle(tc), tcDetails(tc, MODULE), async ({ personPage }, testInfo) => {
      await applyAllureLabels(tc, MODULE);
      await recordTestValues(testInfo, { Phone: tc.phone.number, Type: tc.phone.type, ...(tc.phone.extension ? { Extension: tc.phone.extension } : {}) });
      const drawer = personPage.phoneDrawer;
      await test.step('Fill the drawer and click Continue', () => drawer.fillAndContinue(tc.phone));
      await test.step('Number is rejected in the drawer', async () => {
        await expect(drawer.error, 'parser / length message').toHaveText(tc.message);
        await expect(drawer.continueButton, 'Continue disabled while the number is invalid').toBeDisabled();
        await expect(personPage.openDrawer, 'drawer stays open for correction').toHaveCount(1);
        expect(await drawer.formPhones(), 'no phone added to the person').toHaveLength(0);
        testInfo.annotations.push({ type: 'Observed', description: `Validation shown: "${await drawer.error.innerText()}"` });
      });
    });
  }

  test(tcTitle(u.ambiguousUi), tcDetails(u.ambiguousUi, MODULE), async ({ personPage, page }, testInfo) => {
    const tc = u.ambiguousUi;
    await applyAllureLabels(tc, MODULE);
    await recordTestValues(testInfo, { ...tc.person, Phone: tc.phone.number, 'Country chosen after the prompt': tc.fixCountry });
    const drawer = personPage.phoneDrawer;
    await personPage.fillForm(tc.person);

    await test.step('With DefaultCountry the number is refused and the country is asked for', async () => {
      await drawer.fillAndContinue(tc.phone);
      await expect(drawer.error).toHaveText(tc.message);
      await expect(drawer.continueButton).toBeDisabled();
      expect(await drawer.formPhones(), 'number not added until the country is resolved').toHaveLength(0);
    });
    await test.step(`User picks ${tc.fixCountry}: the number is accepted`, async () => {
      await drawer.selectCountry(tc.fixCountry);   // re-validates with the chosen country
      await expect(drawer.error).toBeHidden();
      await expect(drawer.continueButton).toBeEnabled();
      await drawer.continueButton.click();
      await expect.poll(async () => (await drawer.formPhones()).length, { timeout: 20_000 }).toBe(1);
      await personPage.closeDrawerIfOpen();
    });
    await test.step('Save the person', async () => {
      await personPage.submit();
      await recordCreated(testInfo, MODULE, tc, tc.person, { url: page.url(), id: personPage.recordIdFromUrl() });
    });
    await page.reload();
    await expect(personPage.firstName).toHaveValue(tc.person.firstName);
    expectStored(await drawer.formPhones(), tc.stored);
  });

  // ================= A3-1 =================

  test(tcTitle(u.duplicate), tcDetails(u.duplicate, MODULE), async ({ personPage, page }, testInfo) => {
    const tc = u.duplicate;
    await applyAllureLabels(tc, MODULE);
    await recordTestValues(testInfo, { ...tc.person, ...Object.fromEntries(tc.phones.map((p, i) => [`Phone ${i + 1}`, p.number])) });
    const drawer = personPage.phoneDrawer;
    await personPage.fillForm(tc.person);
    await addPhones(personPage, tc.phones.slice(0, 1));

    // the duplicate may be refused in the drawer (Continue) or on save: either is a pass, a save with two copies is not
    await test.step('Add the same number again', async () => {
      await drawer.fillAndContinue(tc.phones[1]);
      await expect.poll(async () => (await personPage.validationMessage(tc.message).isVisible()) || (await drawer.formPhones()).length === 2,
        { message: 'duplicate refused in the drawer or added to the form', timeout: 20_000 }).toBe(true);
    });
    const refused = personPage.validationMessage(tc.message);
    if (!(await refused.isVisible())) {
      await personPage.closeDrawerIfOpen();
      await test.step('Click Add Person', async () => {
        await personPage.addPersonButton.click();
        await expect(refused.or(personPage.recordAddedMessage)).toBeVisible({ timeout: 30_000 });
      });
      if (/\/Person\/Edit\/\d+/.test(page.url())) {
        await recordCreated(testInfo, MODULE, tc, tc.person, { url: page.url(), id: personPage.recordIdFromUrl() });
        await page.reload();
        const e164s = (await drawer.formPhones()).map(p => p.NumberE164);
        testInfo.annotations.push({ type: 'Observed', description: `Saved with numbers ${JSON.stringify(e164s)}` });
      }
    }
    await expect(refused, 'DEFECT: no duplicate-number message - the same number was accepted twice').toBeVisible();
    testInfo.annotations.push({ type: 'Observed', description: `Validation shown: "${(await refused.innerText()).trim()}"` });
    expect(page.url(), 'person not saved with the duplicate').toMatch(/\/Person\/Create/);
  });
});
