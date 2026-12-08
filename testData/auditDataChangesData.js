const { env } = require('../utils/testData');

/**
 * Audit Data Changes (module CORE, use case 62456, docs/62456 Audit Data Changes UC.md).
 * The use case is an internal, backend mechanism (ActivityLog + AuditEntry written by every data-changing process). The sandbox shows
 * its result in the Audit tab of a record, so every case drives a real change (add / update / archive / restore) on a Person or
 * Company and reads the Audit tab. Records are created per test (keyword "Playwright" + run tag) and are not deleted.
 * Case ids are TC_ADC_nnn; `description` names the use-case line it covers (MF-n, AF-n, TC-n of section 12).
 */
const MODULE = 'Audit Data Changes';

const kw = env.keyword;
const digits = env.runTag.replace(/\D/g, '');
const email = (...parts) => `${kw.toLowerCase()}.${parts.join('.')}.${digits}@example.com`.toLowerCase();
const handle = name => `${kw.toLowerCase()}_${name.toLowerCase()}_${digits}`;

/** Person seed for the record of one test; `n` keeps the records of different tests apart. */
const personSeed = n => ({
  firstName: 'Audrey', middleName: 'Quinn', lastName: `Audit${n}`, handle: handle(`audrey${n}`), email: email('audrey', `audit${n}`),
});

/** Company seed (Update flow on a second entity). */
const companySeed = n => ({
  tradeName: `${kw} Audit Co ${n} ${env.runTag}`, legalName: `${kw} Audit Co ${n} LLC`, entityType: 'LLC', roles: ['Prospect'],
});

/** Audit "Action" values the tab shows (AuditAction = Added, Updated, Deleted, SoftDelete, Restore, Execute). */
const ACTION = { added: 'Added', updated: 'Updated', softDelete: 'SoftDelete', restore: 'Restore' };

/** The header every ActivityLog group carries ("Date: 12/07/2026 06:34:45 PM changed by <user>"). */
const HEADER_RE = /^Date:\s*\d{2}\/\d{2}\/\d{4}\s+\d{2}:\d{2}:\d{2}\s+(AM|PM)\s+changed by\s+\S+/i;

/** Technical columns that exclusion rules (AuditExclusionField) keep out of the audit. */
const EXCLUDED_FIELDS = ['RowVersion', 'CreatedAtUtc', 'ModifiedAtUtc', 'UpdatedAtUtc', 'LastModifiedUtc'];

const { personNegativeCases: neg } = require('./personNegativeData');

const tc = (no, def) => ({ id: `TC_ADC_${String(no).padStart(3, '0')}`, ...def });

const cases = {
  // ---------- MF-1 / MF-2 / MF-5: insert ----------
  insertGroup: tc(1, {
    severity: 'critical', name: 'Adding a record creates one ActivityLog group with its AuditEntry rows',
    description: 'Verify adding a record writes one ActivityLog (one audit group) and AuditEntry rows for it (MF-2, MF-5, TC-1).',
    condition: 'A Person is added with first, middle and last name, handle and e-mail.',
    expected: 'The Audit tab shows exactly one group with at least one row.',
  }),
  insertAdded: tc(2, {
    severity: 'critical', name: 'Insert rows carry the Added action, an empty old value and the new value',
    description: 'Verify every AuditEntry of an insert has AuditAction Added, no old value and the entered value as new value (MF-5).',
    condition: 'A Person was just added.',
    expected: 'Every row is Added with an empty Old Value; FirstName, MiddleName, LastName, Handle and PrimaryEmail show the entered values.',
  }),
  oneRowPerField: tc(3, {
    severity: 'normal', name: 'One AuditEntry row per changed field',
    description: 'Verify a group lists each changed field once (MF-5: one row for each changed and auditable field).',
    condition: 'A Person was just added.',
    expected: 'No field name appears twice within the group.',
  }),
  header: tc(4, {
    severity: 'critical', name: 'Group header shows the date and the user who made the change',
    description: 'Verify the ActivityLog is linked to the signed-in user and the time of the request (MF-2, MF-5: SignIn / Person, AuditedAtUtc).',
    condition: 'A Person was just added by the signed-in user.',
    expected: 'The header reads "Date: MM/DD/YYYY hh:mm:ss AM|PM changed by <user>" with today\'s date and the name of the signed-in user.',
  }),

  // ---------- MF-5 / TC-1: update ----------
  updateOldNew: tc(5, {
    severity: 'critical', name: 'Update writes an Updated row with the old and the new value',
    description: 'Verify changing one field writes an AuditEntry with the old value, the new value and AuditAction Updated (MF-5, TC-1).',
    condition: 'A Person exists; Last Name is changed and saved.',
    expected: 'A new group has an Updated row for LastName: old = previous value, new = changed value.',
  }),
  updateMultiField: tc(6, {
    severity: 'critical', name: 'Several fields changed in one save share one ActivityLog',
    description: 'Verify one request creates one ActivityLog with one AuditEntry per changed field (MF-2, MF-5, AF-2, TC-3).',
    condition: 'A Person exists; First, Middle and Last Name are changed in one save.',
    expected: 'One new group (2 groups in all) with Updated rows for FirstName, MiddleName and LastName.',
  }),
  updateOnlyChanged: tc(7, {
    severity: 'normal', name: 'Fields that did not change are not audited',
    description: 'Verify only changed fields get an AuditEntry (MF-5: each changed and auditable field).',
    condition: 'A Person exists; only Last Name is changed and saved.',
    expected: 'The new group has no row for Handle, PrimaryEmail or MiddleName.',
  }),
  derivedField: tc(8, {
    severity: 'normal', name: 'Fields the system recalculates are audited with the change',
    description: 'Verify a derived field changed by the system as part of the request (Display Name) is audited in the same ActivityLog (MF-3, MF-5).',
    condition: 'A Person exists; First Name is changed and saved.',
    expected: 'The same group has Updated rows for FirstName and DisplayName (old and new display name).',
  }),
  separateSaves: tc(9, {
    severity: 'critical', name: 'Each save creates its own ActivityLog, newest first',
    description: 'Verify two requests produce two separate groups, listed newest first (MF-2, TC-3).',
    condition: 'A Person is added, then saved twice with different Last Names.',
    expected: 'Three groups; the newest on top; each Updated group holds only its own change.',
  }),

  // ---------- TC-2: SoftDelete / Restore ----------
  archiveSoftDelete: tc(10, {
    severity: 'critical', name: 'Archive writes a SoftDelete AuditEntry',
    description: 'Verify archiving a record creates an ActivityLog with an AuditEntry whose action is SoftDelete (TC-2, CORE-2).',
    condition: 'A Person exists; Actions -> Archive is used.',
    expected: 'The record shows the archived banner; the newest group has an ArchivedAtUtc row, old value empty, new value a timestamp, action SoftDelete.',
  }),
  restoreAudited: tc(11, {
    severity: 'critical', name: 'Restore writes a Restore AuditEntry',
    description: 'Verify restoring an archived record is audited with action Restore (AuditAction list, MF-5).',
    condition: 'An archived Person; Restore is selected.',
    expected: 'The newest group has an ArchivedAtUtc row, old value the archive timestamp, new value empty, action Restore.',
  }),
  lifecycleOrder: tc(12, {
    severity: 'normal', name: 'Add, update, archive and restore are four separate groups in order',
    description: 'Verify the full life of a record leaves one ActivityLog per operation, newest first (MF-2, AF-2).',
    condition: 'A Person is added, updated, archived and restored.',
    expected: 'Four groups, top to bottom: Restore, SoftDelete, Updated, Added.',
  }),

  // ---------- other entity ----------
  companyUpdate: tc(13, {
    severity: 'normal', name: 'Updating a Company is audited the same way',
    description: 'Verify the single audit mechanism is shared by every entity (Goal, Scope: any data-modifying operation).',
    condition: 'A Company exists; its Legal Name is changed and saved.',
    expected: 'The Company Audit tab has an Updated row for LegalName with the old and new value.',
  }),

  // ---------- no audit when nothing is written ----------
  viewNoAudit: tc(14, {
    severity: 'normal', name: 'Viewing a record writes no ActivityLog',
    description: 'Verify read-only access does not create audit groups (Scope: data-modifying operations only).',
    condition: 'A Person exists; it is opened and its Audit tab viewed twice.',
    expected: 'The number of groups stays the same.',
  }),
  invalidSaveNoAudit: tc(15, {
    severity: 'critical', type: 'Negative', name: 'A rejected save writes no audit',
    description: 'Verify a save refused by validation changes no data and so adds no ActivityLog or AuditEntry (Scope, MF-3).',
    condition: 'A Person exists; E-mail is changed to a value without "@" and Save is clicked.',
    expected: 'The validation message is shown; after re-opening the Audit tab still has only the original group.',
  }),

  // ---------- exclusion ----------
  excludedFields: tc(16, {
    severity: 'normal', name: 'Excluded technical fields are not audited',
    description: 'Verify fields suppressed by AuditExclusionField / AuditExclusionTable never appear in the audit (MF-3, TC-5).',
    condition: 'A Person was added and updated.',
    expected: 'No row is named RowVersion, CreatedAtUtc, ModifiedAtUtc, UpdatedAtUtc or LastModifiedUtc.',
  }),

  // ---------- presentation of the audit ----------
  pagedRows: tc(17, {
    severity: 'normal', name: 'A group with more than 10 rows is paged and shows every field',
    description: 'Verify a large insert keeps one row per field across pages ("Rows per page" 10 / 25 / 50 / 100) (MF-5, AF-2).',
    condition: 'A Person was just added (more than 10 audited fields).',
    expected: 'The first page holds 10 rows, Next shows the rest, Rows per page offers 10, 25, 50 and 100, and PrimaryEmail is among the rows.',
  }),
  sortByField: tc(18, {
    severity: 'minor', name: 'Audit rows are sorted by Field and can be re-sorted',
    description: 'Verify the group table is ordered by Field ascending and the Field header inverts it.',
    condition: 'A Person was updated (a group with several rows).',
    expected: 'Fields are ascending by default; clicking the Field header lists them descending.',
  }),
  readOnly: tc(19, {
    severity: 'critical', name: 'Audit records cannot be edited or deleted from the screen',
    description: 'Verify the audit history is tamper-resistant: no edit, delete or add control is offered (Goal).',
    condition: 'The Audit tab of a Person is open.',
    expected: 'The tab has no input, edit, delete or save control, only the table, sort and paging.',
  }),
};

module.exports = { MODULE, ACTION, HEADER_RE, EXCLUDED_FIELDS, neg, cases, personSeed, companySeed, email, handle };
