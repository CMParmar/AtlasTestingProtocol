// Use case 62316 - Manage User Access (/Person/ManageAccess/{id}, /Person/UpdateUser/{id}, /Person/RevokeAccess/{id}).
// Runs signed in (storageState) against the dedicated test user RESET_TARGET_PERSON_ID. NON-DESTRUCTIVE: every test stops at
// the confirmation dialog and presses Back / Cancel; nothing is saved.
// Not automated: applying a change (needs TOTP re-authentication, MF-1.5 / MF-6), SecurityEventLog rows, permission denied
// (second admin without AUTH.User.Update), SYS-001, e-mail notifications, lock/unlock execution, Reset Access flow (see 62294).

const { test, expect } = require('../fixtures/fixtures');
const { env } = require('../utils/testData');
const { MODULE, TEXT, SECURITY_ROLES_STAFF, STAFF_ROLES, invalidEmails, cases: c } = require('../testData/manageUserAccessData');
const { tcDetails, tcTitle, applyAllureLabels, recordTestValues } = require('../utils/testCase');

const ID = env.resetTargetPersonId;

test.describe('Manage User Access (62316)', () => {
  test.skip(!ID, 'Set RESET_TARGET_PERSON_ID in .env to a dedicated sandbox test user');

  // ---- MF-1 menu ------------------------------------------------------------
  test(tcTitle(c.menu), tcDetails(c.menu, MODULE), async ({ manageAccessPage: p }) => {
    await applyAllureLabels(c.menu, MODULE);
    await p.openManageAccess(ID);
    await expect(p.heading).toContainText(TEXT.headingPrefix);
    await expect(p.updateUserTypeButton).toBeVisible();
    await expect(p.updateEmailRolesLink).toBeVisible();
    await expect(p.resetAccessButton).toBeVisible();
    await expect(p.revokeAccessLink.or(p.restoreAccessLink).first()).toBeVisible();
  });

  test(tcTitle(c.userTypeHelp), tcDetails(c.userTypeHelp, MODULE), async ({ manageAccessPage: p }, testInfo) => {
    await applyAllureLabels(c.userTypeHelp, MODULE);
    await p.openManageAccess(ID);
    await expect(p.userTypeHelp).toHaveText(TEXT.userTypeHelp);
    const [, current, other] = (await p.userTypeHelp.innerText()).match(TEXT.userTypeHelp);
    await recordTestValues(testInfo, { 'Current type': current, 'Other type': other });
    expect(other.toLowerCase()).not.toBe(current.toLowerCase());
  });

  test(tcTitle(c.viaActions), tcDetails(c.viaActions, MODULE), async ({ manageAccessPage: p, page }) => {
    await applyAllureLabels(c.viaActions, MODULE);
    await p.openFromPersonActions(ID);
    await expect(page).toHaveURL(new RegExp(`/Person/ManageAccess/${ID}(?:[/?#]|$)`));
    await expect(p.heading).toContainText(TEXT.headingPrefix);
  });

  // ---- MF-3 Update Email & Roles ---------------------------------------------
  test(tcTitle(c.formFields), tcDetails(c.formFields, MODULE), async ({ manageAccessPage: p }) => {
    await applyAllureLabels(c.formFields, MODULE);
    await p.openUpdateUser(ID);
    await expect(p.emailInput).toHaveValue(/@/);
    await expect(p.securityRoleBoxes.first()).toBeAttached();
    await expect(p.staffRolesSection).toBeVisible();
    await expect(p.staffRoleLabels).toHaveText(STAFF_ROLES);
    await expect(p.continueButton).toBeEnabled();
    await expect(p.goToPersonLink).toBeVisible();
  });

  test(tcTitle(c.rolesMatchPartyType), tcDetails(c.rolesMatchPartyType, MODULE), async ({ manageAccessPage: p }) => {
    await applyAllureLabels(c.rolesMatchPartyType, MODULE);
    await p.openUpdateUser(ID);
    await expect(p.securityRoleLabels).toHaveText(SECURITY_ROLES_STAFF);
  });

  for (const email of invalidEmails) {
    test(`${tcTitle(c.invalidEmail)} [${email}]`, tcDetails(c.invalidEmail, MODULE), async ({ manageAccessPage: p }, testInfo) => {
      await applyAllureLabels(c.invalidEmail, MODULE);
      await recordTestValues(testInfo, { 'Email entered': email });
      await p.openUpdateUser(ID);
      await p.emailInput.fill(email);
      await p.continueButton.click();
      await expect(p.emailError).toHaveText(TEXT.invalidEmail);
      await expect(p.confirmModal).toHaveCount(0);
    });
  }

  test(tcTitle(c.emptyEmail), tcDetails(c.emptyEmail, MODULE), async ({ manageAccessPage: p }) => {
    await applyAllureLabels(c.emptyEmail, MODULE);
    await p.openUpdateUser(ID);
    await p.emailInput.fill('');
    await p.continueButton.click();
    await expect(p.emailError).toBeVisible();
    await expect(p.confirmModal).toHaveCount(0);
  });

  test(tcTitle(c.noRoles), tcDetails(c.noRoles, MODULE), async ({ manageAccessPage: p }) => {
    await applyAllureLabels(c.noRoles, MODULE);
    await p.openUpdateUser(ID);
    await p.untickAllSecurityRoles();
    await p.continueButton.click();
    await expect(p.rolesError).toHaveText(TEXT.noRoles);
    await expect(p.confirmModal).toHaveCount(0);
  });

  // ---- MF-4 confirmation (never confirmed) -----------------------------------
  /** Ticks a staff role the target does not have and presses Continue. Returns the role name. */
  async function proposeStaffRoleChange(p) {
    await p.openUpdateUser(ID);
    const role = (await p.staffRoleBoxes.evaluateAll(els => els.find(e => !e.checked)?.dataset.roleName)) || 'Developer';
    await p.toggle(p.staffRole(role));
    await p.continueButton.click();
    await expect(p.confirmModal).toBeVisible();
    return role;
  }

  test(tcTitle(c.confirmSummary), tcDetails(c.confirmSummary, MODULE), async ({ manageAccessPage: p }, testInfo) => {
    await applyAllureLabels(c.confirmSummary, MODULE);
    const role = await proposeStaffRoleChange(p);
    await recordTestValues(testInfo, { 'Staff role ticked': role });
    await expect(p.confirmTitle).toHaveText(TEXT.confirmTitle);
    await expect(p.confirmBody).toContainText(TEXT.confirmIntro);
    await expect(p.confirmBody).toContainText(role);
    await expect(p.notifyCheckbox).toBeChecked();
    await expect(p.confirmButton).toBeVisible();
    await expect(p.backButton).toBeVisible();
    await p.backButton.click();
  });

  test(tcTitle(c.backKeepsNothing), tcDetails(c.backKeepsNothing, MODULE), async ({ manageAccessPage: p }) => {
    await applyAllureLabels(c.backKeepsNothing, MODULE);
    await p.openUpdateUser(ID);
    const before = await p.checkedNames(p.staffRoleBoxes);
    const role = await proposeStaffRoleChange(p);
    await p.backButton.click();
    await expect(p.confirmModal).toHaveCount(0);
    await p.openUpdateUser(ID);
    expect(await p.checkedNames(p.staffRoleBoxes), `"${role}" must not have been saved`).toEqual(before);
  });

  test(tcTitle(c.staffRoleNoValidation), tcDetails(c.staffRoleNoValidation, MODULE), async ({ manageAccessPage: p }) => {
    await applyAllureLabels(c.staffRoleNoValidation, MODULE);
    await p.openUpdateUser(ID);
    test.skip((await p.checkedNames(p.staffRoleBoxes)).length === 0, 'Target has no staff role to remove');
    await p.untickAllStaffRoles();
    await p.continueButton.click();
    await expect(p.confirmModal).toBeVisible();
    await expect(p.confirmBody).toContainText(/remov|from/i);
    await expect(p.rolesError).toBeHidden();
    await p.backButton.click();
  });

  // ---- MF-2 Update User Type (Confirm Party Type Change scenario) ------------
  test(tcTitle(c.partyTypeDialog), tcDetails(c.partyTypeDialog, MODULE), async ({ manageAccessPage: p }, testInfo) => {
    await applyAllureLabels(c.partyTypeDialog, MODULE);
    await p.openManageAccess(ID);
    const [, current, other] = (await p.userTypeHelp.innerText()).match(TEXT.userTypeHelp);
    await recordTestValues(testInfo, { 'Current type': current, 'Changing to': other });
    await p.chooseOtherPartyType(other);
    await expect(p.dialogTitle(`Change to ${other}?`)).toBeVisible();
    await expect(p.dialog).toContainText(TEXT.partyTypeMessage);
    await expect(p.dialogChangePartyType).toBeVisible();
    await expect(p.dialogCancel).toBeVisible();
    await p.dialogCancel.click();
  });

  test(tcTitle(c.partyTypeCancel), tcDetails(c.partyTypeCancel, MODULE), async ({ manageAccessPage: p }) => {
    await applyAllureLabels(c.partyTypeCancel, MODULE);
    await p.openManageAccess(ID);
    const [, current, other] = (await p.userTypeHelp.innerText()).match(TEXT.userTypeHelp);
    await p.chooseOtherPartyType(other);
    await p.dialogCancel.click();
    await expect(p.dialog).toHaveCount(0);
    await p.openManageAccess(ID);
    await expect(p.userTypeHelp).toContainText(new RegExp(`currently this user is a\\s+${current}`, 'i'));
  });

  // ---- Revoke Access ----------------------------------------------------------
  test(tcTitle(c.revokeConfirm), tcDetails(c.revokeConfirm, MODULE), async ({ manageAccessPage: p }) => {
    await applyAllureLabels(c.revokeConfirm, MODULE);
    await p.openRevokeAccess(ID);
    await expect(p.revokeWarning).toContainText(TEXT.revokeWarning);
    await p.revokeButton.click();
    await expect(p.confirmTitle).toHaveText(TEXT.revokeTitle);
    await expect(p.revokeMessage).toHaveText(TEXT.revokeMessage);
    await expect(p.revokeConfirmButton).toBeVisible();
    await expect(p.revokeCancelButton).toBeVisible();
    await p.revokeCancelButton.click();
  });

  test(tcTitle(c.revokeCancel), tcDetails(c.revokeCancel, MODULE), async ({ manageAccessPage: p }) => {
    await applyAllureLabels(c.revokeCancel, MODULE);
    await p.openRevokeAccess(ID);
    await p.revokeButton.click();
    await p.revokeCancelButton.click();
    await expect(p.confirmModal).toHaveCount(0);
    await p.openManageAccess(ID);
    await expect(p.revokeAccessLink).toBeVisible();
    await expect(p.restoreAccessLink).toHaveCount(0);
  });

  test(tcTitle(c.goToPerson), tcDetails(c.goToPerson, MODULE), async ({ manageAccessPage: p, page }) => {
    await applyAllureLabels(c.goToPerson, MODULE);
    await p.openUpdateUser(ID);
    await p.goToPersonLink.click();
    await expect(page).toHaveURL(new RegExp(`/Person/Edit/${ID}(?:[/?#]|$)`));
  });
});
