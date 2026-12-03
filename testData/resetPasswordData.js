/**
 * Reset Password via Email Token (module AUTH, use case 62286). Exercised signed out, from Sign In -> "Need help Signing In?".
 * Automated: MF-1 (entry + e-mail carried over), MF-2 / AF-1 / AF-2 / AF-3 (request step), confirmation of the generic message.
 * A request for a REAL account sends an e-mail and starts the throttle window, so TC-RP-009 / 010 run only with
 * RESET_PASSWORD_ALLOW_SEND=true and RESET_TARGET_EMAIL (a dedicated sandbox user, never the shared login).
 * Not automated (the token only exists in the e-mail, TOTP needs the user's authenticator): MF-3 .. MF-5, AF-4 .. AF-8,
 * SecurityEventLog / PasswordResetRequest rows, e-mail content. They stay manual until a test mailbox is available.
 */
const MODULE = 'Reset Password';

const ROUTE = Object.freeze({
  LOGIN: '/Identity/Account/Login',
  RESET_PASSWORD: '/Identity/Account/ResetPassword',
  RESET_CONFIRMATION: '/Identity/Account/ResetPasswordConfirmation',
});

// Wording of the use case (MF-2, AF-1, AF-2) as shown by the app.
const TEXT = Object.freeze({
  INVALID_FORMAT: /The email address is not in a valid format\./i,
  GENERIC_SENT: /If an account exists for that email, a password reset link has been sent\./i,
  THROTTLE: /A reset request was recently submitted\. You may request another after \d{1,2}:\d{2}/i,
  // the sandbox currently answers an unknown e-mail with a raw error code (account existence leaks)
  LEAK: /Record_Not_Found|not found|does not exist|no account/i,
});

const emails = {
  invalid: 'abc@',
  noAtSign: 'plainaddress',
  withSpace: 'name surname@example.com',
  unknown: () => `no.such.user.${process.env.RUN_ID || Date.now()}@example.com`, // valid format, no account
  typedOnSignIn: 'typed.on.signin@example.com',
};

const cases = {
  entryLink: { id: 'TC-RP-001', name: 'Sign In "Need help Signing In?" opens the Reset password page', description: 'MF-1: click "Need help Signing In?" on the Sign In page.', condition: 'Signed out; Sign In page open.', expected: 'The "Reset your password" page opens with the Email box, "Send reset link" and "Back to Sign In".', severity: 'critical' },
  emailPreserved: { id: 'TC-RP-002', name: 'E-mail typed on Sign In is carried over to the reset page', description: 'MF-1: type an e-mail on Sign In, then click "Need help Signing In?".', condition: 'Signed out; Sign In page open.', expected: 'The Email box of the reset page already holds the typed address.', severity: 'normal' },
  pageControls: { id: 'TC-RP-003', name: 'Reset password page shows its controls', description: 'MF-1: open the reset page directly.', condition: 'Signed out.', expected: 'Heading, Email label and box (placeholder name@example.com), "Send reset link" (disabled until an address is typed) and "Back to Sign In" are visible; no error is shown.', severity: 'minor' },
  invalidFormat: { id: 'TC-RP-004', name: 'E-mail with an invalid format is rejected', description: 'AF-1: submit "abc@".', condition: 'Signed out; reset page open.', expected: '"The email address is not in a valid format." is shown; no reset request is made.', type: 'Negative', severity: 'critical' },
  invalidFormatNoAt: { id: 'TC-RP-005', name: 'E-mail without "@" is rejected', description: 'AF-1: submit "plainaddress".', condition: 'Signed out; reset page open.', expected: '"The email address is not in a valid format." is shown.', type: 'Negative', severity: 'normal' },
  invalidFormatSpace: { id: 'TC-RP-006', name: 'E-mail containing a space is rejected', description: 'AF-1: submit "name surname@example.com".', condition: 'Signed out; reset page open.', expected: '"The email address is not in a valid format." is shown.', type: 'Negative', severity: 'normal' },
  emptyEmail: { id: 'TC-RP-007', name: 'Send reset link stays disabled while the e-mail is empty', description: 'VAL-002: leave the Email box empty; type an address; clear it again.', condition: 'Signed out; reset page open.', expected: '"Send reset link" is disabled when the box is empty, enabled once an address is typed, disabled again when cleared; no request is made.', type: 'Negative', severity: 'normal' },
  unknownEmail: { defect: '62286 AF-3 / ASVS V2.1.12: an unknown e-mail returns the raw code "Record_Not_Found" instead of the generic message, so account existence is disclosed.', id: 'TC-RP-008', name: 'Unknown e-mail gets the generic message and no account hint', description: 'AF-3: submit a well-formed e-mail that has no account.', condition: 'Signed out; reset page open.', expected: '"If an account exists for that email, a password reset link has been sent." is shown; nothing reveals that the account does not exist.', type: 'Negative', severity: 'blocker' },
  backToSignIn: { id: 'TC-RP-009', name: '"Back to Sign In" returns to the Sign In page', description: 'MF-1: click "Back to Sign In".', condition: 'Signed out; reset page open.', expected: 'The Sign In page opens.', severity: 'minor' },
  requestSent: { id: 'TC-RP-010', name: 'Request for an existing account shows the generic message', description: 'MF-2: submit the e-mail of a real sandbox user.', condition: 'RESET_PASSWORD_ALLOW_SEND=true; RESET_TARGET_EMAIL = dedicated sandbox user; no request in the last throttle window.', expected: '"If an account exists for that email, a password reset link has been sent." is shown (a reset e-mail is sent).', severity: 'blocker' },
  throttled: { id: 'TC-RP-011', name: 'A second request inside the throttle window is refused', description: 'AF-2: submit the same e-mail twice in a row.', condition: 'RESET_PASSWORD_ALLOW_SEND=true; RESET_TARGET_EMAIL = dedicated sandbox user; AUTH.PasswordResetRequestThrottleMinutes = 5.', expected: '"A reset request was recently submitted. You may request another after MM:SS minutes." is shown; no new request is made.', type: 'Negative', severity: 'critical' },
};

module.exports = { MODULE, ROUTE, TEXT, emails, cases };
