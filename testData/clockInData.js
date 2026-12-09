const { env } = require('../utils/testData');
const { ITEMS } = require('./serviceData');

/**
 * Clock In (module TASK, docs/62509 Clock In.md). A user clocks in to a Work Item or directly to a Project: a new active TimeClock
 * is created; blocked targets are answered according to SET.TASK.TimeClock.BlockedWorkItemResponse / BlockedProjectResponse.
 * Test-case ids T-1 .. T-12 are the use case's "Additional Test Cases"; T-13 and up cover the blocked clock-in change requests
 * (63055 prerequisite warning, 63122 configurable responses and overrides).
 *
 * Seeds (never deleted, NO CLEANUP): one Deliverable "AI Agent" on SERVICE_ACCOUNT_NAME (10 work items: the first is ready, the others wait for
 * a prerequisite), one Active project and one Completed project on the existing project Account. Names carry keyword + run tag.
 *
 * The sandbox shows no screen for the two blocked-response settings: the sandbox user resolves "Warning Only" today, so the Prevent /
 * Require Business Rule Override cases are listed as skipped tests with their reason.
 */
const MODULE = 'Clock In';

const kw = env.keyword;
const tag = env.runTag;
const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
const name = label => `${kw} ClockIn ${label} ${tag}-${rand}`;

const DATA = {
  deliverable: { item: ITEMS.withDefaultTemplate.name, serviceName: name('Deliverable') },
  project: label => ({ projectName: name(label), details: {} }),
  /** Position of the work items of the "AI Agent" workflow: the first is ready, the second waits for the first. */
  readyIndex: 0,
  notReadyIndex: 1,
  lastIndex: 9,
};

/** Texts the sandbox shows (the UI is localized per user: matched by pattern, English). */
const MESSAGES = {
  clockedIn: /clocked in successfully/i,
  alreadyClockedIn: /already clocked in/i,
  workItemMissing: /Work item you selected doesn.t exist/i,
  workItemTitle: 'Work item is blocked',
  workItemMessage: /is currently blocked\. Review the conditions below before clocking in, or continue only if you.re ready to proceed\./i,
  projectTitle: 'Project clock-in warning',
  projectMessage: /is currently blocked\. Review these conditions before clocking in, or continue only if you.re ready to proceed\./i,
  continueCaption: 'Continue anyway',
  cancelCaption: 'Cancel',
  notReady: /This work item is not ready to start because:/i,
  workItemStatus: status => new RegExp(`work item.s current status is ${status}, which does not allow clocking in`, 'i'),
  serviceStatus: status => new RegExp(`parent service.s current status is ${status}, which does not allow clocking in`, 'i'),
  parentProjectStatus: status => new RegExp(`parent project.s current status is ${status}, which does not allow clocking in`, 'i'),
  projectStatus: status => new RegExp(`project.s current status is ${status}, which does not allow direct Project clock-in`, 'i'),
};

const tc = (id, severity, title, description, condition, expected, extra = {}) => ({ id, severity, name: title, description, condition, expected, ...extra });
const CLOCKER = 'User has PERM.TASK.TimeClock.ClockIn&Out and no clock of the user is running.';
const NEG = { type: 'Negative' };

const cases = {
  // --- MF-1 .. MF-4 happy path ---
  clockInWorkItem: tc('T-1', 'blocker', 'Clock in to a ready Work Item', 'Verify clocking in to an eligible Work Item creates the active TimeClock for the signed-in user on that Work Item, shows the success message and turns the Clock In link into the Clock Out control (MF-1 .. MF-4).', CLOCKER, 'Active TimeClock on the Work Item (ProjectIDF empty); "You\'ve clocked In successfully."; Clock Out shown.'),
  clockInProject: tc('T-2', 'blocker', 'Clock in directly to a Project', 'Verify clocking in to an eligible Project creates the active TimeClock with ProjectIDF = the Project and WorkItemIDF empty (MF-2, BR-7).', CLOCKER, 'Active TimeClock on the Project, no Work Item; success message.'),

  // --- AF-1 .. AF-3 ---
  alreadyClockedIn: tc('T-3', 'critical', 'Clock in while already clocked in is rejected', 'Verify a second clock in (to a Work Item and to a Project) is refused with "You\'re already clocked in" and the running clock is unchanged (BR-1, AF-1).', `${CLOCKER} A clock is running on a Work Item.`, 'No second TimeClock; the first clock keeps running.', NEG),
  permissionDenied: tc('T-4', 'critical', 'Clock in without PERM.TASK.TimeClock.ClockIn&Out', 'AF-2: needs a second user without the permission (not automated).', 'Second user without PERM.TASK.TimeClock.ClockIn&Out (not automated).', 'Permission denied scenario; no TimeClock.', NEG),
  invalidWorkItem: tc('T-5', 'critical', 'Clock in to a Work Item that does not exist', 'Verify the server refuses a Work Item id that does not exist with "The Work item you selected doesn\'t exist or is no longer available." and creates no clock (BR-5, AF-3). The UI cannot build this request, it is posted the way the page script posts it.', CLOCKER, 'Refused; no clock running.', NEG),
  insertError: tc('T-6', 'normal', 'Clock in when the TimeClock cannot be saved', 'AF-4: a database failure cannot be provoked from the UI (not automated).', 'Database error on insert (not automated).', 'Save failure scenario; no clock.', NEG),

  // --- system generated values ---
  manualFlag: tc('T-7', 'critical', 'TimeClock.isManualEntry is 0', 'BR-2: isManualEntry is stored on TASK.TimeClock; no screen or response shows it (not automated).', 'Database access (not automated).', 'isManualEntry = 0.'),
  startTimeSystem: tc('T-8', 'critical', 'StartTimeUtc is set by the system', 'Verify StartTimeUtc is the current UTC time and cannot be supplied by the user: a startTimeUtc sent with the request is ignored (BR-3, MF-2).', CLOCKER, 'StartTimeUtc = now (UTC); the supplied value is ignored.'),
  concurrentAttempt: tc('T-9', 'critical', 'Two clock ins at the same moment create one clock', 'Verify that two simultaneous clock in requests leave exactly one active clock: one succeeds, the other is refused (BR-1).', CLOCKER, 'One active TimeClock; the second request refused.', NEG),
  personAssigned: tc('T-10', 'high', 'TimeClock.PersonIDF is the signed-in user', 'BR-8: PersonIDF is not shown by any screen; the sandbox only returns the signed-in user\'s own clock (not automated).', 'Database access (not automated).', 'PersonIDF = authenticated user.'),
  auditOnParent: tc('T-11', 'high', 'Audit of the TimeClock is visible on the parent record', 'Verify the Audit tab of the parent Project shows the TimeClock insert after a clock in (BR-11).', CLOCKER, 'Audit row for the TimeClock insert on the parent Project.', { defect: 'The Audit tab of the Project shows no TimeClock insert row after a clock in (only project field changes)' }),
  inaccessibleWorkItem: tc('T-12', 'normal', 'Clock in to a Work Item the user cannot access', 'A Work Item outside the user\'s permission scope is treated as not found (not automated: needs a second user with a limited scope).', 'Second user with a limited scope (not automated).', 'Treated as not found; no clock.', NEG),

  // --- BR-12 / BR-13 / AF-5: blocked Work Item (63055, 63122) ---
  notReadyWarning: tc('T-13', 'blocker', 'A Work Item waiting for prerequisites shows the blocked warning', 'Verify clocking in to a Work Item whose readiness is "Not ready to start" raises "Work item is blocked", names the prerequisite Work Items and offers Continue anyway / Cancel (BR-13, AF-5, Warning Only).', `${CLOCKER} SET.TASK.TimeClock.BlockedWorkItemResponse resolves to Warning Only.`, 'Dialog "Work item is blocked" with the prerequisite message; no clock yet.', NEG),
  notReadyCancel: tc('T-14', 'critical', 'Cancel on the blocked warning does not clock in', 'Verify choosing Cancel on the Work Item warning closes the dialog and creates no TimeClock (AF-5).', `${CLOCKER} Warning Only.`, 'Dialog closed; no clock running.', NEG),
  notReadyContinue: tc('T-15', 'critical', 'Continue anyway on the blocked warning clocks in', 'Verify that acknowledging the Warning Only dialog with Continue anyway creates the TimeClock on the blocked Work Item (BR-12.1, AF-5 -> MF-2).', `${CLOCKER} Warning Only.`, 'Active TimeClock on the Work Item.'),
  workItemStatusBlocked: tc('T-16', 'critical', 'A Work Item whose status does not allow execution is blocked', 'Verify a Completed Work Item is blocked: the warning says "The work item\'s current status is Completed, which does not allow clocking in." (BR-13).', `${CLOCKER} Warning Only.`, 'Warning names the Work Item status.', NEG),
  serviceStatusBlocked: tc('T-17', 'critical', 'A Work Item of a canceled Service is blocked', 'Verify a Work Item of a Canceled Service is blocked: the warning names the parent service status (BR-13; replaces the former terminal-service rule).', `${CLOCKER} Warning Only.`, 'Warning names the parent service status.', NEG),
  allConditionsListed: tc('T-18', 'critical', 'The warning lists every blocking condition in one dialog', 'Verify a Completed Work Item of a Canceled Service shows both conditions in one dialog (AF-5: every current blocking condition is displayed).', `${CLOCKER} Warning Only.`, 'One dialog with the Work Item and the parent service conditions.', NEG),
  workItemPrevented: tc('T-19', 'critical', 'Prevent: a blocked Work Item cannot be clocked in', 'Needs SET.TASK.TimeClock.BlockedWorkItemResponse = Prevent: "Clock-in not allowed" with Close only (BR-12.3). The setting has no screen in the sandbox (not automated).', 'Setting = Prevent (not automated).', 'Dialog "Clock-in not allowed", Close only; no clock.', NEG),
  workItemOverride: tc('T-20', 'critical', 'Require Business Rule Override: authorized user overrides a blocked Work Item', 'Needs the setting = Require Business Rule Override and PERM.TASK.TimeClock.OverrideBlockedWorkItem: 62529 is invoked once with BR.TASK.WorkItem.PreventClockInWhenBlocked and the clock starts (BR-12.2, not automated).', 'Setting + permission (not automated).', 'Override recorded; clock running.'),
  workItemOverrideDenied: tc('T-21', 'critical', 'Require Business Rule Override: user without the override permission is blocked', 'BR-12.2.3 / BR-17: the same "Clock-in not allowed" dialog as Prevent, no override process and no clock (not automated).', 'Setting + user without the permission (not automated).', 'Clock-in not allowed; no override record.', NEG),

  projectOnHoldWorkItem: tc('T-31', 'critical', 'A Work Item of a Service in an On Hold Project is blocked', 'Verify a Work Item whose parent Project is On Hold is blocked: the warning says "The parent project\'s current status is On Hold, which does not allow clocking in." (BR-13, ProjectStatus.AllowsWorkItemExecution = 0).', `${CLOCKER} Warning Only.`, 'Warning names the parent project status; Cancel starts no clock.', NEG),
  projectOnHoldDirect: tc('T-32', 'critical', 'An On Hold Project cannot be clocked in to without a warning', 'Verify direct clock in to an On Hold Project raises "Project clock-in warning" naming the On Hold status (BR-15, ProjectStatus.AllowsDirectProjectTimeEntry = 0).', `${CLOCKER} Warning Only.`, 'Warning names the project status; Cancel starts no clock.', NEG),

  // --- BR-14 / BR-15 / AF-6: blocked Project (63122) ---
  projectBlockedWarning: tc('T-22', 'blocker', 'A Completed Project shows the blocked warning', 'Verify clocking in directly to a Completed Project raises "Project clock-in warning" naming the project status and offers Continue anyway / Cancel (BR-15, AF-6, Warning Only).', `${CLOCKER} SET.TASK.TimeClock.BlockedProjectResponse resolves to Warning Only.`, 'Dialog "Project clock-in warning" with the project status condition; no clock yet.', NEG),
  projectBlockedCancel: tc('T-23', 'critical', 'Cancel on the Project warning does not clock in', 'Verify choosing Cancel on the Project warning closes the dialog and creates no TimeClock (AF-6).', `${CLOCKER} Warning Only.`, 'Dialog closed; no clock running.', NEG),
  projectBlockedContinue: tc('T-24', 'critical', 'Continue anyway on the Project warning clocks in', 'Verify acknowledging the Project warning creates the TimeClock on the Project (BR-14.1, AF-6 -> MF-2).', `${CLOCKER} Warning Only.`, 'Active TimeClock on the Project.'),
  projectPrevented: tc('T-25', 'critical', 'Prevent: a blocked Project cannot be clocked in', 'Needs SET.TASK.TimeClock.BlockedProjectResponse = Prevent: "Project clock-in not allowed", Close only (BR-14.3). No screen for the setting (not automated).', 'Setting = Prevent (not automated).', 'Dialog "Project clock-in not allowed", Close only; no clock.', NEG),
  projectOverride: tc('T-26', 'critical', 'Require Business Rule Override: authorized user overrides a blocked Project', 'Needs the setting = Require Business Rule Override and PERM.TASK.TimeClock.OverrideBlockedProject: 62529 is invoked once with BR.TASK.Project.PreventClockInWhenBlocked (BR-14.2, not automated).', 'Setting + permission (not automated).', 'Override recorded; clock running.'),
  projectOverrideDenied: tc('T-27', 'critical', 'Require Business Rule Override: user without the override permission is blocked', 'BR-14.2.2 / BR-17: same dialog as Prevent, no override process, no clock (not automated).', 'Setting + user without the permission (not automated).', 'Project clock-in not allowed; no override record.', NEG),
  settingScope: tc('T-28', 'high', 'The blocked-response settings resolve by Global / Account / Project / User scope', 'BR-16: needs the settings maintained at several scopes; there is no settings screen for these keys (not automated).', 'Settings at several scopes (not automated).', 'The most specific scope wins.'),
  concurrentMessage: tc('T-30', 'high', 'The refused simultaneous request says "already clocked in"', 'Verify the request that loses a simultaneous clock in is refused with the same "You\'re already clocked in" message as a sequential one (BR-1, AF-1).', CLOCKER, 'Refused with "You\'re already clocked in. Please clock out before starting a new session."', { ...NEG, defect: 'The losing simultaneous request is refused with a raw database exception text ("An exception has been raised that is likely due to a transient failure ... EnableRetryOnFailure") instead of the already-clocked-in message' }),
  settingUnresolved: tc('T-29', 'high', 'An unresolvable setting is treated as Prevent and Xeo staff are alerted', 'BR-12.4 / BR-14.4: needs 62190 to fail (not automated).', 'Setting cannot be resolved (not automated).', 'Behaves as Prevent; alert raised.', NEG),
};

module.exports = { MODULE, DATA, MESSAGES, name, cases };
