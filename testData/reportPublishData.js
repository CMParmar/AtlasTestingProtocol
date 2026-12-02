const { env } = require('../utils/testData');

/**
 * Use case 62909 - Publish Report Version (module CORE - Reporting, docs/62909 Publish Report Version Use Case.md).
 * Report page: /Report/Edit/{id}[?versionId=]  (the sandbox calls a "Query" report a "Data View").
 *
 * Sandbox (observed with the signed-in Super Admin user):
 *   Publish    header "Publish Report" (draft or Unpublished version shown) or "Publish" on a version card (All Versions tab)
 *              - Draft        pop-up #modal-publish-draft      "Publish version?"          Publish / Go Back  -> "Report version published."
 *              - Superseded   pop-up #modal-publish-superseded "Publish previous version?" Publish / Go Back  (= rollback)
 *              a superseded version is called "Unpublished" in the UI
 *   Unpublish  header "Unpublish" (published version shown) or "Unpublish" on the published version card
 *              - pop-up #modal-unpublish-report "Unpublish report?" Unpublish / Go Back -> "Report unpublished."
 *   Parameters tab: one row per @parameter of the T-SQL (created when the query is saved); clicking a row opens a drawer with the
 *              Required check box (Save -> /Report/SaveParameter). Header "Scope" lists the supported scopes
 *
 * Differences between the use case and the sandbox (the tests check what the application does today):
 *   - the Scope Parameter rules (BR-16 less specific than required, AF-6 not an integer / single value) are enforced when the query or
 *     the parameter is SAVED ("This query cannot be saved. ..."), so an invalid version can never reach Publish; the use case words
 *     them as "This report version cannot be published ...",
 *   - the Publish pop-ups are "Publish version?" (draft) and "Publish previous version?" (superseded) - the superseded text is the
 *     use case text, the draft text is "Are you sure you want to publish this version?".
 *
 * Every test builds its own report first ("Playwright RPP <label> <MMDD-HHmmss>"): Create Report (62557), a query typed in the Query
 * Builder, optional scope parameters, and the version history it needs (publish / Edit = new draft). NO CLEANUP: reports stay in the sandbox.
 */
const MODULE = 'Publish Report Version';

const kw = env.keyword;
const tag = env.runTag;
const name = label => `${kw} RPP ${label} ${tag}`;

const BASE = 'SELECT ServiceStatuses.ServiceStatusName FROM ServiceStatuses WHERE ServiceStatuses.ServiceStatusID <= ';
const SQL = {
  all: 'SELECT ServiceStatuses.ServiceStatusID, ServiceStatuses.ServiceStatusName FROM ServiceStatuses',
  // one scope parameter per level, in the order Account, Project, User (the order of the Parameters tab is the order in the query)
  account: `${BASE}@ScopeAccountID`,
  project: `${BASE}@ScopeProjectID`,
  accountProject: `${BASE}@ScopeAccountID AND ServiceStatuses.ServiceStatusID <= @ScopeProjectID`,
  projectUser: `${BASE}@ScopeProjectID AND ServiceStatuses.ServiceStatusID <= @ScopeUserID`,
  // compared with a text column, the parameter is a string, not an integer
  textScope: 'SELECT ServiceStatuses.ServiceStatusName FROM ServiceStatuses WHERE ServiceStatuses.ServiceStatusName = @ScopeAccountID',
};

const TEXT = {
  draft: 'Draft',
  published: 'Published',
  unpublished: 'Unpublished',
  published_msg: 'Report version published.',
  unpublished_msg: 'Report unpublished.',
  querySaved: 'Query saved.',
  draftCreated: 'Draft version created.',
  saved: 'Your changes have been saved.',
  publishTitle: 'Publish version?',
  publishBody: 'Are you sure you want to publish this version?',
  supersededTitle: 'Publish previous version?',
  supersededBody: 'Publish this previous version? If you proceed, this version will become the current published report version.',
  unpublishTitle: 'Unpublish report?',
  unpublishBody: 'Unpublish this report? The report will no longer have a published version.',
  queryRequired: 'Query T-SQL is required before publishing this report.',
  lessSpecific: (required, level, other) => `This query cannot be saved. Because ${required} is required, this report can never run at ${level} scope, so ${other} can never set its scope. Remove ${other}, or make ${required} optional.`,
  scopeType: param => `This query cannot be saved. ${param} must be an integer parameter that accepts a single value.`,
};

const VIEW = 'User has PERM.CORE.Report.Publish (and .View, .Edit); the report was built by the test.';
const NEG = { type: 'Negative' };
const tc = (id, severity, title, description, condition, expected, extra = {}) => ({ id, severity, name: title, description, condition, expected, ...extra });
/**
 * history: 'publish' (publish the draft) | 'draft' (Edit = new draft from the published version) | { draftFrom: n } (Edit on version n)
 * required: scope parameters marked Required after the query is saved.
 */
const seed = (label, extra = {}) => ({
  reportName: name(label), description: `${kw} seed report for Publish Report Version (${label}).`, keywords: `${kw}, rpp`,
  sql: SQL.all, history: [], required: [], ...extra,
});
const PUBLISHED = { history: ['publish'] };
const PUBLISHED_PLUS_DRAFT = { history: ['publish', 'draft'] };
const SUPERSEDED = { history: ['publish', 'draft', 'publish'] };
const SUPERSEDED_PLUS_DRAFT = { history: ['publish', 'draft', 'publish', 'draft'] };

const reportPublishCases = {
  // ------------------------------------------------------------------ MF-1 / MF-2 publish a draft
  publishConfirm: tc('TC_RPP_001', 'high', 'Publish Report asks for confirmation and Go Back publishes nothing',
    'Verify Publish Report on a draft shows "Publish version?" with the confirmation text and Go Back leaves the version a Draft (MF-1, MF-2).',
    VIEW, 'Confirmation pop-up; nothing is published after Go Back.', { seed: seed('Publish Confirm') }),
  publishFirst: tc('TC_RPP_002', 'critical', 'Publish the first draft version of a report',
    'Verify confirming Publish on draft Version 1 shows "Report version published.", the version is Published with a Published Date, the draft is cleared and Edit / Unpublish are offered (MF-5, BR-4, BR-5, BR-7).',
    VIEW, '"Report version published."; Version 1 is Published; no draft left.', { seed: seed('Publish First') }),
  publishSupersedes: tc('TC_RPP_003', 'critical', 'Publishing a draft supersedes the current published version',
    'Verify publishing draft Version 2 over published Version 1 makes Version 2 Published and Version 1 Unpublished (superseded) with an Unpublished Date, and clears the draft (MF-4, MF-5, BR-6, BR-7).',
    VIEW, 'v1 Unpublished, v2 Published.', { seed: seed('Publish Supersedes', PUBLISHED_PLUS_DRAFT) }),
  publishedNotOffered: tc('TC_RPP_004', 'high', 'A published version offers no Publish command',
    'Verify the header and the version card of the Published version show no Publish command, so a Published version cannot be published again (BR-2).',
    VIEW, 'No Publish / Publish Report on the published version.', { seed: seed('Published Not Offered', PUBLISHED), ...NEG }),
  noQueryRefused: tc('TC_RPP_005', 'critical', 'A draft without T-SQL cannot be published',
    'Verify publishing a Query report version without query text is refused with "Query T-SQL is required before publishing this report." and the version stays a Draft (BR-14, MF-1).',
    VIEW, 'Refusal message; the version stays Draft.', { seed: seed('No Query', { sql: '' }), ...NEG }),

  // ------------------------------------------------------------------ MF-3 publish a superseded version (rollback)
  rollbackConfirm: tc('TC_RPP_006', 'high', 'Publishing a superseded version asks "Publish previous version?" and Go Back changes nothing',
    'Verify Publish on the Unpublished Version 1 shows "Publish previous version?" with the rollback text and Go Back keeps Version 2 published (MF-3).',
    VIEW, 'Rollback confirmation; no change after Go Back.', { seed: seed('Rollback Confirm', SUPERSEDED) }),
  rollbackPublish: tc('TC_RPP_007', 'critical', 'Rollback: publishing a superseded version makes it the published version',
    'Verify confirming Publish on Unpublished Version 1 makes it Published, supersedes Version 2 and keeps the Unpublished Date of Version 1 (MF-3, MF-4, MF-5, BR-5, BR-6).',
    VIEW, 'v1 Published, v2 Unpublished; v1 keeps its Unpublished Date.', { seed: seed('Rollback Publish', SUPERSEDED) }),
  rollbackKeepsDraft: tc('TC_RPP_008', 'critical', 'Rollback leaves the existing draft unchanged',
    'Verify with a draft Version 3 that publishing superseded Version 1 keeps Version 3 as the Draft (BR-8, MF-5).',
    VIEW, 'v1 Published, v2 Unpublished, v3 Draft.', { seed: seed('Rollback Keeps Draft', SUPERSEDED_PLUS_DRAFT) }),
  republishAfterUnpublish: tc('TC_RPP_009', 'high', 'A version can be published again after the report was unpublished',
    'Verify unpublishing the only published version and publishing the same version again works without a version to supersede (MF-5, MF-7).',
    VIEW, 'Version 1 is Published again.', { seed: seed('Republish', PUBLISHED) }),

  // ------------------------------------------------------------------ audit
  publishAudit: tc('TC_RPP_010', 'normal', 'Publishing is recorded in the Audit tab',
    'Verify the Audit tab lists the publish with the user who did it and the date (BR-19).',
    VIEW, 'An audit group "changed by <user>" for the publish.', { seed: seed('Publish Audit') }),
  publishNoExecution: tc('TC_RPP_011', 'normal', 'Publishing does not execute the report',
    'Verify the History tab counts the same number of runs before and after publishing, because publishing executes no T-SQL (BR-18).',
    VIEW, 'History run count unchanged.', { seed: seed('Publish No Execution') }),

  // ------------------------------------------------------------------ MF-6 / MF-7 unpublish
  unpublishConfirm: tc('TC_RPP_012', 'high', 'Unpublish asks for confirmation and Go Back keeps the version published',
    'Verify Unpublish on the published version shows "Unpublish report?" with the confirmation text and Go Back leaves Version 1 Published (MF-6).',
    VIEW, 'Confirmation pop-up; still Published after Go Back.', { seed: seed('Unpublish Confirm', PUBLISHED) }),
  unpublishConfirmed: tc('TC_RPP_013', 'critical', 'Unpublish supersedes the published version and creates no draft',
    'Verify confirming Unpublish shows "Report unpublished.", Version 1 becomes Unpublished with an Unpublished Date, no draft is created and Publish Report / Edit are offered (MF-7, BR-10, BR-11).',
    VIEW, '"Report unpublished."; v1 Unpublished; no Draft or Published version.', { seed: seed('Unpublish Confirmed', PUBLISHED) }),
  unpublishKeepsDraft: tc('TC_RPP_014', 'critical', 'Unpublish leaves the existing draft unchanged',
    'Verify unpublishing Version 1 while draft Version 2 exists keeps Version 2 as the Draft (BR-10, MF-7).',
    VIEW, 'v1 Unpublished, v2 Draft.', { seed: seed('Unpublish Keeps Draft', PUBLISHED_PLUS_DRAFT) }),
  unpublishNotOffered: tc('TC_RPP_015', 'high', 'Unpublish is not offered when the report has no published version',
    'Verify a report that only has a draft shows no Unpublish command in the header or on the version card (BR-9).',
    VIEW, 'No Unpublish command.', { seed: seed('Unpublish Not Offered'), ...NEG }),
  unpublishAudit: tc('TC_RPP_016', 'normal', 'Unpublishing is recorded in the Audit tab',
    'Verify the Audit tab lists the unpublish with the user who did it and the date (BR-19).',
    VIEW, 'An audit group "changed by <user>" for the unpublish.', { seed: seed('Unpublish Audit', PUBLISHED) }),

  // ------------------------------------------------------------------ BR-16 scope parameters
  scopeOptional: tc('TC_RPP_017', 'high', 'A version with optional Account and Project scope parameters can be published',
    'Verify a query with @ScopeAccountID and @ScopeProjectID, both optional, publishes and the header Scope lists the scopes derived from the parameters (BR-16, D-1).',
    VIEW, '"Report version published."; scopes derived from the parameters.', { seed: seed('Scope Optional', { sql: SQL.accountProject }) }),
  scopeAccountRequired: tc('TC_RPP_018', 'high', 'Account required with a Project scope parameter can be published',
    'Verify ScopeAccountID required and ScopeProjectID present complies with BR-16 and publishes (BR-16).',
    VIEW, '"Report version published."', { seed: seed('Scope Account Required', { sql: SQL.accountProject, required: ['ScopeAccountID'] }) }),
  scopeProjectRequired: tc('TC_RPP_019', 'high', 'Project required with a User scope parameter can be published',
    'Verify ScopeProjectID required and ScopeUserID present complies with BR-16 and publishes (BR-16).',
    VIEW, '"Report version published."', { seed: seed('Scope Project Required', { sql: SQL.projectUser, required: ['ScopeProjectID'] }) }),
  scopeLessSpecificParameter: tc('TC_RPP_020', 'critical', 'A scope parameter less specific than a required one is refused',
    'Verify marking ScopeProjectID required while ScopeAccountID is present is refused with the "can never run at Account scope" message and ScopeProjectID stays optional. Deviation: the sandbox refuses it when the parameter is saved, not at Publish (BR-16, AF-4).',
    VIEW, 'Refusal message; ScopeProjectID is not required.', { seed: seed('Scope Less Specific', { sql: SQL.accountProject }), ...NEG }),
  scopeLessSpecificQuery: tc('TC_RPP_021', 'high', 'A query that adds a scope parameter less specific than a required one is refused',
    'Verify adding @ScopeAccountID to a query whose ScopeProjectID is required is refused when the query is saved and the stored query keeps its single parameter (BR-16, AF-4).',
    VIEW, 'Refusal message; the Parameters tab still lists only ScopeProjectID.', { seed: seed('Scope Less Specific Query', { sql: SQL.project, required: ['ScopeProjectID'] }), ...NEG }),
  scopeTypeInvalid: tc('TC_RPP_022', 'high', 'A scope parameter that is not an integer is refused',
    'Verify a query that compares @ScopeAccountID with a text column is refused when saved with "must be an integer parameter that accepts a single value" and the version cannot be published (BR-16, AF-6).',
    VIEW, 'Refusal message; no parameter stored; nothing publishable.', { seed: seed('Scope Type Invalid', { sql: '' }), ...NEG }),
};

/** Cases that cannot be automated against the sandbox (skipped, with the reason). */
const notAutomated = {
  publishDenied: tc('TC_RPP_023', 'high', 'A user without PERM.CORE.Report.Publish cannot publish or unpublish',
    'BR-1: needs a user with View / Edit but without PERM.CORE.Report.Publish.', VIEW, 'No Publish / Unpublish commands.'),
  wrongReport: tc('TC_RPP_024', 'normal', 'A version of another report cannot be published',
    'BR-3 / AF-1: the UI only offers the versions of the open report; it needs a tampered request, which raises a runtime error and notifies Xeo staff.', VIEW, 'Runtime error; nothing published.'),
  pdfPublish: tc('TC_RPP_025', 'normal', 'PDF report publish requirements',
    'BR-15: PDF reports cannot be created in the UI (out of scope) and no PDF report exists in the sandbox.', VIEW, 'File name, T-SQL and a successful PDF preview are required.'),
  multiValueScope: tc('TC_RPP_026', 'normal', 'A scope parameter that allows several values is refused',
    'AF-6: the sandbox gives a parameter no multiple-value option the tests can set (only the data type check is covered by TC_RPP_022).', VIEW, 'Refusal message.'),
  parameterSync: tc('TC_RPP_027', 'normal', 'Publish synchronizes the parameter definitions with the T-SQL first',
    'D-3: saving the query already synchronizes the parameters, so the UI cannot produce a version whose parameters differ from its T-SQL.', VIEW, 'Parameters match the T-SQL after publish.'),
};

module.exports = { MODULE, TEXT, SQL, name, reportPublishCases, notAutomated };
