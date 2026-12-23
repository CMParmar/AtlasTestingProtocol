const { env } = require('../utils/testData');

/**
 * Spec 62610 - Update Service.ServiceStage Domain Use Case (module SERV). The domain use case has no screen of its own; the
 * tests drive it through the two UI channels that invoke it (see pages/service/updateServiceStagePage.js):
 *   Explicit stage update  - Deliverable WITHOUT a workflow: Deliverable Stage changed on View & Edit Service -> Save.
 *   Derived stage evaluation - Deliverable WITH a workflow: the stage follows the work items of the workflow steps; a work
 *                              item status change (drawer -> Save) re-evaluates it.
 * The result is read back from the Deliverable (Stage) and its History tab (Stage records = ServiceStageHistory).
 *
 * Test data - built once per run by the first test that needs it (ONE worker, in order) and reused:
 *   Deliverable Type "Playwright USS Deliverable Type <tag>" (Fixed Price, Hour); both templates compatible.
 *   Templates (published; the Service Stage of each step decides the derived stage; steps in SortOrder):
 *     Stage Flow    default stage Planning | Scope (Planning) | Design (Design) | Build (Development) | Verify (Review)
 *     Default Flow  default stage Design   | Plan (Planning)  | Develop (Development) | Accept (Review)
 *   Deliverables on the account (no project):
 *     Manual    no workflow, created Planning - explicit updates, negative saves, a work item added by hand
 *     Progress  Stage Flow - work items moved step by step (progression, regression, Skipped, last step, all complete)
 *     Final     Stage Flow - steps completed last-to-first, plus a work item added by hand that stays Not Started
 *     Race      Stage Flow - two work items completed at the same time from two tabs
 *     Default   Default Flow - stage on create = template default (Design) although the first step is Planning
 * NO CLEANUP: every record stays in the sandbox and is listed in the dated workbook.
 *
 * Optional environment: SERVICE_ACCOUNT_NAME (account the Deliverables are created on, default "Stratym Test case factory").
 */
const MODULE = 'Update Service Stage';

const kw = env.keyword;
const tag = env.runTag;
const name = label => `${kw} USS ${label} ${tag}`;

// Sandbox stages / statuses (observed on /Service/Edit and in the work item drawer, 2026-12-02)
const STAGE = { planning: 'Planning', design: 'Design', development: 'Development', review: 'Review', waiting: 'Waiting' };
const STAGES_OFFERED = ['Requested', 'Planning', 'Design', 'In Progress', 'Waiting', 'Development', 'Awaiting Sandbox Deployment', 'Review', 'Delivered'];
const WI = { notStarted: 'Not Started', inProgress: 'In Progress', onHold: 'On Hold', completed: 'Completed', skipped: 'Skipped' };
const SERVICE_STATUS = { active: 'Active', paused: 'Pause' };

const step = (label, staffRole, serviceStage, estimatedHours, description) => ({
  stepName: `${kw} ${label}`, description: `${kw} ${description}`,
  staffRole, workItemType: 'Execution', serviceStage, estimatedHours, percentComplete: '',
});

const S = {
  scope: step('Scope', 'Project Manager', STAGE.planning, '2', 'Scope - first step, stage Planning.'),
  design: step('Design Step', 'UI Designer', STAGE.design, '4', 'Design - second step, stage Design.'),
  build: step('Build', 'Developer', STAGE.development, '8', 'Build - third step, stage Development.'),
  verify: step('Verify', 'QA Reviewer', STAGE.review, '3', 'Verify - last step (highest SortOrder), stage Review.'),
  plan: step('Plan', 'Project Manager', STAGE.planning, '2', 'Plan - first step, stage Planning (template default stage is Design).'),
  develop: step('Develop', 'Developer', STAGE.development, '6', 'Develop - second step, stage Development.'),
  accept: step('Accept', 'Client Success', STAGE.review, '1', 'Accept - last step, stage Review.'),
};

const TEMPLATES = {
  stage: {
    templateName: name('Stage Flow'), description: `${kw} one step per stage: Planning, Design, Development, Review.`, defaultStage: STAGE.planning,
    steps: [S.scope, S.design, S.build, S.verify], gates: [],
  },
  default: {
    templateName: name('Default Flow'), description: `${kw} default stage Design while the first step is Planning.`, defaultStage: STAGE.design,
    steps: [S.plan, S.develop, S.accept], gates: [],
  },
};

const DELIVERABLES = {
  manual: { name: name('Manual Deliverable'), template: null, stage: STAGE.planning },
  progress: { name: name('Progress Deliverable'), template: 'stage' },
  final: { name: name('Final Deliverable'), template: 'stage' },
  race: { name: name('Race Deliverable'), template: 'stage' },
  defaulted: { name: name('Default Deliverable'), template: 'default' },
};

const SCENARIO = {
  account: process.env.SERVICE_ACCOUNT_NAME || 'Stratym Test case factory',
  deliverableType: { serviceItemName: name('Deliverable Type'), description: `${kw} Deliverable Type for the Update Service Stage tests`,
    accountName: 'Stage Revenue', accountingId: `ACC-USS-${tag.replace(/\D/g, '')}`, isTaxable: false, allowedBillingTypes: ['Fixed Price'],
    defaultBillingType: '', unitOfMeasure: 'Hour', typicalHours: '' },
  explicit: {
    change: STAGE.design,                                            // TC_USS_002 / 003 / 004: Planning -> Design
    description: `${kw} Description edit only - the stage is not part of this save.`,
    rapid: [STAGE.development, STAGE.review, STAGE.waiting],         // TC_USS_007: saved back to back
    race: { first: STAGE.development, stale: STAGE.design },          // TC_USS_009: tab A saves first, tab B saves its stale form
  },
  manualItem: { workItemName: `${kw} USS Standalone Check ${tag}`, staffRole: 'Developer', estimatedHours: '1', description: `${kw} added by hand on the Deliverable without a workflow.` },
  adHocItem: { workItemName: `${kw} USS Ad-hoc Note ${tag}`, staffRole: 'Tester', estimatedHours: '1', description: `${kw} added by hand on a workflow Deliverable - not a workflow step.` },
  stableMs: 6_000,
};

/**
 * Work item plans of the derived-mode Deliverables, in test order: each entry = the status changes of one test and the stage
 * expected after them; `record` = a new Stage record is expected (false: the evaluation gives the current stage again).
 * The spec applies an entry once (progress cached), so a rerun never replays a change (e.g. reopening Scope again).
 */
const PLANS = {
  progress: {
    scopeStarted: { changes: [[S.scope, WI.inProgress]], stage: STAGE.planning, record: false },
    scopeDone: { changes: [[S.scope, WI.completed]], stage: STAGE.design, record: true },
    designDone: { changes: [[S.design, WI.completed]], stage: STAGE.development, record: true },
    scopeReopened: { changes: [[S.scope, WI.inProgress]], stage: STAGE.planning, record: true },
    scopeDoneAgain: { changes: [[S.scope, WI.completed]], stage: STAGE.development, record: true },
    buildSkipped: { changes: [[S.build, WI.skipped]], stage: STAGE.review, record: true },
    verifyOnHold: { changes: [[S.verify, WI.onHold]], stage: STAGE.review, record: false },
    verifyDone: { changes: [[S.verify, WI.completed]], stage: STAGE.review, record: false },
  },
  // Final Deliverable: later steps completed first (stage stays Planning), then the first step (stage jumps to Review)
  final: {
    laterFirst: { changes: [[S.verify, WI.completed], [S.build, WI.completed], [S.design, WI.completed]], stage: STAGE.planning, record: false },
    lastOne: { changes: [[S.scope, WI.completed]], stage: STAGE.review, record: true },
  },
  defaulted: {
    planDone: { changes: [[S.plan, WI.completed]], stage: STAGE.development, record: true },
  },
};
// Stage records of the Progress Deliverable, oldest first, once every change above is made (no record for a no-change evaluation)
const PROGRESS_HISTORY = [STAGE.planning, STAGE.design, STAGE.development, STAGE.planning, STAGE.development, STAGE.review];

// Race Deliverable: completed at the same time from two tabs
const RACE = { steps: [S.scope, S.design], status: WI.completed, expected: STAGE.development };

const INVALID = { stageId: '999999', stageText: `${kw} Invalid Stage`, serviceId: '999999999', accessDenied: 'Access Denied' };
const TEXT = { stageRequired: 'Deliverable Stage is required' };

const NEG = { type: 'Negative' };
const tc = (id, severity, title, description, condition, expected, extra = {}) => ({ id, severity, name: title, description, condition, expected, ...extra });

const MANUAL = 'Manual Deliverable (no workflow template, created stage Planning).';
const FLOW = 'Stage Flow: Scope (Planning) | Design Step (Design) | Build (Development) | Verify (Review).';
const PROG = `Progress Deliverable on the ${FLOW}`;

const stageCases = {
  // ------------------------------------------------------------------ explicit stage update (Manual Deliverable)
  explicitOffered: tc('TC_USS_001', 'normal', 'Explicit mode: the stage can be chosen on a Deliverable without a workflow',
    'Verify a Deliverable without a workflow template offers an editable, required Deliverable Stage with the sandbox stages, shows its created stage and has one Stage record in History (explicit mode entry point).',
    MANUAL, 'Stage editable; stages offered; current Planning; one Stage record.'),
  explicitChange: tc('TC_USS_002', 'critical', 'Explicit mode: a valid stage change is saved',
    'Verify changing the stage Planning -> Design and saving updates Service.ServiceStageIDF (QA Case 1, MF-1 steps 3-4).',
    `${MANUAL} Stage set to Design, Save.`, 'Stage Design after reopening the Deliverable.'),
  explicitHistory: tc('TC_USS_003', 'critical', 'Explicit mode: exactly one history record with the right From / To',
    'Verify the successful change adds exactly one Stage record "Design", whose previous Stage record is "Planning" (From / To), and no Status record (QA Case 4, MF-1 step 5, BR "every change records history").',
    `${MANUAL} After TC_USS_002.`, 'Stage records +1: newest Design, previous Planning; Status records unchanged.'),
  explicitActor: tc('TC_USS_004', 'normal', 'Explicit mode: the record is attributed to the user (Actor = Person)',
    'Verify the Stage record of the explicit change shows the signed-in user (ChangedBy = Actor) and today\'s date (QA Test Case 11, MF-1 step 5.3 / 5.4).',
    `${MANUAL} Record of TC_USS_002.`, 'Stage record by the user\'s initials, dated today.'),
  noChangeSave: tc('TC_USS_005', 'critical', 'Saving without a stage change records nothing',
    'Verify a save that only edits the Description (stage unchanged) leaves the stage as it was and adds no Stage record (QA Case 3: Success - No Change Required).',
    `${MANUAL} Description edited, stage left as is, Save.`, 'Stage unchanged; Stage record count unchanged.', NEG),
  sameStageRetry: tc('TC_USS_006', 'critical', 'Re-applying the current stage is a no-op (idempotent retry)',
    'Verify choosing the current stage again and saving twice (the same request retried after success) adds no duplicate Stage record (QA Test Case 3 / 18).',
    `${MANUAL} Current stage re-selected, Save, Save again.`, 'Stage unchanged; no new Stage record.', NEG),
  rapidUpdates: tc('TC_USS_007', 'critical', 'Rapid sequential stage updates are all recorded in order',
    'Verify three stage changes saved back to back (Development, Review, Waiting) give three Stage records in that order, newest first (QA Test Case 17).',
    `${MANUAL} Development, Review, Waiting saved one right after the other.`, 'Newest three Stage records: Waiting, Review, Development; stage Waiting.'),
  statusNoStage: tc('TC_USS_008', 'normal', 'A status change does not change or record the stage',
    'Verify changing the Deliverable status (Active -> Pause -> Active) leaves the stage unchanged and adds no Stage record (Out of scope: ServiceStatus changes).',
    `${MANUAL} Status Pause, Save; status Active, Save.`, 'Stage unchanged; Stage records unchanged; two Status records.', NEG),
  explicitConcurrency: tc('TC_USS_009', 'critical', 'Concurrent explicit updates leave a consistent stage and history',
    'Verify two tabs editing the same Deliverable (tab A saves Development, then tab B saves its stale form with Design) end with a stage that matches the newest Stage record, one record per applied change and no duplicates (QA Case 5 / Test Case 5, Concurrency Note).',
    `${MANUAL} Two tabs open the Deliverable; A saves Development; B (stale ServiceTS) saves Design.`, 'Final stage = newest Stage record; records = applied changes; no duplicate records.'),

  // ------------------------------------------------------------------ negative (Manual Deliverable)
  invalidStage: tc('TC_USS_010', 'critical', 'An unknown stage is rejected without changes',
    'Verify a save with a RequestedServiceStageID that is not a ServiceStage of the sandbox (option injected into the form) is refused: the stage and its history stay unchanged (QA Case 2: Failure - Invalid Stage for ServiceItem).',
    `${MANUAL} Stage id ${INVALID.stageId} ("${INVALID.stageText}") posted.`, 'Rejected; stage unchanged; no Stage record.', NEG),
  emptyStage: tc('TC_USS_011', 'normal', 'An empty stage is rejected',
    'Verify clearing Deliverable Stage and saving shows "Deliverable Stage is required" and changes nothing (Parameters: an effective stage is required).',
    `${MANUAL} Stage set to "Select" (empty), Save.`, '"Deliverable Stage is required"; stage unchanged; no Stage record.', NEG),
  missingActor: tc('TC_USS_012', 'critical', 'A stage change without a signed-in actor is rejected',
    'Verify a stage change posted after the session is gone (no Actor) is refused - the user is sent to sign in - and nothing is persisted (QA Test Case 14: Actor = null).',
    `${MANUAL} Stage changed, session cookies removed, Save.`, 'Sign-in page / refusal; stage and history unchanged.', NEG),
  invalidServiceSave: tc('TC_USS_013', 'critical', 'A stage change for an unknown ServiceID is rejected',
    `Verify a stage change posted for ServiceID ${INVALID.serviceId} (form re-targeted) is refused and the open Deliverable is not changed (QA Test Case 15).`,
    `${MANUAL} Form action + hidden ServiceID set to ${INVALID.serviceId}, stage changed, Save.`, 'Refused; the Manual Deliverable keeps its stage and history.', NEG),
  invalidServiceOpen: tc('TC_USS_014', 'normal', 'An unknown ServiceID cannot be opened for a stage update',
    `Verify /Service/Edit/${INVALID.serviceId} shows Access Denied with no Deliverable Stage control (QA Test Case 15).`,
    `ServiceID ${INVALID.serviceId} (does not exist).`, 'Access Denied; no stage control.', NEG),

  // ------------------------------------------------------------------ derived stage evaluation (Progress Deliverable)
  defaultStage: tc('TC_USS_015', 'critical', 'A Deliverable created from a template starts at the template default stage',
    'Verify a Deliverable created on Stage Flow gets WorkflowTemplate.DefaultServiceStageIDF (Planning), shows the stage read-only (derived mode) and one Stage record (BR "new Service from a WorkflowTemplate", QA Test Case 16 / 19).',
    `${PROG} Just created, all work items Not Started.`, 'Stage Planning, read-only; one Stage record Planning.'),
  nonTerminalNoChange: tc('TC_USS_016', 'critical', 'A non-terminal work item status leaves the stage unchanged',
    'Verify setting Scope (first step) In Progress re-evaluates to the same stage: stays Planning, no Stage record (MF-1 step 2: No Change Required; Satisfied WorkItem needs IsTerminal = 1).',
    `${PROG} Scope set In Progress.`, 'Stage Planning; no new Stage record.', NEG),
  progression: tc('TC_USS_017', 'critical', 'Derived: completing the first step moves to the next step stage',
    'Verify completing Scope sets the stage to the earliest incomplete step (Design Step -> Design) and records it (QA Test Case 6).',
    `${PROG} Scope set Completed.`, 'Stage Design; Stage record Design added.'),
  progressionNext: tc('TC_USS_018', 'critical', 'Derived: completing the next step moves on again',
    'Verify completing Design Step sets the stage to Development (Build) and records it (QA Test Case 6).',
    `${PROG} Design Step set Completed.`, 'Stage Development; Stage record Development added.'),
  regression: tc('TC_USS_019', 'critical', 'Derived: reopening an earlier step regresses the stage',
    'Verify reopening Scope (Completed -> In Progress) sets the stage back to Planning and records it (QA Test Case 7, BR "stage regression").',
    `${PROG} Scope set back to In Progress (Design Step still Completed).`, 'Stage Planning; Stage record Planning added.'),
  recovery: tc('TC_USS_020', 'normal', 'Derived: completing the reopened step skips the steps already satisfied',
    'Verify completing Scope again goes straight to Development - Design Step is still satisfied - with one record (QA Test Case 6, earliest incomplete step).',
    `${PROG} Scope set Completed again.`, 'Stage Development; one Stage record Development added.'),
  skippedTerminal: tc('TC_USS_021', 'critical', 'Derived: a Skipped work item satisfies its step',
    'Verify setting Build to Skipped (terminal, work that will not be performed) satisfies the step: the stage moves to Review (Verify) (Language: Satisfied WorkItem IsTerminal = 1).',
    `${PROG} Build set Skipped.`, 'Stage Review; Stage record Review added.'),
  lastStepIncomplete: tc('TC_USS_022', 'normal', 'Boundary: only the last step incomplete keeps the final step stage',
    'Verify with every step satisfied but Verify (On Hold, non-terminal) the stage is the final step stage Review, with no new record (QA Test Case 20).',
    `${PROG} Verify set On Hold.`, 'Stage Review; no new Stage record.', NEG),
  allComplete: tc('TC_USS_023', 'critical', 'All steps complete: the final stage (highest SortOrder)',
    'Verify completing Verify (all steps satisfied) keeps the stage at the final stage Review - the stage of the highest SortOrder step - with no duplicate record (QA Test Case 13, Language: Final Stage).',
    `${PROG} Verify set Completed.`, 'Stage Review; no duplicate Stage record.'),
  derivedHistory: tc('TC_USS_024', 'critical', 'Derived: one history record per stage change, in order, by the user',
    `Verify the History tab lists exactly the derived stage changes, oldest first ${PROGRESS_HISTORY.join(' -> ')}, each by the user who changed the work item (QA Case 4, MF-1 step 5, Test Case 11).`,
    `${PROG} After TC_USS_015 - 023.`, `Stage records ${PROGRESS_HISTORY.join(', ')}; user's initials on each.`),

  // ------------------------------------------------------------------ derived: completion order (Final Deliverable)
  earliestIncomplete: tc('TC_USS_025', 'critical', 'Derived: the earliest incomplete step decides, not the completion count',
    'Verify completing Verify, Build and Design Step (all but the first step) keeps the stage at Planning - Scope, the lowest SortOrder step, is incomplete - with no new record (QA Test Case 6 / 19).',
    `Final Deliverable on the ${FLOW} Verify, Build, Design Step set Completed (in that order).`, 'Stage Planning; no new Stage record.', NEG),
  jumpToFinal: tc('TC_USS_026', 'critical', 'Derived: completing the last open step jumps straight to the final stage',
    'Verify completing Scope (now the only incomplete step) sets the final stage Review in one change with exactly one record (QA Test Case 13).',
    `Final Deliverable after TC_USS_025: Scope set Completed.`, 'Stage Review; exactly one new Stage record (Review).'),
  outsideWorkflow: tc('TC_USS_027', 'normal', 'A work item outside the workflow does not affect the derived stage',
    'Verify a work item added by hand (not a workflow step) and left Not Started does not hold the stage back: with every step complete the stage is Review (Language: Step = WorkflowStep).',
    'Final Deliverable: "+ Work Item" Playwright USS Ad-hoc Note (Not Started); all steps Completed.', 'Stage Review; Ad-hoc Note still Not Started.'),

  // ------------------------------------------------------------------ template default stage (Default Deliverable)
  templateDefault: tc('TC_USS_028', 'critical', 'The template default stage is used even when the first step has another stage',
    'Verify a Deliverable created on Default Flow (DefaultServiceStageIDF Design, first step Plan = Planning) starts at Design (BR: Service.ServiceStageIDF from WorkflowTemplate.DefaultServiceStageIDF; 62850).',
    'Default Deliverable on Default Flow: Plan (Planning) | Develop (Development) | Accept (Review); default stage Design.', 'Stage Design; one Stage record Design.'),
  defaultThenDerived: tc('TC_USS_029', 'normal', 'After the first work item change the stage is derived from the steps',
    'Verify completing Plan on the Default Deliverable sets the derived stage Development (Develop) and records it.',
    'Default Deliverable: Plan set Completed.', 'Stage Development; Stage record Development added.'),

  // ------------------------------------------------------------------ no template / concurrency
  noTemplate: tc('TC_USS_030', 'critical', 'No template: completing a work item does not derive a stage',
    'Verify on the Deliverable without a workflow, completing a work item added by hand performs no stage derivation: stage and history unchanged (QA Test Case 8: Success - No Change Required).',
    `${MANUAL} "+ Work Item" Playwright USS Standalone Check, set Completed.`, 'Stage unchanged; no new Stage record.', NEG),
  derivedConcurrency: tc('TC_USS_031', 'critical', 'Concurrent work item completions re-evaluate to the correct stage',
    'Verify completing Scope and Design Step at the same time from two tabs ends at Development - the stage of the latest committed state - with no duplicate record (QA Case 5 / Test Case 5, Concurrency Note).',
    `Race Deliverable on the ${FLOW} Scope (tab A) and Design Step (tab B) set Completed simultaneously.`, 'Stage Development; newest Stage record Development; no duplicate records.',
    { defect: 'Concurrent work item saves lose an update: when Scope and Design Step are saved at the same time from two tabs, both POST /WorkItem/AddEditWorkItem calls are answered but Design Step stays "Not Started" (reproduced in every run, on fresh Deliverables).' }),
};

module.exports = { MODULE, STAGE, STAGES_OFFERED, WI, SERVICE_STATUS, S, TEMPLATES, DELIVERABLES, SCENARIO, PLANS, PROGRESS_HISTORY, RACE, INVALID, TEXT, stageCases };
