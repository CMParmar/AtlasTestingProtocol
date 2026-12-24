// Page-object fixtures for the Person / Company / Account / Admin Reset / Project specs
// (merged in from the other Atlas project). The older login/task specs keep using pages.fixture.js.
// Pages are grouped by feature under pages/<feature>/.
const base = require('@playwright/test');
const { installSafeClick } = require('../utils/safeClick');
const { acquireSearchLock } = require('../utils/searchPrefsLock');
const { LoginPage } = require('../pages/login/loginPage');
const { ResetPasswordPage } = require('../pages/login/resetPasswordPage');
const { TotpAuthenticationPage } = require('../pages/login/totpAuthenticationPage');
const { PersonPage } = require('../pages/person/personPage');
const { PersonEditPage } = require('../pages/person/personEditPage');
const { CompanyPage } = require('../pages/company/companyPage');
const { CompanyEditPage } = require('../pages/company/companyEditPage');
const { AccountPage } = require('../pages/account/accountPage');
const { AccountEditPage } = require('../pages/account/accountEditPage');
const { AdminResetPage } = require('../pages/adminReset/adminResetPage');
const { FireScenarioPage } = require('../pages/scenario/fireScenarioPage');
const { SessionValidationPage } = require('../pages/session/sessionValidationPage');
const { SessionExpirationPage } = require('../pages/session/sessionExpirationPage');
const { ManageAccessPage } = require('../pages/manageAccess/manageAccessPage');
const { CreateUserPage } = require('../pages/user/createUserPage');
const { UserListPage } = require('../pages/user/userListPage');
const { SetPasswordPage } = require('../pages/user/setPasswordPage');
const { ProjectPage } = require('../pages/project/projectPage');
const { ProjectEditPage } = require('../pages/project/projectEditPage');
const { MessageSearchPage } = require('../pages/search/messageSearchPage');
const { PersonSearchPage } = require('../pages/search/personSearchPage');
const { SearchResultsConfigPage } = require('../pages/search/searchResultsConfigPage');
const { BaseSearchPage } = require('../pages/search/baseSearchPage');
const { AdvancedSearchPage } = require('../pages/search/advancedSearchPage');
const { QuickSearchPage } = require('../pages/search/quickSearchPage');
const { CompanySearchPage } = require('../pages/search/companySearchPage');
const { AccountSearchPage } = require('../pages/search/accountSearchPage');
const { RateCardPage } = require('../pages/ratecard/RateCardPage');
const { BundlePage } = require('../pages/bundle/BundlePage');
const { DocumentPage } = require('../pages/document/documentPage');
const { ServicePage } = require('../pages/service/servicePage');
const { ServiceEditPage } = require('../pages/service/serviceEditPage');
const { ServiceItemPage } = require('../pages/service/serviceItemPage');
const { ServiceItemEditPage } = require('../pages/service/serviceItemEditPage');
const { WorkflowTemplatePage } = require('../pages/workflow/workflowTemplatePage');
const { WorkflowTemplateEditPage } = require('../pages/workflow/workflowTemplateEditPage');
const { WorkflowPublishPage } = require('../pages/workflow/workflowPublishPage');
const { ReportEditPage } = require('../pages/report/reportEditPage');
const { ReportCreatePage } = require('../pages/report/reportCreatePage');
const { ReportPublishPage } = require('../pages/report/reportPublishPage');
const { ReportExecutePage } = require('../pages/report/reportExecutePage');
const { MessagePresentationPage } = require('../pages/messages/messagePresentationPage');
const { WorkItemsPage } = require('../pages/service/workItemsPage');
const { ChangeServiceWorkflowPage } = require('../pages/service/changeServiceWorkflowPage');
const { WorkItemReadinessPage } = require('../pages/service/workItemReadinessPage');
const { CreateWorkItemPage } = require('../pages/service/createWorkItemPage');
const { CancelServicePage } = require('../pages/service/cancelServicePage');
const { CompleteServicePage } = require('../pages/service/completeServicePage');
const { WorkItemEditPage } = require('../pages/workItem/workItemEditPage');
const { ConversationMessagePage } = require('../pages/conversation/conversationMessagePage');
const { ConversationFollowPage } = require('../pages/conversation/conversationFollowPage');
const { ConversationFollowersPage } = require('../pages/conversation/conversationFollowersPage');
const { LifecycleHistoryPage } = require('../pages/history/lifecycleHistoryPage');
const { UpdateServiceStagePage } = require('../pages/service/updateServiceStagePage');
const { ConversationStarPage } = require('../pages/conversation/conversationStarPage');
const { ConversationViewPage } = require('../pages/conversation/conversationViewPage');
const { NotifyUserPage } = require('../pages/notification/notifyUserPage');
const { NotificationGovernancePage } = require('../pages/notification/notificationGovernancePage');
const { TimeClockEditPage } = require('../pages/timeclock/timeClockEditPage');
const { ClockInPage } = require('../pages/timeclock/clockInPage');
const { ClockOutPage } = require('../pages/timeclock/clockOutPage');
const { ProjectDashboardPage } = require('../pages/dashboard/projectDashboardPage');
const { RecentlyViewedPage } = require('../pages/recentlyViewed/recentlyViewedPage');
const { NotificationSettingsPage } = require('../pages/setting/notificationSettingsPage');
const { WorkflowSimulationPage } = require('../pages/workflowTemplate/workflowSimulationPage');
const { BaseEntityRecordPage } = require('../pages/core/baseEntityRecordPage');
const { AuditDataChangesPage } = require('../pages/audit/auditDataChangesPage');
const { OverrideBusinessRulePage } = require('../pages/core/overrideBusinessRulePage');
const { ResolveDefaultRecordPage } = require('../pages/core/resolveDefaultRecordPage');
const { ProcessUnhandledExceptionPage } = require('../pages/core/processUnhandledExceptionPage');

/** Page objects injected into every test. */
const test = base.test.extend({
  // sidebar-over-target clicks on CI: see utils/safeClick.js
  page: async ({ page }, use) => {
    installSafeClick(page);
    await use(page);
  },

  // Request this in any test (or beforeEach) that changes the saved Person search settings: utils/searchPrefsLock.js.
  // Held until the afterEach hooks are done. It has its own timeout, so waiting does not use up the test's time.
  searchPrefsLock: [async ({}, use) => {
    const release = await acquireSearchLock('prefs');
    try { await use(); } finally { await release(); }
  }, { timeout: 30 * 60_000 }],

  // Same, for tests that Quick Search for a Person or read the stored Quick Search text.
  quickHistoryLock: [async ({}, use) => {
    const release = await acquireSearchLock('quickHistory');
    try { await use(); } finally { await release(); }
  }, { timeout: 30 * 60_000 }],

  // ---- network usage: bytes sent + received by the browser during the test (read by reporters/excel-reporter.js) ----
  // Runs automatically for every test; headers and bodies of every finished request of the context are counted.
  // Also adds 'NetworkUsage' = {"requests","sentBytes","receivedBytes"} (sent = request headers + body, received = response
  // headers + body), read by reporters/serviceitem-reporter.js for its bandwidth columns and summary.
  networkUsage: [async ({ context }, use, testInfo) => {
    const pending = [];
    const pos = n => Math.max(0, n || 0);
    const onDone = req => pending.push(
      req.sizes()
        .then(s => ({ sent: pos(s.requestBodySize) + pos(s.requestHeadersSize), received: pos(s.responseBodySize) + pos(s.responseHeadersSize) }))
        .catch(() => ({ sent: 0, received: 0 })));
    context.on('requestfinished', onDone);
    await use();
    context.off('requestfinished', onDone);
    const sizes = await Promise.all(pending);
    const sentBytes = sizes.reduce((a, s) => a + s.sent, 0);
    const receivedBytes = sizes.reduce((a, s) => a + s.received, 0);
    testInfo.annotations.push({ type: 'DataTransferredBytes', description: String(sentBytes + receivedBytes) });
    testInfo.annotations.push({ type: 'NetworkUsage', description: JSON.stringify({ requests: sizes.length, sentBytes, receivedBytes }) });
  }, { auto: true }],

  // ---- login feature ----
  loginPage: async ({ page }, use) => use(new LoginPage(page)),
  // ---- login feature (Reset Password via Email Token - AUTH, 62286, /Identity/Account/ResetPassword) ----
  resetPasswordPage: async ({ page }, use) => use(new ResetPasswordPage(page)),
  // ---- login feature (TOTP Authentication - AUTH, 62302, "Enter Verification Code" screen) ----
  totpAuthenticationPage: async ({ page }, use) => use(new TotpAuthenticationPage(page)),

  // ---- session feature (Validate Session - AUTH, 62319, redirect to Sign In)
  sessionValidationPage: async ({ page }, use) => use(new SessionValidationPage(page)),

  // ---- session feature (Session Expiration - AUTH, 62360, idle / lifetime warnings and termination)
  sessionExpirationPage: async ({ page }, use) => use(new SessionExpirationPage(page)),

  // ---- scenario feature (Fire Scenario - COMM, 62350, Access Denied / inline messages from Xselera)
  fireScenarioPage: async ({ page }, use) => use(new FireScenarioPage(page)),

  // ---- manage access feature (Manage User Access - 62316, /Person/ManageAccess/{id}) ----
  manageAccessPage: async ({ page }, use) => use(new ManageAccessPage(page)),

  // ---- person feature ----
  personPage: async ({ page }, use) => use(new PersonPage(page)),
  personEditPage: async ({ page }, use) => use(new PersonEditPage(page)),

  // ---- company feature ----
  companyPage: async ({ page }, use) => use(new CompanyPage(page)),
  companyEditPage: async ({ page }, use) => use(new CompanyEditPage(page)),

  // ---- account feature ----
  accountPage: async ({ page }, use) => use(new AccountPage(page)),
  accountEditPage: async ({ page }, use) => use(new AccountEditPage(page)),

  // ---- admin reset feature ----
  adminResetPage: async ({ page }, use) => use(new AdminResetPage(page)),

  // ---- user feature (Grant Access / Create User, 62284) ----
  createUserPage: async ({ page }, use) => use(new CreateUserPage(page)),

  // ---- user list feature (View and Manage Users, 62332, /Setting/UserList) ----
  userListPage: async ({ page }, use) => use(new UserListPage(page)),

  // ---- project feature ----
  projectPage: async ({ page }, use) => use(new ProjectPage(page)),
  projectEditPage: async ({ page }, use) => use(new ProjectEditPage(page)),

  // ---- search feature (Message Search 62151, Person Search 62237, Configure Search Results 62281, Base Search 62383) ----
  messageSearchPage: async ({ page }, use) => use(new MessageSearchPage(page)),
  personSearchPage: async ({ page }, use) => use(new PersonSearchPage(page)),
  searchResultsConfigPage: async ({ page }, use) => use(new SearchResultsConfigPage(page)),
  baseSearchPage: async ({ page }, use) => use(new BaseSearchPage(page)),
  // Advanced Search Criteria Capture (62200)
  advancedSearchPage: async ({ page }, use) => use(new AdvancedSearchPage(page)),
  // Execute Quick Search (62466)
  quickSearchPage: async ({ page }, use) => use(new QuickSearchPage(page)),
  // Company Search criteria (62418)
  companySearchPage: async ({ page }, use) => use(new CompanySearchPage(page)),
  // Account Search specification (62828)
  accountSearchPage: async ({ page }, use) => use(new AccountSearchPage(page)),

  // ---- rate card feature ----
  rateCardPage: async ({ page }, use) => use(new RateCardPage(page)),

  // ---- bundle feature ----
  bundlePage: async ({ page }, use) => use(new BundlePage(page)),

  // ---- document feature (Add Document, 62431) ----
  documentPage: async ({ page }, use) => use(new DocumentPage(page)),

  // ---- service feature (Create Service, 62433 - "Deliverable" in the UI) ----
  servicePage: async ({ page }, use) => use(new ServicePage(page)),

  // ---- service feature (View & Edit Service - "Deliverable" in the UI) ----
  serviceEditPage: async ({ page }, use) => use(new ServiceEditPage(page)),

  // ---- service feature (Create Service Item, 62419 - "Deliverable Type" in the UI) ----
  serviceItemPage: async ({ page }, use) => use(new ServiceItemPage(page)),

  // ---- service feature (View & Update Service Item, 62420 - "Deliverable Type" in the UI) ----
  serviceItemEditPage: async ({ page }, use) => use(new ServiceItemEditPage(page)),

  // ---- workflow feature (Create Workflow Template, 63069) ----
  workflowTemplatePage: async ({ page }, use) => use(new WorkflowTemplatePage(page)),

  // ---- workflow feature (View & Edit Workflow Template, 63063) ----
  workflowTemplateEditPage: async ({ page }, use) => use(new WorkflowTemplateEditPage(page)),

  // ---- workflow feature (Publish Workflow Template Version, 63090) ----
  workflowPublishPage: async ({ page }, use) => use(new WorkflowPublishPage(page)),

  // ---- Deliverable work items / workflow materialization (63071) ----
  workItemsPage: async ({ page }, use) => use(new WorkItemsPage(page)),
  changeServiceWorkflowPage: async ({ page }, use) => use(new ChangeServiceWorkflowPage(page)),
  workItemReadinessPage: async ({ page }, use) => use(new WorkItemReadinessPage(page)),
  createWorkItemPage: async ({ page }, use) => use(new CreateWorkItemPage(page)),
  cancelServicePage: async ({ page }, use) => use(new CancelServicePage(page)),
  completeServicePage: async ({ page }, use) => use(new CompleteServicePage(page)),
  workItemEditPage: async ({ page }, use) => use(new WorkItemEditPage(page)),

  // ---- conversation feature (Write Conversation Message - COMM) ----
  conversationMessagePage: async ({ page }, use) => use(new ConversationMessagePage(page)),

  // ---- conversation feature (Follow & Unfollow a Conversation - COMM) ----
  conversationFollowPage: async ({ page }, use) => use(new ConversationFollowPage(page)),

  // ---- conversation feature (View & Add Conversation Followers, 62593: "Signal Followers" view) ----
  conversationFollowersPage: async ({ page }, use) => use(new ConversationFollowersPage(page)),

  // ---- history feature (View Lifecycle History, 62594: History tab of Project / Deliverable / Work Item) ----
  lifecycleHistoryPage: async ({ page }, use) => use(new LifecycleHistoryPage(page)),

  // ---- service feature (Update Service.ServiceStage Domain Use Case, 62610: explicit / derived stage of a Deliverable) ----
  updateServiceStagePage: async ({ page }, use) => use(new UpdateServiceStagePage(page)),

  // ---- conversation feature (Star & Unstar a Conversation - COMM) ----
  conversationStarPage: async ({ page }, use) => use(new ConversationStarPage(page)),

  // ---- conversation feature (View Conversation, 62361 - COMM) ----
  conversationViewPage: async ({ page }, use) => use(new ConversationViewPage(page)),

  // ---- notification feature (Notify User - COMM / Xselera) ----
  notifyUserPage: async ({ page }, use) => use(new NotifyUserPage(page)),
  notificationGovernancePage: async ({ page }, use) => use(new NotificationGovernancePage(page)),

  // ---- user feature (Set Password - AUTH, 62318, /Identity/Account/Manage/ChangePassword) ----
  setPasswordPage: async ({ page }, use) => use(new SetPasswordPage(page)),

  // ---- time clock feature (View & Edit TimeClock - TASK, "Time Entry" in the UI) ----
  timeClockEditPage: async ({ page }, use) => use(new TimeClockEditPage(page)),

  // ---- time clock feature (Clock In - TASK, 62509: Work Item / Project clock in, blocked warning dialog) ----
  clockInPage: async ({ page }, use) => use(new ClockInPage(page)),

  // ---- time clock feature (Clock Out - TASK, 62510: Clock Out drawer, time entry validation, Work Item completion) ----
  clockOutPage: async ({ page }, use) => use(new ClockOutPage(page)),

  // ---- dashboard feature (View Project Dashboard - SERV, Bold BI embed) ----
  projectDashboardPage: async ({ page }, use) => use(new ProjectDashboardPage(page)),

  // ---- core feature (View Recently Viewed Records - CORE, /RecentlyViewed) ----
  recentlyViewedPage: async ({ page }, use) => use(new RecentlyViewedPage(page)),

  // ---- settings feature (Update Setting / Save Setting - SETT, /Setting/NotificationSettings) ----
  notificationSettingsPage: async ({ page }, use) => use(new NotificationSettingsPage(page)),

  // ---- core feature (Base Add, View or Update Entity Record - CORE, 62382: Add / Edit mode, dirty tracking, audit, Recently Viewed) ----
  baseEntityRecordPage: async ({ page }, use) => use(new BaseEntityRecordPage(page)),

  // ---- core feature (Audit Data Changes - CORE, 62456: ActivityLog / AuditEntry shown in the record Audit tab) ----
  auditDataChangesPage: async ({ page }, use) => use(new AuditDataChangesPage(page)),

  // ---- core feature (Override Business Rule - CORE, 62529: override interrupt raised by an invoking use case) ----
  overrideBusinessRulePage: async ({ page }, use) => use(new OverrideBusinessRulePage(page)),

  // ---- core feature (Resolve Effective Default Record - SETT, 62203: defaults pre-selected on forms; no screen of its own) ----
  resolveDefaultRecordPage: async ({ page }, use) => use(new ResolveDefaultRecordPage(page)),

  // ---- core feature (Process Unhandled Exception - CORE, 62396: no screen of its own; Sign In shown with reason=UnhandledException) ----
  processUnhandledExceptionPage: async ({ page }, use) => use(new ProcessUnhandledExceptionPage(page)),

  // ---- workflow template feature (Simulate Workflow Template Version - TASK, /WorkflowTemplate/Edit/{id}) ----
  workflowSimulationPage: async ({ page }, use) => use(new WorkflowSimulationPage(page)),

  // ---- report feature (Create Query Report - CORE Reporting, 62557, /Report/Create) ----
  reportCreatePage: async ({ page }, use) => use(new ReportCreatePage(page)),

  // ---- report feature (View & Edit Report - CORE Reporting, 62889, /Report/Edit/{id}) ----
  reportEditPage: async ({ page }, use) => use(new ReportEditPage(page)),

  // ---- report feature (Publish Report Version - CORE Reporting, 62909, /Report/Edit/{id}) ----
  reportPublishPage: async ({ page }, use) => use(new ReportPublishPage(page)),

  // ---- report feature (Execute Report - CORE Reporting, 62690, Run Report -> /Report/Run, exports, History) ----
  reportExecutePage: async ({ page }, use) => use(new ReportExecutePage(page)),

  // ---- User-Facing Message Presentation Standard (62727), observed on the Report pages ----
  messagePresentationPage: async ({ page }, use) => use(new MessagePresentationPage(page)),
});

module.exports = { test, expect: base.expect };
