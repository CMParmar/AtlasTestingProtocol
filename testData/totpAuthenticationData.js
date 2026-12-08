/**
 * TOTP Authentication (module AUTH, use case 62302). Exercised at Sign In: valid credentials of a TOTP-enrolled user ->
 * "Enter Verification Code" screen. Needs a user enrolled in an authenticator app: TOTP_EMAIL, TOTP_PASSWORD and
 * TEST_TOTP_SECRET in .env (the shared LOGIN_EMAIL signs in without a code, so it cannot be used). Without them every
 * case is skipped. TC-TOTP-007 forces a sign-out of that user (and e-mails it + SETT.SupportContactEmail), so it runs only
 * with TOTP_ALLOW_LOCKOUT=true.
 * Not automated: re-authentication before a sensitive operation (no operation asks for it yet - see 62294 MF-1.5),
 * AUTH-001 (non-admin wording), AUTH-002 expired code, SYS-001, SecurityEventLog rows
 * and the notification e-mail (no UI / mailbox).
 */
const MODULE = 'TOTP Authentication';

const ROUTE = Object.freeze({
  LOGIN: '/Identity/Account/Login',
});

// Wording of the use case (Error Handling Reference).
const TEXT = Object.freeze({
  AUTH_001: /The code you entered didn.t work\.\s*Please check the code or wait for a new code and try again\./i, // non-admin users (not automated)
  // what the sandbox shows an admin (AF-3); the dash of the use case arrives as "?"
  AUTH_005: /Re-Authentication failed.{1,3}Admin TOTP auth failed./i,
  PROVIDER_NAME: 'Google Authenticator',
  PROVIDER_HINT: /Enter the code from Google authenticator/i,
});

// AUTH.TOTPFailedAttemptsLimit default = 5 (mirror the sandbox value in .env when it differs)
const LIMIT = Number(process.env.TOTP_FAILED_ATTEMPTS_LIMIT || 5);

const codes = {
  wrong: '000000',
  tooShort: '123',
  letters: 'abcdef',
};

const cases = {
  prompt: { id: 'TC-TOTP-001', name: 'Valid credentials of a TOTP user show the verification code prompt', description: 'MF-1: sign in with the e-mail and password of a user enrolled in an authenticator app.', condition: 'Signed out; user enrolled in an authenticator app.', expected: '"Enter Verification Code" is shown with the code boxes and the Verify button; the user is not signed in yet.', severity: 'critical' },
  validCode: { id: 'TC-TOTP-002', name: 'Valid TOTP code completes the sign in', description: 'MF-2: enter the current code of the authenticator app and click Verify.', condition: 'Signed out; verification prompt open.', expected: 'The prompt closes and the user lands in the application (user menu visible).', severity: 'blocker' },
  wrongCode: { id: 'TC-TOTP-003', name: 'Wrong TOTP code is rejected with AUTH-005 (admin)', description: 'AF-1: enter "000000" and click Verify.', condition: 'Signed out; verification prompt open; no earlier failures.', expected: '"The code you entered didn\'t work. Please check the code or wait for a new code and try again." is shown inline; the user is not signed in.', type: 'Negative', severity: 'critical' },
  promptStays: { id: 'TC-TOTP-004', name: 'Prompt stays available after a failed code', description: 'AF-1 step 3: fail once (count < limit), then look at the prompt.', condition: 'Signed out; verification prompt open; failures < AUTH.TOTPFailedAttemptsLimit.', expected: 'The verification prompt is still shown and accepts a new code; the Sign In page is not shown.', type: 'Negative', severity: 'normal' },
  retryAfterFail: { id: 'TC-TOTP-005', name: 'Valid code after a failed code still signs in', description: 'AF-1 step 3 then MF-2: enter a wrong code, then the valid current code.', condition: 'Signed out; verification prompt open; failures < limit.', expected: 'The first code is rejected (AUTH-001); the valid code then signs the user in.', severity: 'normal' },
  incompleteCode: { id: 'TC-TOTP-006', name: 'Incomplete code is not accepted', description: 'VAL: type only 3 digits and click Verify.', condition: 'Signed out; verification prompt open.', expected: 'The user is not signed in and the verification prompt stays open.', type: 'Negative', severity: 'normal' },
  limitSignOut: { id: 'TC-TOTP-007', name: `${LIMIT} failed codes sign the user out`, description: `AF-1 step 4: enter ${LIMIT} wrong codes in a row within AUTH.TOTPFailedAttemptsWindowMinutes.`, condition: 'TOTP_ALLOW_LOCKOUT=true; dedicated TOTP user; AUTH.TOTPFailedAttemptsLimit = 5.', expected: `Codes 1 to ${LIMIT - 1} keep the prompt open; code ${LIMIT} ends the session and redirects to the Sign In page (a notification e-mail is sent).`, type: 'Negative', severity: 'blocker' },
  provider: { id: 'TC-TOTP-009', name: 'Prompt shows the enrolled provider logo and name', description: 'MF-1: look at the verification prompt.', condition: 'Signed out; user enrolled in Google Authenticator.', expected: 'The Google Authenticator logo and "Enter the code from Google authenticator" are shown above the code boxes.', severity: 'normal' },
  lettersCode: { id: 'TC-TOTP-008', name: 'Non-numeric characters are not accepted as a code', description: 'VAL: type "abcdef" and click Verify.', condition: 'Signed out; verification prompt open.', expected: 'The user is not signed in and the verification prompt stays open.', type: 'Negative', severity: 'minor' },
};

module.exports = { MODULE, ROUTE, TEXT, LIMIT, codes, cases };
