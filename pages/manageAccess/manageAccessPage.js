// Page object for Manage User Access (use case 62316): /Person/ManageAccess/{id}, /Person/UpdateUser/{id}, /Person/RevokeAccess/{id}.
// Locators were captured from the live sandbox. No assertions here -- methods act or return values; the spec asserts.

const { BasePage } = require('../basePage');
const { ROUTE } = require('../../testData/manageUserAccessData');

class ManageAccessPage extends BasePage {
  /** @param {import('@playwright/test').Page} page */
  constructor(page) {
    super(page);

    // ---- Manage Access (menu) -------------------------------------
    this.heading = page.locator('main .page-title');
    this.updateUserTypeButton = page.locator('#updateUserTypeBtn');
    this.userTypeHelp = page.locator('#updateUserTypeBtn .ma-row-help');
    this.updateEmailRolesLink = page.locator('main a[href*="/Person/UpdateUser/"]');
    this.resetAccessButton = page.locator('#resetAccessBtn');
    this.revokeAccessLink = page.locator('main a[href*="/Person/RevokeAccess/"]');
    this.restoreAccessLink = page.locator('main').getByText('Restore Access', { exact: true });
    // Person page -> Actions -> "Access & Roles"
    this.actionsButton = page.locator('#actionsDropdown');
    this.accessAndRolesAction = page.locator('.dropdown-menu.show a[href*="/Person/ManageAccess/"]');

    // ---- Update User Type (inline panel + dialog) ------------------
    this.userTypePanel = page.locator('#selectUserTypePanel');
    this.partyTypeStaff = page.locator('label[for="partyTypeStaff"]');
    this.partyTypeCustomer = page.locator('label[for="partyTypeCustomer"]');
    this.partyTypeContinue = page.locator('#btnPartyTypeContinue');
    this.dialog = page.locator('.modal.show');
    this.dialogTitle = (text) => this.dialog.getByText(text, { exact: true });   // dialog titles are plain text nodes
    this.dialogCancel = this.dialog.getByRole('button', { name: 'Cancel', exact: true });
    this.dialogChangePartyType = this.dialog.getByRole('button', { name: /^Change to (Staff|Customer)$/ });

    // ---- Update Email & Roles (/Person/UpdateUser/{id}) ------------
    this.form = page.locator('#updateUserForm');
    this.emailInput = page.locator('#txtEmail');
    this.emailError = page.locator('#email-error');
    this.rolesError = page.locator('#roles-error');
    this.securityRoleBoxes = page.locator('input[name="SelectedRoles"]');
    this.securityRoleLabels = page.locator('label.role-item:has(input[name="SelectedRoles"]) .role-text');
    this.staffRolesSection = page.locator('#staffRolesSection');
    this.staffRoleBoxes = page.locator('input[name="SelectedStaffRoles"]');
    this.staffRoleLabels = page.locator('#staffRolesSection .role-text');
    this.continueButton = page.locator('#btnContinue');
    this.goToPersonLink = page.getByRole('link', { name: 'Go to Person Details' });

    // ---- Confirm changes summary (MF-4) ---------------------------
    this.confirmModal = page.locator('#confirmModal.show');
    this.confirmTitle = this.confirmModal.locator('.modal-title');
    this.confirmBody = this.confirmModal.locator('.modal-body');
    this.confirmButton = this.confirmModal.locator('.modal-confirm-btn');
    this.backButton = this.confirmModal.locator('.modal-back-btn');
    this.notifyCheckbox = this.confirmModal.locator('input[id^="notifyUserCheckbox"]');

    // ---- Revoke Access (/Person/RevokeAccess/{id}) ------------------
    this.revokeWarning = page.locator('.revoke-access-card .alert-danger');
    this.revokeButton = page.locator('#revokeAccessBtn');
    this.revokeConfirmButton = this.confirmModal.locator('.RevokeAccessConfirmBtn');
    this.revokeCancelButton = this.confirmModal.getByRole('button', { name: 'Cancel', exact: true });
    this.revokeMessage = this.confirmModal.locator('.modal-message');
  }

  // ---- Navigation ----------------------------------------------------
  async openManageAccess(id) { await this.openRecord(ROUTE.manageAccess(id)); await this.heading.waitFor(); }
  async openUpdateUser(id) {
    await this.openRecord(ROUTE.updateUser(id));
    await this.form.waitFor();
    await this.page.waitForLoadState('load');   // page scripts (validation / Continue handler) must be bound before the form is used
    await this.page.waitForLoadState('networkidle').catch(() => {});
  }
  async openRevokeAccess(id) { await this.openRecord(ROUTE.revokeAccess(id)); await this.revokeButton.waitFor(); }

  /** Person page -> Actions -> Access & Roles. */
  async openFromPersonActions(id) {
    await this.openRecord(`/Person/Edit/${id}`);
    await this.actionsButton.click();
    await this.accessAndRolesAction.click();
  }

  // ---- Update User Type ------------------------------------------------
  /** Opens the inline user-type panel, selects the opposite type and presses Continue. */
  async chooseOtherPartyType(otherType) {
    await this.updateUserTypeButton.click();
    await (otherType === 'Customer' ? this.partyTypeCustomer : this.partyTypeStaff).click();
    await this.partyTypeContinue.click();
  }

  // ---- Update Email & Roles ---------------------------------------------
  securityRole(name) { return this.page.locator(`input[name="SelectedRoles"][data-role-name="${name}"]`); }
  staffRole(name) { return this.page.locator(`input[name="SelectedStaffRoles"][data-role-name="${name}"]`); }

  /** Toggles a role through its label (the native checkbox is hidden). */
  async toggle(checkbox) {
    await this.page.locator(`label[for="${await checkbox.getAttribute('id')}"]`).click();
  }

  async untickAllSecurityRoles() {
    for (const box of await this.securityRoleBoxes.all()) if (await box.isChecked()) await this.toggle(box);
  }

  async untickAllStaffRoles() {
    for (const box of await this.staffRoleBoxes.all()) if (await box.isChecked()) await this.toggle(box);
  }

  /** Names of the ticked checkboxes in a role group. */
  async checkedNames(boxes) {
    return boxes.evaluateAll(els => els.filter(e => e.checked).map(e => e.dataset.roleName));
  }
}

module.exports = { ManageAccessPage };
