const { env } = require('../utils/testData');

/**
 * Use case 62889 - View & Edit Report (module CORE - Reporting, docs/62889 View and Edit Report Use Case.md).
 * Report page: /Report/Edit/{id}[?versionId=]  (the sandbox calls a "Query" report a "Data View").
 *
 * Sandbox (observed with the signed-in Super Admin user):
 *   header    title, status badge (Draft / Published / Unpublished), "Version n", Publish Report (draft) / Edit + Unpublish
 *             (published) / Publish Report + Edit (unpublished = superseded), Signals; Created by, Created on, Scope
 *   tabs      Details | SQL Query | All Versions | Parameters | History | Tasks | Audit; Actions menu: Abandon Draft (only while a
 *             draft AND a published version exist) and Delete report
 *   Details   Report Name * (max 200), Keywords (max 1000), Description, Owner * (list of people), Report Key (max 100, set once -
 *             "Save Report Key?" confirmation), Report Type (read-only "Data View"), Query Source (read-only), Published Date /
 *             Unpublished Date (read-only), Supported Scopes (calculated from the version's parameters - NOT editable), Save / Cancel
 *   SQL Query "Query Builder -> Select" opens /Report/CreateAQBQuery/{id}?reportVersionId= (Active Query Builder; Save, Cancel,
 *             tab "Report Results" = preview); only a DRAFT version can be opened there
 *   All Versions  one card per version with View / Edit / Run Report / Publish / Unpublish; Run Report opens /Report/Run
 *   History   Total Runs / Succeeded / Failed + one row per run (Re-run)
 *
 * Differences between the use case and the sandbox (the tests check what the application does today):
 *   - Supported scopes are calculated from the version's scope parameters and cannot be edited (MF-4 / BR-9 / AF-5 not testable),
 *   - the save confirmation reads "Your changes have been saved." (use case: "Report saved."),
 *   - Preview is the "Report Results" tab of the Query Builder and the "Run Report" command of a version (/Report/Run),
 *   - while a draft exists the other versions simply do not show an Edit command (no "Draft Already Exists" message),
 *   - viewing a superseded (Unpublished) version also makes the report header fields read-only.
 *
 * Every test builds its own report first ("Playwright RPT <label> <MMDD-HHmmss>"): Create Report (62557), a query typed in the
 * Query Builder, and the version history it needs (publish / Edit = new draft). NO CLEANUP: reports stay in the sandbox.
 * Override in the root .env:
 *   REPORT_TRANSFER_OWNER     person the ownership-transfer case hands the report to (default "Chirag Parmar")
 *   REPORT_ALLOW_DELETE       true = also run the case that soft-deletes a report (the application then signs the user out)
 */
const MODULE = 'View & Edit Report';

const kw = env.keyword;
const tag = env.runTag;
const name = label => `${kw} RPT ${label} ${tag}`;
const unique = () => `${tag}-${Math.random().toString(36).slice(2, 6)}`.replace(/[^A-Za-z0-9]/g, '').toUpperCase();

const SQL = {
  // ServiceStatuses is a small lookup table of the sandbox (5 statuses)
  all: 'SELECT ServiceStatuses.ServiceStatusID, ServiceStatuses.ServiceStatusName FROM ServiceStatuses',
  two: 'SELECT ServiceStatuses.ServiceStatusName FROM ServiceStatuses WHERE ServiceStatuses.ServiceStatusID <= 2',
  broken: 'SELECT 1/0 AS Broken',
};
const ROWS = { all: 5, two: 2 };

const TEXT = {
  tabs: ['Details', 'SQL Query', 'All Versions', 'Parameters', 'History', 'Tasks', 'Audit'],
  reportType: 'Data View',
  draft: 'Draft',
  published: 'Published',
  unpublished: 'Unpublished',
  saved: 'Your changes have been saved.',
  created: 'Query report created.',
  nameRequired: 'Report name is required',
  duplicate: 'A report with this name already exists for this owner. Enter a different report name or change the owner.',
  draftCreated: 'Draft version created.',
  draftAbandoned: 'Draft version abandoned.',
  querySaved: 'Query saved.',
  reportDeleted: 'Report deleted.',
  keyTitle: 'Save Report Key?',
  keyBody: 'This key will be saved permanently and cannot be edited.',
  createDraftBody: /This will copy version \d+ into a new draft\./,
  abandonTitle: 'Abandon Draft version?',
  deleteTitle: 'Are you sure you want to delete this report?',
  builderDraftOnly: 'Only draft report versions can be edited with the Query Builder.',
  previewFailed: 'The report preview could not be completed:',
  divideByZero: 'Divide by zero error encountered',
  queryBuilder: 'Query Builder',
  scopes: ['Global', 'Account', 'Project', 'User'],
};

const DATA = {
  transferOwner: process.env.REPORT_TRANSFER_OWNER || 'Chirag Parmar',
  allowDelete: /^(1|true|yes)$/i.test(process.env.REPORT_ALLOW_DELETE || ''),
  edited: {
    name: label => name(`${label} Renamed`),
    keywords: `${kw}, report, edited`,
    description: `${kw} edited description for View & Edit Report.`,
  },
};

const VIEW = 'User has PERM.CORE.Report.View and .Edit; the report was built by the test.';
const NEG = { type: 'Negative' };
const tc = (id, severity, title, description, condition, expected, extra = {}) => ({ id, severity, name: title, description, condition, expected, ...extra });
/** history: 'publish' (publish the draft) | 'draft' (Edit = new draft from the published version) | { draftFrom: n } (Edit on version n) */
const seed = (label, extra = {}) => ({
  reportName: name(label), description: `${kw} seed report for View & Edit Report (${label}).`, keywords: `${kw}, rpt`,
  sql: SQL.all, history: [], ...extra,
});
const PUBLISHED = { history: ['publish'] };
const PUBLISHED_PLUS_DRAFT = { history: ['publish', 'draft'] };
const SUPERSEDED = { history: ['publish', 'draft', 'publish'] };

const reportEditCases = {
  // ------------------------------------------------------------------ MF-1 view
  view: tc('TC_RPT_001', 'critical', 'Report page shows the report header, version and Details',
    'Verify opening a new report shows its name, Draft status, Version 1, Created by the current user, the Global scope, the seven tabs and the saved name / keywords / description / owner (MF-1).',
    VIEW, 'Header, attribution, tabs and Details values as saved.', { seed: seed('View Check') }),
  defaultDraft: tc('TC_RPT_002', 'critical', 'The draft version is displayed by default when a draft exists',
    'Verify a report with a published Version 1 and a draft Version 2 opens on the draft: Draft badge, Version 2, Publish Report command (MF-1).',
    VIEW, 'Draft Version 2 is shown by default.', { seed: seed('Default Draft', PUBLISHED_PLUS_DRAFT) }),
  defaultPublished: tc('TC_RPT_003', 'critical', 'The published version is displayed by default when there is no draft',
    'Verify a published report without a draft opens on the published version with the Edit and Unpublish commands and no Publish Report command (MF-1).',
    VIEW, 'Published Version 1 is shown; Edit and Unpublish are offered.', { seed: seed('Default Published', PUBLISHED) }),
  identityReadOnly: tc('TC_RPT_004', 'high', 'Report type, query source and version dates are read-only',
    'Verify Report Type shows "Data View" and Query Source, Published Date and Unpublished Date cannot be edited, and the version number is only shown as a label (BR-5, BR-14, BR-15).',
    VIEW, 'Read-only identity and lifecycle fields.', { seed: seed('Read Only Fields', PUBLISHED) }),
  scopesCalculated: tc('TC_RPT_005', 'normal', 'Supported scopes are shown as calculated, read-only flags',
    'Verify the Supported Scopes panel lists Global, Account, Project and User, marks only Global (no scope parameters) and offers no control to change them. Deviation: the use case lets the user select scopes (BR-9, MF-4).',
    VIEW, 'Four read-only scope flags, Global on.', { seed: seed('Scopes') }),
  versionsTab: tc('TC_RPT_006', 'high', 'All Versions lists every version with its commands',
    'Verify with a draft Version 2 over a published Version 1: the draft card is "Viewing now" with Run Report and Publish; the published card has View, Run Report and Unpublish and no Edit while a draft exists (MF-1, BR-12, BR-19).',
    VIEW, 'Two cards with the right commands; no Edit while the draft exists.', { seed: seed('Versions Tab', PUBLISHED_PLUS_DRAFT) }),
  previousVersion: tc('TC_RPT_007', 'high', 'A superseded version is viewed read-only',
    'Verify opening the Unpublished Version 1 (after Version 2 was published) shows the Unpublished badge, read-only Details fields, the Edit and Publish Report commands and no Query Builder access (MF-6, BR-11, BR-19).',
    VIEW, 'Version 1 read-only, Edit / Publish offered.', { seed: seed('Previous Version', SUPERSEDED) }),

  // ------------------------------------------------------------------ MF-7 save report changes
  editHeader: tc('TC_RPT_008', 'critical', 'Edit and save the report name, keywords and description',
    'Verify changing Report Name, Keywords and Description and pressing Save shows the save confirmation and the new values after reloading (MF-7, BR-10).',
    VIEW, '"Your changes have been saved." and the edited values are stored.', { seed: seed('Edit Header') }),
  nameRequired: tc('TC_RPT_009', 'high', 'A blank report name is refused',
    'Verify clearing Report Name and pressing Save shows "Report name is required" and stores nothing (MF-7).',
    VIEW, 'Validation message; the stored name is unchanged.', { seed: seed('Name Required'), ...NEG }),
  duplicateName: tc('TC_RPT_010', 'critical', 'A report name already used by an active report of the same owner is refused',
    'Verify renaming a report to the name of another active report of the same owner is refused with the duplicate-name message and nothing is saved (BR-7, AF-4).',
    VIEW, 'Duplicate report name message; the stored name is unchanged.', { seed: seed('Duplicate Name'), other: seed('Duplicate Other'), ...NEG }),
  auditSave: tc('TC_RPT_011', 'normal', 'A saved change is recorded in the Audit tab',
    'Verify the Audit tab lists the saved Keywords and Description changes with their new values and the user who made them (MF-7).',
    VIEW, 'An audit group with Description and KeyWords rows.', { seed: seed('Audit Save') }),
  keySave: tc('TC_RPT_012', 'high', 'A report key is saved once after confirmation and then read-only',
    'Verify entering a Report Key shows "Save Report Key?", Save stores it and the field is read-only afterwards (BR-6).',
    VIEW, 'Key saved; Report Key is read-only.', { seed: seed('Key Save') }),
  keyGoBack: tc('TC_RPT_013', 'normal', 'Go Back on the report key confirmation does not save the key',
    'Verify Go Back on "Save Report Key?" keeps the report unsaved and the Report Key editable (BR-6).',
    VIEW, 'Key not saved; Report Key still editable.', { seed: seed('Key Go Back') }),
  transferOwner: tc('TC_RPT_014', 'high', 'Ownership is transferred and the owner permission policy follows',
    'Verify the user with Transfer Ownership permission selects another owner, saves, sees the new owner after reloading and the Audit tab records the OwnerPersonIDF and the permission policy user change (MF-7, BR-3, BR-4).',
    VIEW, 'New owner stored; audit rows for OwnerPersonIDF and UserIDF.', { seed: seed('Transfer Owner') }),
  publishedDescription: tc('TC_RPT_015', 'high', 'The description of a published version can still be edited',
    'Verify Description is editable and saved while the published version is displayed (BR-10, BR-11).',
    VIEW, 'Description saved on the published report.', { seed: seed('Published Description', PUBLISHED) }),

  // ------------------------------------------------------------------ MF-2 / MF-3 drafts
  draftGoBack: tc('TC_RPT_016', 'normal', 'Go Back on "Edit version?" does not create a draft',
    'Verify Edit on a published version asks "Edit version 1?" and Go Back leaves the report with only the published version (MF-2).',
    VIEW, 'No draft is created.', { seed: seed('Draft Go Back', PUBLISHED) }),
  draftCreate: tc('TC_RPT_017', 'critical', 'Edit on a published version creates a draft copy',
    'Verify Edit then Continue shows "Draft version created.", the draft Version 2 is displayed and Version 1 stays Published (MF-2).',
    VIEW, 'Draft Version 2 created; Version 1 unchanged.', { seed: seed('Draft Create', PUBLISHED) }),
  draftFromSuperseded: tc('TC_RPT_018', 'high', 'Edit on a superseded version creates a draft numbered max + 1',
    'Verify Edit on the Unpublished Version 1 (Version 2 published) creates draft Version 3 (MF-2).',
    VIEW, 'Draft Version 3; Version 2 stays Published.', { seed: seed('Draft From Superseded', SUPERSEDED) }),
  draftKeepsQuery: tc('TC_RPT_019', 'high', 'The new draft starts with the query of the copied version',
    'Verify the Query Builder of the new draft shows the T-SQL of the published version it was copied from (MF-2).',
    VIEW, 'The draft query equals the published query.', { seed: seed('Draft Query', PUBLISHED_PLUS_DRAFT) }),
  builderSave: tc('TC_RPT_020', 'critical', 'Edit the draft query in the Query Builder and save it',
    'Verify changing the query, Save shows "Query saved." and the report then shows Query Source "Query Builder" with the new query in the preview (MF-3, BR-13, BR-15).',
    VIEW, '"Query saved."; Query Source is Query Builder.', { seed: seed('Builder Save') }),
  builderPublishedRefused: tc('TC_RPT_021', 'high', 'The Query Builder refuses a published version',
    'Verify opening the Query Builder for the published version returns to the report with "Only draft report versions can be edited with the Query Builder." (BR-11).',
    VIEW, 'Redirected with the refusal message.', { seed: seed('Builder Published', PUBLISHED), ...NEG }),

  // ------------------------------------------------------------------ MF-8 abandon
  abandonGoBack: tc('TC_RPT_022', 'normal', 'Go Back on the abandon confirmation keeps the draft',
    'Verify Actions > Abandon Draft asks for confirmation and Go Back keeps the draft version (MF-8).',
    VIEW, 'The draft is kept.', { seed: seed('Abandon Go Back', PUBLISHED_PLUS_DRAFT) }),
  abandonConfirm: tc('TC_RPT_023', 'critical', 'Abandon Draft discards the draft and keeps the published version',
    'Verify confirming Abandon Draft shows "Draft version abandoned.", removes the draft and displays the unchanged published Version 1 (BR-21, MF-8).',
    VIEW, 'Draft removed; published version shown.', { seed: seed('Abandon Confirm', PUBLISHED_PLUS_DRAFT) }),
  abandonOnlyDraft: tc('TC_RPT_024', 'high', 'A draft that is the only version cannot be abandoned',
    'Verify the Actions menu of a report with only a draft offers Delete report but no Abandon Draft (BR-22).',
    VIEW, 'No Abandon Draft command.', { seed: seed('Abandon Only Draft'), ...NEG }),

  // ------------------------------------------------------------------ MF-5 preview
  previewBuilder: tc('TC_RPT_025', 'critical', 'Preview the unsaved query from the Query Builder',
    'Verify the Report Results tab runs the query typed in the builder before it is saved and shows its rows (BR-17, MF-5).',
    VIEW, 'Rows of the typed query are shown.', { seed: seed('Preview Builder') }),
  previewFailed: tc('TC_RPT_026', 'high', 'A failing preview shows the SQL Server error',
    'Verify a query that fails at the server (1/0) shows "The report preview could not be completed: ..." (AF-6).',
    VIEW, 'The preview failure message with the SQL Server error.', { seed: seed('Preview Failed'), ...NEG }),
  runDraft: tc('TC_RPT_027', 'critical', 'Run Report on a version shows its rows and is audited',
    'Verify Run Report on the draft opens the run page with the rows and the History tab then counts one more succeeded run (BR-18, MF-5).',
    VIEW, 'Run page with the rows; History shows one more run.', { seed: seed('Run Draft') }),
  runPublished: tc('TC_RPT_028', 'high', 'Run Report is available on a published version',
    'Verify Run Report on the published version opens the run page with the rows (MF-1, MF-5).',
    VIEW, 'Run page with the rows.', { seed: seed('Run Published', PUBLISHED) }),

  // ------------------------------------------------------------------ MF-9 delete (restore is not reachable in the UI)
  deleteGoBack: tc('TC_RPT_029', 'normal', 'Go Back on the delete confirmation keeps the report',
    'Verify Actions > Delete report asks for confirmation and Go Back leaves the report unchanged (MF-9).',
    VIEW, 'The report is kept.', { seed: seed('Delete Go Back') }),
  deleteReport: tc('TC_RPT_030', 'high', 'Delete report soft-deletes the report',
    'Verify confirming Delete shows "Report deleted." (MF-9). Opt-in: REPORT_ALLOW_DELETE=true, because the application then signs the user out.',
    VIEW, '"Report deleted." is shown.', {
      seed: seed('Delete Report'),
      defect: 'After Delete the application redirects to the sign-in page ("Your session timed out due to inactivity") instead of showing "Report deleted."',
    }),
};

/** Cases that cannot be automated against the sandbox (skipped, with the reason). */
const notAutomated = {
  viewDenied: tc('TC_RPT_031', 'high', 'A user without View permission cannot open the report',
    'AF-1 / BR-1: needs a user without PERM.CORE.Report.View.', VIEW, 'The report is not shown.'),
  editDenied: tc('TC_RPT_032', 'high', 'A user without Edit permission sees read-only fields',
    'AF-2 / BR-2: needs a user with PERM.CORE.Report.View only.', VIEW, 'Editable fields are read-only.'),
  transferDenied: tc('TC_RPT_033', 'normal', 'A user without Transfer Ownership permission sees the owner read-only',
    'AF-3 / BR-3: needs a user with Edit but not PERM.CORE.Report.TransferOwnership.', VIEW, 'Owner is read-only.'),
  scopesEdit: tc('TC_RPT_034', 'high', 'Supported scopes can be changed and at least one is required',
    'MF-4 / BR-9 / AF-5: the sandbox calculates the scopes from the version parameters and offers no control to change them.', VIEW, 'Scopes saved; none selected is refused.'),
  restore: tc('TC_RPT_035', 'normal', 'A soft-deleted report is restored',
    'MF-10 / BR-8 / AF-7: the sandbox has no Restore command; a deleted report cannot be opened.', VIEW, '"Report restored."'),
  pdfRules: tc('TC_RPT_036', 'normal', 'PDF reports: T-SQL is editable only with PERM.CORE.Report.EditPDFTSQL',
    'BR-10 / BR-20: PDF reports cannot be created in the UI (out of scope) and no PDF report exists in the sandbox.', VIEW, 'QueryTSQLText read-only without the permission.'),
  parameterPrefill: tc('TC_RPT_037', 'normal', 'Preview pre-fills the parameters last used by the user',
    'MF-5: needs a report with parameter definitions (use case 62889 Report Parameter Definition management).', VIEW, 'Previous values pre-populated.'),
};

module.exports = { MODULE, TEXT, SQL, ROWS, DATA, name, unique, reportEditCases, notAutomated };
