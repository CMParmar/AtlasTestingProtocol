# **62277 View & Edit Work Item — Additional Test Cases**

Module: TASK. Source use case: 62277 View & Edit Work Item (v2.0, Jan 9 2026).
This section holds the test cases only; the use case text itself lives in the Google Doc.

Conventions used below:

* **User A** — signed-in tester. **User B** — a second Person who can view the same Work Item.
* "Can view the Work Item" means the user can view the parent Service per 62553.
* "DB check" rows need a database query; everything else can be verified in the UI.
* Times are given in the signed-in Person's time zone unless marked UTC.

## **Automation**

Automated with Playwright in one spec file, `tests/workitem.spec.js`, with one `describe` block per area. Test titles use `WI-TC-nn` = TC-nn below. Data is in `testData/workItemData.js` and the page object is `pages/workItem/workItemEditPage.js`. Each block creates its own Deliverable and each test creates its own work item. Nothing is cleaned up. Run all of them with `npm run test:workitem`.

| Block (`tests/workitem.spec.js`) | Covers | Automated cases |
| ----- | ----- | ----- |
| View Work Item | MF-1 | TC-01, 01b, 02, 04, 08, 09, 13, 14, 75 |
| Personal Reminder | MF-2, MF-2.1, MF-2.5, AF-1 | TC-17, 18, 22, 24–29, 31–33, 33b, 35–42, 46, 49, 50 |
| Edit Work Item | MF-3 | TC-51–56 (page and drawer), 54a–c, 55, 60, 61b |
| Status and Completed Date | MF-12, BR-4 | TC-69, 69b, 70, 72, 73 |
| Soft Delete and Restore | MF-10, MF-11 | TC-99, 99b, 99c, 104, 106, 107 |
| Clock and Time Summary | MF-8, Time Summary | TC-87, 88, 93, 95, 96 (runs in order; never leaves the user clocked in) |

The remaining cases are listed as skipped tests, each with a reason. They need a second user or another permission set, a database query, or UI the sandbox does not have (tags, documents, Signals, manual time entry).

**Sandbox findings (27 Nov 2026):**

* **Defect:** Save on the Work Item page (`/WorkItem/Edit/{id}`) always redirects to `/Error/Error`, even with no changes. TC-51 and TC-52–56 are marked as known defects. Saving from the Deliverable's work item drawer works.
* The personal reminder is only available in the Deliverable's work item drawer, not on the Work Item page.
* Only **Completed** sets the Completed date. **Skipped** does not, and Completed → Skipped clears it. See Open Question 8.
* After Apply, the reminder pop-up does not keep "Remind me 1 day before due date" checked, so a later due-date change does not move the reminder (TC-45).
* Clocking in on a work item whose project is Draft shows a "Work item is blocked" warning with **Continue anyway**.

---

## **1 Load Work Item Page (MF-1)**

| TC ID | Linked | Preconditions | Steps | Expected Results |
| ----- | ----- | ----- | ----- | ----- |
| TC-01 | MF-1 | User A can view the parent Service. Work Item has name, description, status, estimated hours, due date, Assigned Person. Service has an Account and a Project. | Open the Work Item from the Work Item list. | Page shows all core fields with stored values; Service, Account and Project are shown; Assigned Person is shown. |
| TC-02 | MF-1 | Same as TC-01, but opened from the parent Service view. | Open the Work Item from the Service. | Same page and values as TC-01. |
| TC-03 | MF-1 | Parent Service has no Project. | Open the Work Item. | Page loads with no error; Project is empty; Account and Service are shown. |
| TC-04 | MF-1 | User A has no `WorkItemReminder` for this Work Item. | Open the Work Item. | Reminder date field is empty. |
| TC-05 | MF-1 | User A has a reminder at 2026-12-10 09:00 (their time zone). | Open the Work Item. | Reminder field shows 2026-12-10 09:00 in User A's time zone (not UTC). |
| TC-06 | MF-1, BR-5 | User B has a reminder on this Work Item; User A has none. | User A opens the Work Item. | User A's reminder field is empty; User B's reminder is not shown. |
| TC-07 | MF-1 | User A cannot view the parent Service. | Open the Work Item by direct URL. | Access is denied (or record not found); no Work Item data is shown. |
| TC-08 | MF-1 | — | Open a Work Item URL with a WorkItemID that does not exist. | Not-found handling; no crash, no data from another record. |
| TC-09 | MF-1 | Some people can edit the parent Service, some cannot. | Open the Assigned Person dropdown. | Lists every person who can edit the parent Service; does not list people who cannot. |
| TC-10 | Language (Assigned Person) | Work Item is linked to a Staff Role; some listed people hold that role. | Open the Assigned Person dropdown. | People in the Staff Role are at the top and marked as recommended; other staff follow below. |
| TC-11 | Language (Assigned Person) | Work Item has no Staff Role. | Open the Assigned Person dropdown. | No recommended group; list shows eligible people only. |
| TC-12 | MF-1 | User A lacks `PERM.TASK.WorkItem.UpdateStatus`. | Open the Work Item. | Status is read-only. |
| TC-13 | MF-1 | User A has `PERM.TASK.WorkItem.UpdateStatus`. | Open the Work Item. | Status is editable. |
| TC-14 | MF-1 | User A has `PERM.TASK.TimeClock.AddTimeEntry`. | Open the Work Item. | Clock In button is shown. |
| TC-15 | MF-1 | User A lacks `PERM.TASK.TimeClock.AddTimeEntry`. | Open the Work Item. | Clock In button is not shown. |
| TC-16 | Perm, MF-3 | User A can view but lacks `PERM.TASK.WorkItem.Update`. | Open the Work Item. | Name, description, estimated hours, due date and Assigned Person are read-only. Reminder control is still usable. |

## **2 Set or Change Personal Reminder (MF-2, BR-5 – BR-9, AF-1)**

| TC ID | Linked | Preconditions | Steps | Expected Results |
| ----- | ----- | ----- | ----- | ----- |
| TC-17 | MF-2, MF-12 | User A has no reminder on the Work Item. | Set reminder to tomorrow 10:00; save. | Reminder shows tomorrow 10:00 after reload. DB check: one `WorkItemReminder` row with this `WorkItemIDF`, User A's `PersonIDF`, `ReminderDateTimeUtc` = the UTC value, `GeneratedNotificationMessageIDF` = null. |
| TC-18 | MF-2 | User A has a reminder; DB: its `GeneratedNotificationMessageIDF` is populated. | Change reminder to a later future time; save. | Same row is updated (no new row). `ReminderDateTimeUtc` = new UTC value; `GeneratedNotificationMessageIDF` = null. |
| TC-19 | MF-2 | User A's time zone is America/New_York. | Set reminder to 2026-12-15 09:00; save. | DB check: `ReminderDateTimeUtc` = 2026-12-15 14:00 UTC. Page shows 09:00. |
| TC-20 | MF-2 | User A's time zone has daylight saving time. | Set a reminder on a date in summer time (e.g. 2027-07-15 09:00 New York); save. | DB check: stored as 13:00 UTC (summer offset applied, not winter). |
| TC-21 | MF-2, Perm | User A can view the Work Item but lacks `PERM.TASK.WorkItem.Update`. | Set a future reminder; save. | Saved successfully. |
| TC-22 | BR-7 | User A is not the Assigned Person. | Set a future reminder; save. | Saved; `PersonIDF` = User A, not the Assigned Person. |
| TC-23 | BR-5, BR-6 | User B already has a reminder on this Work Item. | User A sets their own reminder; save. | Two rows exist (one per Person). User B's reminder is unchanged. |
| TC-24 | BR-6 | User A has a reminder. | Change the reminder and save three times. | Exactly one row for (User A, Work Item) at all times. |
| TC-25 | BR-9 | Due date is next Monday. | Set reminder for a day after the due date; save. | Saved. |
| TC-26 | BR-9 | Due date is next Monday. | Set reminder on the due date; save. Then set it before the due date; save. | Both saves succeed. |
| TC-27 | BR-9 | Work Item has no due date. | Set a future reminder; save. | Saved. |
| TC-28 | BR-8, AF-1 | — | Set reminder to yesterday 10:00; save. | Error "Select a reminder date and time in the future." Entered value stays in the field. DB check: no row created. |
| TC-29 | BR-8, AF-1 | — | Set reminder to today, 5 minutes ago; save. | Same as TC-28 (time part is checked, not just the date). |
| TC-30 | BR-8 (boundary) | — | Set reminder to the current minute; save. | Rejected (must be *later* than now). |
| TC-31 | BR-8 (boundary) | — | Set reminder to 2 minutes from now; save. | Saved. |
| TC-32 | AF-1 | User A has a future reminder. | Change it to a past time; save. | Error shown; DB check: existing row and `ReminderDateTimeUtc` unchanged. |
| TC-33 | MF-2 (staging) | User A has no reminder. | Set a reminder but leave the page without saving; reopen. | No reminder shown; no row created. |
| TC-34 | BR-5 | User A knows User B's `WorkItemReminder` ID. | Call the save/update endpoint to change User B's reminder as User A. | Request is denied; User B's row is unchanged. |

## **3 Reminder 1 Day Before Due Date (MF-2.1)**

Note: the use case says "sets the **due date** to the preceding Friday". These cases assume it means the **reminder date**. Confirm with Murph (see Open Questions).

| TC ID | Linked | Preconditions | Steps | Expected Results |
| ----- | ----- | ----- | ----- | ----- |
| TC-35 | MF-2.1 | Due date is Wednesday. | Check "1 day before due date". | Reminder date = Tuesday. |
| TC-36 | MF-2.1 | Due date is Tuesday. | Check the option. | Reminder date = Monday. |
| TC-37 | MF-2.1 | Due date is Friday. | Check the option. | Reminder date = Thursday. |
| TC-38 | MF-2.1 | Due date is Saturday. | Check the option. | Reminder date = preceding Friday. |
| TC-39 | MF-2.1 | Due date is Sunday. | Check the option. | Reminder date = preceding Friday. |
| TC-40 | MF-2.1 | Due date is Monday. | Check the option. | Reminder date = preceding Friday (3 days earlier). |
| TC-41 | MF-2.1 | Due date is Wednesday. | Check the option; try to edit the reminder field. Then uncheck. | Field is read-only while checked; editable again after unchecking. |
| TC-42 | MF-2.1, MF-12 | Option checked, due date Wednesday. | Save; reload. | Reminder persisted for Tuesday; checkbox state is shown as checked (if stored). |
| TC-43 | MF-2.1, BR-8 | Today is Saturday; due date is Monday (computed reminder = yesterday). | Check the option; save. | BR-8 error is shown; nothing saved. |
| TC-44 | MF-2.1 | Work Item has no due date. | Look at the option. | Option is disabled or hidden (expected; not stated in the use case). |
| TC-45 | MF-2.1 | Option checked, due date Wednesday. | Change due date to next Friday. | Reminder recalculates to Thursday (expected; not stated in the use case). |

## **4 Remove Personal Reminder (MF-2.5)**

| TC ID | Linked | Preconditions | Steps | Expected Results |
| ----- | ----- | ----- | ----- | ----- |
| TC-46 | MF-2.5, MF-12 | User A has a reminder. | Remove the reminder; save; reload. | Page shows no reminder. DB check: row is hard deleted (no row, not flagged). |
| TC-47 | MF-2.5 | User A and User B both have reminders. | User A removes theirs; save. | User B's row is unchanged. |
| TC-48 | MF-2.5, Perm | User A lacks `PERM.TASK.WorkItem.Update` and has a reminder. | Remove the reminder; save. | Removal succeeds. |
| TC-49 | MF-2.5 | User A has a reminder. | Remove it; leave without saving; reopen. | Reminder still present. |
| TC-50 | MF-2.5, MF-2 | User A removed their reminder (TC-46). | Set a new future reminder; save. | New row created; `GeneratedNotificationMessageIDF` = null. |

## **5 Edit Core Fields and Triggers (MF-3, MF-12)**

| TC ID | Linked | Preconditions | Steps | Expected Results |
| ----- | ----- | ----- | ----- | ----- |
| TC-51 | MF-3 | User A has `PERM.TASK.WorkItem.Update`. | Change Name; save. | Form re-renders with the new name; persisted after reload. |
| TC-52 | MF-3 | Same. | Change Description; save. | Persisted. |
| TC-53 | MF-3 | Same. | Change Estimated Hours to 7.5; save. | Persisted as 7.5. |
| TC-54 | MF-3 (62382 validation) | Same. | Enter Estimated Hours of -1, then "abc"; save. | Each is rejected by validation; stored value unchanged. |
| TC-55 | MF-3 | Same. | Change Due Date; save. Then clear Due Date; save. | Both persisted. |
| TC-56 | MF-3 | Same. | Change Assigned Person to User B; save. | Persisted; User B shown. |
| TC-57 | MF-3, Perm | User A lacks `PERM.TASK.WorkItem.Update`. | Send an update request for Name directly to the API. | Request denied; value unchanged. |
| TC-58 | Perm | User A has `Update` but lacks `UpdateStatus`. | Send an update request that changes `WorkItemStatusIDF`. | Status change denied; status unchanged. |
| TC-59 | Perm | User A has `UpdateStatus` but lacks `Update`. | Change Status; save. | Status saved; other core fields stay read-only. |
| TC-60 | MF-3 | User A has `Update`. | Change Name and Due Date; save. | DB check: `AuditEntry` / `ActivityLog` rows record both changed fields with old and new values, per 62382. |
| TC-61 | MF-3 | Same. | Open the Work Item and save with no changes. | No error. DB check: no audit rows for unchanged fields. |
| TC-62 | MF-3 | Same. | Change Name only; save. | 62460 (Work Item updated) fires. 62484, 62463, 62483 do not. |
| TC-63 | MF-3 | Same. | Change Assigned Person; save. | 62484 (assigned) and 62460 both fire. |
| TC-64 | MF-3 | User A has `UpdateStatus`. | Change Status; save. | 62463 (status changed) and 62460 both fire. |
| TC-65 | MF-3 | User A has `Update`. | Change Due Date; save. | Due-date automation config for 62483 is updated; 62460 fires. |
| TC-66 | MF-3 | Same. | Change Assigned Person, Status and Due Date in one save. | 62484, 62463, 62483 handled once each; 62460 fires once. |
| TC-67 | MF-12 | Same. | Change Name, Status and own reminder in one save. | All three changes persisted together. |
| TC-68 | MF-12, AF-1 | Same. | Change Name and set a past reminder in one save. | Error shown. Expected: nothing is saved, including the Name (confirm; see Open Questions). |

## **6 Status History and Completed Date (MF-12, BR-4)**

| TC ID | Linked | Preconditions | Steps | Expected Results |
| ----- | ----- | ----- | ----- | ----- |
| TC-69 | MF-12 | User A has `UpdateStatus`; status = In Progress. | Change status to On Hold; save. | DB check: one `TASK.WorkItemStatusHistory` row: FROM = In Progress, TO = On Hold, `ChangedAtUTC` ≈ save time, `isSystemGenerated` = false, Person = User A. No `BusinessRuleOverride` row inserted. |
| TC-70 | MF-12 | Same. | Change Name only; save. | No status history row added. |
| TC-71 | MF-12 | Same. | Change status A → B → back to A before saving; save. | Expected: no history row, since the saved status did not change (confirm). |
| TC-72 | BR-4 | Status is nonterminal; `CompletedDateUtc` is null. | Change to a terminal status (e.g. Done); save. | `CompletedDateUtc` is set to about the save time. |
| TC-73 | BR-4 | Status is terminal; `CompletedDateUtc` populated. | Change to a nonterminal status; save. | `CompletedDateUtc` cleared to null. |
| TC-74 | BR-4 | Status is terminal (Done). | Change to another terminal status (e.g. Canceled); save. | Behavior not stated. Record what happens; confirm expected value (see Open Questions). |
| TC-75 | BR-4 | — | Look for `CompletedDateUtc` on the form; try to set it through the API. | Not editable on the form; API value is ignored or rejected. |

## **7 Tags, Documents, Signals (MF-4, MF-5, MF-6)**

MF-4 may move to cycle THREE. If it does, mark TC-76 to TC-78 Deferred and link the Issue DLV.

| TC ID | Linked | Preconditions | Steps | Expected Results |
| ----- | ----- | ----- | ----- | ----- |
| TC-76 | MF-4 | User A has `PERM.TASK.WorkItem.ManageTags`. | Add a tag; save. | Tag shown. DB check: `CORE.TagAssignment` row with `EntityIDF` = WorkItem entity and this record's ID. |
| TC-77 | MF-4 | Same; Work Item has a tag. | Remove the tag. | Tag no longer shown; assignment removed. |
| TC-78 | MF-4 | User A lacks `ManageTags`. | Look for tag controls; try adding a tag through the API. | Controls are hidden or disabled; API request denied. Existing tags still visible. |
| TC-79 | MF-5 | Work Item has documents. | Open the document panel. | Panel shows documents linked to this Work Item only. |
| TC-80 | MF-5 | User A lacks `PERM.TASK.WorkItem.ManageDocuments`. | Open the document panel. | Documents can be viewed; add and remove are not available. |
| TC-81 | MF-5 | User A has `ManageDocuments`. | Add a document from the panel. | Document is associated with this Work Item (detailed behavior per 62432). |
| TC-82 | MF-6 | Work Item has a Signals conversation with messages. | Open the Signals area. | Conversation for this Work Item opens and shows its messages. |

## **8 Time Entry, Clock and Time Summary (MF-7, MF-8, MF-9, AF-3)**

The Time Summary panel may move to cycle THREE. If it does, mark TC-92 to TC-98 Deferred and link the Issue DLV.

| TC ID | Linked | Preconditions | Steps | Expected Results |
| ----- | ----- | ----- | ----- | ----- |
| TC-83 | MF-7 | User A has `PERM.TASK.TimeClock.AddTimeEntry`. | Add a manual time entry. | 62436 opens with this Work Item prefilled; entry saved against this `WorkItemIDF`. |
| TC-84 | MF-7 | User A lacks `AddTimeEntry`. | Look for the add-time-entry command. | Command is not available. |
| TC-85 | MF-7 | User A has `AddTimeEntry` and `AddTimeEntryForOthers`. | Add a time entry for User B. | Entry saved for User B. |
| TC-86 | MF-7 | User A has `AddTimeEntry` only. | Try to pick another person for the entry. | Only User A can be selected. |
| TC-87 | MF-8 | User A is not clocked in; lacks `WorkItem.Update`; has `AddTimeEntry`. | Click Clock In. | 62509 runs; open TimeClock row for User A on this Work Item. |
| TC-88 | MF-8 | User A is clocked in on this Work Item. | Click Clock Out. | 62510 runs; TimeClock row gets `EndTimeUtc`. |
| TC-89 | MF-8 | User A is clocked in on a different Work Item. | Use Switch on this Work Item. | 62487 runs: other clock closed; new clock open on this Work Item. |
| TC-90 | MF-9 | User A has `TASK.WorkItem.View` and `TASK.TimeClock.Update`. | Edit a TimeClock row from the Work Item page. | 62437 opens; change is saved. |
| TC-91 | AF-3 | User A lacks `TASK.TimeClock.Update`. | Try to edit a TimeClock row (UI and API). | Edit denied; insufficient-permission scenario shown; row unchanged. |
| TC-92 | Time Summary | Entries: User A 1h, User B 2h (closed), User A 30m (open, no `EndTimeUtc`). | Open the Work Item. | Total = 3h (open entry excluded); My time = 1h. |
| TC-93 | Time Summary | Estimated hours = 5; logged = 3h. | Open the Work Item. | Logged vs estimated shows 3 of 5. |
| TC-94 | Time Summary | Estimated hours empty. | Open the Work Item. | Panel loads with no error; estimate shown as empty. |
| TC-95 | Time Summary | Several entries. | Expand the time entry list. | All entries listed with person, start, end and duration. |
| TC-96 | Time Summary | Page is open. | In another session add a time entry; do not reload. Then reload. | Panel does not change before reload; it shows the new entry after reload. |
| TC-97 | Time Summary | One entry is soft deleted. | Open the Work Item. | Expected: deleted entry excluded from totals and list (confirm). |
| TC-98 | Setting | Entry of 1h 30m 15.250s. Set `SETT.TASK.Time.DurationFormat` for User A to each value. | Reload after each change. | HHMM → 01:30; HHMMSS → 01:30:15; HHMMSSmmm → 01:30:15.250; DecimalHours → 1.50. With no setting → HHMM. User value overrides Account value. Stored values unchanged. |

## **9 Soft Delete and Restore (MF-10, MF-11, BR-3, AF-5)**

| TC ID | Linked | Preconditions | Steps | Expected Results |
| ----- | ----- | ----- | ----- | ----- |
| TC-99 | MF-10 | User A has `PERM.TASK.WorkItem.DeleteSoft`; no billed time. | Soft delete the Work Item. | DB check: `isDeleted` = 1, `DeletedAtUtc` ≈ now; audit and activity rows written. Work Item disappears from active lists and search. |
| TC-100 | MF-10 | Same; Work Item has unbilled TimeClock rows. | Soft delete. | Allowed. |
| TC-101 | BR-3 | A non-deleted TimeClock row has `BillingDocLineIDF` populated. | Open the Work Item; try to soft delete (UI and API). | Delete command disabled; API request rejected; `isDeleted` stays 0. |
| TC-102 | BR-3 | The only billed TimeClock row is itself soft deleted. | Soft delete the Work Item. | Allowed (BR-3 counts non-deleted rows only). |
| TC-103 | AF-5 | User A lacks `DeleteSoft`. | Try to soft delete (UI and API). | Denied; `WorkItemSoftDeletePermissionDenied` scenario; no change. |
| TC-104 | MF-11 | User A has `PERM.TASK.WorkItem.Restore`; Work Item soft deleted. | Restore it. | `isDeleted` = 0; `DeletedAtUtc` cleared; audit and activity rows written; Work Item back in active lists. |
| TC-105 | AF-5 | User A lacks `Restore`; Work Item soft deleted. | Try to restore (UI and API). | Denied; `WorkItemRestorePermissionDenied` scenario; stays deleted. |
| TC-106 | MF-11 | Work Item is not deleted. | Look for Restore; call restore through the API. | Restore not offered; API rejects or makes no change. |
| TC-107 | MF-10, MF-11 | User A has a reminder; Work Item has tags. | Soft delete, then restore. | Reminder, tags and time entries are intact after restore. |

## **10 Permission Scope (62553)**

| TC ID | Linked | Preconditions | Steps | Expected Results |
| ----- | ----- | ----- | ----- | ----- |
| TC-108 | Perm | User A has `WorkItem.Update` at Project P scope only. | Edit a Work Item under a Service in Project P, then one under Project Q. | Edit allowed in P; read-only or denied in Q. |
| TC-109 | Perm | User A has `WorkItem.Update` at Account scope. | Edit Work Items under two Projects of that Account. | Both allowed. |

---

## **Open Questions for the Use Case Author**

1. **MF-2.1** says "sets the due date to the preceding Friday". Should this be the **reminder** date? Which time of day is used? What happens when there is no due date, when the due date changes while the box is checked, and when the computed date is already past (BR-8)?
2. **MF-1 vs Language:** the dropdown lists "all people who can edit the parent service", but the Language section says "other staff appear lower in the list". Which group of people is shown?
3. **MF-3** lists Status as a field gated by `WorkItem.Update`, but the Permission section says `Update` does not cover status. TC-58 and TC-59 follow the Permission section.
4. **MF-9** uses `TASK.WorkItem.View` and `TASK.TimeClock.Update`. Neither is in section 5. Should they be added?
5. **MF-10** says "Else the **edit** command is disabled". This probably means the **delete** command.
6. **MF-12** says "TO `Service.ServiceStatusIDF`". This probably means the WorkItem status FKs on `WorkItemStatusHistory`.
7. **BR-3** uses `TimeClock.BillingDocLineIDF`, but section 4 lists `BILL.InvoiceTime`. Which one decides "billed"?
8. **BR-4:** what happens to `CompletedDateUtc` when moving from one terminal status to another?
9. Does a reminder-only save fire 62460 (Work Item updated)?
10. If one part of a combined save fails (e.g., a past reminder), does the whole save roll back?
11. Do soft-deleted TimeClock rows count in the Time Summary?
