const { env } = require('../utils/testData');

/**
 * Use case 62529 - Override Business Rule (module CORE, docs/62529 Override Business Rule.md).
 * The use case has no page: an invoking use case raises the interrupt (explanation + justification) before a normally prohibited action.
 *
 * Differences between the use case and the sandbox (the tests check what the application does today):
 *   - the override interface cannot be raised: a Completed / Canceled project keeps Project Status read-only and no screen offers the
 *     override (62529 is the "future requirement" named in the Project and Service update specs),
 *   - CORE.BusinessRule / CORE.BusinessRuleOverride are database tables: no screen, URL or API shows them (they answer 404).
 * So the automated cases prove the interrupt is NOT shown where no Business Rule is violated or no override entry exists; the cases that
 * need the dialog are listed as skipped with their reason and are to be enabled when the dialog ships.
 *
 * Every created project is named "Playwright OBR <label> <MMDD-HHmmss>-<random>" and stays in the sandbox (NO CLEANUP).
 */
const MODULE = 'Override Business Rule';

const kw = env.keyword;
const tag = env.runTag;
const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
const name = label => `${kw} OBR ${label} ${tag}-${rand}`;

const DATA = {
  project: label => ({ projectName: name(label), details: {} }),
};

const MISSING_PATHS = ['/BusinessRule', '/BusinessRuleOverride', '/Core/BusinessRule'];

const COND = 'The signed-in user can update projects (the invoking use case verifies the elevated permission, BR-3).';
const NEG = { type: 'Negative' };
const tc = (id, severity, title, description, condition, expected, extra = {}) => ({ id, severity, name: title, description, condition, expected, ...extra });

const overrideCases = {
  completedNoDialog: tc('TC_OBR_001', 'critical', 'A Completed project offers no override of its read-only Project Status',
    'Verify a project saved as Completed opens with Project Status read-only, shows no override interface and holds no override markup (MF-1, BR-1: the interrupt can only come from an invoking use case).',
    COND, 'Project Status is not editable and no override dialog is shown (override is not reachable yet).', NEG),
  canceledNoDialog: tc('TC_OBR_002', 'high', 'A Canceled project offers no override of its read-only Project Status',
    'Verify the same for the second terminal status, Canceled (MF-1, BR-1).',
    COND, 'Project Status is not editable and no override dialog is shown.', NEG),
  noInterruptNormalSave: tc('TC_OBR_003', 'high', 'A normal status change is saved with no override interruption',
    'Verify changing an Active project to Completed (no Business Rule is violated) saves straight away: the override interface never interrupts an allowed action (MF-1).',
    COND, 'The project is saved; no override dialog appears.'),
  noScreens: tc('TC_OBR_004', 'normal', 'Business Rule and Business Rule Override have no screen of their own',
    'Verify /BusinessRule, /BusinessRuleOverride and /Core/BusinessRule do not exist: viewing or maintaining rules and overrides is out of scope (Scope: Out of Scope).',
    'Signed in.', 'Each path answers 404.', NEG),
};

/** Cases that cannot be automated here: listed as skipped tests with their reason (the case description). */
const notAutomated = {
  dialogContent: tc('TC_OBR_005', 'critical', 'The override interface explains the Business Rule being overridden',
    'MF-1: the dialog shows the explanation rendered by the Scenario linked to the BusinessRule - the dialog does not exist in the sandbox yet.', COND, 'Explanation of the rule and a Justification field.'),
  justificationRequired: tc('TC_OBR_006', 'critical', 'Justification is required when the Business Rule requires it',
    'AF-3 / BR-2: needs the dialog and a BusinessRule with isJustificationRequired = true.', COND, 'Required validation message; no override is completed.', NEG),
  justificationOptional: tc('TC_OBR_007', 'high', 'The override completes without justification when it is not required',
    'MF-2 / BR-2: needs the dialog and a BusinessRule with isJustificationRequired = false.', COND, 'Control returns to the invoking use case; the override is recorded with no JustificationText.'),
  completeOverride: tc('TC_OBR_008', 'critical', 'Confirming an override with justification returns control with no success message',
    'MF-2 / BR-7: needs the dialog; the BusinessRuleOverride record (EntityRecordID, PersonIDF, JustificationText) is only visible in the database.', COND, 'Control returns to the invoking use case; no success message.'),
  declineOverride: tc('TC_OBR_009', 'high', 'Closing the override interface records nothing and returns control',
    'AF-4: needs the dialog.', COND, 'No BusinessRuleOverride record; no scenario message; control returns to the invoking use case.', NEG),
  inactiveRule: tc('TC_OBR_010', 'high', 'An inactive Business Rule is overridden silently and still recorded',
    'AF-2 / BR-1: needs a BusinessRule with isActive = false and database access to the BusinessRuleOverride record.', COND, 'No interface; an override record with null JustificationText exists.'),
  recordNotFound: tc('TC_OBR_011', 'high', 'An unknown EntityRecordID shows "Record not found" and creates no override',
    'AF-1 / BR-4: the invoking use case supplies EntityRecordID, the user cannot enter one; the scenario number is not assigned yet.', COND, 'Record not found message, Xeo staff alerted, no BusinessRuleOverride record.', NEG),
  immutableChain: tc('TC_OBR_012', 'normal', 'BusinessRuleOverride records are immutable and hash-chained',
    'BR-6: RowHash / PreviousRowHash and the append-only rule are database level; no screen or API exposes them.', COND, 'Records cannot be changed or deleted; each row links to the previous hash.', NEG),
};

module.exports = { MODULE, DATA, MISSING_PATHS, name, overrideCases, notAutomated };
