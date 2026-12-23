const { env } = require('../utils/testData');

/**
 * Spec 62493 - Create Work Item (module TASK): a manual work item added to a Deliverable (Service) through
 * Deliverable -> Work Items tab -> "+ Work Item" (see pages/service/createWorkItemPage.js).
 *
 * Test data - built once per run by the first test that needs it (ONE worker, in order) and reused:
 *   Deliverable Type "Playwright CWI Deliverable Type <tag>" (Fixed Price, Hour).
 *   Deliverables on the account (no workflow):
 *     Main       Active, no project            - every work item that is saved is added here
 *     Completed  status Completed (terminal)   - "+ Work Item" refused (AF-1)
 *     Project    on the project below, which is then moved to a terminal status - "+ Work Item" refused
 *   Project "Playwright CWI Project <tag>" (Active, then Completed / Canceled).
 * Every work item name starts with "Playwright CWI" and ends with the run tag.
 * NO CLEANUP: every record stays in the sandbox and is listed in the dated workbook.
 *
 * Optional environment: SERVICE_ACCOUNT_NAME (account of the Deliverables and the project, default "Stratym Test case factory").
 */
const MODULE = 'Create Work Item';

const kw = env.keyword;
const tag = env.runTag;
const name = label => `${kw} CWI ${label} ${tag}`;

// yyyy-mm-dd, `days` from today (local date, as the date input expects)
const isoDay = days => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

// exactly 250 characters (the Work Item Name maxlength), unique per run
const maxName = (() => {
  const head = `${kw} CWI Max Length ${tag} `;
  return head + 'Boundary check of the work item name field '.repeat(10).slice(0, 250 - head.length);
})();

const STATUS = { notStarted: 'Not Started', inProgress: 'In Progress', onHold: 'On Hold', completed: 'Completed', skipped: 'Skipped' };
const STATUSES = [STATUS.notStarted, STATUS.inProgress, STATUS.onHold, STATUS.completed, STATUS.skipped];
const ROLES = ['Project Manager', 'Developer', 'QA Reviewer', 'Tester', 'Architect', 'UI Designer'];

const MSG = {
  nameRequired: 'Title is required',
  roleRequired: 'Role is required',
  statusRequired: 'Status is required',
  hoursMin: 'Estimated Hours must be 0 or greater',
  terminalService: 'Work Items cannot be added to a Service in a terminal state.',
  notFound: 'Service not found.',
};

/** Work items saved on the Main Deliverable (each by its own test). */
const ITEMS = {
  requiredOnly: { name: name('Required Fields Only'), role: 'Developer' },
  allFields: { name: name('Full Detail Task'), role: 'Project Manager', status: STATUS.inProgress, estimatedHours: '6.5', dueDate: isoDay(14),
    description: `${kw} Prepare the kickoff agenda, confirm attendees and circulate the scope summary.`, assignee: '@me' },
  selectedStatus: { name: name('On Hold Review'), role: 'QA Reviewer', status: STATUS.onHold, estimatedHours: '3',
    description: `${kw} Waiting on the client's sign-off before the review can continue.` },
  zeroHours: { name: name('Zero Hour Check'), role: 'Tester', estimatedHours: '0', description: `${kw} Estimated hours of 0 are allowed.` },
  pastDue: { name: name('Past Due Follow Up'), role: 'Client Success', estimatedHours: '1', dueDate: isoDay(-30),
    description: `${kw} A past due date is accepted on create.` },
  unassigned: { name: name('Unassigned Task'), role: 'Architect', estimatedHours: '2', assignee: '',
    description: `${kw} No assigned person - PersonIDF stays empty.` },
  decimalHours: { name: name('Decimal Estimate'), role: 'UI Designer', estimatedHours: '2.75', dueDate: isoDay(7),
    description: `${kw} Fractional estimate of 2.75 hours.` },
  maxLength: { name: maxName, role: 'Developer', estimatedHours: '1', description: `${kw} Work Item Name of exactly 250 characters.` },
  specialChars: { name: `${kw} CWI Café & Résumé (QA) #7 - O'Brien / 50% ${tag}`, role: 'Tester', estimatedHours: '1.5',
    description: `${kw} Special characters: & ' " / % # ( ) - accents é and ü are stored as typed.` },
  recovered: { name: name('Recovered After Validation'), role: 'Developer', estimatedHours: '4',
    description: `${kw} Saved after the missing-name error was corrected.` },
  audited: { name: name('Audit Trail Task'), role: 'Project Manager', estimatedHours: '5', dueDate: isoDay(21), assignee: '@me',
    description: `${kw} Checks the status history and the audit written on create.` },
};

/** Values entered by the negative cases (never saved). */
const INVALID = {
  noName: { name: '', role: 'Developer', estimatedHours: '2', description: `${kw} Missing work item name.` },
  noRole: { name: name('Missing Role'), role: '', estimatedHours: '2' },
  noStatus: { name: name('Missing Status'), role: 'Tester', status: '' },
  negativeHours: { name: name('Negative Hours'), role: 'Developer', estimatedHours: '-1' },
  negativeFraction: { name: name('Negative Fraction'), role: 'Tester', estimatedHours: '-0.5' },
  tooLong: { name: `${maxName}EXTRA` },
  discarded: { name: name('Discarded Draft'), role: 'Developer', estimatedHours: '8', description: `${kw} Entered, then the drawer is closed without Save.` },
  unknownService: '999999999',
  textService: 'abc',
};

const SCENARIO = {
  deliverableType: { serviceItemName: name('Deliverable Type'), description: `${kw} Deliverable Type for the Create Work Item tests`,
    accountName: 'Work Item Revenue', accountingId: `ACC-CWI-${tag.replace(/\D/g, '')}`, isTaxable: false, allowedBillingTypes: ['Fixed Price'],
    defaultBillingType: '', unitOfMeasure: 'Hour', typicalHours: '' },
  project: { projectName: name('Project') },
  account: process.env.SERVICE_ACCOUNT_NAME || 'Stratym Test case factory',
  stage: 'Planning',
  terminalService: 'Completed',
  terminalProject: ['Completed', 'Canceled'],
};

const DELIVERABLES = {
  main: { name: name('Main Deliverable') },
  completed: { name: name('Completed Deliverable') },
  project: { name: name('Project Deliverable'), project: true },
};

const NEG = { type: 'Negative' };
const tc = (id, severity, title, description, condition, expected, extra = {}) => ({ id, severity, name: title, description, condition, expected, ...extra });

const MAIN = 'Main Deliverable (Active, no workflow, no project) on the account; signed in with TASK.WorkItem.Create.';

const workItemCases = {
  // ------------------------------------------------------------------ MF-1 / MF-2 / MF-3: the Add Work Item drawer
  drawerOpens: tc('TC_CWI_001', 'critical', 'Add Work Item opens for a non-terminal Deliverable',
    'Verify "+ Work Item" on an Active Deliverable opens the "Add Work Item" drawer for that Deliverable (MF-1).',
    MAIN, 'Drawer "Add Work Item" is shown; hidden ServiceIDF = the Deliverable id; no WorkItemID (new record).'),
  fieldsRendered: tc('TC_CWI_002', 'normal', 'The drawer renders every Work Item field',
    'Verify Work Item Name, Description, Estimated Hours, Due Date, Status, Assigned Person and Role are rendered and no workflow step field is (MF-2).',
    MAIN, 'All seven fields are shown; Name, Status and Role are marked required; WorkItemTemplateStepIDF is not rendered.'),
  defaultStatus: tc('TC_CWI_003', 'critical', 'The default Work Item Status is applied',
    'Verify the WorkItemStatus DefaultSelection pre-selects the status of a new work item (MF-3, TC-1).',
    MAIN, 'Status shows "Not Started" (the default selection) when the drawer opens.'),
  notPrepopulated: tc('TC_CWI_004', 'normal', 'Estimated Hours, Due Date and Assigned Person are not pre-populated',
    'Verify the optional fields start empty (MF-2).', MAIN, 'Name, Description, Estimated Hours, Due Date, Assigned Person and Role are empty.'),
  listsOffered: tc('TC_CWI_005', 'normal', 'Role, Assigned Person and Status lists are offered',
    'Verify the Role list holds the active staff roles, the Assigned Person list holds people who can view the Deliverable and the Status list the work item statuses (MF-2).',
    MAIN, `Role offers ${ROLES.join(', ')}; Assigned to offers the signed-in user; Status offers ${STATUSES.join(', ')}; no duplicates.`),

  // ------------------------------------------------------------------ MF-4 - MF-7: saved work items
  requiredOnly: tc('TC_CWI_006', 'blocker', 'Add a work item with the required fields only',
    'Verify a work item with Name, Role and the default status is inserted on the Deliverable (TC-1, MF-6).',
    `${MAIN} Name "${ITEMS.requiredOnly.name}", Role ${ITEMS.requiredOnly.role}, Status left at the default.`,
    'Saved; listed on the Work Items tab with Role Developer and Status Not Started.'),
  allFields: tc('TC_CWI_007', 'critical', 'Add a work item with every field entered',
    'Verify Description, Estimated Hours, Due Date, Status, Assigned Person and Role are stored as entered (MF-4, MF-6, TC-3).',
    `${MAIN} Status In Progress, 6.5 h, due in 14 days, assigned to the signed-in user.`, 'Every entered value is shown when the work item is re-opened.'),
  selectedStatus: tc('TC_CWI_008', 'normal', 'Add a work item with a status other than the default',
    'Verify the user may replace the default status (TC-2).', `${MAIN} Status On Hold selected.`, 'Saved with Status On Hold.'),
  zeroHours: tc('TC_CWI_009', 'normal', 'Estimated Hours of 0 is accepted',
    'Verify EstimatedHours = 0 passes the "greater than or equal to zero" rule (MF-4, TC-11).', `${MAIN} Estimated Hours 0.`, 'Saved; Estimated Hours 0.'),
  pastDue: tc('TC_CWI_010', 'normal', 'A past Due Date is accepted',
    'Verify DueDateUtc may be any valid date, including a past date (MF-4, TC-12).', `${MAIN} Due Date ${ITEMS.pastDue.dueDate} (30 days ago).`,
    `Saved; Due Date ${ITEMS.pastDue.dueDate}.`),
  unassigned: tc('TC_CWI_011', 'normal', 'Assigned Person left blank',
    'Verify Assigned Person is optional (MF-4, TC-13).', `${MAIN} Assigned to left at "Select".`, 'Saved; no assigned person.'),
  decimalHours: tc('TC_CWI_012', 'minor', 'A decimal Estimated Hours value is stored',
    'Verify a fractional estimate is accepted and kept (MF-4).', `${MAIN} Estimated Hours 2.75.`, 'Saved; Estimated Hours 2.75.'),
  maxLength: tc('TC_CWI_013', 'minor', 'Work Item Name of exactly 250 characters is accepted',
    'Verify the longest allowed name is stored in full (boundary).', `${MAIN} Name of 250 characters.`, 'Saved; the 250-character name is shown in full.'),
  specialChars: tc('TC_CWI_014', 'minor', 'Special characters in Name and Description are stored as typed',
    'Verify &, apostrophes, quotes, slash, percent, hash and accented letters are kept.', `${MAIN} Name "${ITEMS.specialChars.name}".`,
    'Saved; Name and Description shown exactly as typed.'),
  linkedToService: tc('TC_CWI_015', 'critical', 'The work item belongs to the input Deliverable',
    'Verify ServiceIDF is set to the Deliverable the drawer was opened from (MF-6).', `${MAIN} Work item of TC_CWI_006.`,
    'The work item page names the Main Deliverable; the drawer holds its ServiceIDF.'),
  noTemplateStep: tc('TC_CWI_016', 'critical', 'WorkItemTemplateStepIDF stays empty on a manual work item',
    'Verify a manual work item is not linked to a workflow step (Scope, MF-6, TC-16).', `${MAIN} Work item of TC_CWI_007 (every field entered).`,
    'The create audit has no WorkItemTemplateStepIDF value and the drawer has no workflow step field.'),
  statusHistory: tc('TC_CWI_017', 'critical', 'A status history row is written on create',
    'Verify TASK.WorkItemStatusHistory gets one row: the TO status, the save time, the current user and no justification / FROM status (MF-6, TC-17).',
    `${MAIN} Work item "${ITEMS.audited.name}".`, 'History tab: one Status row "Not Started", dated at the save time (UTC), by the signed-in user, justification "—".'),
  auditOnCreate: tc('TC_CWI_018', 'normal', 'The create is audited',
    'Verify CORE.Audit Data Changes records the insert by the current user with every entered field (MF-6, TC-18).',
    `${MAIN} Work item "${ITEMS.audited.name}".`, 'Audit tab: one entry by the signed-in user with "Added" for Name, Description, Estimated Hours, Status, Role and the Deliverable.'),
  postSave: tc('TC_CWI_019', 'normal', 'Control returns to the Deliverable after Save',
    'Verify the drawer closes, a success message is shown and the Work Items tab lists the new work item without leaving the Deliverable (MF-7, TC-19).',
    `${MAIN} Work item of TC_CWI_006.`, 'Drawer closed; success toast; still on /Service/Edit/{id}; new row listed.'),
  recovered: tc('TC_CWI_020', 'normal', 'A work item saves once a validation error is corrected',
    'Verify the entered values are kept after "Title is required" and the work item saves once the name is entered.',
    `${MAIN} Save with an empty name, then enter "${ITEMS.recovered.name}".`, 'Error shown first; after the name is entered the work item is saved.'),

  // ------------------------------------------------------------------ negative: validation (MF-4 / MF-5)
  missingName: tc('TC_CWI_021', 'critical', 'Missing Work Item Name is rejected',
    'Verify WorkItemName is required (TC-9).', `${MAIN} Name left empty.`, `"${MSG.nameRequired}"; nothing is posted; no work item added.`, NEG),
  missingRole: tc('TC_CWI_022', 'critical', 'Missing Staff Role is rejected',
    'Verify StaffRoleIDF is required (BR.TASK.WorkItem.Create.StaffRoleRequired).', `${MAIN} Role left at "Select".`,
    `"${MSG.roleRequired}"; nothing is posted; no work item added.`, NEG),
  missingStatus: tc('TC_CWI_023', 'critical', 'Missing Work Item Status is rejected',
    'Verify WorkItemStatusIDF is required when no status is selected (TC-10, TC-15).', `${MAIN} Status changed to "Select".`,
    `"${MSG.statusRequired}"; nothing is posted; no work item added.`, NEG),
  negativeHours: tc('TC_CWI_024', 'critical', 'Negative Estimated Hours is rejected',
    'Verify EstimatedHours must be greater than or equal to zero (TC-4).', `${MAIN} Estimated Hours -1.`,
    `"${MSG.hoursMin}"; nothing is posted; no work item added.`, NEG),
  negativeFraction: tc('TC_CWI_025', 'normal', 'A negative fractional Estimated Hours is rejected',
    'Verify a value just below zero is rejected too (TC-4 boundary).', `${MAIN} Estimated Hours -0.5.`,
    `"${MSG.hoursMin}"; nothing is posted; no work item added.`, NEG),
  tooLong: tc('TC_CWI_026', 'minor', 'Work Item Name longer than 250 characters is cut at 250',
    'Verify the name field does not take more than 250 characters.', `${MAIN} 255 characters typed into Name.`,
    'The field holds 250 characters (maxlength 250).', NEG),
  discarded: tc('TC_CWI_027', 'normal', 'Closing the drawer without Save adds nothing',
    'Verify no work item is inserted when the user closes the Add Work Item drawer.', `${MAIN} Values entered, drawer closed.`,
    '"Unsaved Changes" prompt; after Continue Without Saving nothing is posted, the work item count is unchanged and the name is not listed.', NEG),

  // ------------------------------------------------------------------ negative: business rules (AF-1, BR, TC-20)
  terminalService: tc('TC_CWI_028', 'blocker', 'Work items cannot be added to a Deliverable in a terminal state',
    'Verify AF-1 / BR.TASK.WorkItem.Create.ServiceMustBeNonTerminal (TC-5).', 'Completed Deliverable (status Completed, terminal).',
    `"${MSG.terminalService}"; the Add Work Item drawer is not shown; no work item added.`, NEG),
  terminalProject: tc('TC_CWI_029', 'critical', 'Work items cannot be added when the Deliverable\'s project is terminal',
    'Verify BR.TASK.WorkItem.Create.ProjectMustBeNonTerminal (TC-7).', 'Project Deliverable whose project is moved to Completed (or Canceled).',
    'A "cannot be added" message; the Add Work Item drawer is not shown; no work item added.', NEG),
  unknownService: tc('TC_CWI_030', 'normal', 'A ServiceID that does not exist is refused',
    'Verify the use case aborts for a nonexistent ServiceID (TC-20).', `GET /WorkItem/CreateWorkItem?ServiceID=${INVALID.unknownService}.`,
    `"${MSG.notFound}"; no drawer.`, NEG),
  invalidService: tc('TC_CWI_031', 'normal', 'A non-numeric or empty ServiceID is refused',
    'Verify the use case aborts for an invalid ServiceID (TC-20).', `ServiceID "${INVALID.textService}" and "" (empty).`, `"${MSG.notFound}" for both; no drawer.`, NEG),
};

module.exports = { MODULE, ITEMS, INVALID, MSG, STATUS, STATUSES, ROLES, SCENARIO, DELIVERABLES, workItemCases };
