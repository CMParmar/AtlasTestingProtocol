/**
 * Fire Scenario (module COMM, use case 62350). A component triggers a ScenarioNum, Stratym calls Xselera with the Scenario's
 * TriggerID and shows the UI message that comes back immediately (MF-1 .. MF-5); a handled .NET exception whose name equals a
 * ScenarioNum with IsErrorScenario = 1 is shown as the formatted error message (AF-4).
 * Observed on the sandbox (the only scenario-driven messages a user can reach without changing configuration):
 *   - an unknown / forbidden record (/<Entity>/Edit/<id>) -> the "Access Denied" message page (error scenario);
 *   - Add Person submitted empty -> an inline message returned on the form.
 * READ-ONLY: nothing is created or changed.
 * Not automated (no UI, needs configuration or a faulty Xselera): AF-1 missing / disabled Scenario, AF-2 Xselera unavailable
 * after one retry, AF-3 empty / invalid response after one retry, the "notify Xeo staff" high-priority alert, the single retry
 * itself, asynchronous channels (email, SMS, push, log), the POST body / TriggerID. Field validation messages belong to the
 * Entity Model Framework BCM and are only used here as an example of an inline message.
 * The UI is localized per user; the texts below are the English ones of the sandbox user.
 */
const MODULE = 'Fire Scenario';

const ROUTE = Object.freeze({
  ACCESS_DENIED: '/Identity/Account/AccessDenied',
  ADD_PERSON: '/Person/Create',
  PROTECTED: '/RecentlyViewed',
  UNKNOWN_ID: '99999999', // no record has this id
});

const ENTITY = Object.freeze({ PERSON: 'Person', COMPANY: 'Company', PROJECT: 'Project', REPORT: 'Report' });

const ACCESS_DENIED_URL = /\/Identity\/Account\/AccessDenied/i;

const TEXT = Object.freeze({
  heading: 'Access Denied',
  line1: "You don't have permission to perform this action.",
  line2: 'If you believe this is incorrect, please contact your administrator to review your access policy.',
  inline: 'A Person record must have at least one name or an email address.',
});

// technical details that must never reach the user in a formatted message
const TECHNICAL = /stack ?trace|exception|System\.|Microsoft\.|NullReference|at \w+\.\w+\(|SqlException|ScenarioNum|TriggerID|Xselera/i;

const cases = {
  personUnknown: { id: 'TC-FS-001', name: 'Unknown Person record shows the Access Denied message', description: 'AF-4 / MF-4: open a Person record that does not exist.', condition: 'Signed in; an enabled error Scenario exists for the exception.', expected: 'The Access Denied page opens with the message returned by the Scenario.', severity: 'blocker' },
  companyUnknown: { id: 'TC-FS-002', name: 'Unknown Company record shows the Access Denied message', description: 'AF-4 / MF-4: open a Company record that does not exist.', condition: 'Signed in.', expected: 'The Access Denied page opens with the same message.', severity: 'critical' },
  projectUnknown: { id: 'TC-FS-003', name: 'Unknown Project record shows the Access Denied message', description: 'AF-4 / MF-4: open a Project record that does not exist.', condition: 'Signed in.', expected: 'The Access Denied page opens with the same message.', severity: 'critical' },
  reportUnknown: { id: 'TC-FS-004', name: 'Unknown Report record shows the Access Denied message', description: 'AF-4 / MF-4: open a Report record that does not exist.', condition: 'Signed in.', expected: 'The Access Denied page opens with the same message.', severity: 'normal' },
  messageStructure: { id: 'TC-FS-005', name: 'The formatted error message has a heading, an explanation and guidance', description: 'AF-4: inspect the message returned by the error Scenario.', condition: 'Access Denied page is shown.', expected: 'Heading "Access Denied", the line "You don\'t have permission to perform this action." and the guidance to contact the administrator, plus an illustration with alt text.', severity: 'critical' },
  noTechnicalDetails: { id: 'TC-FS-006', name: 'The error message shows no technical details', description: 'AF-4: the user sees the formatted message, not the .NET exception.', condition: 'Access Denied page is shown after a failing request.', expected: 'No exception name, stack trace, ScenarioNum, TriggerID or Xselera reference is visible.', type: 'Negative', severity: 'critical' },
  appShellKept: { id: 'TC-FS-007', name: 'The application shell stays usable around the message', description: 'MF-5: control returns to the application after the message is shown.', condition: 'Access Denied page is shown.', expected: 'Sidebar and user menu are visible; the user is still signed in.', severity: 'critical' },
  continueAfter: { id: 'TC-FS-008', name: 'The user can continue working after the message', description: 'MF-5: navigate to another page after the error message.', condition: 'Access Denied page is shown.', expected: 'A protected page opens normally; no redirect to Sign In.', severity: 'normal' },
  repeatable: { id: 'TC-FS-009', name: 'Firing the same Scenario twice returns the same message', description: 'MF-1 .. MF-4: trigger the same error twice in one session.', condition: 'Signed in.', expected: 'Both times the identical heading and text are shown.', severity: 'normal' },
  reloadKeeps: { id: 'TC-FS-010', name: 'Reloading the message page keeps the message', description: 'MF-4: reload the Access Denied page.', condition: 'Access Denied page is shown.', expected: 'The same message is displayed again; the page is not blank.', severity: 'normal' },
  directMessagePage: { id: 'TC-FS-011', name: 'The message page opens directly with its content', description: 'MF-4: open the Access Denied URL without a failing request.', condition: 'Signed in.', expected: 'Heading and both text lines are shown (message is rendered, not empty).', severity: 'normal' },
  inlineMessage: { id: 'TC-FS-012', name: 'A message returned for a form is shown immediately on the page', description: 'MF-4: submit Add Person with no name and no email.', condition: 'Add Person page open, all fields empty.', expected: 'The message "A Person record must have at least one name or an email address." appears on the same page without leaving it.', type: 'Negative', severity: 'critical' },
  inlineNoSave: { id: 'TC-FS-013', name: 'No record is created while the inline message is shown', description: 'MF-4 / MF-5: after the inline message the form stays open and nothing is saved.', condition: 'Add Person submitted empty.', expected: 'The URL stays /Person/Create; no "record added" confirmation is shown.', type: 'Negative', severity: 'normal' },
  inlineClears: { id: 'TC-FS-014', name: 'Entering a name lets the form be corrected after the message', description: 'MF-5: the initiating component continues after the message.', condition: 'Inline message shown.', expected: 'The first name field accepts input and keeps the value; the form is still editable.', severity: 'minor' },
};

module.exports = { MODULE, ROUTE, ENTITY, ACCESS_DENIED_URL, TEXT, TECHNICAL, cases };
