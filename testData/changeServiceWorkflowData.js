const { env } = require('../utils/testData');

/**
 * Use case 63073 - Change Service Workflow (module SERV). The UI calls a Service a "Deliverable".
 *
 * Sandbox (observed, see pages/service/changeServiceWorkflowPage.js):
 *   Deliverable Actions -> Change Workflow (pick a template -> Continue -> confirmation -> Save) and Remove Workflow (no
 *   confirmation). The Deliverable's conversation (Signals) receives the automation message. Bulk: workflow template
 *   Actions -> "Update Workflow for multiple services" (eligible Deliverables only -> Confirm update).
 *
 * Test data - built once per run by the first test that needs it (ONE worker, in order) and reused:
 *   Deliverable Type "Playwright CSW Deliverable Type <tag>" (Fixed Price, Hour)
 *   Templates (all published, Default Service Stage Planning):
 *     Alpha Flow        Alpha Intake, Alpha Build, Alpha Close          compatible + DEFAULT for the type
 *     Beta Flow         Beta Plan, Beta Deliver                         compatible (not the default)
 *     Versioned Flow    v1 V Plan, V Execute, V Close; v2 (Create Draft from v1) + V Handover   compatible
 *     Incompatible Flow Solo Task                                       NOT compatible
 *     Unpublished Flow  Parked Task - made compatible, then unpublished (no published version)
 *   Deliverables (account "Stratym Test case factory", no project):
 *     Offer Deliverable          Alpha, untouched, never changed - the pop-up / refusal tests
 *     Switch Deliverable         Alpha; Alpha Intake set In Progress, Alpha Build assigned -> changed to Beta
 *     Clean Switch Deliverable   Alpha, untouched -> changed to Beta
 *     Remove Deliverable         Alpha; Alpha Intake set In Progress -> Remove Workflow
 *     Version Deliverable        Versioned v1; V Plan set In Progress -> changed to v2 (single)
 *     Bulk Touched Deliverable   Versioned v1; V Plan assigned          -> bulk change to v2
 *     Bulk Clean Deliverable     Versioned v1, untouched                -> bulk change to v2
 *     Completed Deliverable      Versioned v1, status Completed (terminal)
 * NO CLEANUP: every record stays in the sandbox and is listed in the dated workbook.
 *
 * Optional environment: SERVICE_ACCOUNT_NAME (account the Deliverables are created on, default "Stratym Test case factory").
 */
const MODULE = 'Change Service Workflow';

const kw = env.keyword;
const tag = env.runTag;
const name = label => `${kw} CSW ${label} ${tag}`;

const step = (label, staffRole, serviceStage, estimatedHours, workItemType = 'Execution', description) => ({
  stepName: `${kw} ${label}`, description: description || `${kw} ${label} - change service workflow test step.`,
  staffRole, workItemType, serviceStage, estimatedHours, percentComplete: '',
});

const STEPS = {
  alpha: {
    intake: step('Alpha Intake', 'Project Manager', 'Planning', '2', 'Execution', 'Collect the request and confirm the scope.'),
    build: step('Alpha Build', 'Developer', 'Development', '6', 'Execution', 'Build the deliverable.'),
    close: step('Alpha Close', 'Client Success', 'Review', '1', 'Acceptance', 'Close the deliverable with the client.'),
  },
  beta: {
    plan: step('Beta Plan', 'Project Manager', 'Planning', '3', 'Execution', 'Plan the work with the new workflow.'),
    deliver: step('Beta Deliver', 'Developer', 'Development', '5', 'Execution', 'Deliver the work with the new workflow.'),
  },
  versioned: {
    plan: step('V Plan', 'Project Manager', 'Planning', '2', 'Execution', 'Plan - shared by v1 and v2 (same lineage).'),
    execute: step('V Execute', 'Developer', 'Development', '4', 'Execution', 'Execute - shared by v1 and v2 (same lineage).'),
    close: step('V Close', 'Client Success', 'Review', '1', 'Acceptance', 'Close - shared by v1 and v2 (same lineage).'),
  },
  handover: step('V Handover', 'Deployment Manager', 'Review', '1.5', 'Execution', 'Hand the result over (added in Version 2).'),
  solo: step('Solo Task', 'Developer', 'Development', '2'),
  parked: step('Parked Task', 'Developer', 'Development', '2'),
};

const template = (label, description, steps) => ({ templateName: name(label), description: `${kw} ${description}`, defaultStage: 'Planning', steps });

const TEMPLATES = {
  alpha: template('Alpha Flow', 'Alpha workflow: Intake, Build, Close (default for the Deliverable Type).', Object.values(STEPS.alpha)),
  beta: template('Beta Flow', 'Beta workflow: Plan, Deliver (compatible, not the default).', Object.values(STEPS.beta)),
  versioned: template('Versioned Flow', 'Versioned workflow: v1 Plan, Execute, Close; v2 adds Handover.', Object.values(STEPS.versioned)),
  incompatible: template('Incompatible Flow', 'Published but not compatible with the Deliverable Type.', [STEPS.solo]),
  unpublished: template('Unpublished Flow', 'Compatible, published once, then unpublished.', [STEPS.parked]),
};

const DELIVERABLES = {
  offer: { name: name('Offer Deliverable'), template: 'alpha' },
  switch: { name: name('Switch Deliverable'), template: 'alpha' },
  clean: { name: name('Clean Switch Deliverable'), template: 'alpha' },
  remove: { name: name('Remove Deliverable'), template: 'alpha' },
  version: { name: name('Version Deliverable'), template: 'versioned' },
  bulkTouched: { name: name('Bulk Touched Deliverable'), template: 'versioned' },
  bulkClean: { name: name('Bulk Clean Deliverable'), template: 'versioned' },
  closed: { name: name('Completed Deliverable'), template: 'versioned' },
};

const SCENARIO = {
  deliverableType: { serviceItemName: name('Deliverable Type'), description: `${kw} Deliverable Type for the change service workflow tests`,
    accountName: 'Change Workflow Revenue', accountingId: `ACC-CSW-${tag.replace(/\D/g, '')}`, isTaxable: false, allowedBillingTypes: ['Fixed Price'],
    defaultBillingType: '', unitOfMeasure: 'Hour', typicalHours: '' },
  account: process.env.SERVICE_ACCOUNT_NAME || 'Stratym Test case factory',
  stage: 'Planning',
  touchedStatus: 'In Progress',
  terminalStatus: 'Completed',
};

const TEXT = {
  noWorkflow: '—',
  defaultStatus: 'Not Started',
  selectTitle: current => `Change workflow template (${current})`,
  confirmTitle: 'Confirm Workflow Change',
  infoStart: n => `Selecting this workflow will create ${n} new work items.`,
  display: (templateName, v) => `${templateName}, v.${v}`,
  // Service Workflow Change Confirmed (scenario)
  changed: (templateName, v) => `Workflow changed to ${templateName} version ${v}.`,
  // Workflow Change / Workflow Removal Communication Message (scenarios)
  conversationChanged: (user, templateName, v) => `${user} updated workflow to ${templateName} version ${v}.`,
  conversationRemoved: user => `${user} removed the workflow from this service.`,
  removed: 'Workflow removed.',
  // Service Workflow Change Blocked (scenario) - FailureReasonSnippet
  blocked: {
    terminal: "This service has reached a final status, so its workflow can't be changed.",
    incompatible: "The selected workflow isn't compatible with this service.",
    noPublished: "The selected workflow doesn't have a published version to apply.",
    sameVersion: 'This service already uses the current version of the selected workflow.',
  },
  // Bulk Workflow Change Completed (scenario)
  bulkTitle: templateName => `Update '${templateName}' for multiple services`,
  bulkDone: (updated, total, templateName, v, skipped) => `Workflow updated for ${updated} of ${total} services to ${templateName} version ${v}. ${skipped} services were skipped.`,
  bulkNone: 'No services currently use another version of this workflow template.',
  eligible: 'Eligible',
  versionLabel: n => `Version ${n}`,
};

const NEG = { type: 'Negative' };
const tc = (id, severity, title, description, condition, expected, extra = {}) => ({ id, severity, name: title, description, condition, expected, ...extra });

const OFFER = 'Offer Deliverable on Alpha Flow v1 (untouched). Beta Flow and Versioned Flow are compatible and published; Incompatible Flow is published but not compatible; Unpublished Flow is compatible but unpublished.';
const SWITCH = 'Switch Deliverable on Alpha Flow v1: Alpha Intake set In Progress (status change), Alpha Build assigned to the user, Alpha Close untouched; then Change Workflow to Beta Flow.';
const VERSION = 'Versioned Flow v1 -> Deliverables created on v1 -> Version 2 (Create Draft from v1 + V Handover) published.';
const REMOVE = 'Remove Deliverable on Alpha Flow v1: Alpha Intake set In Progress; Alpha Build / Alpha Close untouched; then Remove Workflow.';
const BULK = `${VERSION} Bulk Touched (V Plan assigned) and Bulk Clean (untouched) on v1; Version Deliverable already changed to v2; Completed Deliverable on v1 (terminal).`;

const changeWorkflowCases = {
  // ------------------------------------------------------------------ MF-1 offering the change
  actions: tc('TC_CSW_001', 'critical', 'Change Workflow and Remove Workflow are offered for a governed Deliverable',
    'Verify the Deliverable Actions menu shows Change Workflow, and Remove Workflow because the Deliverable has a workflow (MF-1).',
    OFFER, 'Actions: Change Workflow and Remove Workflow shown.'),
  popupTitle: tc('TC_CSW_002', 'normal', 'The pop-up names the current workflow',
    'Verify the Change Workflow pop-up title shows the workflow now governing the Deliverable: "Change workflow template (<Alpha Flow>, v.1)" (MF-1).',
    OFFER, 'Title "Change workflow template (Playwright CSW Alpha Flow ..., v.1)".'),
  compatibleOffered: tc('TC_CSW_003', 'critical', 'Compatible templates with a published version are offered, the default is not required',
    'Verify the list offers Beta Flow (compatible, not the default) and Versioned Flow (compatible) - the default template does not restrict the change (BR-2, BR-6, MF-1).',
    OFFER, 'Beta Flow and Versioned Flow listed.'),
  currentNotOffered: tc('TC_CSW_004', 'normal', 'The version already governing the Deliverable is not offered',
    'Verify Alpha Flow, whose published version is the one the Deliverable already uses, is not offered (BR-5, MF-1).',
    OFFER, 'Alpha Flow not listed.', NEG),
  incompatibleNotOffered: tc('TC_CSW_005', 'critical', 'A template not compatible with the Deliverable Type is not offered',
    'Verify Incompatible Flow (published, not compatible with the Deliverable Type) is not offered (BR-2, MF-1).',
    OFFER, 'Incompatible Flow not listed.', NEG),
  unpublishedNotOffered: tc('TC_CSW_006', 'critical', 'A compatible template without a published version is not offered',
    'Verify Unpublished Flow (compatible, unpublished) is not offered (BR-3, MF-1).',
    OFFER, 'Unpublished Flow not listed.', NEG),
  confirmScreen: tc('TC_CSW_007', 'critical', 'The confirmation shows the current and new workflow and the work items to create',
    'Verify Continue on Beta Flow shows "Confirm Workflow Change" with current "<Alpha Flow>, v.1", new "<Beta Flow>, v.1" and "Selecting this workflow will create 2 new work items." (MF-2).',
    OFFER, 'Confirm Workflow Change; Alpha v.1 -> Beta v.1; 2 new work items.'),
  goBack: tc('TC_CSW_008', 'normal', 'Go Back returns to the template list',
    'Verify Go Back on the confirmation shows the template list again, with Beta Flow still offered (MF-2).',
    OFFER, 'Template list shown again.'),
  cancel: tc('TC_CSW_009', 'critical', 'Cancel leaves the workflow and the work items unchanged',
    'Verify Cancel on the confirmation closes the pop-up and nothing changes: still Alpha Flow v.1, the same work item ids (MF-2).',
    OFFER, 'Workflow and work items unchanged.', NEG),

  // ------------------------------------------------------------------ MF-2 single change to another template
  changedMessage: tc('TC_CSW_010', 'critical', 'Saving shows the workflow change confirmation',
    'Verify Save shows the Service Workflow Change Confirmed message "Workflow changed to <Beta Flow> version 1." (MF-2).',
    SWITCH, 'Message "Workflow changed to Playwright CSW Beta Flow ... version 1."',
    // Confirmed app defect: expected to fail, reported as "Known Defect"; once the app is fixed it fails as
    // "unexpectedly passed" - then remove `defect`.
    { defect: 'The Service Workflow Change Confirmed message is not implemented: POST /Service/ChangeWorkflow returns no message, so the page shows its generic fallback "Workflow updated." instead of "Workflow changed to <template> version <n>." (observed 2026-11-26).' }),
  pointer: tc('TC_CSW_011', 'critical', 'The Deliverable is governed by the selected template version',
    'Verify Service.WorkflowTemplateVersionIDF now references Beta Flow v1: the Deliverable shows "<Beta Flow>, v.1" (BR-14).',
    SWITCH, 'Current workflow "Playwright CSW Beta Flow ..., v.1".'),
  materialized: tc('TC_CSW_012', 'critical', 'The new workflow is materialized',
    'Verify the Beta Flow steps became work items (Beta Plan, Beta Deliver) with the default status "Not Started" (MF-2, 63071).',
    SWITCH, 'Beta Plan and Beta Deliver listed, Not Started.'),
  untouchedDeleted: tc('TC_CSW_013', 'critical', 'An untouched work item of the old workflow is deleted',
    'Verify Alpha Close (untouched: no assignee, due date, status change, time...) is hard deleted (BR-8, BR-12).',
    SWITCH, 'Alpha Close no longer listed.'),
  touchedStatusKept: tc('TC_CSW_014', 'critical', 'A work item with a status change is preserved with its status',
    'Verify Alpha Intake (touched: status changed to In Progress) is kept - same work item id - and keeps "In Progress" (BR-8, BR-13).',
    SWITCH, 'Alpha Intake kept, same id, In Progress.'),
  touchedAssigneeKept: tc('TC_CSW_015', 'critical', 'An assigned work item is preserved with its assignee',
    'Verify Alpha Build (touched: AssignedPersonIDF set) is kept - same work item id - and is still assigned to the user (BR-8, BR-13).',
    SWITCH, 'Alpha Build kept, same id, assigned to the user.'),
  conversationChanged: tc('TC_CSW_016', 'normal', 'The change is recorded in the Deliverable conversation',
    'Verify automation records "<user> updated workflow to <Beta Flow> version 1." in the Deliverable conversation (BR-15).',
    SWITCH, 'Conversation message "Dharit Mehta updated workflow to Playwright CSW Beta Flow ... version 1."'),
  allUntouched: tc('TC_CSW_017', 'critical', 'All untouched old work items are replaced by the new workflow',
    'Verify a Deliverable whose Alpha work items were never touched has only the Beta work items after the change - every old work item deleted, none kept (BR-12).',
    'Clean Switch Deliverable on Alpha Flow v1, untouched; Change Workflow to Beta Flow.', 'Work items: Beta Plan, Beta Deliver only.'),

  // ------------------------------------------------------------------ MF-1 / MF-2 new version of the same template (DL-1)
  newVersionOffered: tc('TC_CSW_018', 'critical', 'The governing template is offered again once it has a new published version',
    'Verify Change Workflow on the Version Deliverable (on Versioned Flow v1) offers Versioned Flow after Version 2 was published (MF-1).',
    `${VERSION} Version Deliverable on v1, V Plan In Progress.`, 'Versioned Flow listed.'),
  lineageCarried: tc('TC_CSW_019', 'critical', 'Changing to the new version carries the work items forward',
    'Verify the change to Versioned Flow v2 creates only V Handover: V Plan / V Execute / V Close keep their work item ids (Lineage Token), V Plan keeps In Progress, and the Deliverable shows "<Versioned Flow>, v.2" (DL-1, BR-14).',
    `${VERSION} Version Deliverable changed to v2.`, '1 new work item (V Handover); 3 same ids; V Plan In Progress; v.2.'),
  conversationVersion: tc('TC_CSW_020', 'normal', 'The version change is recorded in the conversation',
    'Verify the conversation of the Version Deliverable holds "<user> updated workflow to <Versioned Flow> version 2." (BR-15).',
    `${VERSION} Version Deliverable changed to v2.`, 'Conversation message "... updated workflow to Playwright CSW Versioned Flow ... version 2."'),

  // ------------------------------------------------------------------ Service Workflow Change Blocked (server checks)
  sameVersionRefused: tc('TC_CSW_021', 'normal', 'Re-applying the version already in use changes nothing',
    'Verify a change request for Alpha Flow - whose published version the Deliverable already uses - performs no cleanup or materialization: refused (BR-5 message) or no work item created / deleted; the workflow stays "<Alpha Flow>, v.1" (BR-5).',
    `${OFFER} The request is posted the way the pop-up posts it (the pop-up does not offer Alpha Flow).`, 'No change; work item ids identical.', NEG),
  incompatibleRefused: tc('TC_CSW_022', 'critical', 'The server refuses a template that is not compatible',
    'Verify a change request for Incompatible Flow is refused and the Deliverable keeps its workflow and work items (BR-2, Service Workflow Change Blocked).',
    `${OFFER} The request is posted the way the pop-up posts it.`, 'success = false with a reason; nothing changed.', NEG),
  unpublishedRefused: tc('TC_CSW_023', 'critical', 'The server refuses a template without a published version',
    'Verify a change request for Unpublished Flow is refused and the Deliverable keeps its workflow and work items (BR-3, Service Workflow Change Blocked).',
    `${OFFER} The request is posted the way the pop-up posts it.`, 'success = false with a reason; nothing changed.', NEG),

  // ------------------------------------------------------------------ BR-7 / AF-4 terminal Deliverable
  terminalChange: tc('TC_CSW_024', 'critical', 'The workflow of a Completed Deliverable cannot be changed',
    'Verify Change Workflow on a Completed Deliverable (terminal status) does not change its workflow: Versioned Flow v2 is not offered, or Save is refused ("This service has reached a final status..."); it stays on v.1 (BR-7, AF-4).',
    `${VERSION} Completed Deliverable on v1, status Completed.`, 'Blocked; still "<Versioned Flow>, v.1".', NEG),
  terminalRemove: tc('TC_CSW_025', 'normal', 'The workflow of a Completed Deliverable cannot be removed',
    'Verify Remove Workflow is not offered on the Completed Deliverable, or is refused; the workflow stays (BR-7, MF-5).',
    `${VERSION} Completed Deliverable on v1, status Completed.`, 'Not offered / refused; workflow kept.', NEG),

  // ------------------------------------------------------------------ MF-5 Remove Workflow
  removed: tc('TC_CSW_026', 'critical', 'Remove Workflow clears the Deliverable workflow',
    'Verify Remove Workflow succeeds and Service.WorkflowTemplateVersionIDF is cleared: the Deliverable shows no workflow ("—") (MF-5).',
    REMOVE, 'Success; workflow "—".'),
  removeUntouched: tc('TC_CSW_027', 'critical', 'Removing deletes untouched work items and keeps touched ones',
    'Verify the untouched Alpha Build / Alpha Close are deleted and the touched Alpha Intake is kept - same id, In Progress (MF-5, BR-8).',
    REMOVE, 'Only Alpha Intake listed, In Progress.'),
  removeActions: tc('TC_CSW_028', 'normal', 'After removal only Change Workflow is offered',
    'Verify Remove Workflow is no longer offered (no workflow), while Change Workflow is and now offers Alpha Flow again (MF-1).',
    REMOVE, 'Remove Workflow hidden; Change Workflow lists Alpha Flow.'),
  conversationRemoved: tc('TC_CSW_029', 'normal', 'The removal is recorded in the conversation',
    'Verify automation records "<user> removed the workflow from this service." in the Deliverable conversation (MF-5, Workflow Removal Communication Message).',
    REMOVE, 'Conversation message "Dharit Mehta removed the workflow from this service."'),

  // ------------------------------------------------------------------ MF-3 / MF-4 bulk change
  bulkPreview: tc('TC_CSW_030', 'critical', 'The bulk change lists the eligible Deliverables on another version',
    'Verify template Actions -> Update Workflow for multiple services opens "Update \'<Versioned Flow>\' for multiple services" listing Bulk Touched and Bulk Clean as Eligible on "Version 1" - a touched work item no longer blocks bulk execution (MF-3, BR-10, DL-1).',
    BULK, 'Both listed: Eligible, Version 1; Confirm update enabled.'),
  bulkExcluded: tc('TC_CSW_031', 'critical', 'Completed and already-current Deliverables are not updated by the bulk change',
    'Verify the Completed Deliverable (terminal) and the Version Deliverable (already on the published version) are not listed as eligible (BR-10).',
    BULK, 'Neither listed as eligible.', NEG),
  bulkCancel: tc('TC_CSW_032', 'normal', 'Cancelling the bulk change changes nothing',
    'Verify Cancel closes the pop-up and the Bulk Clean Deliverable is still on "<Versioned Flow>, v.1" (MF-3).',
    BULK, 'Still v.1.', NEG),
  bulkMessage: tc('TC_CSW_033', 'critical', 'Confirming the bulk change reports the result',
    'Verify Confirm update shows the Bulk Workflow Change Completed message "Workflow updated for 2 of 2 services to <Versioned Flow> version 2. 0 services were skipped." (MF-4, BR-17).',
    BULK, 'Message "Workflow updated for 2 of 2 services to ... version 2. 0 services were skipped."'),
  bulkApplied: tc('TC_CSW_034', 'critical', 'The bulk change moves each eligible Deliverable to the new version',
    'Verify Bulk Touched and Bulk Clean now show "<Versioned Flow>, v.2", V Handover was materialized on both, and the assigned V Plan of Bulk Touched kept its id and assignee (MF-4, BR-10, DL-1).',
    `${BULK} Bulk change confirmed.`, 'Both v.2; V Handover added; V Plan kept.'),
  bulkConversation: tc('TC_CSW_035', 'normal', 'Each bulk-updated Deliverable gets the conversation message',
    'Verify the conversation of Bulk Clean holds "<user> updated workflow to <Versioned Flow> version 2." (MF-4, BR-15).',
    `${BULK} Bulk change confirmed.`, 'Conversation message recorded.'),
  bulkNothingLeft: tc('TC_CSW_036', 'normal', 'After the bulk change no Deliverable is left on another version',
    'Verify reopening the bulk change lists no eligible Deliverable ("No services currently use another version of this workflow template.") and Confirm update is disabled (BR-10).',
    `${BULK} Bulk change confirmed.`, 'Empty list message; Confirm update disabled.', NEG),
};

module.exports = { MODULE, TEXT, SCENARIO, STEPS, TEMPLATES, DELIVERABLES, changeWorkflowCases };
