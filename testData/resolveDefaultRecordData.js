/**
 * Use case 62203 - Resolve Effective Default Record (module SETT, docs/62203 Resolve Effective Default Record.md).
 * The use case has no screen or endpoint: DefaultSelection / ListRegistry are database tables and the resolution (User -> Account -> Global)
 * runs inside the application. The tests check the only visible result, the value a form pre-selects, and that the use case's
 * REST routes do not exist (the application does not expose them yet).
 *
 * Automated: TC_RED_001 - TC_RED_006. Not automated (TC_RED_007 - TC_RED_018, reasons in each case): everything that needs the
 * API, direct DefaultSelection access, a second account / user, the cache, bulk import, the setting key or the permission.
 * Nothing is created or changed in the sandbox (read-only cases).
 */
const MODULE = 'Resolve Effective Default Record';

/** Routes of the use case (MF-1, A1-1, A1-2, A7-1) and of the tables: none exists in the sandbox. */
const MISSING_PATHS = ['/defaults/1', '/defaults', '/Defaults', '/DefaultSelection', '/Setting/DefaultSelection', '/ListRegistry', '/Core/DefaultSelection'];

const PATHS = {
  serviceCreate: '/Service/Create',
  personCreate: '/Person/Create',
  projectCreate: '/Project/Create',
  preferences: '/Setting/Preferences',
};

/** Defaults the sandbox resolves today. */
const EXPECTED = {
  serviceStatus: 'Active',
  phoneType: 'Mobile',
  phoneTypes: ['Fax', 'Landline', 'Mobile', 'VoIP'],
  placeholderValue: '',
};

const COND = 'The signed-in user is authenticated and can open the Create forms and Preferences.';
const NEG = { type: 'Negative' };
const tc = (id, severity, title, description, condition, expected, extra = {}) => ({ id, severity, name: title, description, condition, expected, ...extra });

const redCases = {
  noEndpoint: tc('TC_RED_001', 'normal', 'The default-resolution routes and tables have no page or endpoint in the sandbox',
    'Verify GET /defaults/{listRegistryId}, /defaults, /DefaultSelection, /ListRegistry and the other candidate routes answer 404: the REST contract of MF-1 / A1-1 / A1-2 / A7-1 is not exposed yet, so the cases that call it are listed as skipped.',
    'Signed in.', 'Each route answers 404.', NEG),
  serviceStatusDefault: tc('TC_RED_002', 'critical', 'Deliverable Status is pre-selected with the resolved default (Active)',
    'Verify /Service/Create opens with Deliverable Status already set to "Active" - the effective default of the list (MF-2, MF-3) - and the other statuses are still offered.',
    COND, 'Deliverable Status shows Active; the list still holds the other statuses.'),
  phoneTypeDefault: tc('TC_RED_003', 'high', 'Phone Type is pre-selected with exactly one default (Mobile)',
    'Verify /Person/Create offers Fax, Landline, Mobile and VoIP with exactly one checked: Mobile (MF-2, MF-3).',
    COND, 'Mobile is the only checked phone type.'),
  preferencesDefaults: tc('TC_RED_004', 'high', 'Preferences show a resolved value for language, time zone and time format',
    'Verify /Setting/Preferences shows a selected Language and Time zone that belong to their lists and exactly one time-format choice checked (User scope resolved, MF-2 step 1, MF-3).',
    COND, 'Language and Time zone are selected from their lists; one time format is checked.'),
  noDefaultPlaceholder: tc('TC_RED_005', 'high', 'A list with no default stays on the "Select" placeholder',
    'Verify /Project/Create leaves Account, Project Status and Default Billing Type on the empty "Select" placeholder: no default exists at any scope, so nothing is pre-selected (A3-1).',
    COND, 'Account, Project Status and Default Billing Type have an empty value.', NEG),
  stableAcrossReloads: tc('TC_RED_006', 'normal', 'The resolved default is the same on every read',
    'Verify Deliverable Status and Phone Type resolve to the same default after reloading each form twice - the resolution is deterministic and a warm cache does not change the answer (A8-1).',
    COND, 'Deliverable Status = Active and Phone Type = Mobile on every load.'),
};

/** Cases that cannot be automated here: listed as skipped tests with their reason (the case description). */
const notAutomated = {
  precedence: tc('TC_RED_007', 'critical', 'User default wins over Account default, which wins over Global',
    'MF-2: needs DefaultSelection rows at several scopes (database or the POST /defaults API) - not available in the sandbox.', COND, 'The User row is returned; without it the Account row; without it the Global row.'),
  responseShape: tc('TC_RED_008', 'critical', 'GET /defaults/{listRegistryId} returns rowId, scope, listRegistryId and resolvedAtUtc',
    'MF-1 / MF-3: the endpoint answers 404 (TC_RED_001).', COND, '200 OK with { rowId, scope, listRegistryId, resolvedAtUtc }.'),
  create: tc('TC_RED_009', 'critical', 'POST /defaults creates a default after checking the row exists',
    'A1-1: the endpoint answers 404 and DefaultSelection is only reachable in the database.', COND, '201 Created; the row is written with its foreign keys.'),
  createRowNotFound: tc('TC_RED_010', 'high', 'POST /defaults for a missing RowID answers 422 ROW_NOT_FOUND',
    'A1-1 (negative): needs the endpoint.', COND, '422 with code ROW_NOT_FOUND; nothing inserted.', NEG),
  upsert: tc('TC_RED_011', 'high', 'PUT /defaults updates the existing row or inserts a new one',
    'A1-2: needs the endpoint.', COND, '200 OK; RowID updated for the same (list, scope, user, account); cache invalidated.'),
  conflict: tc('TC_RED_012', 'high', 'Duplicate rows in one scope resolve to the most recent with a warning',
    'A2-1: needs two DefaultSelection rows for one key (database access) and the response warnings array.', COND, 'Latest row wins; warnings returned; cleanup task logged.'),
  noDefault: tc('TC_RED_013', 'high', 'No default at any scope returns 204 or rowId null with canSetDefault true',
    'A3-1: the response is only visible through the endpoint (the form behaviour is covered by TC_RED_005).', COND, '204 No Content or { rowId: null, scope: null } with canSetDefault: true.', NEG),
  staleReference: tc('TC_RED_014', 'high', 'A default pointing at a deleted row is flagged and the next scope is used',
    'A4-1: needs a default whose target row was deleted (database access).', COND, 'Invalid row flagged; fallback default returned with a warning.', NEG),
  crossAccount: tc('TC_RED_015', 'critical', 'A user cannot read or write defaults of an Account they do not belong to',
    'A5-1: needs the endpoint and a user outside the account.', COND, '403 Forbidden; no reads or writes.', NEG),
  bulkImport: tc('TC_RED_016', 'high', 'Bulk import validates every RowID and commits in transactional batches',
    'A6-1: there is no import screen; batch size comes from SETT.DefaultSelection.BulkImportBatchSize.', COND, 'Per-row errors on a failed batch; counts and reconciliation report on success.'),
  deleteDefault: tc('TC_RED_017', 'high', 'DELETE /defaults removes the row, clears the cache and falls back by precedence',
    'A7-1 / A8-1: needs the endpoint and the cache.', COND, 'Row deleted; cache invalidated; next read falls back.'),
  permission: tc('TC_RED_018', 'high', 'Only users with SET.SETT.DefaultSelection.Update can create, update or delete defaults',
    'Permissions section: needs the endpoint and a user without the permission.', COND, 'Allowed with the permission; refused without it.', NEG),
};

module.exports = { MODULE, MISSING_PATHS, PATHS, EXPECTED, redCases, notAutomated };
