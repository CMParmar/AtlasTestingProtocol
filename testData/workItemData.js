const { env } = require('../utils/testData');

/**
 * View & Edit Work Item (use case 62277, module TASK).
 * Test-case ids WI-TC-nn are the "Additional Test Cases" TC-nn of docs/62277 View & Edit Work Item.md.
 * Each spec file creates one Deliverable (utils/workItemSeed.js) and every test creates its own work item on it, so tests
 * never share a work item. Names carry keyword + run tag so every run is unique.
 *
 * All cases are in tests/workitem.spec.js, one describe block per area:
 *   view: MF-1 Load Work Item page
 *   reminder: MF-2, MF-2.1, MF-2.5, BR-5..BR-9, AF-1 personal reminder (drawer)
 *   edit: MF-3 edit core fields, validation, audit
 *   status: MF-12 status history, BR-4 completed date
 *   delete-restore: MF-10, MF-11 soft delete and restore
 *   time: MF-8 clock in / out, Time Summary
 */
const MODULE = 'Work Item';

const kw = env.keyword;
const tag = env.runTag;
const wiName = label => `${kw} WI ${label} ${tag}`;

// ------------------------------------------------------------------ dates (local time of the browser = this machine)
const pad = n => String(n).padStart(2, '0');
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const inDays = n => ymd(addDays(new Date(), n));
/** "MM/DD/YYYY" as the reminder button shows the day. */
const mdy = s => { const [y, m, d] = s.split('-'); return `${m}/${d}/${y}`; };
/** Weekdays of one future week (at least 3 weeks ahead): { mon, tue, wed, thu, fri, sat, sun, prevFri } as YYYY-MM-DD. */
function futureWeek() {
  let d = addDays(new Date(), 21);
  while (d.getDay() !== 1) d = addDays(d, 1); // Monday
  const day = n => ymd(addDays(d, n));
  return { prevFri: day(-3), mon: day(0), tue: day(1), wed: day(2), thu: day(3), fri: day(4), sat: day(5), sun: day(6) };
}
/** 15-minute reminder slots: the last slot not after now (past) and the first slot at least 2 minutes ahead (future). */
function slots(now = new Date()) {
  const q = 15 * 60_000;
  const past = new Date(Math.floor(now.getTime() / q) * q);
  const next = new Date(Math.ceil((now.getTime() + 2 * 60_000) / q) * q);
  const hm = d => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  return { past: { day: ymd(past), time: hm(past) }, next: { day: ymd(next), time: hm(next) } };
}

// ------------------------------------------------------------------ sandbox vocabulary (observed)
/** Work item statuses (observed): Completed is terminal; Skipped sets no Completed date in the sandbox. */
const STATUS = { notStarted: 'Not Started', inProgress: 'In Progress', onHold: 'On Hold', completed: 'Completed', skipped: 'Skipped' };
const MESSAGES = {
  added: 'Your new record has been added.',
  saved: 'Your changes have been saved.',
  reminderPast: 'Select a reminder date and time in the future.',
  titleRequired: 'Title is required',
  hoursMin: 'Estimated Hours must be 0 or greater',
  deleted: /This work item was deleted on/i,
  clockedOut: "You've clocked out successfully.",
  noReminder: 'Set a reminder',
};

// ------------------------------------------------------------------ cases
const tc = (id, severity, title, description, condition, expected, extra = {}) => ({ id: `WI-${id}`, severity, name: title, description, condition, expected, ...extra });
const NEG = { type: 'Negative' };
const VIEWER = 'User can view the parent Deliverable (Service).';
const EDITOR = 'User has PERM.TASK.WorkItem.Update.';
const STATUS_EDITOR = 'User has PERM.TASK.WorkItem.UpdateStatus.';
/** Full-page Save (POST /WorkItem/Edit/{id}) redirects to /Error/Error in the sandbox for every change, even an unchanged form. */
const PAGE_SAVE_DEFECT = 'Save on the Work Item page (/WorkItem/Edit/{id}) redirects to /Error/Error instead of saving (observed 27 Nov 2026, also with no changes). Saving from the Deliverable work item drawer works.';

const cases = {
  // ---------- MF-1 Load Work Item page (workitem.spec.js - view)
  loadPage: tc('TC-01', 'critical', 'Work Item page shows the core fields and parent context',
    'Open /WorkItem/Edit/{id}: name, status, estimated hours, due date and description are shown with the stored values; Account, Project and Deliverable are links (MF-1).',
    VIEWER, 'Every stored value is shown; Account / Project / Deliverable link to their records.',
    { data: { label: 'Load', description: 'Created by Playwright for View & Edit Work Item.', estimatedHours: '5', dueDateIn: 30 } }),
  loadFromService: tc('TC-02', 'critical', 'Work Item opened from the Deliverable shows the same values',
    'Open the work item from the Deliverable Work Items tab (drawer and title link): same values as the Work Item page (MF-1).',
    VIEWER, 'Drawer values equal the stored values; the title links to /WorkItem/Edit/{id}.', { data: { label: 'FromService', estimatedHours: '3' } }),
  noReminder: tc('TC-04', 'normal', 'No personal reminder: reminder field is empty',
    'A work item without a reminder of the signed-in Person shows "Set a reminder" and an empty value (MF-1).',
    VIEWER, 'Reminder button reads "Set a reminder"; value empty.', { data: { label: 'NoReminder' } }),
  notFound: tc('TC-08', 'normal', 'Unknown WorkItemID shows no Work Item',
    'Open /WorkItem/Edit/{id} with an id that does not exist (MF-1).', VIEWER, 'No Work Item form is shown; no data of another record.', { ...NEG, data: { id: 999999999 } }),
  assigneeList: tc('TC-09', 'normal', 'Assigned Person dropdown lists people who can edit the Deliverable',
    'The Assigned to dropdown is populated and offers the signed-in user, who can edit the Deliverable (MF-1).',
    VIEWER, 'Dropdown has people; the signed-in user is offered.', { data: { label: 'Assignee' } }),
  statusEditable: tc('TC-13', 'critical', 'Status is editable for a user with UpdateStatus',
    'Status is an enabled dropdown offering Not Started, In Progress, On Hold, Completed and Skipped (MF-1).',
    STATUS_EDITOR, 'Status enabled; all statuses offered.', { data: { label: 'StatusEditable' } }),
  clockInShown: tc('TC-14', 'critical', 'Clock In button is shown',
    'A user with PERM.TASK.TimeClock.AddTimeEntry sees Clock in on the Work Item page (MF-1).',
    'User has PERM.TASK.TimeClock.AddTimeEntry.', 'Clock in shown.', { data: { label: 'ClockInShown' } }),
  completedReadOnly: tc('TC-75', 'normal', 'Completed date is system controlled',
    'The Completed date field is read-only on the Work Item page (BR-4).', VIEWER, 'Completed date disabled.', { data: { label: 'CompletedRO' } }),
  pageTabs: tc('TC-01b', 'minor', 'Work Item page offers Details, Time Summary, History and Audit',
    'The Work Item page shows the Details, Time Summary, History and Audit tabs and Delete Work Item under Actions (MF-1, MF-10).',
    VIEWER, 'Four tabs; Delete Work Item command.', { data: { label: 'Tabs' } }),

  // ---------- MF-2 / MF-2.1 / MF-2.5 personal reminder (workitem.spec.js - reminder)
  setReminder: tc('TC-17', 'critical', 'Set a personal reminder on a work item that has none',
    'Choose a future day and time and save: the reminder is shown after re-opening the work item (MF-2, MF-12).',
    VIEWER, 'Reminder shown with the chosen day and time.', { data: { label: 'SetReminder', dayIn: 3, time: '09:30' } }),
  changeReminder: tc('TC-18', 'critical', 'Change an existing personal reminder',
    'Change the day and time of an existing reminder and save: only the new value is shown (MF-2).',
    VIEWER, 'New reminder shown.', { data: { label: 'ChangeReminder', first: { dayIn: 3, time: '09:00' }, second: { dayIn: 5, time: '14:45' } } }),
  notAssigned: tc('TC-22', 'normal', 'A Person who is not the Assigned Person can set a reminder',
    'The work item is assigned to nobody; the signed-in user sets a reminder (BR-7).', VIEWER, 'Reminder saved.', { data: { label: 'NotAssigned', dayIn: 4, time: '10:00' } }),
  oneReminder: tc('TC-24', 'normal', 'Changing the reminder repeatedly keeps one reminder',
    'Save the reminder three times with different values: the work item always shows one reminder, the last value (BR-6).',
    VIEWER, 'Last value shown.', { data: { label: 'OneReminder', values: [{ dayIn: 2, time: '08:00' }, { dayIn: 6, time: '11:15' }, { dayIn: 9, time: '16:30' }] } }),
  afterDue: tc('TC-25', 'normal', 'Reminder after the due date is allowed',
    'Set a reminder later than the due date and save (BR-9).', VIEWER, 'Saved.', { data: { label: 'AfterDue', dueIn: 5, dayIn: 8, time: '09:00' } }),
  onAndBeforeDue: tc('TC-26', 'normal', 'Reminder on and before the due date is allowed',
    'Set the reminder on the due date and save, then before the due date and save (BR-9).', VIEWER, 'Both saved.',
    { data: { label: 'OnBeforeDue', dueIn: 10, onDay: { dayIn: 10, time: '09:00' }, before: { dayIn: 7, time: '09:00' } } }),
  noDueDate: tc('TC-27', 'normal', 'Reminder without a due date is allowed',
    'A work item with no due date gets a reminder (BR-9).', VIEWER, 'Saved; pop-up says "No due date set".', { data: { label: 'NoDue', dayIn: 4, time: '12:00' } }),
  pastReminder: tc('TC-28', 'critical', 'Reminder in the past is rejected',
    'Apply yesterday as reminder day: "Select a reminder date and time in the future." is shown and the entered value is kept (BR-8, AF-1).',
    VIEWER, 'Error shown; nothing applied.', { ...NEG, data: { label: 'PastReminder', dayIn: -1, time: '10:00' } }),
  earlierToday: tc('TC-29', 'critical', 'Reminder earlier today is rejected (time is checked)',
    'Apply today with the current 15-minute slot (not later than now) (BR-8, AF-1).', VIEWER, 'Error shown.', { ...NEG, data: { label: 'EarlierToday' } }),
  nextSlot: tc('TC-31', 'normal', 'Reminder in the next slot is accepted',
    'Apply the first 15-minute slot at least 2 minutes ahead and save (BR-8).', VIEWER, 'Saved.', { data: { label: 'NextSlot' } }),
  changeToPast: tc('TC-32', 'critical', 'Changing a reminder to the past keeps the existing reminder',
    'An existing future reminder is changed to a past day: error shown, saved reminder unchanged (AF-1).', VIEWER, 'Existing reminder kept.',
    { ...NEG, data: { label: 'ChangeToPast', first: { dayIn: 4, time: '09:00' }, past: { dayIn: -2, time: '09:00' } } }),
  unsaved: tc('TC-33', 'normal', 'Reminder is not saved until the work item is saved',
    'Apply a reminder but leave without saving: re-opening shows no reminder (MF-2).', VIEWER, 'No reminder.', { data: { label: 'Unsaved', dayIn: 3, time: '09:00' } }),
  cancelPopup: tc('TC-33b', 'minor', 'Cancel in the reminder pop-up keeps the existing reminder',
    'Open the pop-up of an existing reminder, change the day and Cancel (MF-2).', VIEWER, 'Reminder unchanged.',
    { data: { label: 'CancelPopup', first: { dayIn: 4, time: '09:00' }, changed: { dayIn: 9 } } }),
  dayBefore: tc('TC-35..40', 'critical', 'Remind me 1 day before due date: weekday rule',
    'With a due date on each weekday, the option sets the reminder day to the day before; Saturday, Sunday and Monday move to the preceding Friday (MF-2.1).',
    VIEWER, 'Tue->Mon, Wed->Tue, Thu->Wed, Fri->Thu, Sat->Fri, Sun->Fri, Mon->previous Fri.', { data: { label: 'DayBefore' } }),
  dayBeforeReadOnly: tc('TC-41', 'normal', 'Reminder day is read-only while "1 day before" is checked',
    'Check the option: the reminder day cannot be edited; uncheck it: editable again (MF-2.1).', VIEWER, 'Read-only while checked.',
    { data: { label: 'DayBeforeRO' } }),
  dayBeforeSaved: tc('TC-42', 'normal', '"1 day before" reminder is saved',
    'Due date Wednesday, option checked, save: the reminder is the Tuesday before (MF-2.1, MF-12).', VIEWER, 'Tuesday reminder shown.', { data: { label: 'DayBeforeSaved', time: '09:00' } }),
  removeReminder: tc('TC-46', 'critical', 'Remove the personal reminder',
    'Remove Reminder + Yes and save: the work item shows no reminder (MF-2.5, MF-12).', VIEWER, '"Set a reminder" shown after re-opening.',
    { data: { label: 'Remove', first: { dayIn: 4, time: '09:00' } } }),
  removeUnsaved: tc('TC-49', 'normal', 'Removed reminder stays until the work item is saved',
    'Remove the reminder but leave without saving: the reminder is still there (MF-2.5).', VIEWER, 'Reminder still shown.',
    { data: { label: 'RemoveUnsaved', first: { dayIn: 4, time: '09:00' } } }),
  removeThenSet: tc('TC-50', 'normal', 'A new reminder can be set after removing one',
    'Remove the reminder and save, then set a new one and save (MF-2.5, MF-2).', VIEWER, 'New reminder shown.',
    { data: { label: 'RemoveThenSet', first: { dayIn: 4, time: '09:00' }, second: { dayIn: 6, time: '15:00' } } }),

  // ---------- MF-3 edit core fields (workitem.spec.js - edit)
  editNamePage: tc('TC-51', 'critical', 'Edit Name on the Work Item page and save',
    'Change the name on /WorkItem/Edit/{id} and Save: the page re-renders with the new name (MF-3).', EDITOR, 'New name saved.',
    { data: { label: 'EditName' }, defect: PAGE_SAVE_DEFECT }),
  editAllPage: tc('TC-52..56', 'critical', 'Edit description, estimated hours, due date and assignee on the Work Item page',
    'Change every core field on /WorkItem/Edit/{id} and Save (MF-3).', EDITOR, 'Every value saved.',
    { data: { label: 'EditAll', description: 'Edited by Playwright.', estimatedHours: '7.5', dueDateIn: 20 }, defect: PAGE_SAVE_DEFECT }),
  editDrawer: tc('TC-51d', 'critical', 'Edit core fields from the Deliverable work item drawer',
    'Change name, description, estimated hours, due date and assignee in the drawer and Save: the Work Item page shows the new values (MF-3).',
    EDITOR, 'Every value saved.', { data: { label: 'EditDrawer', description: 'Edited in the drawer by Playwright.', estimatedHours: '7.5', dueDateIn: 20 } }),
  clearDue: tc('TC-55', 'normal', 'Clear the due date',
    'A work item with a due date gets an empty due date and is saved (MF-3).', EDITOR, 'Due date empty.', { data: { label: 'ClearDue', dueDateIn: 15 } }),
  nameRequired: tc('TC-54a', 'critical', 'Work Item Name is required',
    'Empty the name and Save: "Title is required" is shown and nothing is posted (MF-3, 62382 validation).', EDITOR, 'Validation message; no save.', { ...NEG, data: { label: 'NameRequired' } }),
  hoursNegative: tc('TC-54b', 'critical', 'Estimated Hours cannot be negative',
    'Enter -1 as Estimated Hours and Save: "Estimated Hours must be 0 or greater" is shown and nothing is posted (MF-3).', EDITOR, 'Validation message; no save.', { ...NEG, data: { label: 'HoursNegative' } }),
  hoursLetters: tc('TC-54c', 'normal', 'Estimated Hours accepts numbers only',
    'Type letters into Estimated Hours: the field stays empty / numeric (MF-3).', EDITOR, 'No letters accepted.', { ...NEG, data: { label: 'HoursLetters' } }),
  cancelEdit: tc('TC-61b', 'normal', 'Cancel discards unsaved changes',
    'Change the name on the Work Item page and Cancel: the stored name is shown (MF-3).', EDITOR, 'Stored values shown.', { data: { label: 'CancelEdit' } }),
  audit: tc('TC-60', 'critical', 'Changes are recorded in the Audit tab',
    'Change name and estimated hours (drawer) and save: the Audit tab lists both fields with old and new value (MF-3, 62382).', EDITOR, 'Audit rows with old and new values.',
    { data: { label: 'Audit', estimatedHours: '2', newHours: '4' } }),

  // ---------- MF-12 / BR-4 status (workitem.spec.js - status)
  statusHistory: tc('TC-69', 'critical', 'Status change adds a status history entry',
    'Change the status and save: the History tab gets a new Status row with the new status, today and the current user (MF-12).', STATUS_EDITOR, 'One new history row.',
    { data: { label: 'History', to: STATUS.onHold } }),
  noStatusNoHistory: tc('TC-70', 'normal', 'Saving without a status change adds no history entry',
    'Change only the name and save: the History tab keeps the same rows (MF-12).', EDITOR, 'History unchanged.', { data: { label: 'NoHistory' } }),
  completedSet: tc('TC-72', 'critical', 'Terminal status sets the Completed date',
    'Change the status to Completed and save: Completed date = today (BR-4).', STATUS_EDITOR, 'Completed date populated.', { data: { label: 'Completed' } }),
  completedCleared: tc('TC-73', 'critical', 'Non-terminal status clears the Completed date',
    'Completed work item changed to In Progress: Completed date cleared (BR-4).', STATUS_EDITOR, 'Completed date empty.', { data: { label: 'Reopen' } }),
  statusAudit: tc('TC-69b', 'normal', 'Status change is audited',
    'Status change to Completed: the Audit tab lists WorkItemStatusIDF old -> new and CompletedDateAtUtc (MF-3, BR-4).', STATUS_EDITOR, 'Audit rows present.', { data: { label: 'StatusAudit' } }),

  // ---------- MF-10 / MF-11 soft delete and restore (workitem.spec.js - delete-restore)
  softDelete: tc('TC-99', 'critical', 'Soft delete a Work Item',
    'Actions -> Delete Work Item -> confirm: the page shows "This work item was deleted on ...", status Deleted, read-only fields (MF-10).',
    'User has PERM.TASK.WorkItem.DeleteSoft; no billed time.', 'Deleted banner; fields read-only; no Save.', { data: { label: 'Delete' } }),
  deleteHidden: tc('TC-99b', 'critical', 'Soft-deleted Work Item leaves the Deliverable work item list',
    'After the soft delete, the work item is no longer on the Deliverable Work Items tab (MF-10).', 'User has PERM.TASK.WorkItem.DeleteSoft.', 'Row gone.', { data: { label: 'DeleteHidden' } }),
  deleteGoBack: tc('TC-99c', 'normal', 'Go Back on the delete confirmation keeps the Work Item',
    'Open the delete confirmation and choose Go Back: nothing is deleted (MF-10).', 'User has PERM.TASK.WorkItem.DeleteSoft.', 'Work item unchanged.', { data: { label: 'DeleteGoBack' } }),
  restore: tc('TC-104', 'critical', 'Restore a soft-deleted Work Item',
    'Restore this Work item -> confirm: "Your changes have been saved.", the work item is editable and back on the Deliverable (MF-11).',
    'User has PERM.TASK.WorkItem.Restore.', 'Restored; back in the list.', { data: { label: 'Restore' } }),
  restoreNotOffered: tc('TC-106', 'normal', 'Restore is not offered for an active Work Item',
    'An active work item shows no Restore command (MF-11).', 'User has PERM.TASK.WorkItem.Restore.', 'No Restore.', { ...NEG, data: { label: 'NoRestore' } }),
  restoreKeeps: tc('TC-107', 'normal', 'Delete and restore keep the reminder and field values',
    'Work item with a reminder is deleted and restored: reminder and field values are unchanged (MF-10, MF-11).', 'User has DeleteSoft and Restore.', 'Values and reminder intact.',
    { data: { label: 'RestoreKeeps', estimatedHours: '6', reminder: { dayIn: 5, time: '10:00' } } }),

  // ---------- MF-8 / Time Summary (workitem.spec.js - time)
  emptySummary: tc('TC-93', 'normal', 'Time Summary of a work item without time',
    'Estimated Hours tile shows the estimate; My Hours and Actual Hours are 0h; no time entries (Time Summary).', VIEWER, '5h / 0h / 0h; no entries.',
    { data: { label: 'EmptySummary', estimatedHours: '5' } }),
  clockIn: tc('TC-87', 'critical', 'Clock in on the Work Item',
    'Clock in (continuing past a "Work item is blocked" warning): the active clock is this work item and Clock out is offered (MF-8, 62509).',
    'User has PERM.TASK.TimeClock.AddTimeEntry; user not clocked in.', 'Active clock on the work item.', { data: { label: 'Clock', estimatedHours: '2' } }),
  clockOut: tc('TC-88', 'critical', 'Clock out of the Work Item',
    'Clock out (Clock Out drawer -> Save): "You\'ve clocked out successfully.", no active clock, Clock in offered again (MF-8, 62510).',
    'User clocked in on the work item.', 'Clocked out.'),
  entryListed: tc('TC-95', 'critical', 'Time entry is listed in the Time Summary',
    'After clocking out, the Time Summary lists one entry of the signed-in user, billable (Time Summary).', 'One closed time entry.', 'One entry of the user.'),
  notRealTime: tc('TC-96', 'normal', 'Time Summary refreshes only on page load',
    'A page opened before the time entry shows no entry until it is reloaded (Time Summary).', 'Page opened before the clock in.', 'Entry appears only after reload.'),
};

/** Use-case test cases that need what a single sandbox user cannot provide (a second user / permission set, DB access, absent UI). */
const NOT_AUTOMATED = {
  view: [
    ['TC-03', 'Deliverable without a Project', 'every Deliverable on the test account is created on a project'],
    ['TC-05/06', 'Reminder of another Person is not shown', 'needs a second signed-in user'],
    ['TC-07', 'No access to the parent Service', 'needs a user without access to the Deliverable'],
    ['TC-10/11', 'Staff Role people recommended in the Assigned Person dropdown', 'the dropdown shows no recommended group in the sandbox'],
    ['TC-12/15/16', 'Read-only status / no Clock in / read-only fields without permission', 'needs a user without UpdateStatus / AddTimeEntry / Update'],
  ],
  reminder: [
    ['TC-19/20', 'Time zone conversion to UTC', 'ReminderDateTimeUtc is only visible in the database'],
    ['TC-21/48', 'Reminder without PERM.TASK.WorkItem.Update', 'needs a user without Update'],
    ['TC-23/47/34', 'Reminders of two Persons are independent (BR-5)', 'needs a second signed-in user'],
    ['TC-30', 'Reminder at exactly the current minute', 'the pop-up offers 15-minute slots only'],
    ['TC-43', '"1 day before" lands in the past', 'needs the run to happen on a Saturday'],
    ['TC-44', '"1 day before" without a due date', 'no expected behaviour stated (open question 1)'],
    ['TC-45', '"1 day before" follows a changed due date', 'the pop-up does not keep the option checked after Apply, so a later due date change does not move the reminder; the use case does not say it should (open question)'],
  ],
  edit: [
    ['TC-57/58/59', 'Edit without Update / UpdateStatus', 'needs users with other permission sets'],
    ['TC-62..66', 'Automation triggers 62460 / 62484 / 62463 / 62483', 'trigger execution is not visible in the UI'],
    ['TC-67/68', 'Combined save / rollback with a reminder', 'the reminder exists only in the drawer; rollback not visible'],
    ['TC-76..82', 'Tags, documents and Signals', 'the Work Item page has no tag, document or Signals panel in the sandbox'],
  ],
  status: [
    ['TC-71', 'Status changed and changed back before saving', 'no expected behaviour stated (open question)'],
    ['TC-72b', 'Skipped sets the Completed date', 'the use case does not say which statuses are terminal; the sandbox sets no Completed date for Skipped (open question)'],
    ['TC-74', 'Terminal to terminal status keeps the Completed date', 'Completed is the only status the sandbox treats as terminal (Completed -> Skipped clears the date)'],
  ],
  deleteRestore: [
    ['TC-101/102', 'Billed time blocks the soft delete (BR-3)', 'billed time entries cannot be created from the test'],
    ['TC-103/105', 'Delete / restore without permission (AF-5)', 'needs a user without DeleteSoft / Restore'],
  ],
  time: [
    ['TC-83..86', 'Add a manual time entry (62436)', 'no add-time-entry command on the Work Item page'],
    ['TC-89', 'Switch active work item clock (62487)', 'switching is covered by the Switch use case'],
    ['TC-90/91', 'Edit a time entry (62437) / AF-3', 'needs time entry edit and a user without TimeClock.Update'],
    ['TC-92/97', 'Totals across users / soft-deleted entries', 'needs a second user'],
    ['TC-98', 'SETT.TASK.Time.DurationFormat', 'changes a user setting shared by every test'],
  ],
};

module.exports = { MODULE, STATUS, MESSAGES, cases, NOT_AUTOMATED, wiName, inDays, ymd, mdy, addDays, futureWeek, slots };
