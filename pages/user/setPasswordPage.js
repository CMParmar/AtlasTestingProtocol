const { BasePage } = require('../basePage');
const { ROUTE } = require('../../testData/setPasswordData');

/**
 * Set Password (use case 62318), as the signed-in user meets it: Manage your account -> Password
 * (/Identity/Account/Manage/ChangePassword: Current password, New password, Confirm new password, Update password).
 * Locators were taken from the live sandbox page. No assertions here -- methods act or return values; the spec asserts.
 */
class SetPasswordPage extends BasePage {
  constructor(page) {
    super(page);
    // ---- Account menu -------------------------------------------------
    this.heading = page.getByRole('heading', { name: 'Manage your account' });
    this.passwordTab = page.locator('#change-password');
    // ---- Form ---------------------------------------------------------
    this.currentPassword = page.locator('#Input_OldPassword');
    this.newPassword = page.locator('#Input_NewPassword');
    this.confirmPassword = page.locator('#Input_ConfirmPassword');
    this.updateButton = page.getByRole('button', { name: 'Update password' });
    // ---- Messages -----------------------------------------------------
    this.currentPasswordError = page.locator('span[data-valmsg-for="Input.OldPassword"]');
    this.newPasswordError = page.locator('span[data-valmsg-for="Input.NewPassword"]');
    this.confirmPasswordError = page.locator('span[data-valmsg-for="Input.ConfirmPassword"]');
    this.summaryErrors = page.locator('.validation-summary-errors li');
    this.errors = page.locator('main .text-danger').filter({ hasText: /\S/ });
    this.successMessage = page.locator('.alert-success, .toast.show, #statusMessage').filter({ hasText: /\S/ });
  }

  async openPasswordPage() {
    await this.open(ROUTE.CHANGE_PASSWORD);
    await this.currentPassword.waitFor({ state: 'visible' });
  }

  /** Opens the page the way a user does: Manage your account -> Password tab. */
  async openFromAccountMenu() {
    await this.open(ROUTE.MANAGE);
    await this.passwordTab.click();
    await this.currentPassword.waitFor({ state: 'visible' });
  }

  /** Fills the three fields (confirm defaults to the new password) and submits. */
  async submitPassword(current, next, confirm = next) {
    await this.currentPassword.fill(current);
    await this.newPassword.fill(next);
    await this.confirmPassword.fill(confirm);
    await this.updateButton.click();
  }

  /** All visible validation / error texts of the form, joined. */
  async errorText() {
    return (await this.errors.allInnerTexts()).map(t => t.trim()).filter(Boolean).join(' | ');
  }

  async fieldValues() {
    return {
      current: await this.currentPassword.inputValue(),
      next: await this.newPassword.inputValue(),
      confirm: await this.confirmPassword.inputValue(),
    };
  }
}

module.exports = { SetPasswordPage };
