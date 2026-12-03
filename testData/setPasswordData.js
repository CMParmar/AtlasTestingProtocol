/**
 * Set Password (module AUTH, use case 62318). Exercised through the signed-in "Change password" form.
 * Policy checks (MF-2 .. MF-4) need the CORRECT current password (the app verifies it first), so the spec reads it from
 * .env (USER_PASSWORD / LOGIN_PASSWORD). A rejected password changes nothing. Only TC-SP-014 / 015 really change the
 * password (and restore it); they run only with SET_PASSWORD_ALLOW_CHANGE=true.
 * Not automated: Security Event log row (PasswordSet), confirmation e-mail, key-vault pepper / ProhibitedPassword table,
 * per-role minimum length (AspNetRoles) -- no UI exposes them.
 */
const MODULE = 'Set Password';

const ROUTE = Object.freeze({
  MANAGE: '/Identity/Account/Manage',
  CHANGE_PASSWORD: '/Identity/Account/Manage/ChangePassword',
});

// Wording of the use case (AF-1 .. AF-4) and of the app's own form validation.
const TEXT = Object.freeze({
  TOO_SHORT: /Password must be at least \d+ characters/i,
  TOO_LONG: /Password must be no more than \d+ characters/i,
  DISALLOWED_INFO: /Password cannot contain your (login )?email or name/i,
  TOO_COMMON: /Password is too common/i,
  MISMATCH: /new password and confirmation password do not match/i,
  NEW_REQUIRED: /New password field is required/i,
  CURRENT_REQUIRED: /Current password field is required/i,
  INCORRECT_CURRENT: /Incorrect password/i,
  SUCCESS: /password has been (changed|updated|set)/i,
});

const MAX_LENGTH = 64; // AUTH.PasswordMaxLength default
const USER_NAME = { first: 'Dharit', last: 'Mehta', display: 'Dharit Mehta' }; // name fields of the signed-in test user
const PAD = 'xQ7#vL2!pZ9$'; // filler so name / email passwords are not rejected for length first

const passwords = {
  short: 'Sh0rt!',                                  // below any role minimum
  tooLong: 'Lq7#'.repeat(17),                       // 68 chars, above MAX_LENGTH
  atMaxLength: ('Lq7#' + 'mZ4!').repeat(8),         // exactly 64 chars
  common: 'passwordpassword',                       // 16 chars, expected on the ProhibitedPassword list
  strong: () => `Atl@s-${process.env.RUN_ID || Date.now()}-Zq!`, // unique, long, not on any list
};

const cases = {
  tooShort: { defect: '62318 MF-2/AF-1: sandbox Change password accepts a 6-character password; role minimum length is not enforced.', id: 'TC-SP-001', name: 'Password shorter than the role minimum is rejected', description: 'AF-1 / MF-2: submit a password of 6 characters.', condition: 'Signed in; Change password form open; correct current password.', expected: '"Password must be at least N characters. Please try again." is shown; the password is not changed.', type: 'Negative', severity: 'critical' },
  tooLong: { defect: '62318 MF-2/AF-2: sandbox accepts a 68-character password; AUTH.PasswordMaxLength (64) is not enforced.', id: 'TC-SP-002', name: 'Password longer than AUTH.PasswordMaxLength is rejected', description: 'AF-2 / MF-2: submit a password of 68 characters.', condition: 'Signed in; correct current password; AUTH.PasswordMaxLength = 64.', expected: '"Password must be no more than 64 characters. Please try again." is shown.', type: 'Negative', severity: 'critical' },
  containsEmail: { defect: '62318 MF-3/AF-3: sandbox accepts a password containing the login email.', id: 'TC-SP-003', name: 'Password containing the login email is rejected', description: 'AF-3 / MF-3: new password = login email + filler.', condition: 'Signed in; correct current password.', expected: '"Password cannot contain your email or name, or phone number." is shown.', type: 'Negative', severity: 'critical' },
  containsFirst: { defect: '62318 MF-3/AF-3: sandbox accepts a password containing the first name.', id: 'TC-SP-004', name: 'Password containing the first name is rejected', description: 'AF-3 / MF-3: new password contains the first name.', condition: 'Signed in; correct current password.', expected: 'The disallowed-information message is shown.', type: 'Negative', severity: 'normal' },
  containsLast: { defect: '62318 MF-3/AF-3: sandbox accepts a password containing the last name.', id: 'TC-SP-005', name: 'Password containing the last name is rejected', description: 'AF-3 / MF-3: new password contains the last name.', condition: 'Signed in; correct current password.', expected: 'The disallowed-information message is shown.', type: 'Negative', severity: 'normal' },
  containsDisplay: { defect: '62318 MF-3/AF-3: sandbox accepts a password containing the display name.', id: 'TC-SP-006', name: 'Password containing the display name is rejected', description: 'AF-3 / MF-3: new password contains the display name.', condition: 'Signed in; correct current password.', expected: 'The disallowed-information message is shown.', type: 'Negative', severity: 'normal' },
  nameCaseInsensitive: { defect: '62318 MF-3/AF-3: sandbox accepts the first name in upper case.', id: 'TC-SP-007', name: 'Name check ignores letter case', description: 'MF-3: the first name in upper case.', condition: 'Signed in; correct current password.', expected: 'The disallowed-information message is shown.', type: 'Negative', severity: 'minor' },
  common: { defect: '62318 MF-4/AF-4: sandbox accepts a common password (blocklist not applied, or test password not in ProhibitedPassword).', id: 'TC-SP-008', name: 'Common / compromised password is rejected', description: 'AF-4 / MF-4: a long password on the blocklist.', condition: 'PasswordBlocklistEnabled = true; password is in ProhibitedPassword.', expected: '"Password is too common - please choose a stronger one." is shown.', type: 'Negative', severity: 'critical' },
  mismatch: { id: 'TC-SP-009', name: 'Confirmation that differs from the new password is rejected', description: 'Form validation: new and confirm differ.', condition: 'Signed in; Change password form open.', expected: '"The new password and confirmation password do not match." is shown.', type: 'Negative', severity: 'normal' },
  newRequired: { id: 'TC-SP-010', name: 'Empty new password is rejected', description: 'Form validation: new password left empty.', condition: 'Signed in; Change password form open.', expected: '"The New password field is required." is shown.', type: 'Negative', severity: 'normal' },
  wrongCurrent: { id: 'TC-SP-011', name: 'Incorrect current password is rejected', description: 'Re-authentication on the form: wrong current password.', condition: 'Signed in; Change password form open.', expected: '"Incorrect password." is shown and nothing changes.', type: 'Negative', severity: 'critical' },
  currentRequired: { id: 'TC-SP-012', name: 'Empty current password is rejected', description: 'Form validation: current password left empty.', condition: 'Signed in; Change password form open.', expected: 'The current password required message is shown.', type: 'Negative', severity: 'normal' },
  fieldsMasked: { id: 'TC-SP-013', name: 'Password fields are masked and accept pasted values', description: 'MF-1: password fields hide input; a pasted value is accepted in full.', condition: 'Signed in; Change password form open.', expected: 'All three inputs are type=password and hold the full pasted value.', severity: 'minor' },
  success: { id: 'TC-SP-014', name: 'A valid password is stored and the original is restored', description: 'MF-5: change to a valid password, then restore the original.', condition: 'SET_PASSWORD_ALLOW_CHANGE=true; dedicated sandbox user; correct current password.', expected: 'The success message is shown; the original password is restored at the end of the test.', severity: 'blocker' },
  maxLengthAccepted: { id: 'TC-SP-015', name: 'A password of exactly the maximum length is not rejected for length', description: 'MF-2 boundary: 64 characters.', condition: 'SET_PASSWORD_ALLOW_CHANGE=true; correct current password.', expected: 'No length message; the password is accepted and then restored.', severity: 'normal' },
};

module.exports = { MODULE, ROUTE, TEXT, MAX_LENGTH, USER_NAME, PAD, passwords, cases };
