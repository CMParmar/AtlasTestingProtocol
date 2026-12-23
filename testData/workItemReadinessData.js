const { env } = require('../utils/testData');

/**
 * Spec 63072 - Calculate WorkItem Readiness Flags (module TASK). The flags have no screen of their own: they show as the
 * readiness icon of each work item on the Deliverable's Work Items tab (see pages/service/workItemReadinessPage.js):
 *   NotReadyToStart = not ready to start; ReadyToStart = ready to start, not ready to complete; ReadyToComplete = both.
 *
 * Test data - built once per run by the first test that needs it (ONE worker, in order) and reused:
 *   Deliverable Type "Playwright WRC Deliverable Type <tag>" (Fixed Price, Hour); the four templates below are compatible.
 *   Project "Playwright WRC Project <tag>" (Active, phase Planning) - only for the Phase Flow Deliverable.
 *   Templates (published, Default Service Stage Planning; gates set on the template, materialized on the Deliverable):
 *     Gate Flow        Intake | Draft  start: Intake Completed | Review  start: Draft Started |
 *                      Publish  start: Intake Completed AND Review Completed (two required)
 *     Completion Flow  Prepare | Assemble  completion: Prepare Completed | Inspect  start: Prepare Started, completion: Assemble Completed
 *     Option Flow      Route A | Route B | Merge  start: Route A Completed OR Route B Completed |
 *                      Finalize  start: Merge Started (required) AND (Route A Started OR Route B Started)
 *     Phase Flow       Kickoff | Phase Design  project phase gate Design + start: Kickoff Completed | Phase Review  project phase gate Review
 *   Deliverables: Gate, Fallback (Gate Flow), Completion, Option, Phase (Phase Flow, on the project), Manual (no workflow,
 *   one work item added by hand), Empty (no workflow, no work items).
 * Project phases (sandbox, in execution order): Planning, Design, Development, Testing, Review, Acceptance.
 * NO CLEANUP: every record stays in the sandbox and is listed in the dated workbook.
 *
 * Optional environment: SERVICE_ACCOUNT_NAME (account the Deliverables and the project are created on, default "Stratym Test case factory").
 */
const MODULE = 'WorkItem Readiness';

const kw = env.keyword;
const tag = env.runTag;
const name = label => `${kw} WRC ${label} ${tag}`;

const step = (label, staffRole, estimatedHours, description) => ({
  stepName: `${kw} ${label}`, description: `${kw} ${description}`,
  staffRole, workItemType: 'Execution', serviceStage: 'Planning', estimatedHours, percentComplete: '',
});

const S = {
  intake: step('Intake', 'Project Manager', '2', 'Intake - no prerequisites.'),
  draft: step('Draft', 'Developer', '4', 'Draft - starts once Intake is Completed.'),
  review: step('Review', 'QA Reviewer', '2', 'Review - starts once Draft is Started.'),
  publish: step('Publish', 'Client Success', '1', 'Publish - starts once Intake AND Review are Completed.'),
  prepare: step('Prepare', 'Project Manager', '2', 'Prepare - no prerequisites.'),
  assemble: step('Assemble', 'Developer', '5', 'Assemble - may start at once, completes once Prepare is Completed.'),
  inspect: step('Inspect', 'QA Reviewer', '2', 'Inspect - starts once Prepare is Started, completes once Assemble is Completed.'),
  routeA: step('Route A', 'Developer', '3', 'Route A - one of the two alternatives.'),
  routeB: step('Route B', 'Architect', '3', 'Route B - the other alternative.'),
  merge: step('Merge', 'Developer', '2', 'Merge - starts once Route A OR Route B is Completed.'),
  finalize: step('Finalize', 'Project Manager', '1', 'Finalize - needs Merge Started AND (Route A OR Route B Started).'),
  kickoff: step('Kickoff', 'Project Manager', '1', 'Kickoff - no prerequisites, no phase gate.'),
  phaseDesign: step('Phase Design', 'UI Designer', '3', 'Phase Design - project phase gate Design and Kickoff Completed.'),
  phaseReview: step('Phase Review', 'QA Reviewer', '2', 'Phase Review - project phase gate Review.'),
};

const dep = (s, selection, condition) => ({ step: s.stepName, selection, condition });

const TEMPLATES = {
  gate: {
    templateName: name('Gate Flow'), description: `${kw} required start gates (Completed / Started conditions).`, defaultStage: 'Planning',
    steps: [S.intake, S.draft, S.review, S.publish],
    gates: [
      { dependent: S.draft.stepName, gate: 'start', deps: [dep(S.intake, 'Required', 'Completed')] },
      { dependent: S.review.stepName, gate: 'start', deps: [dep(S.draft, 'Required', 'Started')] },
      { dependent: S.publish.stepName, gate: 'start', deps: [dep(S.intake, 'Required', 'Completed'), dep(S.review, 'Required', 'Completed')] },
    ],
  },
  completion: {
    templateName: name('Completion Flow'), description: `${kw} completion gates.`, defaultStage: 'Planning',
    steps: [S.prepare, S.assemble, S.inspect],
    gates: [
      { dependent: S.assemble.stepName, gate: 'completion', deps: [dep(S.prepare, 'Required', 'Completed')] },
      { dependent: S.inspect.stepName, gate: 'start', deps: [dep(S.prepare, 'Required', 'Started')] },
      { dependent: S.inspect.stepName, gate: 'completion', deps: [dep(S.assemble, 'Required', 'Completed')] },
    ],
  },
  option: {
    templateName: name('Option Flow'), description: `${kw} OR dependency sets.`, defaultStage: 'Planning',
    steps: [S.routeA, S.routeB, S.merge, S.finalize],
    gates: [
      { dependent: S.merge.stepName, gate: 'start', deps: [dep(S.routeA, 'Alternative', 'Completed'), dep(S.routeB, 'Alternative', 'Completed')] },
      { dependent: S.finalize.stepName, gate: 'start', deps: [dep(S.merge, 'Required', 'Started'), dep(S.routeA, 'Alternative', 'Started'), dep(S.routeB, 'Alternative', 'Started')] },
    ],
  },
  phase: {
    templateName: name('Phase Flow'), description: `${kw} project phase gates.`, defaultStage: 'Planning',
    steps: [S.kickoff, S.phaseDesign, S.phaseReview],
    gates: [
      { dependent: S.phaseDesign.stepName, gate: 'start', deps: [dep(S.kickoff, 'Required', 'Completed')], phase: 'Design' },
      { dependent: S.phaseReview.stepName, gate: 'start', deps: [], phase: 'Review' },
    ],
  },
};

const DELIVERABLES = {
  gate: { name: name('Gate Deliverable'), template: 'gate' },
  fallback: { name: name('Fallback Deliverable'), template: 'gate' },
  completion: { name: name('Completion Deliverable'), template: 'completion' },
  option: { name: name('Option Deliverable'), template: 'option' },
  phase: { name: name('Phase Deliverable'), template: 'phase', project: true },
  manual: { name: name('Manual Deliverable'), template: null },
  empty: { name: name('Empty Deliverable'), template: null },
};

const MANUAL_ITEMS = {
  onWorkflow: { workItemName: `${kw} Ad-hoc Check ${tag}`, staffRole: 'Tester', estimatedHours: '1', description: `${kw} added by hand on a Deliverable with a workflow - no prerequisites.` },
  noWorkflow: { workItemName: `${kw} Standalone Task ${tag}`, staffRole: 'Developer', estimatedHours: '2', description: `${kw} added by hand on a Deliverable without a workflow.` },
};

const SCENARIO = {
  deliverableType: { serviceItemName: name('Deliverable Type'), description: `${kw} Deliverable Type for the readiness calculation tests`,
    accountName: 'Readiness Revenue', accountingId: `ACC-WRC-${tag.replace(/\D/g, '')}`, isTaxable: false, allowedBillingTypes: ['Fixed Price'],
    defaultBillingType: '', unitOfMeasure: 'Hour', typicalHours: '' },
  project: { projectName: name('Project') },
  account: process.env.SERVICE_ACCOUNT_NAME || 'Stratym Test case factory',
  stage: 'Planning',
  phases: { start: 'Planning', design: 'Design', development: 'Development', review: 'Review', acceptance: 'Acceptance' },
};

const STATUS = { notStarted: 'Not Started', inProgress: 'In Progress', completed: 'Completed' };
const STATE = { notReady: 'NotReadyToStart', readyToStart: 'ReadyToStart', readyToComplete: 'ReadyToComplete' };

const NEG = { type: 'Negative' };
// Confirmed application defect (run 2026-12-01, Deliverables 64238 / 64239 / 64241): cases with `defect` are expected to
// fail and are reported as "Known Defect"; once the app is fixed they fail as "unexpectedly passed" - then remove the `defect`.
// The templates' start gates ARE saved (read back from /WorkflowTemplate/StartGateEditor: e.g. Review <- Draft Required /
// Started, Merge <- Route A / Route B Alternative / Completed), but a work item whose ONLY gate is a start gate is shown
// "Ready to complete" whatever its prerequisites. Start gates are honoured when the step also has a completion gate
// (Inspect, TC_WRC_015 / 016) and the project phase gate is honoured (TC_WRC_026 - 031).
const START_GATE_DEFECT = 'Readiness ignores the start-gate prerequisites of a work item that has no completion gate (BR-7 / BR-8 / BR-14): the template start gate is saved, yet the work item shows "Ready to complete" while its prerequisite is not met.';
const tc = (id, severity, title, description, condition, expected, extra = {}) => ({ id, severity, name: title, description, condition, expected, ...extra });

const GATE = 'Gate Deliverable on Gate Flow (Intake | Draft needs Intake Completed | Review needs Draft Started | Publish needs Intake AND Review Completed).';
const COMP = 'Completion Deliverable on Completion Flow (Assemble completes after Prepare Completed | Inspect starts after Prepare Started, completes after Assemble Completed).';
const OPT = 'Option Deliverable on Option Flow (Merge: Route A OR Route B Completed | Finalize: Merge Started AND (Route A OR Route B Started)).';
const PHASE = 'Phase Deliverable on Phase Flow, on the Active Playwright WRC project (Phase Design: gate Design + Kickoff Completed | Phase Review: gate Review).';

const readinessCases = {
  // ------------------------------------------------------------------ required start gates (Gate Deliverable)
  noPrereq: tc('TC_WRC_001', 'critical', 'A work item without prerequisites is ready to complete',
    'Verify Intake, which has no dependency and no phase gate, is ready to start and ready to complete (BR-9, BR-14, BR-15).',
    `${GATE} All work items Not Started.`, 'Intake: Ready to complete.'),
  completedUnmet: tc('TC_WRC_002', 'critical', 'An unmet "Completed" prerequisite blocks the start',
    'Verify Draft (start needs Intake Completed) is not ready to start while Intake is Not Started (BR-5, BR-7, BR-14).',
    `${GATE} Intake Not Started.`, 'Draft: Not ready to start.', { ...NEG, defect: `${START_GATE_DEFECT} Observed: Draft (start needs Intake Completed) shows "Ready to complete" while Intake is Not Started.` }),
  startedUnmet: tc('TC_WRC_003', 'critical', 'An unmet "Started" prerequisite blocks the start',
    'Verify Review (start needs Draft Started) is not ready to start while Draft is Not Started (BR-4, BR-14).',
    `${GATE} Draft Not Started.`, 'Review: Not ready to start.', { ...NEG, defect: `${START_GATE_DEFECT} Observed: Review (start needs Draft Started) shows "Ready to complete" while Draft is Not Started.` }),
  notReadyNotComplete: tc('TC_WRC_004', 'critical', 'A work item that cannot start is not ready to complete',
    'Verify a work item that is not ready to start never shows ready to complete: Publish (two unmet prerequisites, no completion gate) shows "Not ready to start" (BR-2, DL-1).',
    `${GATE} Intake and Review Not Started.`, 'Publish: Not ready to start (not Ready to complete).', { ...NEG, defect: `${START_GATE_DEFECT} Observed: Publish (start needs Intake AND Review Completed) shows "Ready to complete" while both are Not Started.` }),
  everyItem: tc('TC_WRC_005', 'normal', 'Every work item of the Deliverable has readiness flags',
    'Verify the calculation covers all work items of the Deliverable: each of the 4 work items shows one of Not ready to start / Ready to start / Ready to complete (BR-1, BR-6).',
    GATE, '4 work items, each with a readiness state.'),
  startedNotEnough: tc('TC_WRC_006', 'critical', 'A started prerequisite does not satisfy a "Completed" condition',
    'Verify Draft stays not ready to start when Intake is only In Progress (IsCompletedStatusForWorkItemDependency = 0) (BR-5).',
    `${GATE} Intake set In Progress.`, 'Draft: Not ready to start.', { ...NEG, defect: `${START_GATE_DEFECT} Observed: Draft (start needs Intake Completed) shows "Ready to complete" while Intake is only In Progress.` }),
  completedMet: tc('TC_WRC_007', 'critical', 'Completing the prerequisite releases the dependent work item',
    'Verify Draft becomes ready to start and ready to complete (no completion gate) once Intake is Completed (BR-5, BR-14, BR-15).',
    `${GATE} Intake set Completed.`, 'Draft: Ready to complete.'),
  allRequired: tc('TC_WRC_008', 'critical', 'Every required prerequisite must be satisfied',
    'Verify Publish stays not ready to start while only one of its two required prerequisites (Intake Completed) is met and Review is not Completed (BR-7).',
    `${GATE} Intake Completed, Review Not Started.`, 'Publish: Not ready to start.', { ...NEG, defect: `${START_GATE_DEFECT} Observed: Publish shows "Ready to complete" while Review (required, Completed) is Not Started.` }),
  startedMet: tc('TC_WRC_009', 'critical', 'Starting the prerequisite satisfies a "Started" condition',
    'Verify Review becomes ready once Draft is In Progress (IsStartedStatusForWorkItemDependency = 1) (BR-4, BR-14).',
    `${GATE} Draft set In Progress.`, 'Review: Ready to complete.'),
  allRequiredMet: tc('TC_WRC_010', 'critical', 'All required prerequisites met releases the work item',
    'Verify Publish becomes ready once Intake and Review are both Completed (BR-7, BR-9).',
    `${GATE} Review set Completed (Intake already Completed).`, 'Publish: Ready to complete.'),
  terminalEvaluated: tc('TC_WRC_011', 'normal', 'Completed work items stay part of the calculation',
    'Verify the Completed prerequisites (Intake, Review) are still evaluated: their dependents keep their readiness and the completed work items stay listed as Completed (BR-16).',
    `${GATE} Intake and Review Completed.`, 'Intake / Review Completed; Draft and Publish ready.'),

  // ------------------------------------------------------------------ prerequisite falls back (Fallback Deliverable, DL-2)
  fallback: tc('TC_WRC_012', 'critical', 'A work item in progress whose prerequisite is reopened is no longer ready',
    'Verify Draft, already In Progress, becomes not ready to start (and so not ready to complete) when Intake is reopened from Completed to In Progress (BR-2, DL-2).',
    'Fallback Deliverable on Gate Flow: Intake Completed, Draft In Progress, then Intake set back to In Progress.', 'Draft: Not ready to start although In Progress.', { ...NEG, defect: `${START_GATE_DEFECT} Observed: Draft stays "Ready to complete" after Intake is reopened (In Progress).` }),
  fallbackStatusOnly: tc('TC_WRC_013', 'normal', 'A dependent is evaluated on the prerequisite status, not its readiness',
    'Verify Review (start needs Draft Started) stays ready although Draft is no longer ready: Draft is still In Progress (BR-4 uses the current status).',
    'Fallback Deliverable after TC_WRC_012 (Draft In Progress but not ready).', 'Review: Ready to complete.'),

  // ------------------------------------------------------------------ completion gates (Completion Deliverable)
  completionGateOpen: tc('TC_WRC_014', 'critical', 'An unmet completion gate leaves the work item ready to start only',
    'Verify Assemble (no start gate, completion needs Prepare Completed) is ready to start but not ready to complete while Prepare is Not Started (BR-15).',
    `${COMP} All Not Started.`, 'Assemble: Ready to start.'),
  bothGatesUnmet: tc('TC_WRC_015', 'critical', 'An unmet start gate also blocks completion',
    'Verify Inspect (start needs Prepare Started) shows not ready to start - not ready to complete either - while Prepare is Not Started (BR-2, BR-15, DL-1).',
    `${COMP} Prepare Not Started.`, 'Inspect: Not ready to start.', NEG),
  startGateMet: tc('TC_WRC_016', 'critical', 'Start gate met, completion gate unmet: ready to start',
    'Verify Inspect becomes ready to start - but not ready to complete (needs Assemble Completed) - once Prepare is In Progress (BR-14, BR-15).',
    `${COMP} Prepare set In Progress.`, 'Inspect: Ready to start.'),
  completionStartedNotEnough: tc('TC_WRC_017', 'normal', 'A started prerequisite does not open a "Completed" completion gate',
    'Verify Assemble stays ready to start only while Prepare is In Progress (BR-5 on the Completion gate).',
    `${COMP} Prepare In Progress.`, 'Assemble: Ready to start.', NEG),
  completionGateMet: tc('TC_WRC_018', 'critical', 'Completing the prerequisite opens the completion gate',
    'Verify Assemble becomes ready to complete once Prepare is Completed (BR-9, BR-15).',
    `${COMP} Prepare set Completed.`, 'Assemble: Ready to complete.'),
  bothGatesMet: tc('TC_WRC_019', 'critical', 'Start and completion gates met: ready to complete',
    'Verify Inspect becomes ready to complete once Assemble is also Completed (BR-14, BR-15).',
    `${COMP} Assemble set Completed.`, 'Inspect: Ready to complete.'),

  // ------------------------------------------------------------------ OR dependency sets (Option Deliverable)
  orUnmet: tc('TC_WRC_020', 'critical', 'An OR set with no satisfied alternative blocks the start',
    'Verify Merge (Route A OR Route B Completed) is not ready to start while neither route is Completed (BR-8).',
    `${OPT} Routes Not Started.`, 'Merge: Not ready to start.', { ...NEG, defect: `${START_GATE_DEFECT} Observed: Merge (start needs Route A OR Route B Completed) shows "Ready to complete" while both routes are Not Started.` }),
  orStartedNotEnough: tc('TC_WRC_021', 'normal', 'A started alternative does not satisfy a "Completed" OR condition',
    'Verify Merge stays not ready when Route A is only In Progress (BR-5, BR-8).',
    `${OPT} Route A set In Progress.`, 'Merge: Not ready to start.', { ...NEG, defect: `${START_GATE_DEFECT} Observed: Merge shows "Ready to complete" while Route A is only In Progress and Route B Not Started.` }),
  orOneMet: tc('TC_WRC_022', 'critical', 'One satisfied alternative is enough',
    'Verify Merge becomes ready once Route B is Completed although Route A is not (BR-8).',
    `${OPT} Route B set Completed.`, 'Merge: Ready to complete.'),
  mixedRequiredUnmet: tc('TC_WRC_023', 'critical', 'A satisfied OR set does not replace an unmet required prerequisite',
    'Verify Finalize stays not ready to start while its OR set is satisfied (Route A In Progress) but its required prerequisite Merge is Not Started (BR-7, BR-9).',
    `${OPT} Route A In Progress, Route B Completed, Merge Not Started.`, 'Finalize: Not ready to start.', { ...NEG, defect: `${START_GATE_DEFECT} Observed: Finalize (start needs Merge Started AND a route Started) shows "Ready to complete" while Merge is Not Started.` }),
  mixedAllMet: tc('TC_WRC_024', 'critical', 'Required and OR requirements both met release the work item',
    'Verify Finalize becomes ready once Merge is In Progress (required met) and a route is started (OR met) (BR-9).',
    `${OPT} Merge set In Progress.`, 'Finalize: Ready to complete.'),

  // ------------------------------------------------------------------ project phase gate (Phase Deliverable)
  noGateOnProject: tc('TC_WRC_025', 'normal', 'A work item without a phase gate is ready on a project',
    'Verify Kickoff (no phase gate, no prerequisite) is ready to complete although the project is only in Planning (BR-13: ProjectPhaseGateIDF NULL satisfies the gate).',
    `${PHASE} Project phase Planning.`, 'Kickoff: Ready to complete.'),
  phaseNotReached: tc('TC_WRC_026', 'critical', 'A phase gate not reached blocks the start',
    'Verify Phase Review (gate Review) is not ready to start while the project is in Planning (BR-13, BR-14).',
    `${PHASE} Project phase Planning.`, 'Phase Review: Not ready to start.', NEG),
  phaseBlocksDeps: tc('TC_WRC_027', 'critical', 'Satisfied prerequisites do not override the phase gate',
    'Verify Phase Design stays not ready to start when its prerequisite Kickoff is Completed but the project is still in Planning, before Design (BR-14).',
    `${PHASE} Kickoff set Completed; project phase Planning.`, 'Phase Design: Not ready to start.', NEG),
  phaseEqual: tc('TC_WRC_028', 'critical', 'Reaching the gated phase releases the work item',
    'Verify Phase Design becomes ready once the project phase is Design (current execution order = gated) and Kickoff is Completed (BR-13, BR-14).',
    `${PHASE} Project phase set to Design.`, 'Phase Design: Ready to complete.'),
  phaseEarlier: tc('TC_WRC_029', 'normal', 'An earlier phase does not satisfy a later gate',
    'Verify Phase Review (gate Review) is still not ready while the project is in Design (execution order before Review) (BR-13).',
    `${PHASE} Project phase Design.`, 'Phase Review: Not ready to start.', NEG),
  phaseLater: tc('TC_WRC_030', 'critical', 'A later phase satisfies the gate',
    'Verify Phase Review becomes ready once the project phase is Acceptance (execution order after Review) (BR-13 "greater than or equal").',
    `${PHASE} Project phase set to Acceptance.`, 'Phase Review: Ready to complete.'),
  phaseBack: tc('TC_WRC_031', 'normal', 'Moving the project back before the gate blocks the work item again',
    'Verify Phase Review is not ready to start again when the project phase is set back to Development (before Review) - readiness follows the current phase (BR-13, 63084).',
    `${PHASE} Project phase set back to Development.`, 'Phase Review: Not ready to start.', NEG),

  // ------------------------------------------------------------------ work items outside a workflow (DL-4, AF-1)
  manualOnWorkflow: tc('TC_WRC_032', 'critical', 'A work item added by hand is ready to complete',
    'Verify a work item created by hand on the Gate Deliverable (not part of the workflow, no prerequisites) is ready to start and ready to complete at once (BR-9, BR-13, DL-4).',
    `${GATE} "+ Work Item": Playwright Ad-hoc Check.`, 'Ad-hoc Check: Ready to complete.'),
  manualNoWorkflow: tc('TC_WRC_033', 'critical', 'A work item on a Deliverable without a workflow is ready to complete',
    'Verify a work item created by hand on a Deliverable that has no workflow and no project is ready to complete (BR-9, BR-13, DL-4).',
    'Manual Deliverable (no workflow template, no project); "+ Work Item": Playwright Standalone Task.', 'Standalone Task: Ready to complete.'),
  noWorkItems: tc('TC_WRC_034', 'normal', 'A Deliverable without work items has nothing to calculate',
    'Verify a Deliverable with no workflow and no work items opens with an empty Work Items tab and no error (AF-1).',
    'Empty Deliverable (no workflow template, no work items).', 'No work items; no error.', NEG),
};

module.exports = { MODULE, S, TEMPLATES, DELIVERABLES, MANUAL_ITEMS, SCENARIO, STATUS, STATE, readinessCases };
