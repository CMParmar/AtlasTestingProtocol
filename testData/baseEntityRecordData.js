const { env } = require('../utils/testData');
const { personNegativeCases: neg } = require('./personNegativeData');

/**
 * 62382 CORE.Base Add, View or Update Entity Record (docs/62382 Base Add, View or Update Entity Record.md).
 * The baseline every entity detail page shares. Flows run on Person (/Person/Create, /Person/Edit/{id}); the update,
 * audit, dirty-record and Recently Viewed flows are repeated on Company (/Company/Edit/{id}) to show they are entity-independent.
 * Every test creates the record it works on (keyword "Playwright" + run tag); records are not deleted.
 */
const MODULE = 'Base Entity Record';

const kw = env.keyword;
const tag = env.runTag;
const digits = tag.replace(/\D/g, '');
const email = (...parts) => `${kw.toLowerCase()}.${parts.join('.')}.${digits}@example.com`.toLowerCase();
const handle = name => `${kw.toLowerCase()}_${name.toLowerCase()}_${digits}`;

/** Seed record per entity + the value its text field is changed to. `n` keeps records of different tests apart. */
const SEEDS = {
  Person: n => ({
    // no middle name: Initials would then include it (62247); the keyword stays in handle and e-mail
    seed: { firstName: 'Nora', lastName: `Base${n}`, handle: handle(`nora${n}`), email: email('nora', `base${n}`) },
    field: 'lastName', fieldLabel: 'LastName', editedValue: `Base${n}-Edited`,
  }),
  Company: n => ({
    seed: { tradeName: `${kw} Base Record ${n} ${tag}`, legalName: `${kw} Base Record ${n} LLC`, entityType: 'LLC', roles: ['Prospect'] },
    field: 'legalName', fieldLabel: 'LegalName', editedValue: `${kw} Base Record ${n} Holdings LLC`,
  }),
};

const MESSAGES = {
  // CORE-1 .. CORE-4 as written in section 9 of the use case
  dirty: 'You have unsaved changes. If you leave this page now, your changes will be lost. Continue without saving?',
  saved: 'Record saved successfully.',
  validation: /some required or invalid fields need correction before the record can be saved/i,
  saveError: /an unexpected error prevented the record from being saved\. please try again or contact support/i,
  // what the Person Add / Edit page shows today
  added: 'Your new record has been added.',
};

const tc = (no, def) => ({ id: `TC_BER_${String(no).padStart(3, '0')}`, ...def });

const cases = {
  // ---------- MF-1: open detail page ----------
  addMode: tc(1, {
    severity: 'critical', name: 'Add mode opens an empty form without record tabs',
    description: 'Verify opening the Add page shows the visible fields empty and the Add command, and no record tabs (Audit) yet (MF-1, Add Mode).',
    condition: 'User with Add permission opens /Person/Create.',
    expected: 'First Name, Middle Name, Last Name, Handle and Email are shown empty; the Add Person button is shown; no Audit tab.',
  }),
  editMode: tc(2, {
    severity: 'critical', name: 'Edit mode loads the saved values and record tabs',
    description: 'Verify opening an existing record shows every saved value in its field, the Save command and the Details / Audit tabs (MF-1, Edit Mode).',
    condition: 'A Person record exists; user opens /Person/Edit/{id}.',
    expected: 'All saved values are shown; Save is available; Details and Audit tabs are shown.',
  }),
  readOnly: tc(3, {
    severity: 'normal', name: 'Fields flagged read-only cannot be edited',
    description: 'Verify every field the page shows read-only (isReadOnly = 1) rejects typing, and the editable fields stay editable (MF-1).',
    condition: 'A Person record exists; user opens /Person/Edit/{id}.',
    expected: 'Each read-only / disabled field is not editable; First, Middle, Last Name, Handle and Email are editable.',
  }),
  auditTabPermission: tc(4, {
    severity: 'normal', name: 'Audit tab is shown to a user with PERM.CORE.Audit.View',
    description: 'Verify the signed-in user (holding PERM.CORE.Audit.View) sees and can open the Audit tab (section 6).',
    condition: 'User with PERM.CORE.Audit.View opens a Person record.',
    expected: 'The Audit tab is visible and opens a Field / Old Value / New Value / Action list.',
  }),

  // ---------- MF-2 / MF-3: validation ----------
  addValidation: tc(5, {
    severity: 'critical', type: 'Negative', name: 'Add is blocked when required content is missing',
    description: 'Verify Save in Add mode with invalid input does not insert the record, keeps the entered data and highlights the problem (MF-3, AF-1).',
    condition: 'Add Person with only a Handle entered (no name, no e-mail).',
    expected: `"${neg.noNameNoEmail.message}" is shown; the page stays on /Person/Create; no record is created.`,
  }),
  editValidation: tc(6, {
    severity: 'critical', type: 'Negative', name: 'Update is blocked for an invalid value and stored data is unchanged',
    description: 'Verify Save in Edit mode with an invalid e-mail does not update the record (MF-3, AF-1).',
    condition: 'A Person record exists; Email changed to a value without "@".',
    expected: `"${neg.invalidEmail.message}" is shown; the stored record is unchanged after re-opening.`,
  }),
  validationBanner: tc(7, {
    severity: 'normal', type: 'Negative', name: 'Validation failure shows the CORE-3 message',
    description: 'Verify a failed save shows "Some required or invalid fields need correction before the record can be saved." (AF-1, CORE-3).',
    condition: 'A Person record exists; Email changed to a value without "@"; Save clicked.',
    defect: 'The app marks the field with its own message only; the generic CORE-3 message text is not shown.',
    expected: 'The CORE-3 message is shown and the affected field is highlighted.',
  }),

  // ---------- MF-4 / MF-6: persist, audit, confirm ----------
  insert: tc(8, {
    severity: 'critical', name: 'Add mode inserts a new record and opens it',
    description: 'Verify saving in Add mode inserts the record, opens it in Edit mode with every value, and confirms the add (MF-4, MF-6).',
    condition: 'Add Person with First, Middle, Last Name, Handle and Email.',
    expected: `"${MESSAGES.added}" is shown; /Person/Edit/{id} opens with every value.`,
  }),
  insertAudit: tc(9, {
    severity: 'critical', name: 'Insert writes audit entries for the new record',
    description: 'Verify an inserted record has audit entries (action Added) for its fields, with the date and the user who made the change (MF-4, 62456).',
    condition: 'A Person record was just added.',
    expected: 'Audit tab lists Added rows for FirstName / LastName / PrimaryEmail with the new values, headed "Date: ... changed by <user>".',
  }),
  update: tc(10, {
    severity: 'critical', name: 'Update saves the change and the audit shows old and new value',
    description: 'Verify saving in Edit mode updates the record, persists after re-opening and records the old and new value in the audit (MF-3, MF-4, 62456).',
    condition: 'A record exists; its text field is changed and saved.',
    expected: 'The record shows the new value after re-opening; the Audit tab has a Changed row with the old and new value.',
  }),
  savedMessage: tc(11, {
    severity: 'normal', name: 'Save confirms with "Record saved successfully."',
    description: 'Verify the confirmation after a successful save is exactly the CORE-2 text (MF-6).',
    condition: 'A Person record is edited and saved.',
    defect: 'The app confirms with "Your changes have been saved." instead of the CORE-2 text "Record saved successfully.".',
    expected: `"${MESSAGES.saved}" is shown.`,
  }),
  saveFailure: tc(12, {
    severity: 'critical', type: 'Negative', name: 'Unexpected save error shows CORE-4 and keeps the entered data',
    description: 'Verify that when the save request fails the record is not persisted, "An unexpected error prevented the record from being saved..." is shown and the entered data stays for a retry (AF-2).',
    condition: 'A Person record is edited; POST of the save is answered with HTTP 500.',
    defect: 'A failed save replaces the page with the raw server response: the CORE-4 message is not shown and the entered data is lost.',
    expected: 'CORE-4 message shown; the edited value is still in the field; the stored record is unchanged.',
  }),

  // ---------- MF-5: recently viewed ----------
  recentAdd: tc(13, {
    severity: 'normal', name: 'A newly added record is inserted into Recently Viewed',
    description: 'Verify the record added is the most recent entry of the user\'s Recently Viewed list (MF-5, Add mode).',
    condition: 'Entity is listed in CORE.RecentlyViewed.EnabledEntitiesJSON.',
    expected: 'The record page link is the first entry of /RecentlyViewed.',
  }),
  recentRefresh: tc(14, {
    severity: 'normal', name: 'Opening a record again refreshes its Recently Viewed entry',
    description: 'Verify a record opened in Edit mode moves to the top of Recently Viewed without a duplicate (MF-5, Edit mode).',
    condition: 'Two records were added; the older one is opened again.',
    expected: 'The older record is now the first entry and appears exactly once.',
  }),

  // ---------- MF-7: navigate away ----------
  dirtyWarn: tc(15, {
    severity: 'critical', name: 'Leaving with unsaved changes shows the CORE-1 warning',
    description: 'Verify changing a field and clicking a link away shows "You have unsaved changes..." with Cancel and Continue Without Saving (MF-2, MF-7).',
    condition: 'A record is open and a field value differs from the saved one.',
    expected: `Modal text: "${MESSAGES.dirty}"`,
  }),
  dirtyCancel: tc(16, {
    severity: 'critical', name: 'Cancel in the warning keeps the page and the unsaved changes',
    description: 'Verify choosing Cancel closes the warning, stays on the record with the edited value and keeps dirty tracking on (AF-3).',
    condition: 'Unsaved change; warning shown; Cancel chosen.',
    expected: 'Still on the record page; the field holds the edited value; leaving again shows the warning again.',
  }),
  dirtyContinue: tc(17, {
    severity: 'critical', name: 'Continue Without Saving discards the changes and leaves',
    description: 'Verify choosing Continue Without Saving navigates away and the stored record keeps its old value (AF-4).',
    condition: 'Unsaved change; warning shown; Continue Without Saving chosen.',
    expected: 'The user leaves the record page; re-opening shows the old value.',
  }),
  noWarnClean: tc(18, {
    severity: 'normal', name: 'No warning when nothing was changed',
    description: 'Verify leaving a record whose fields were not changed shows no warning (MF-2, MF-7: only changed values mark the record dirty).',
    condition: 'A record is opened and left without edits.',
    expected: 'No warning; the user leaves the page.',
  }),
  dirtyResetAfterSave: tc(19, {
    severity: 'critical', name: 'Saving resets dirty tracking',
    description: 'Verify after a successful save no unsaved-changes warning is shown when leaving (MF-6 "System resets dirty-record tracking").',
    condition: 'A field is changed and saved, then a sidebar link is clicked.',
    expected: 'No warning; the user leaves the page.',
  }),
};

module.exports = { MODULE, SEEDS, MESSAGES, neg, email, handle, cases };
