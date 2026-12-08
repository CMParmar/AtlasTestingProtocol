const { env } = require('../utils/testData');

/**
 * Use case 62557 - Create Query Report (module CORE - Reporting, docs/62557 Create Query Report Use Case.md).
 * Form: /Report/Create  ->  report page /Report/Edit/{id} (the sandbox calls a "Query" report a "Data View").
 *
 * Differences between the use case and the sandbox (the tests check what the application does today):
 *   - the Create form has NO Supported Scopes control (MF-1 / MF-3 / BR-6 / BR-7): the supported scope is calculated and a new report
 *     shows Global only; the scope selection cases are therefore not automated,
 *   - the success message is shown on the report page: "Query report created." (scenario of MF-10),
 *   - the owner permission policy (BR-13 / MF-8) is visible in the report's Audit tab as PermissionIDF View + Update rows.
 *
 * Every created report is named "Playwright RQC <label> <MMDD-HHmmss>-<random>" and stays in the sandbox (NO CLEANUP).
 */
const MODULE = 'Create Query Report';

const kw = env.keyword;
const tag = env.runTag;
const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
const name = label => `${kw} RQC ${label} ${tag}-${rand}`;

const TEXT = {
  created: 'Query report created.',
  nameRequired: 'Report name is required',
  nameRequiredBlank: 'The Report Name field is required.',
  duplicate: 'A report with this name already exists for this owner. Enter a different report name or change the owner.',
  reportType: 'Data View',
  draft: 'Draft',
  version1: 'Version 1',
  noParameters: 'No parameters to display.',
  scopes: ['Global', 'Account', 'Project', 'User'],
  tabs: ['Details', 'SQL Query', 'All Versions', 'Parameters', 'History', 'Tasks', 'Audit'],
};

const LIMITS = { name: 200, keywords: 1000 };

const DATA = {
  full: label => ({ reportName: name(label), description: `${kw} description of ${label} for Create Query Report.`, keywords: `${kw}, report, ${label}` }),
  nameOnly: label => ({ reportName: name(label) }),
  longName: () => ({ reportName: `${name('Max Name')} `.padEnd(LIMITS.name, 'N') }),
  longKeywords: () => ({ reportName: name('Max Keywords'), keywords: 'k'.repeat(LIMITS.keywords) }),
};

const COND = 'The signed-in user has PERM.CORE.Report.Create.';
const NEG = { type: 'Negative' };
const tc = (id, severity, title, description, condition, expected, extra = {}) => ({ id, severity, name: title, description, condition, expected, ...extra });

const reportCreateCases = {
  // ------------------------------------------------------------------ MF-1 start
  form: tc('TC_RQC_001', 'critical', 'Create Report form shows the report metadata fields',
    'Verify /Report/Create shows Report Name (required), Description, Keywords and the Save & View button. Deviation: the use case also lists a Supported Scopes field (MF-1), the sandbox form has none.',
    COND, 'The form offers Report Name *, Description, Keywords and Save & View, and no report type control (query reports only, BR-1).'),

  // ------------------------------------------------------------------ MF-2 .. MF-10 create
  createAll: tc('TC_RQC_002', 'critical', 'Create a query report with name, description and keywords',
    'Verify entering all report metadata and pressing Save & View creates the report and opens it with "Query report created." (MF-2, MF-4, MF-5, MF-10, BR-11).',
    COND, '"Query report created." and the report page /Report/Edit/{id} with the entered name, description and keywords.'),
  createNameOnly: tc('TC_RQC_003', 'high', 'Create a query report with the report name only',
    'Verify Description and Keywords are optional: only Report Name is entered (MF-1, MF-4).',
    COND, 'The report is created; Description and Keywords are empty.'),
  reportType: tc('TC_RQC_004', 'critical', 'The new report is a query report and cannot be changed to another type',
    'Verify the created report has Report Type "Data View" (the sandbox name of a Query report) which is read-only (MF-5, BR-1).',
    COND, 'Report Type shows Data View and is read-only.'),
  owner: tc('TC_RQC_005', 'critical', 'The creating user becomes the report owner',
    'Verify the Owner of the new report is the signed-in user, who is also shown as Created by (MF-5, BR-3).',
    COND, 'Owner equals Created by (the creating user).'),
  initialDraft: tc('TC_RQC_006', 'critical', 'The report starts with one Draft version numbered 1',
    'Verify the report page shows the Draft badge and "Version 1", and All Versions lists exactly one version: Version 1, Draft, being viewed (MF-6, BR-4).',
    COND, 'Exactly one version card: Version 1 / Draft.'),
  nothingPublished: tc('TC_RQC_007', 'high', 'A new report has no published version',
    'Verify Published Date is empty, no version card is Published and the header offers neither Edit, Unpublish nor Publish Report (a draft without a query cannot be published yet) (MF-5, MF-7, BR-5).',
    COND, 'No published version; the draft is the displayed version.'),
  defaultScope: tc('TC_RQC_008', 'high', 'A new report supports the Global scope by default',
    'Verify the Scope in the header and the Supported Scopes panel show Global only. Deviation: the use case lets the user pick any combination of scopes on creation (BR-6, BR-7, MF-8).',
    COND, 'Scope: Global; Account, Project and User are not supported.'),
  noQueryDefinition: tc('TC_RQC_009', 'high', 'No query definition and no parameter definitions are created',
    'Verify the new report has no query (the SQL Query tab asks how to define it, no query source is set) and the Parameters tab has no parameters (MF-6, BR-8, BR-9).',
    COND, 'SQL Query offers Query Builder / AI; Parameters shows "No parameters to display."'),
  persistedValues: tc('TC_RQC_010', 'high', 'The entered metadata is stored on the report',
    'Verify re-opening the new report shows the Report Name, Description and Keywords exactly as entered (MF-2, MF-5).',
    COND, 'The re-opened Details tab shows the entered values.'),
  maxLengths: tc('TC_RQC_011', 'normal', 'Report Name accepts 200 and Keywords 1000 characters',
    'Verify a 200 character name and 1000 character keywords are accepted and stored in full; the fields stop at their limit (MF-2).',
    COND, 'Both reports are created and the stored values have the full length.'),
  auditCreated: tc('TC_RQC_012', 'high', 'Creation is recorded in the Audit tab',
    'Verify the Audit tab lists the values the creation wrote: report name, Data View type, owner, version number 1, Draft status and the Global scope (MF-9).',
    COND, 'Audit rows with action Added for the report, version and scope fields.'),
  permissionPolicy: tc('TC_RQC_013', 'critical', 'The owner is granted View and Edit permission on the new report',
    'Verify the Audit tab shows permission policy rows for the creating user (SubjectType User, Allow) granting PERM.CORE.Report.View and PERM.CORE.Report.Update, limited to this report (MF-8, BR-13).',
    COND, 'Two policy rows (View, Update), effect Allow, user = creator, target record = the new report id.'),
  ownerCanOpen: tc('TC_RQC_014', 'normal', 'The owner can open the new report straight away',
    'Verify opening /Report/Edit/{id} in a fresh page load shows the report with editable Details fields and a Save button (the owner permission policy lets the creator view and edit it) (BR-13).',
    COND, 'The report page opens, no access error, Report Name is editable and Save is offered.'),

  // ------------------------------------------------------------------ validation / exceptions
  blankName: tc('TC_RQC_015', 'critical', 'A blank report name is refused',
    'Verify pressing Save & View with an empty Report Name shows "Report name is required" and creates no report (MF-4).',
    COND, 'Validation message; the form stays on /Report/Create.', NEG),
  whitespaceName: tc('TC_RQC_016', 'high', 'A report name of spaces only is refused',
    'Verify a Report Name containing only spaces is not accepted (MF-4).',
    COND, 'Validation message; the form stays on /Report/Create.', NEG),
  duplicateName: tc('TC_RQC_017', 'critical', 'A second report with the same name for the same owner is refused',
    'Verify creating a report whose name is already used by another report of the same owner shows the duplicate-name message and creates nothing (BR-12, BR-10).',
    COND, 'Duplicate report name message; the form stays on /Report/Create.', NEG),
  duplicateNameCase: tc('TC_RQC_018', 'high', 'The duplicate report name check ignores letter case',
    'Verify the same name in upper case is also refused for the same owner (BR-12).',
    COND, 'Duplicate report name message; no second report.', NEG),
  duplicateKeepsFirst: tc('TC_RQC_019', 'normal', 'A refused duplicate leaves the first report unchanged',
    'Verify after the duplicate is refused the first report still opens with its original description and keywords and a single Draft Version 1 (BR-10, BR-12).',
    COND, 'The first report is unchanged.', NEG),
  maxNameLength: tc('TC_RQC_020', 'normal', 'Report Name cannot be longer than 200 characters',
    'Verify typing 201 characters into Report Name keeps only the first 200 (MF-2).',
    COND, 'The field holds 200 characters.', NEG),
};

/** Cases that cannot be automated here: listed as skipped tests with their reason (the case description). */
const notAutomated = {
  noPermission: tc('TC_RQC_021', 'critical', 'A user without Create permission cannot create a query report',
    'AF-1 / scenario "Query report creation not allowed": needs a user without PERM.CORE.Report.Create.', COND, '"You do not have permission to create query reports." and no Create Report form.', NEG),
  scopeSelection: tc('TC_RQC_022', 'high', 'Supported scopes default to Global, any combination is accepted and at least one is required',
    'MF-1 / MF-3 / MF-8 / BR-6 / BR-7: the sandbox Create form has no Supported Scopes control (the scope is calculated).', COND, 'One ReportSupportedScope record per selected scope; none selected is refused.'),
  sameNameOtherOwner: tc('TC_RQC_023', 'normal', 'The same report name is allowed for a different owner or a system report',
    'BR-12: needs a second user, or a system report (no owner) with a known name.', COND, 'The report is created.'),
  atomicRollback: tc('TC_RQC_024', 'normal', 'Nothing is persisted when a required record cannot be created',
    'BR-10: needs a way to make one of the table writes fail.', COND, 'No report, version or scope record exists.', NEG),
  tableChecks: tc('TC_RQC_025', 'normal', 'Table level values of the new report',
    'BR-1 - BR-5 / MF-9: isUserCreated = true, DraftReportVersionIDF set, PublishedReportVersionIDF null, ActivityLog entry - no UI or API shows them (the Details and Audit tabs are checked by TC_RQC_004 - TC_RQC_013).', COND, 'Stored values as described.'),
};

module.exports = { MODULE, TEXT, LIMITS, DATA, name, reportCreateCases, notAutomated };
