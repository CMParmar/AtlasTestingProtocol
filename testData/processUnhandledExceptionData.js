/**
 * Use case 62396 - Process Unhandled Exception (module CORE, docs/62396 Process Unhandled Exception.md).
 * The use case has no page: an exception nobody caught stops the request, fires the Xselera trigger, ends the session and sends a UI
 * caller to Sign In with reason=UnhandledException (API caller: HTTP 500 with a generic envelope).
 *
 * Differences between the use case and the sandbox (the tests check what the application does today):
 *   - no screen, route or API can raise an unhandled exception on purpose, so the payload, the Xselera trigger, the throttle per
 *     CorrelationID, the 500 envelope and the background behaviour cannot be observed from the UI,
 *   - the visible results are the Sign In page for reason=UnhandledException and the fact that a HANDLED error (record not found)
 *     is not treated as an unhandled exception.
 * Nothing is created: no cleanup needed.
 */
const MODULE = 'Process Unhandled Exception';

/** Routes that would expose the use case; the sandbox answers 404 for each. */
const MISSING_PATHS = ['/Home/Error', '/Identity/Account/Error', '/Exception', '/UnhandledException', '/Core/UnhandledException', '/api/exception', '/api/test/error'];

/** Handled error: an id that cannot be a record. */
const HANDLED_PATH = '/Project/Edit/not-a-number';
const HANDLED_LANDING = '/Error/RecordNotFound';
const PROTECTED_PATH = '/Home/Index';

const COND = 'An unhandled exception occurred while processing a request (it cannot be raised on purpose in the sandbox).';
const NEG = { type: 'Negative' };
const tc = (id, severity, title, description, condition, expected, extra = {}) => ({ id, severity, name: title, description, condition, expected, ...extra });

const unhandledCases = {
  signInMessage: tc('TC_UEX_001', 'critical', 'Sign In explains an unhandled error and that the user was signed out',
    'Verify a UI caller ends on Sign In with reason=UnhandledException and sees "Something went wrong, and we signed you out. Please sign in again." plus the note that the tech team was alerted (MF-1 step 5).',
    COND, 'Both messages are shown on the Sign In page.'),
  signInUsable: tc('TC_UEX_002', 'high', 'The Sign In form is usable after an unhandled exception',
    'Verify email, password and the Sign In button are shown after the redirect so the user can sign in again (MF-1 step 5).',
    COND, 'Email, password and Sign In button are visible and enabled.'),
  noTechnicalDetail: tc('TC_UEX_003', 'critical', 'The user sees no exception detail',
    'Verify the Sign In page for reason=UnhandledException shows no exception text, stack trace or SQL (generic message only, MF-1 step 1 redaction).',
    COND, 'No exception, stack trace or SQL wording in the page.', NEG),
  signInAgain: tc('TC_UEX_004', 'high', 'The user can sign in again after an unhandled exception',
    'Verify valid credentials sign the user in again from the unhandled-exception Sign In page (the session was terminated, a new one can start).',
    COND, 'The user lands signed in (user menu is shown).'),
  signedOut: tc('TC_UEX_005', 'critical', 'A signed-out user opening a protected page is sent to Sign In',
    'Verify with no session a protected page redirects to Sign In: the session ended by the unhandled exception is not reused (MF-1 step 4, AF-4).',
    'No authenticated session.', 'The browser ends on the Sign In page.', NEG),
  handledErrorKeepsSession: tc('TC_UEX_006', 'critical', 'A handled error does not sign the user out',
    'Verify an unknown record id shows the handled "Record Not Found" page and keeps the session: handled exceptions are out of scope (Scope).',
    'Signed in.', 'Record Not Found is shown, the URL is not Sign In and the user menu is still shown.', NEG),
  noScreens: tc('TC_UEX_007', 'normal', 'The use case has no screen or endpoint of its own',
    'Verify the routes that could raise or show an unhandled exception answer 404: the use case cannot be started by a user.',
    'Signed in.', 'Each path answers 404.', NEG),
};

/** Cases that cannot be automated here: listed as skipped tests with their reason (the case description). */
const notAutomated = {
  payload: tc('TC_UEX_008', 'critical', 'A diagnostic JSON payload is built with redaction and truncation',
    'MF-1 step 1: summary, request, user, exception, ActivityLog, system and entity context are only sent to the Xselera trigger; no screen or API shows them and an exception cannot be raised on purpose.',
    COND, 'Payload with all sections, sensitive values redacted, long values truncated.'),
  triggerFired: tc('TC_UEX_009', 'critical', 'The Xselera unhandled-exception trigger is fired',
    'MF-1 step 3: needs a way to raise the exception and access to Xselera trigger history.', COND, 'One trigger invocation with the parameters Xeo needs to respond.'),
  throttle: tc('TC_UEX_010', 'high', 'One trigger per CorrelationID',
    'MF-1 step 3: needs several unhandled exceptions inside one request and Xselera trigger history.', COND, 'Only the first exception of a CorrelationID fires the trigger.'),
  sessionTerminated: tc('TC_UEX_011', 'critical', 'A real unhandled exception terminates the authenticated session',
    'MF-1 step 4: needs an unhandled exception raised from an authenticated page; the sandbox offers none.', COND, 'The session is ended and the user is sent to Sign In with reason=UnhandledException.'),
  apiResponse: tc('TC_UEX_012', 'critical', 'An API caller gets HTTP 500 with a generic envelope',
    'MF-1 step 6: needs an API endpoint that throws; none exists in the sandbox.', COND, 'HTTP 500 and a generic error envelope with no exception detail.', NEG),
  triggerFailure: tc('TC_UEX_013', 'high', 'A failed trigger is not retried and Xeo staff get an email',
    'AF-1: needs Xselera to be unreachable and access to the Xeo staff mailbox.', COND, 'No retry; backup email sent; session still terminated and redirect / 500 still applied.', NEG),
  noCorrelationId: tc('TC_UEX_014', 'high', 'Without a CorrelationID the trigger is not throttled',
    'AF-3: needs an exception raised before the request pipeline creates a CorrelationID.', COND, 'Trigger fired without throttling; MF-1 termination applies.', NEG),
  noUserContext: tc('TC_UEX_015', 'high', 'An exception outside an authenticated session still follows MF-1',
    'AF-4: needs an exception on an anonymous page or API call; the sandbox offers none.', COND, 'Trigger fired, partial session state ended, redirect or HTTP 500 applied.', NEG),
  backgroundProcess: tc('TC_UEX_016', 'high', 'A background process exception fires the trigger and ends the operation',
    'AF-5: scheduled jobs and automation have no UI; their behaviour is only visible in server logs and Xselera.', COND, 'Trigger fired, operation ended, no redirect and no API response.', NEG),
};

module.exports = { MODULE, MISSING_PATHS, HANDLED_PATH, HANDLED_LANDING, PROTECTED_PATH, unhandledCases, notAutomated };
