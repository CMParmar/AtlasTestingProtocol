const { env } = require('../utils/testData');

/**
 * Use case 62690 - Execute Report (module CORE - Reporting, docs/62690 Execute Report Use Case.md).
 * Message presentation follows docs/62727 User-Facing Message Presentation Standard.md (validation = inline, not a modal).
 * Screens: "Run Report" on a version card of /Report/Edit/{id}, the Report Parameters panel, /Report/Run?id=&versionId=, exports, History tab.
 *
 * Sandbox (observed with the signed-in Super Admin user; the sandbox calls a "Query" report a "Data View"):
 *   - Run Report on a report WITHOUT parameters opens the run page and executes at once (use case v2); WITH parameters it opens the
 *     "Report Parameters" panel (View / Export CSV / Export Excel) and stays on the report page,
 *   - the panel validates on the client: "Parameter value is required" / "The <name> parameter value is not valid. The value must be a <type>.",
 *   - the panel is pre-filled with the last values the user ran, failed runs included,
 *   - exports are named "<ReportName>_<yyyyMMdd-HHmmss>.csv|.xlsx"; invalid characters AND spaces of the report name become "_",
 *   - every run (view, export, re-run, failed) is one row of the History tab; validation refusals are not.
 *
 * Differences between the use case and the sandbox (the cases marked `defect` check the use case and are expected to fail):
 *   - the failure message is "The report preview could not be completed: SQL execution failed: <SQL Server error>" (use case: "The report could
 *     not be completed.  Support staff have been notified."),
 *   - a failed export offers no file and shows NO message at all,
 *   - the file name replaces the spaces of the report name (use case example: "Account Aging Summary_20260520-143522.xlsx"),
 *   - /Report/Export accepts any format: format=pdf on a Query report returns the CSV instead of being refused (AF-7).
 *
 * Every test builds its own published report first ("Playwright RER <label> <MMDD-HHmmss>"): Create Report (62557), a query typed in the
 * Query Builder, the required parameters and the version history it needs. NO CLEANUP: reports stay in the sandbox.
 */
const MODULE = 'Execute Report';

const kw = env.keyword;
const tag = env.runTag;
const name = label => `${kw} RER ${label} ${tag}`;

const BASE = 'SELECT ServiceStatuses.ServiceStatusID, ServiceStatuses.ServiceStatusName FROM ServiceStatuses';
const SQL = {
  // ServiceStatuses is a small lookup table of the sandbox (5 statuses: Active, Canceled, Completed, Draft, Pause)
  all: BASE,
  scoped: `${BASE} WHERE ServiceStatuses.ServiceStatusID <= @ScopeProjectID`,
  text: 'SELECT ServiceStatuses.ServiceStatusName FROM ServiceStatuses WHERE ServiceStatuses.ServiceStatusName = @StatusName',
  // fails at the server (divide by zero) as soon as the status with id 2 is included, i.e. for ScopeProjectID >= 2
  failing: 'SELECT 10 / (ServiceStatuses.ServiceStatusID - 2) AS Ratio FROM ServiceStatuses WHERE ServiceStatuses.ServiceStatusID <= @ScopeProjectID',
};
const ROWS = { all: 5, two: 2 };
const COLUMNS = ['ServiceStatusID', 'ServiceStatusName'];

const TEXT = {
  published: 'Report version published.',
  querySaved: 'Query saved.',
  saved: 'Your changes have been saved.',
  draftCreated: 'Draft version created.',
  panelTitle: 'Report Parameters',
  paramRequired: 'Parameter value is required',
  paramInvalid: (param, type) => `The ${param} parameter value is not valid. The value must be a ${type}.`,
  noRows: 'No rows were returned.',
  // use case scenario "Report Execution Failed"
  executionFailed: 'The report could not be completed.  Support staff have been notified.',
  divideByZero: 'Divide by zero error encountered',
  succeeded: 'Succeeded',
  failed: 'Failed',
  notFoundUrl: /\/Error\/RecordNotFound/i,
};

const DATA = {
  // a report name with characters that are not valid in a file name (BR-13)
  invalidChars: 'A:B/C?D*E',
  filePattern: /^.+_\d{8}-\d{6}\.(csv|xlsx)$/,
  invalidFileChars: /[<>:"/\\|?*]/,
};

const EXEC = 'User has PERM.CORE.Report.Execute (Super Admin); the report was built and published by the test.';
const NEG = { type: 'Negative' };
const tc = (id, severity, title, description, expected, extra = {}) => ({ id, severity, name: title, description, condition: EXEC, expected, ...extra });
/** history: 'publish' (publish the draft) | 'draft' (Edit = new draft from the published version); required: scope parameters to mark Required */
const seed = (label, extra = {}) => ({
  reportName: name(label), description: `${kw} seed report for Execute Report (${label}).`, keywords: `${kw}, rer`,
  sql: SQL.all, history: ['publish'], required: [], ...extra,
});

const reportExecuteCases = {
  // ------------------------------------------------------------------ MF-1 - MF-5 run without parameters (use case v2)
  runDirect: tc('TC_RER_001', 'critical', 'Run Report on a report without parameters executes it at once',
    'Verify Run Report on a published report that has no parameters opens the run page and returns the result on screen without asking for parameters: report name, Version 1, "5 rows", Export CSV, Export Excel and Back to Report (MF-1 - MF-5, v2).',
    'Run page with the 5 rows; no parameter panel.', { seed: seed('Run Direct') }),
  resultGrid: tc('TC_RER_002', 'high', 'The run page shows the columns and rows of the query',
    'Verify the result grid lists the query columns ServiceStatusID and ServiceStatusName and one row per status (Active, Canceled, Completed, Draft, Pause) (MF-5, BR-9).',
    'Two columns and five rows with the status names.', { seed: seed('Result Grid') }),
  versionRun: tc('TC_RER_003', 'high', 'Run Report executes the version whose card was used',
    'Verify with a published Version 1 and a draft Version 2: Run Report on Version 1 shows "Version 1" and Run Report on the draft shows "Version 2", each with its rows (MF-1, BR-5).',
    'The run page names the version that was run.', { seed: seed('Version Run', { history: ['publish', 'draft'] }) }),
  backToReport: tc('TC_RER_004', 'normal', 'Back to Report returns to the report page',
    'Verify Back to Report on the run page returns to the report page of the version that was run.',
    'The report page opens for the same report and version.', { seed: seed('Back To Report') }),

  // ------------------------------------------------------------------ MF-1 / MF-2 parameters
  panelOpens: tc('TC_RER_005', 'critical', 'Run Report on a report with parameters asks for the parameters first',
    'Verify Run Report opens the "Report Parameters" panel (Version 1, the ScopeProjectID whole-number field, View, Export CSV, Export Excel) and does not execute the report: the page stays on the report and History is unchanged (MF-1, MF-2, v2).',
    'Panel with the parameter field and three actions; nothing executed.', { seed: seed('Panel Opens', { sql: SQL.scoped }) }),
  viewValue: tc('TC_RER_006', 'critical', 'View with a whole number shows the matching rows on screen',
    'Verify entering ScopeProjectID = 2 and pressing View opens the run page with the 2 rows that match (Active and Pause) (MF-2 - MF-5, BR-6).',
    'Run page with "2 rows".', { seed: seed('View Value', { sql: SQL.scoped }) }),
  optionalBlank: tc('TC_RER_007', 'high', 'An optional parameter may be left empty',
    'Verify a parameter that is not required, left empty, does not block View: the report runs with a NULL value (ID <= NULL matches nothing) and answers "No rows were returned." without an error (BR-6).',
    'Run page runs; no error; no rows.', { seed: seed('Optional Blank', { sql: SQL.scoped }) }),
  requiredBlank: tc('TC_RER_008', 'critical', 'A required parameter left empty is refused',
    'Verify View with an empty required parameter shows "Parameter value is required" next to the field, keeps the user on the report page, runs nothing (History unchanged) and uses no pop-up (AF-3, BR-6, 62727 inline validation).',
    'Inline message; no run, no modal.', { seed: seed('Required Blank', { sql: SQL.scoped, required: ['ScopeProjectID'] }), ...NEG }),
  invalidWholeNumber: tc('TC_RER_009', 'high', 'A value that is not a whole number is refused',
    'Verify a text value in the whole-number ScopeProjectID field is refused with "The ScopeProjectID parameter value is not valid. The value must be a whole number." and nothing is run (AF-4, BR-6).',
    'Inline data type message; no run.', { seed: seed('Invalid Number', { sql: SQL.scoped }), ...NEG }),
  textParameter: tc('TC_RER_010', 'high', 'A text parameter is filled with text and filters the result',
    'Verify a non-scope parameter (@StatusName, data type text) is offered as a text field and "Active" returns the single Active row (BR-6).',
    'Text field; run page with "1 row".', { seed: seed('Text Parameter', { sql: SQL.text }) }),
  noRows: tc('TC_RER_011', 'normal', 'A report that returns no rows says so',
    'Verify a value that matches nothing shows "No rows were returned." and no grid rows, and the run is still audited as succeeded (MF-5, BR-10).',
    '"No rows were returned."', { seed: seed('No Rows', { sql: SQL.text }) }),
  prefill: tc('TC_RER_012', 'high', 'The parameter panel is pre-filled with the last values the user ran',
    'Verify running with ScopeProjectID = 2 and opening Run Report again shows 2 in the field, so the user need not retype it (MF-5 parameter history, BR-10).',
    'The field holds the previous value.', { seed: seed('Prefill', { sql: SQL.scoped }) }),

  // ------------------------------------------------------------------ MF-4 / MF-5 downloads
  exportCsvRun: tc('TC_RER_013', 'critical', 'Export CSV on the run page downloads the result as a CSV file',
    'Verify Export CSV downloads "<ReportName>_<yyyyMMdd-HHmmss>.csv" holding the header ServiceStatusID,ServiceStatusName and the 5 rows (BR-9, BR-13).',
    'CSV file named per BR-13 with header and 5 rows.', { seed: seed('Export Csv Run') }),
  exportExcelRun: tc('TC_RER_014', 'critical', 'Export Excel on the run page downloads the result as an .xlsx file',
    'Verify Export Excel downloads "<ReportName>_<yyyyMMdd-HHmmss>.xlsx", a valid Excel (zip) file (BR-9, BR-13).',
    'xlsx file named per BR-13.', { seed: seed('Export Excel Run') }),
  exportCsvPanel: tc('TC_RER_015', 'high', 'Export CSV in the parameter panel downloads without leaving the report',
    'Verify Export CSV in the Report Parameters panel with ScopeProjectID = 2 downloads a CSV holding only the 2 matching rows, stays on the report page and is audited (MF-4, BR-9, BR-10).',
    'CSV with header + 2 rows; still on /Report/Edit; one more History run.', { seed: seed('Export Csv Panel', { sql: SQL.scoped }) }),
  exportExcelPanel: tc('TC_RER_016', 'normal', 'Export Excel in the parameter panel downloads an .xlsx file',
    'Verify Export Excel in the Report Parameters panel downloads an .xlsx file named per BR-13 and stays on the report page (MF-4, BR-9).',
    'xlsx file; still on /Report/Edit.', { seed: seed('Export Excel Panel', { sql: SQL.scoped }) }),
  fileNameChars: tc('TC_RER_017', 'high', 'Characters that are not valid in a file name are replaced',
    `Verify a report named with ${DATA.invalidChars} downloads a file whose name contains none of < > : " / \\ | ? * and still ends with _<yyyyMMdd-HHmmss>.csv (BR-13).`,
    'A valid file name with the execution timestamp.', { seed: seed(`Name ${DATA.invalidChars}`) }),
  fileNameSpaces: tc('TC_RER_018', 'normal', 'The file name keeps the report name (spaces are valid in file names)',
    'Verify the download of "Playwright RER ... " keeps the spaces of the report name, as in the use case example "Account Aging Summary_20260520-143522.xlsx" (MF-4, BR-13). Deviation: the sandbox also replaces spaces with "_".',
    'File name = report name + _<yyyyMMdd-HHmmss>.csv.', { seed: seed('File Name Spaces'),
      defect: 'The download file name replaces the spaces of the report name with "_" (use case example keeps them: "Account Aging Summary_20260520-143522.xlsx").' }),

  // ------------------------------------------------------------------ MF-3 / BR-10 audit
  auditSuccess: tc('TC_RER_019', 'critical', 'A successful run is recorded in the History tab with its parameters',
    'Verify running with ScopeProjectID = 2 adds one succeeded History row with the version, the user, the parameter "ScopeProjectID: 2" and a date, and Total Runs / Succeeded increase by one (MF-3, BR-10).',
    'One more succeeded run with the submitted parameter.', { seed: seed('Audit Success', { sql: SQL.scoped }) }),

  // ------------------------------------------------------------------ AF-8 execution failure
  failedRun: tc('TC_RER_020', 'critical', 'A report that fails at the server shows an error and is audited as failed',
    'Verify a published report that fails at the server (divide by zero for ScopeProjectID = 5) shows the failure on the run page without result rows, adds a History row with result Failed and its parameter, and the panel is pre-filled with that value next time (AF-8, BR-10).',
    'Error shown, no rows; History Failed + 1 with the parameter.', { seed: seed('Failed Run', { sql: SQL.failing, required: ['ScopeProjectID'] }), ...NEG }),
  failureMessage: tc('TC_RER_021', 'high', 'The failure message is the "Report Execution Failed" scenario',
    'Verify the failure of a run shows "The report could not be completed.  Support staff have been notified." and not the raw SQL Server error (AF-8, Scenario - Report Execution Failed).',
    'Scenario message, no SQL error text.', { seed: seed('Failure Message', { sql: SQL.failing, required: ['ScopeProjectID'] }), ...NEG,
      defect: 'The run page shows "The report preview could not be completed: SQL execution failed: Divide by zero error encountered." instead of the scenario message "The report could not be completed.  Support staff have been notified."' }),
  failedExport: tc('TC_RER_022', 'high', 'A failing export offers no file and is audited as failed',
    'Verify Export CSV in the parameter panel for the failing report (ScopeProjectID = 5) downloads nothing and adds a History row with result Failed (AF-8, BR-10).',
    'No file; History Failed + 1.', { seed: seed('Failed Export', { sql: SQL.failing, required: ['ScopeProjectID'] }), ...NEG }),
  failedExportMessage: tc('TC_RER_023', 'high', 'A failing export tells the user it failed',
    'Verify Export CSV for the failing report shows the "Report Execution Failed" message (modal dialog per 62727: an error that prevents continuation) instead of silently doing nothing (AF-8, 62727).',
    'A visible failure message.', { seed: seed('Failed Export Message', { sql: SQL.failing, required: ['ScopeProjectID'] }), ...NEG,
      defect: 'A failing export shows no message at all: no file, no dialog, no alert; the panel simply stays as it was.' }),

  // ------------------------------------------------------------------ History re-run
  rerunDirect: tc('TC_RER_024', 'normal', 'Re-run on a History row executes a report without parameters again',
    'Verify Re-run opens the run page with the result again and Total Runs increases by one (MF-3, BR-10).',
    'Run page with the 5 rows; History + 1.', { seed: seed('Rerun Direct') }),
  rerunParameters: tc('TC_RER_025', 'normal', 'Re-run on a History row of a report with parameters opens the parameter panel',
    'Verify Re-run for a report with parameters opens the Report Parameters panel pre-filled with the previous value instead of running blindly (MF-1, MF-2).',
    'Panel with the previous value.', { seed: seed('Rerun Parameters', { sql: SQL.scoped }) }),

  // ------------------------------------------------------------------ AF-2 / AF-7 crafted requests
  versionMismatch: tc('TC_RER_026', 'high', 'A version that does not belong to the report is not executed',
    'Verify opening /Report/Run with the report id of one report and the version id of another opens "Record Not Found" and executes nothing (BR-5, AF-2).',
    'Record Not Found; no run recorded for either report.', { seed: seed('Mismatch A'), other: seed('Mismatch B'), ...NEG }),
  invalidFormat: tc('TC_RER_027', 'normal', 'A delivery format that is not valid for a Query report is refused',
    'Verify a crafted /Report/Export?format=pdf for a Query report is refused (PDF is only valid for PDF reports) instead of returning a file (BR-9, AF-7).',
    'The request is refused (error status).', { seed: seed('Invalid Format'), ...NEG,
      defect: 'POST /Report/Export?format=pdf for a Query report answers 200 with the CSV content (and records a run) instead of refusing the delivery.' }),
};

/** Cases that cannot be automated against the sandbox (skipped, with the reason). */
const notAutomated = {
  permissionDenied: tc('TC_RER_028', 'critical', 'A user without PERM.CORE.Report.Execute cannot run the report',
    'AF-1 / BR-1: needs a user without the permission; the sandbox test user is a Super Admin. Expected "You do not have permission to execute this report." and no ReportExecutionAudit row.', 'Blocked with the permission message.', NEG),
  scopeResolution: tc('TC_RER_029', 'high', 'Execution permission is evaluated for the most specific populated scope (User > Project > Account > Global)',
    'BR-2 / BR-3 / MF-1: needs users with policies limited to one account / project / user to prove which scope is passed to Evaluate Permission Policy.', 'Scope resolved in the documented order.'),
  noSupportedScope: tc('TC_RER_030', 'normal', 'No supported scope resolved is a runtime configuration error',
    'AF-6 / BR-3: the sandbox calculates the supported scopes from the version parameters, so a report without a resolvable scope cannot be produced in the UI.', 'Blocked; Xeo team alerted.', NEG),
  collectionScope: tc('TC_RER_031', 'normal', 'A scope parameter with several values is refused',
    'AF-5 / BR-4: the Report Parameters panel offers one value per parameter, a collection cannot be entered in the UI.', '"This report cannot be executed with multiple values for a scope parameter."', NEG),
  pdfReport: tc('TC_RER_032', 'high', 'A PDF report is downloaded as PDF only',
    'BR-9 / MF-4: PDF reports cannot be created in the UI and no PDF report exists in the sandbox.', 'A .pdf file named per BR-13.'),
  timeout: tc('TC_RER_033', 'normal', 'A report that exceeds SET.Core.Report.ExecutionTimeoutSeconds fails',
    'BR-12 / AF-8: needs a query that runs longer than the 60 second global setting (and changing the setting is outside this use case).', '"The report took too long to complete.  Support staff have been notified."', NEG),
  noDocument: tc('TC_RER_034', 'normal', 'A downloaded report creates no CORE.Document record',
    'BR-11: Documents are not queryable from the UI by origin; verify in the database.', 'No CORE.Document row for the download.'),
};

module.exports = { MODULE, TEXT, SQL, ROWS, COLUMNS, DATA, name, reportExecuteCases, notAutomated };
