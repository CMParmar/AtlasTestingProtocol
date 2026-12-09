const { env } = require('../utils/testData');
const { ITEMS } = require('./serviceData');

/**
 * Clock Out (module TASK, docs/62510 Clock Out.md). The user ends the running TimeClock: the drawer "Clock Out" (Task Date, Start Task,
 * End Task, Duration, Internal Note, Billable, "Work Item Complete") is saved with POST /TimeClock/ClockOut. Test-case ids TC-1 .. TC-26 are the
 * use case's QA matrices (13 and 13*); TC-27 and up are sandbox behaviours found while exploring the screens (Cancel Clock In, drawer defaults,
 * 12 hour boundary, overlapping entries, Work Item clock out).
 *
 * Seeds (never deleted, NO CLEANUP): one Deliverable "AI Agent" on SERVICE_ACCOUNT_NAME (its first Work Item is ready) and one Active project on the
 * existing project Account. Names carry keyword + run tag. Time entries are booked on random past days (1 .. 13 hours between 01:00 and 14:00).
 *
 * The drawer works in whole minutes (Start / End are HH:mm), so the shortest entry the screen can save is 1 minute = 60 s, never below the
 * default MinimumDurationSeconds (60): the "soft deleted below the minimum" cases cannot be reached from the sandbox and are listed as skipped.
 */
const MODULE = 'Clock Out';

const kw = env.keyword;
const tag = env.runTag;
const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
const name = label => `${kw} ClockOut ${label} ${tag}-${rand}`;

const DATA = {
  deliverable: { item: ITEMS.withDefaultTemplate.name, serviceName: name('Deliverable') },
  project: label => ({ projectName: name(label), details: {} }),
  readyIndex: 0,
  /** Time slots booked on a random past day. */
  slots: {
    normal: { start: '03:00', end: '03:45', minutes: 45 },
    minimum: { start: '03:00', end: '03:01', minutes: 1 },
    maximum: { start: '01:00', end: '13:00', minutes: 720 },
    tooLong: { start: '01:00', end: '14:00' },
  },
  notes: 'Clock out note: reviewed requirements & "edge" cases - ü ñ ✓ <b>not html</b>',
  multilineNotes: 'First line of the note\nSecond line of the note',
};

/** Texts the sandbox shows (the UI is localized per user: matched by pattern, English). */
const MESSAGES = {
  clockedOut: /clocked out successfully/i,
  cancelled: /cancel clock in successfully/i,
  noActiveSession: /no active time clock session/i,
  sameTime: /Start time and End time must not be same/i,
  maxDuration: /exceeds the maximum of 12 hours/i,
  startFuture: /Start time cannot be in the future/i,
  overlap: /overlap/i,
};

const tc = (id, severity, title, description, condition, expected, extra = {}) => ({ id, severity, name: title, description, condition, expected, ...extra });
const CLOCKER = 'User has PERM.TASK.TimeClock.ClockIn&Out and a clock of the user is running.';
const NEG = { type: 'Negative' };

const cases = {
  // --- QA / Test Case Matrix (13) ---
  normalClockOut: tc('TC-1', 'blocker', 'Normal Clock Out', 'Verify clocking out of a running Project clock saves the time entry: the server answers "You\'ve clocked out successfully.", the duration is calculated from Start and End (MF-3), the Clock Out control turns back into Clock In and the entry is listed on the Time Summary tab (MF-1, MF-3, MF-7).', CLOCKER, 'Entry saved with the calculated duration; success message; no clock running.'),
  noActiveRecord: tc('TC-2', 'critical', 'Clock Out with no active record is rejected', 'Verify the Clock Out form cannot be opened and a Clock Out cannot be posted while no clock runs: "You cannot clock out because there is no active time clock session." (AF-1).', 'User has PERM.TASK.TimeClock.ClockIn&Out and NO clock is running.', 'Rejection message; no entry created.', NEG),
  multipleActive: tc('TC-3', 'critical', 'Clock Out with several active records is rejected', 'AF-2: the sandbox never allows a second active clock for a user (Clock In refuses it), so the "multiple active sessions" state cannot be created (not automated).', 'Two active TimeClock rows of one user (database, not automated).', 'Rejection scenario "Multiple Active Sessions Detected".', NEG),
  belowMinimum: tc('TC-4', 'critical', 'Duration below the minimum is soft deleted', 'AF-3: the drawer saves whole minutes (Start / End are HH:mm), so the shortest entry is 60 s = the default MinimumDurationSeconds; a shorter entry cannot be saved from the sandbox (not automated).', 'Duration < SETT.TASK.TimeClock.MinimumDurationSeconds (not reachable from the screen).', 'Row soft deleted; auto-delete scenario fired.', NEG),
  notesStored: tc('TC-5', 'critical', 'InternalNotes are stored', 'Verify the Internal Note typed in the Clock Out form is stored on the time entry: reopening the saved entry shows exactly the typed text (MF-5, MF-7). The soft-delete half of the case is not reachable (see TC-4).', CLOCKER, 'Entry holds the typed note.'),
  roundingAtClockOut: tc('TC-6', 'high', 'BillableMinutes are rounded with the hourly rounding settings', 'MF-4 / 62488 (Hourly Rounding Settings) is planned for a future cycle; the sandbox shows no BillableMinutes (not automated).', 'Rounding settings (future cycle, not automated).', 'BillableMinutes computed by 62488.'),
  // --- Additional Test Case Matrix (13*) ---
  durationEqualsMinimum: tc('TC-7', 'critical', 'Duration equal to the minimum is kept', 'Verify an entry of exactly 60 s (the shortest the drawer can save: 03:00 -> 03:01) equals MinimumDurationSeconds and is NOT soft deleted: the clock out succeeds, autoDeleted is false and the entry is listed (MF-6, MF-7).', CLOCKER, 'Normal clock out; entry kept.'),
  durationBelowMinimum: tc('TC-8', 'critical', 'Duration 1 second below the minimum is soft deleted', 'AF-3: the drawer works in whole minutes, a 59 s entry cannot be saved (not automated, see TC-4).', 'Duration 59 s (not reachable from the screen).', 'Row soft deleted; auto-delete scenario fired.', NEG),
  maxDurationExceeded: tc('TC-9', 'critical', 'Duration above the maximum is rejected', 'Verify an entry of 13 hours (01:00 -> 14:00) is refused with "The length of this timeclock entry exceeds the maximum of 12 hours." and the clock keeps running (BR-10; the automatic clock out of DLV 62523 is out of scope).', `${CLOCKER} SETT.TASK.TimeClock.MaxDurationHours = 12.`, 'Refused with the max duration message; clock still running.', NEG),
  notesNormalDuration: tc('TC-10', 'high', 'InternalNotes with special characters and two lines are stored unchanged', 'Verify a note with quotes, accents, symbols, markup characters and a line break is stored exactly as typed and not interpreted as HTML (MF-5, MF-7).', CLOCKER, 'Entry holds the note unchanged.'),
  notesShortDuration: tc('TC-11', 'high', 'InternalNotes are kept on an auto-deleted entry', 'MF-5 / AF-3: needs an entry below the minimum duration, which the drawer cannot save (not automated, see TC-4).', 'Duration below the minimum (not reachable from the screen).', 'Note kept on the soft-deleted row.'),
  permissionClockOut: tc('TC-12', 'critical', 'Clock Out without PERM.TASK.TimeClock.ClockIn&Out', 'Needs a second user without the permission (not automated).', 'Second user without PERM.TASK.TimeClock.ClockIn&Out (not automated).', 'Access denied; no change.', NEG),
  permissionWorkItemHidden: tc('TC-13', 'high', 'Work Item Complete is hidden without PERM.TASK.WorkItem.UpdateStatus', 'MF-2: needs a second user without the permission (not automated). The sandbox user has it: see TC-29 / TC-14.', 'Second user without PERM.TASK.WorkItem.UpdateStatus (not automated).', 'The "Work Item Complete" checkbox is hidden.'),
  markWorkItemComplete: tc('TC-14', 'blocker', 'Mark Work Item complete at Clock Out', 'Verify ticking "Work Item Complete" when clocking out of a Work Item completes the Work Item: workItemCompleted = true and the Work Items tab shows it Completed (MF-7, 62277).', `${CLOCKER} The clock runs on a Work Item; the user has PERM.TASK.WorkItem.UpdateStatus.`, 'Time entry saved; Work Item Completed.'),
  endTimeCaptured: tc('TC-15', 'critical', 'EndTimeUtc is captured when Clock Out is clicked', 'Verify the form carries the moment Clock Out was clicked (ClockOutEndTimeUTC, End Task) and that it does not drift while the form stays open (MF-1, BR-1).', CLOCKER, 'End moment fixed at the click; unchanged while the form is open.'),
  startEqualsEnd: tc('TC-16', 'critical', 'Start equal to End is rejected', 'Verify Start Task = End Task is refused with "Start time and End time must not be same." and the clock keeps running (BR-11).', CLOCKER, 'Refused; clock still running.', NEG),
  endBeforeStart: tc('TC-17', 'critical', 'End earlier than Start is rejected', 'Verify End Task earlier than Start Task is refused (the server reads it as a next-day end, so it answers with the maximum-duration message) and the clock keeps running (BR-11).', CLOCKER, 'Refused; clock still running; no entry.', NEG),
  startInFuture: tc('TC-18', 'critical', 'Start in the future is rejected', 'Verify an entry whose Task Date / Start lies in the future is refused with "Start time cannot be in the future" (BR-12).', CLOCKER, 'Refused; clock still running.', NEG),
  endInFuture: tc('TC-19', 'critical', 'End in the future is rejected', 'Verify an End Task later than the current minute is refused by the server (BR-12: the table documents facts, not speculation). The form only warns in the browser.', CLOCKER, 'Refused; clock still running.', { ...NEG, defect: 'The server accepts an End Task in the future (only the browser form validates it): the entry is saved with an end time that has not happened yet' }),
  billableMinutes: tc('TC-20', 'high', 'BillableMinutes calculation via 62488', 'MF-4: future cycle; BillableMinutes are not shown by any screen (not automated).', 'Future cycle (not automated).', 'BillableMinutes computed via 62488.'),
  noRateCardLine: tc('TC-21', 'normal', 'No RateCardLine for hourly billing fires "No Hourly Rate Card Line"', 'MF-4: future cycle, needs 62451 (not automated).', 'Future cycle (not automated).', 'Scenario "No Hourly Rate Card Line".', NEG),
  auditOnClockOut: tc('TC-22', 'high', 'Audit entry created on a successful Clock Out', 'Verify the Audit tab of the parent Project shows the TimeClock update after a clock out (BR-8, MF-7).', CLOCKER, 'Audit row for the TimeClock update on the parent Project.', { defect: 'The Audit tab of the Project shows no TimeClock row after a clock out (only project field changes)' }),
  auditOnSoftDelete: tc('TC-23', 'high', 'Audit entry created on a soft delete', 'AF-3 / BR-8: needs an entry below the minimum duration, which the drawer cannot save (not automated, see TC-4).', 'Duration below the minimum (not reachable from the screen).', 'Audit row for the delete action.'),
  recentlyViewed: tc('TC-24', 'normal', 'Clock Out does not update Recently Viewed', 'Verify a clock out changes nothing on the Recently Viewed list: same records, same order, same viewed-at times (BR-9).', CLOCKER, 'Recently Viewed unchanged.'),
  oneActiveSession: tc('TC-25', 'critical', 'Exactly one active session proceeds normally', 'Verify with exactly one running clock the Clock Out form opens for that clock (TimeClockID = the running clock) and the clock out succeeds (MF-1, BR-2).', CLOCKER, 'Form bound to the running clock; clock out succeeds.'),
  deletedRecord: tc('TC-26', 'critical', 'Clock Out from an already deleted row is rejected', 'Verify a Clock Out form that was opened for a clock which was cancelled (soft deleted) meanwhile cannot be saved: refused, no time entry (BR-7).', CLOCKER, 'Refused; no entry; no clock running.', NEG),

  // --- sandbox behaviours found while exploring ---
  cancelClockIn: tc('TC-27', 'high', 'Cancel Clock In discards the running clock', 'Verify "Cancel Clock In" of the Clock Out form ends the clock without a time entry ("Cancel clock in successfully.") and the header offers Clock In again.', CLOCKER, 'No clock running; no time entry.'),
  workItemClockOutOpen: tc('TC-28', 'critical', 'Clock Out of a Work Item without completing it', 'Verify clocking out of a Work Item with "Work Item Complete" unchecked saves the entry on the Work Item and leaves the Work Item open (workItemCompleted = false).', `${CLOCKER} The clock runs on a Work Item.`, 'Entry saved on the Work Item; Work Item not completed.'),
  drawerDefaults: tc('TC-29', 'high', 'Clock Out form shows the expected controls and defaults', 'Verify the form shows Task Date (Today), Start Task, End Task (the current minute), Duration, Internal Note (empty), Billable (on) and the "Work Item Complete" checkbox (off by default), with Save and Cancel Clock In (MF-2).', CLOCKER, 'Form with the defaults of MF-2.'),
  maxDurationBoundary: tc('TC-30', 'high', 'Duration exactly at the maximum is accepted', 'Verify an entry of exactly 12 hours (01:00 -> 13:00) is saved: only a duration that exceeds MaxDurationHours is refused (BR-10).', `${CLOCKER} SETT.TASK.TimeClock.MaxDurationHours = 12.`, 'Entry saved with 720 minutes.'),
  overlapRejected: tc('TC-31', 'high', 'An entry overlapping an existing time entry is rejected', 'Verify a clock out whose range overlaps an entry already saved for the user on that day is refused and the clock keeps running.', CLOCKER, 'Refused with the overlap message; clock still running.', NEG),
};

module.exports = { MODULE, DATA, MESSAGES, name, cases };
