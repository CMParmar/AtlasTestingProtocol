const { env } = require('../utils/testData');

/**
 * Spec 62594 - View Lifecycle History (module CORE): the History tab of a Project, a Deliverable (Service) and a Work Item
 * (see pages/history/lifecycleHistoryPage.js).
 *
 * Test data - built once per run (ONE worker, in order) and reused; every change is made through the UI, one after the
 * other with a pause of more than a second, so each lifecycle record has its own timestamp:
 *   Project "Playwright LCH Project <tag>"           status Active (create) -> On Hold -> Active -> Completed
 *   Deliverable Type "Playwright LCH Deliverable Type <tag>"
 *   Deliverable "Playwright LCH Deliverable <tag>"   create: status Active + stage Planning (one save) -> stage Design ->
 *                                                     status Pause -> status Active -> stage Development; then a Description
 *                                                     edit (field change: no lifecycle record)
 *   Deliverable "Playwright LCH Fresh Deliverable <tag>"      never changed after create (status + stage on create only)
 *   Deliverable "Playwright LCH Work Item Deliverable <tag>"  holds:
 *   Work Item "Playwright LCH Work Item <tag>"       Not Started (create) -> In Progress -> On Hold -> Completed
 * NO CLEANUP: every record stays in the sandbox and is listed in the dated workbook.
 *
 * Optional environment: SERVICE_ACCOUNT_NAME (account of the records, default "Stratym Test case factory").
 */
const MODULE = 'Lifecycle History';

const kw = env.keyword;
const tag = env.runTag;
const name = label => `${kw} LCH ${label} ${tag}`;

// one lifecycle event: kind Status | Stage, the value, and the group = events written by one save (timestamps up to a second apart)
const ev = (group, type, state) => ({ group, type, state });

const SCENARIO = {
  account: process.env.SERVICE_ACCOUNT_NAME || 'Stratym Test case factory',
  deliverableType: { serviceItemName: name('Deliverable Type'), description: `${kw} Deliverable Type for the lifecycle history tests`,
    accountName: 'Lifecycle Revenue', accountingId: `ACC-LCH-${tag.replace(/\D/g, '')}`, isTaxable: false, allowedBillingTypes: ['Fixed Price'],
    defaultBillingType: '', unitOfMeasure: 'Hour', typicalHours: '' },
  project: {
    projectName: name('Project'),
    initial: 'Active',
    changes: ['On Hold', 'Active', 'Completed'],
  },
  service: {
    serviceName: name('Deliverable'),
    initialStatus: 'Active',
    initialStage: 'Planning',
    // applied in this order, one save each
    changes: [{ stage: 'Design' }, { status: 'Pause' }, { status: 'Active' }, { stage: 'Development' }],
    description: `${kw} Field-level change only - must not add a lifecycle record.`,
  },
  freshService: { serviceName: name('Fresh Deliverable'), initialStatus: 'Active', initialStage: 'Planning' },
  workItemService: { serviceName: name('Work Item Deliverable'), initialStatus: 'Active', initialStage: 'Planning' },
  workItem: {
    name: name('Work Item'), role: 'Developer', estimatedHours: '3', description: `${kw} Work item whose status moves through its lifecycle.`,
    initial: 'Not Started',
    changes: ['In Progress', 'On Hold', 'Completed'],
  },
  pauseMs: 1_500,
};

/** Expected lifecycle events, oldest first, with their save groups. */
const EXPECTED = {
  project: [SCENARIO.project.initial, ...SCENARIO.project.changes].map((s, i) => ev(i, 'Status', s)),
  service: [
    ev(0, 'Status', SCENARIO.service.initialStatus), ev(0, 'Stage', SCENARIO.service.initialStage),
    ...SCENARIO.service.changes.map((c, i) => ev(i + 1, c.stage ? 'Stage' : 'Status', c.stage || c.status)),
  ],
  freshService: [ev(0, 'Status', SCENARIO.freshService.initialStatus), ev(0, 'Stage', SCENARIO.freshService.initialStage)],
  workItem: [SCENARIO.workItem.initial, ...SCENARIO.workItem.changes].map((s, i) => ev(i, 'Status', s)),
};

const VIEW = { stage: 'Stage', status: 'Status', both: 'Both' };
const SORT = { newest: 'descending', oldest: 'ascending' };
const INVALID = { id: '999999999', text: 'abc' };
const TEXT = { accessDenied: 'Access Denied', noJustification: '—' };

// Confirmed application defect (observed 2026-12-02 on Deliverable 64343): clicking the Date header only re-sorts the table
// in the browser - no request is sent - and after a reload the History tab is newest-first again. The spec (MF-1) says the
// switch updates the user's preferred sort. The case is reported as "Known Defect"; once fixed it fails as "unexpectedly
// passed" - then remove the `defect`.
const SORT_DEFECT = 'Inverting the lifecycle history sort is not saved as the user\'s preferred sort (MF-1, SET.CORE.LifecycleHistory.SortOrder): no request is sent and the History tab opens newest-first again after a reload.';

const NEG = { type: 'Negative' };
const tc = (id, severity, title, description, condition, expected, extra = {}) => ({ id, severity, name: title, description, condition, expected, ...extra });

const PRJ = `Project "${SCENARIO.project.projectName}": ${[SCENARIO.project.initial, ...SCENARIO.project.changes].join(' -> ')}.`;
const SVC = `Deliverable "${SCENARIO.service.serviceName}": Active + Planning (create) -> Design -> Pause -> Active -> Development.`;
const WI = `Work Item "${SCENARIO.workItem.name}": ${[SCENARIO.workItem.initial, ...SCENARIO.workItem.changes].join(' -> ')}.`;

const historyCases = {
  // ------------------------------------------------------------------ Project (TC-1, BR-3)
  projectHistory: tc('TC_LCH_001', 'critical', 'Project History lists every status change',
    'Verify the Project lifecycle history shows all ProjectStatusHistory records (MF-1, TC-1).', PRJ,
    'Four Status records: Completed, Active, On Hold, Active (newest first).'),
  projectStatusOnly: tc('TC_LCH_002', 'normal', 'Project History shows status history only',
    'Verify a Project exposes status history only: no Stage records and no view mode control (BR-3).', PRJ,
    'Every record is a Status record; no Stage / Status / Both control.'),
  projectNewestFirst: tc('TC_LCH_003', 'critical', 'Project History opens newest first',
    'Verify the default sort (SET.CORE.LifecycleHistory.SortOrder default Descending) on a Project (MF-1).', PRJ,
    'Date sorted descending; timestamps never increase down the list.'),
  projectRowDetails: tc('TC_LCH_004', 'normal', 'Each lifecycle record shows state, date and user',
    'Verify every Project record shows its state, its change date and the user who made it.', PRJ,
    'State filled, date shown with its UTC timestamp, user initials of the signed-in user, justification "—".'),
  projectInitial: tc('TC_LCH_005', 'normal', 'The initial Project status is recorded',
    'Verify a new record has an entry for its initial status (AF-2).', PRJ, 'Oldest record: Status Active.'),

  // ------------------------------------------------------------------ Work Item (TC-2, BR-3)
  workItemHistory: tc('TC_LCH_006', 'critical', 'Work Item History lists every status change',
    'Verify the Work Item lifecycle history shows all WorkItemStatusHistory records (MF-1, TC-2).', WI,
    'Four Status records: Completed, On Hold, In Progress, Not Started (newest first).'),
  workItemStatusOnly: tc('TC_LCH_007', 'normal', 'Work Item History shows status history only',
    'Verify a Work Item exposes status history only (BR-3).', WI, 'Only Status records; no view mode control.'),
  workItemInitial: tc('TC_LCH_008', 'normal', 'The initial Work Item status is recorded',
    'Verify the Work Item has an entry for its initial status (AF-2).', WI, 'Oldest record: Not Started.'),
  workItemOldestFirst: tc('TC_LCH_009', 'normal', 'Work Item History can be inverted to oldest first',
    'Verify the user can invert the sort (MF-1).', `${WI} Date header clicked once.`, 'Ascending: Not Started, In Progress, On Hold, Completed.'),

  // ------------------------------------------------------------------ Deliverable (TC-3 / TC-4 / TC-5, BR-4 / BR-5)
  serviceDefaultBoth: tc('TC_LCH_010', 'critical', 'Deliverable History opens in "Both" view',
    'Verify a Service shows status and stage history in one view by default (MF-1, BR-4).', SVC,
    'View mode Stage / Status / Both offered, Both selected; 3 Status and 3 Stage records listed.'),
  serviceStatusMode: tc('TC_LCH_011', 'critical', 'Status view mode shows status history only',
    'Verify the Status view mode lists only ServiceStatusHistory records (MF-1, TC-3).', `${SVC} View mode Status.`,
    'Active, Pause, Active - Status records only.'),
  serviceStageMode: tc('TC_LCH_012', 'critical', 'Stage view mode shows stage history only',
    'Verify the Stage view mode lists only ServiceStageHistory records (MF-1, TC-4).', `${SVC} View mode Stage.`,
    'Development, Design, Planning - Stage records only.'),
  serviceBothAgain: tc('TC_LCH_013', 'normal', 'Switching back to Both shows every record again',
    'Verify the view mode control hides and shows records as it changes (MF-1).', `${SVC} Stage -> Status -> Both.`, 'All six records listed again.'),
  serviceMergedOrder: tc('TC_LCH_014', 'critical', 'Both view merges status and stage records chronologically',
    'Verify status and stage records are ordered strictly by their change timestamp (MF-1, BR-5, TC-5).', SVC,
    'Newest first: Development, Active, Pause, Design, then Active + Planning (create); timestamps never increase.'),
  serviceOldestFirst: tc('TC_LCH_015', 'normal', 'The merged Deliverable history can be inverted',
    'Verify the merged sequence is re-ordered oldest first after the sort is inverted (MF-1, BR-5).', `${SVC} Date header clicked once.`,
    'Oldest first: Active + Planning, Design, Pause, Active, Development.'),
  serviceInitial: tc('TC_LCH_016', 'normal', 'The initial Deliverable status and stage are recorded',
    'Verify a new Service has entries for its initial status and stage (AF-2).', SVC, 'Oldest records: Status Active and Stage Planning, written by the create (within a second or two).'),
  modeAndSort: tc('TC_LCH_017', 'normal', 'Sorting applies within a view mode',
    'Verify the Status view keeps its filter when the sort is inverted.', `${SVC} View mode Status, Date header clicked.`,
    'Status records only, oldest first: Active, Pause, Active.'),
  modeNotPersisted: tc('TC_LCH_018', 'normal', 'The view mode is not kept after the page is reopened',
    'Verify view mode selection is not persisted beyond the viewing session (BR-6).', `${SVC} View mode Stage, page reloaded.`,
    'Both selected again; every record listed.'),
  sortBack: tc('TC_LCH_019', 'minor', 'Inverting the sort twice returns to newest first',
    'Verify the sort switch toggles between the two directions.', `${SVC} Date header clicked twice.`, 'Descending again, same order as on open.'),
  sortPreference: tc('TC_LCH_020', 'normal', 'Inverting the sort updates the user\'s preferred sort',
    'Verify switching the sort updates the user preferred sort (MF-1: "updates the user\'s preferred sort on each switch").',
    `${SVC} Date header clicked (oldest first), page reloaded.`, 'The History tab opens oldest first after the reload.', { defect: `${SORT_DEFECT} Observed on Deliverable 64343.` }),

  // ------------------------------------------------------------------ rules
  fieldChangeExcluded: tc('TC_LCH_021', 'critical', 'A field-level change adds no lifecycle record',
    'Verify lifecycle history excludes field-level change tracking (BR-2).', `${SVC} Description edited afterwards.`,
    'Still six records; the Description change is not listed (it is in the Audit tab only).'),
  immutable: tc('TC_LCH_022', 'normal', 'Lifecycle records cannot be edited or deleted',
    'Verify the history offers no edit or delete action on a record (BR-1).', `${PRJ} ${SVC} ${WI}`,
    'No button, link or input in any lifecycle row of the three records.'),
  newServiceHistory: tc('TC_LCH_023', 'normal', 'A Deliverable without changes still has lifecycle history',
    'Verify even a new record has entries for its initial status and stage (AF-2, TC-6 n/a).',
    `Deliverable "${SCENARIO.freshService.serviceName}" - not changed after it was created.`, 'Two records: Status Active and Stage Planning.'),
  typeIcons: tc('TC_LCH_024', 'minor', 'Each record shows its lifecycle type',
    'Verify Status and Stage records are told apart by their type icon.', SVC, 'Status records carry the "Status" icon, Stage records the "Stage" icon.'),

  // ------------------------------------------------------------------ negative (AF-1, TC-7)
  noAccessProject: tc('TC_LCH_025', 'critical', 'History of a Project the user cannot open is refused',
    'Verify the system prevents access to lifecycle history without view permission on the object (AF-1, TC-7).',
    `Project ${INVALID.id} (not visible to the user).`, `"${TEXT.accessDenied}"; no History tab.`, NEG),
  noAccessService: tc('TC_LCH_026', 'critical', 'History of a Deliverable the user cannot open is refused',
    'Verify AF-1 for a Service.', `Deliverable ${INVALID.id}.`, `"${TEXT.accessDenied}"; no History tab.`, NEG),
  noAccessWorkItem: tc('TC_LCH_027', 'critical', 'History of a Work Item the user cannot open is refused',
    'Verify AF-1 for a Work Item.', `Work Item ${INVALID.id}.`, `"${TEXT.accessDenied}"; no History tab.`, NEG),
  invalidId: tc('TC_LCH_028', 'normal', 'A non-numeric record id shows no lifecycle history',
    'Verify an invalid id never opens a lifecycle history.', `Project, Deliverable and Work Item "${INVALID.text}".`,
    'No History tab for any of them (Access Denied or an error page).', NEG),
};

module.exports = { MODULE, SCENARIO, EXPECTED, VIEW, SORT, INVALID, TEXT, historyCases };
