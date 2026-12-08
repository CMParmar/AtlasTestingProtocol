# **62509 Clock In — Additional Test Cases**

Module: TASK — Task & Time. Source use case: 62509 Clock In (v1.0 2025-12-11, last updated 2026-07-21: Project clock-in, 63055, 63122, 62529 override).
This section holds the test cases only; the use case text itself lives in the Google Doc.

Conventions used below:

* **User A** — signed-in tester. **User B** — a second Person.
* **WI** — a Work Item under Deliverable (Service) **S**, Project **P**, Account **ACC**. **P2** — a Project used for direct Project clock-in.
* **WI response** = effective value of `SET.TASK.TimeClock.BlockedWorkItemResponse`. **Project response** = effective value of `SET.TASK.TimeClock.BlockedProjectResponse`.
* **Override perm (WI)** = `PERM.TASK.TimeClock.OverrideBlockedWorkItem`. **Override perm (Project)** = `PERM.TASK.TimeClock.OverrideBlockedProject`.
* "No TimeClock created" means: DB check finds no new `TASK.TimeClock` row for User A, and User A's clock state in the UI is unchanged.
* "DB check" rows need a database query; everything else can be verified in the UI.
* Unless a case says otherwise, User A has `PERM.TASK.TimeClock.ClockIn&Out`, is not clocked in, and the target is not blocked.

## **Automation**

Automated with Playwright in `tests/clockin.spec.js`. Test titles use `CI-TC-nn` = TC-nn below. Data is in `testData/clockInData.js`, the page object is `pages/timeClock/clockInPage.js` and setup is in `utils/clockInSeed.js`. Run it with `npm run test:clockin`.

* `beforeAll` creates two Projects on the service account, each with one Deliverable: **Open** (status `Active`) and **Blocked** (created Active, then set to `On Hold`). Override the statuses with `CLOCKIN_OPEN_PROJECT_STATUS` / `CLOCKIN_BLOCKED_PROJECT_STATUS`, and the blocked work item status (`On Hold`) with `CLOCKIN_BLOCKED_WORKITEM_STATUS`. Each test creates its own work item.
* The projects are created once per run and cached (`%TEMP%/atlas-clockin-targets-<RUN_ID>.json`). When Playwright restarts the worker after a failed test, it reuses them instead of creating new ones.
* The signed-in user has one clock, so the file runs in order on one worker. Each test starts and ends with no open clock. The clock is discarded (`/TimeClock/CancelClockIn`), not clocked out, so no time entries are left. Do not run it at the same time as `tests/workitem.spec.js`.
* The tests never change settings. Blocked cases first ask the server which response is in effect (Warning Only / Prevent / Require Override). They skip the cases written for a different response, with the reason in the report.
* Sandbox API used: `POST /TimeClock/ClockIn?workItemId=&projectId=&confirmBlockedClockIn=`, `GET /TimeClock/GetActiveTimeClock`.

| Block (`tests/clockin.spec.js`) | Covers | Automated cases |
| ----- | ----- | ----- |
| Request validation | MF-1, AF-3, BR-4, BR-5 | TC-05 – 10 |
| Work item clock-in | MF-2 – MF-4, BR-3, BR-11 | TC-12, 13, 20, 21, 23, 24, 25 (and 103 in TC-12) |
| Project clock-in | MF-2, BR-7, BR-11 | TC-27, 28, 29 |
| Already clocked in | AF-1, BR-1 | TC-32 – 36, 39 |
| Work item blocking conditions | BR-13 | TC-40, 44, 46, 49 |
| Warning Only / Require Override / Prevent | BR-12, BR-17 | TC-52 – 54, 56, 57, 59, 60, 63, 68, 69, 71 |
| Blocked project | BR-14, BR-15 | TC-73, 76, 78, 79, 84 |

The other cases are listed as skipped tests, each with a reason. They need a second user or another permission set, a database query, a workflow with prerequisites, or a change to the global settings.

**Sandbox findings (2 – 4 Dec 2026):**

* **Defect (TC-08):** a request with both `workItemId` and `projectId` is accepted and opens a clock. BR-4 requires exactly one target.
* **Defect (TC-25, TC-29):** after a clock-in, the Audit tab of the work item or project shows only that record's own fields and no TimeClock entry (BR-11).
* Status flags (Settings → List Management): Project Status **Draft** blocks work items but still allows direct project time entry. **On Hold**, Completed and Canceled block both. Work Item Status **On Hold**, Completed and Skipped have `AllowsWorkItemExecution = 0`. The tests therefore use On Hold.
* The effective `BlockedWorkItemResponse` and `BlockedProjectResponse` are **Warning Only**. The sandbox has no screen to change these settings, so the Override and Prevent cases (TC-59 – 71, 79, 84) skip until someone changes the setting, for example at Project scope in the database.
* The sandbox can take over a minute for one page load. A full run takes about 20 minutes, and the per-test timeout is 5 minutes.
* A project clock-in is sent as `workItemId=null&projectId={id}`. `workItemId=0` is rejected as "The Work item you selected doesn't exist or is no longer available."

---

## **1 Permission and Request Validation (MF-1, AF-2, AF-3, BR-4, BR-5)**

| TC ID | Linked | Preconditions | Steps | Expected Results |
| ----- | ----- | ----- | ----- | ----- |
| TC-01 | MF-1, AF-2 | User A lacks `PERM.TASK.TimeClock.ClockIn&Out`. | Open WI. Look for Clock In. | Clock In command is not shown or is disabled. |
| TC-02 | AF-2 | Same as TC-01. | Send the Clock In request directly (API / form post) for WI. | **Clock In Permission Denied** scenario. No TimeClock created. DB/trace check: no TimeClock query or insert is made (AF-2). |
| TC-03 | AF-2 | User A lacks `ClockIn&Out` and already has an active TimeClock. | Send Clock In for WI. | **Permission Denied** is shown, not **Active Session Exists** (permission is checked first). |
| TC-04 | AF-2 | User A lacks `ClockIn&Out`; WI is blocked; WI response = Warning Only. | Send Clock In for WI. | **Permission Denied**. No blocked-WorkItem warning is shown. |
| TC-05 | AF-3, BR-5 | — | Send Clock In with a WorkItemID that does not exist. | **Clock In Rejected — Invalid WorkItem**. No TimeClock created. |
| TC-06 | AF-3, BR-5 | WI is soft deleted. | Send Clock In for WI. | Treated as invalid (**Invalid WorkItem**). No TimeClock created. *(Confirm — see Open Question 6.)* |
| TC-07 | BR-5 | — | Send Clock In with a ProjectID that does not exist. | Request rejected with an invalid-target scenario. No TimeClock created. *(No AF for an invalid Project — Open Question 3.)* |
| TC-08 | BR-4 | — | Send Clock In with both WorkItemID and ProjectID. | Request rejected (must identify exactly one target). No TimeClock created. |
| TC-09 | BR-4 | — | Send Clock In with neither WorkItemID nor ProjectID. | Request rejected. No TimeClock created. |
| TC-10 | BR-5 | — | Send Clock In with a non-numeric / malformed target id. | Request rejected cleanly (no server error page). No TimeClock created. |
| TC-11 | MF-1, AF-2/AF-3 | User A has `ClockIn&Out` but cannot view WI's parent Service (outside permission scope). | Send Clock In for WI by id. | Treated as invalid or denied; no data about WI is revealed. No TimeClock created. (Original T-12.) |

## **2 Successful Clock In — Work Item Target (MF-2 – MF-4, BR-1 – BR-3, BR-6, BR-8, BR-11)**

| TC ID | Linked | Preconditions | Steps | Expected Results |
| ----- | ----- | ----- | ----- | ----- |
| TC-12 | MF-1 – MF-4 | WI is not blocked. | On WI, click Clock In. | **Clock In Succeeded** scenario. Clock In changes to Clock Out. One new active TimeClock row. (Original T-1.) |
| TC-13 | MF-2, BR-6 | Same as TC-12. | Clock in to WI. DB check the new row. | `WorkItemIDF` = WI. |
| TC-14 | MF-2 | S belongs to Project P. | Clock in to WI. DB check. | `ProjectIDF` = `S.ProjectIDF` (= P). |
| TC-15 | MF-2 | S has no Project. | Clock in to a Work Item under S. DB check. | Clock-in succeeds. `ProjectIDF` is NULL; `WorkItemIDF` set. |
| TC-16 | MF-2, BR-8 | — | Clock in to WI. DB check. | `PersonIDF` = User A's Person. (Original T-10.) |
| TC-17 | BR-8 | — | Send Clock In with an extra `PersonIDF` = User B in the request body. | Value is ignored; row has `PersonIDF` = User A. |
| TC-18 | MF-2, BR-2 | — | Clock in to WI. DB check. | `isManualEntry` = 0. (Original T-7.) |
| TC-19 | BR-2 | — | Send Clock In with `isManualEntry` = 1 in the request body. | Value is ignored; row has `isManualEntry` = 0. |
| TC-20 | MF-2, BR-3 | Note the UTC time just before the click. | Clock in to WI. DB check. | `StartTimeUtc` is within a few seconds of the noted UTC time (UTC, not local). (Original T-8.) |
| TC-21 | BR-3 | — | Send Clock In with a `StartTimeUtc` of yesterday in the request body. | Value is ignored; `StartTimeUtc` ≈ now. |
| TC-22 | MF-2 | — | Clock in to WI. DB check. | `EndTimeUtc` is NULL; standard audit fields (created by / created at) are set to User A / now. |
| TC-23 | MF-3 | — | Clock in to WI. Navigate to another page, then back. | User is still shown as clocked in on WI (header / clock widget and WI page). |
| TC-24 | MF-3 | User A has WI open in two tabs. | Clock in from tab 1. Reload tab 2. | Tab 2 shows Clock Out for WI. |
| TC-25 | BR-11 | — | Clock in to WI. Open WI's Audit tab. | Audit entry for the TimeClock insert is shown on WI. (Original T-11.) |
| TC-26 | BR-11 | User A is clocked in on WI. | Clock out (62510). Open WI's Audit tab. | Audit entry for the TimeClock update is shown on WI. |

## **3 Successful Clock In — Project Target (MF-2, BR-7, BR-11)**

| TC ID | Linked | Preconditions | Steps | Expected Results |
| ----- | ----- | ----- | ----- | ----- |
| TC-27 | MF-1 – MF-4 | P2 is not blocked (`ProjectStatus` and `AccountStatus` both allow direct Project time entry). | On P2, click Clock In. | **Clock In Succeeded**. User shown as clocked in to P2. |
| TC-28 | MF-2, BR-7 | Same as TC-27. | Clock in to P2. DB check. | `ProjectIDF` = P2; `WorkItemIDF` is NULL; `PersonIDF` = User A; `isManualEntry` = 0; `StartTimeUtc` ≈ now; `EndTimeUtc` NULL. |
| TC-29 | BR-11 | — | Clock in to P2. Open P2's Audit tab. | Audit entry for the TimeClock insert is shown on P2 (not on any Work Item). |
| TC-30 | BR-15 | P2's status blocks Work Item execution (`AllowsWorkItemExecution` = 0) but allows direct Project time entry (`AllowsDirectProjectTimeEntry` = 1). | Clock in to P2. | Clock-in succeeds with no warning. Only `AllowsDirectProjectTimeEntry` governs Project clock-in. |
| TC-31 | BR-13 | P2 contains a blocked Work Item. | Clock in to P2 directly. | Clock-in succeeds. Work Item blocking rules (BR-13) are not applied to a Project target. |

## **4 Already Clocked In (AF-1, BR-1)**

| TC ID | Linked | Preconditions | Steps | Expected Results |
| ----- | ----- | ----- | ----- | ----- |
| TC-32 | AF-1, BR-1 | User A is clocked in on WI. | Send Clock In for WI again. | **Clock In Rejected — Active Session Exists**. No new TimeClock. Existing row unchanged. (Original T-2.) |
| TC-33 | AF-1 | User A is clocked in on WI. | Send Clock In for another Work Item WI-2. | **Active Session Exists**. No new row. *(The UI may offer Switch — 62487 — instead; that is outside this use case.)* |
| TC-34 | AF-1 | User A is clocked in on P2 (Project clock-in). | Send Clock In for WI. | **Active Session Exists**. No new row. |
| TC-35 | AF-1 | User A is clocked in on WI. | Send Clock In for P2. | **Active Session Exists**. No new row. |
| TC-36 | AF-1, MF-1 | User A is clocked in on WI-2. WI is blocked; WI response = Warning Only. | Send Clock In for WI. | **Active Session Exists** is shown; no blocked warning (MF-1 checks the active session before eligibility). |
| TC-37 | BR-1 | User B is clocked in on WI. User A is not clocked in. | User A clocks in to WI. | Succeeds. Both users have one active row each (the limit is per Person). |
| TC-38 | BR-1 | User A had a TimeClock on WI that is now closed (`EndTimeUtc` set). | Clock in to WI. | Succeeds. A new row is created; the closed row is unchanged. |
| TC-39 | BR-1 | User A is not clocked in. | Send two Clock In requests at the same moment (two tabs / parallel API calls). | Exactly one active TimeClock exists for User A; the other request gets **Active Session Exists**. DB check. (Original T-9.) |

## **5 Work Item Blocking Conditions (BR-13, AF-5)**

Run each case with WI response = Warning Only so the warning lists the conditions. Each row must show the listed snippet and nothing else.

| TC ID | Linked | Preconditions | Steps | Expected Results |
| ----- | ----- | ----- | ----- | ----- |
| TC-40 | BR-13 | No blocking condition is true. | Clock in to WI. | No warning; clock-in succeeds directly (MF-2). |
| TC-41 | BR-13, 63055 | WI has prerequisite WI-P that has not Completed, so `isReadyToStart` = 0. | Clock in to WI. | Warning shows: "This work item is not ready to start because: {WI-P name} has not Completed." |
| TC-42 | BR-13, AF-5 | WI has two incomplete prerequisites WI-P1 and WI-P2. | Clock in to WI. | Readiness snippet names both WI-P1 and WI-P2. |
| TC-43 | BR-13 | WI's prerequisite rule is "Started" and WI-P has not started. | Clock in to WI. | Snippet reads "... has not Started." |
| TC-44 | BR-13 | WI's status has `AllowsWorkItemExecution` = 0. | Clock in to WI. | "The work item's current status is **{status}**, which does not allow clocking in." |
| TC-45 | BR-13 | S's status has `AllowsWorkItemExecution` = 0. | Clock in to WI. | "The parent service's current status is **{status}** ..." |
| TC-46 | BR-13 | P's status has `AllowsWorkItemExecution` = 0 (for example Draft). | Clock in to WI. | "The parent project's current status is **{status}** ..." |
| TC-47 | BR-13 | S has no Project. | Clock in to WI. | No project snippet; project condition is skipped without error. |
| TC-48 | BR-13 | ACC's status has `AllowsWorkItemExecution` = 0. | Clock in to WI. | "The account's current status is **{status}** ..." |
| TC-49 | BR-13, AF-5 | All five conditions are true. | Clock in to WI. | All five snippets are shown, in the order of the scenario table. Status names are the current ones. |
| TC-50 | BR-13 | WI's prerequisite WI-P becomes Completed after WI was blocked. | Clock in to WI. | No readiness snippet; if nothing else blocks, clock-in succeeds with no warning. |
| TC-51 | AF-5 | WI has incomplete prerequisites; WI response = Warning Only. | Clock in to WI. | Only one dialog (the blocked warning). No separate dependency-warning dialog is shown. |

## **6 Blocked Work Item — Warning Only (BR-12.1, AF-5)**

| TC ID | Linked | Preconditions | Steps | Expected Results |
| ----- | ----- | ----- | ----- | ----- |
| TC-52 | BR-12.1 | WI blocked; WI response = Warning Only. | Clock in to WI. | **Work Item Clock-In Blocked Warning**: title "Work item is blocked", message names WI, warning severity, buttons **Continue anyway** and **Cancel**. |
| TC-53 | BR-12.1 | Same as TC-52. | Click **Continue anyway**. | Clock-in succeeds; TimeClock row created for WI (all MF-2 field checks pass). |
| TC-54 | BR-12.1 | Same as TC-52. | Click **Cancel**. | No TimeClock created. User returns to the previous view; still not clocked in. |
| TC-55 | BR-12.1 | Same as TC-52; User A has Override perm (WI). | Clock in to WI. | Same warning as TC-52 (perm has no effect under Warning Only). No override (62529) dialog. |
| TC-56 | BR-12.1 | Same as TC-52. | Close the warning with Esc / the X. | Same as Cancel: no TimeClock created. |
| TC-57 | BR-12.1 | Same as TC-52. | Send the Clock In request directly without acknowledging. | Request is not completed without the acknowledgement; no TimeClock created. |
| TC-58 | BR-12.1, 62529 | Same as TC-52. | Continue anyway. DB check `CORE.BusinessRuleOverride`. | No override row is written (acknowledgement is not an override). |

## **7 Blocked Work Item — Require Business Rule Override (BR-12.2, AF-5, BRD-1)**

| TC ID | Linked | Preconditions | Steps | Expected Results |
| ----- | ----- | ----- | ----- | ----- |
| TC-59 | BR-12.2 | WI blocked; WI response = Require Business Rule Override; User A has Override perm (WI). | Clock in to WI. | **Override Work Item Clock In Blocked** dialog: title "Clock in to blocked work item?", names WI, lists each block reason as bullets, buttons **Cancel** and **Clock in anyway**. |
| TC-60 | BR-12.2, BRD-1 | Same as TC-59. | Click **Clock in anyway**. | Clock-in succeeds. DB check: one `CORE.BusinessRuleOverride` row with rule `BR.TASK.WorkItem.PreventClockInWhenBlocked`, `EntityRecordID` = WI's WorkItemID, by User A. TimeClock row created. |
| TC-61 | BRD-1 | Same as TC-59. | Clock in anyway. | No justification is asked for (`isJustificationRequired` = false). |
| TC-62 | BR-12.2 | Same as TC-59, with three blocking conditions true. | Clock in anyway. | Dialog lists all three reasons. 62529 is invoked once: one dialog and one override row, not three. |
| TC-63 | BR-12.2 | Same as TC-59. | Click **Cancel** in the override dialog. | No override row; no TimeClock created. |
| TC-64 | BR-12.2 | Same as TC-59; make 62529 fail (for example rule `isActive` = 0 or the override save fails). | Clock in anyway. | No TimeClock created; override failure is reported. |
| TC-65 | BR-12.2.3, BR-17 | WI blocked; WI response = Require Business Rule Override; User A **lacks** Override perm (WI). | Clock in to WI. | **WorkItem Clock-In Prevented** (same as TC-68). No override dialog, no 62529 call, no TimeClock. |
| TC-66 | BR-17 | Same as TC-65. | Read the message. | Message does not say or hint that another user with more permission could override. |
| TC-67 | BR-12.2 | WI blocked; WI response = Require Override; User A has Override perm (**Project**) only. | Clock in to WI. | Treated as lacking the WI perm: **WorkItem Clock-In Prevented**. |

## **8 Blocked Work Item — Prevent (BR-12.3, BR-17)**

| TC ID | Linked | Preconditions | Steps | Expected Results |
| ----- | ----- | ----- | ----- | ----- |
| TC-68 | BR-12.3 | WI blocked; WI response = Prevent. | Clock in to WI. | **WorkItem Clock-In Prevented**: title "Clock-in not allowed", names WI, lists every blocking-condition snippet, only button **Close**. |
| TC-69 | BR-12.3 | Same as TC-68. | Click **Close**. | No TimeClock created; user is not clocked in. |
| TC-70 | BR-12.3 | Same as TC-68; User A has Override perm (WI). | Clock in to WI. | Still prevented. No override dialog. |
| TC-71 | BR-12.3 | Same as TC-68. | Send the Clock In request directly. | Rejected server-side; no TimeClock created. |
| TC-72 | BR-17 | Run TC-65 and TC-68 with the same blocking conditions. | Compare the two responses. | Title, message, snippets and buttons are identical. Neither writes a TimeClock or an override row. |

## **9 Project Blocking Conditions (BR-15, AF-6)**

Run each case with Project response = Warning Only.

| TC ID | Linked | Preconditions | Steps | Expected Results |
| ----- | ----- | ----- | ----- | ----- |
| TC-73 | BR-15 | P2's status has `AllowsDirectProjectTimeEntry` = 0. | Clock in to P2. | "The project's current status is {status}, which does not allow direct Project clock-in." |
| TC-74 | BR-15 | P2's Account status has `AllowsDirectProjectTimeEntry` = 0. | Clock in to P2. | "The account's current status is {status}, which does not allow direct Project clock-in." |
| TC-75 | BR-15, AF-6 | Both conditions true. | Clock in to P2. | Both snippets shown, Project first, then Account. |

## **10 Blocked Project — Responses (BR-14, AF-6, BRD-2, BR-17)**

| TC ID | Linked | Preconditions | Steps | Expected Results |
| ----- | ----- | ----- | ----- | ----- |
| TC-76 | BR-14.1 | P2 blocked; Project response = Warning Only. | Clock in to P2. | **Project Clock-In Blocked Warning**: title "Project clock-in warning", names P2, buttons **Continue anyway** and **Cancel**. |
| TC-77 | BR-14.1 | Same as TC-76. | Continue anyway. | Clock-in succeeds; row has `ProjectIDF` = P2, `WorkItemIDF` NULL. No override row. |
| TC-78 | BR-14.1 | Same as TC-76. | Cancel. | No TimeClock created. |
| TC-79 | BR-14.2 | P2 blocked; Project response = Require Override; User A has Override perm (Project). | Clock in to P2. | **Override Project Clock-In Blocked** dialog: title "Clock in to blocked project?", reasons as bullets, buttons **Cancel** and **Clock in anyway**. |
| TC-80 | BR-14.2, BRD-2 | Same as TC-79. | Clock in anyway. | Clock-in succeeds. One override row with `BR.TASK.Project.PreventClockInWhenBlocked`, `EntityRecordID` = P2's ProjectID. No justification asked. |
| TC-81 | BR-14.2 | Same as TC-79, both conditions true. | Clock in anyway. | 62529 invoked once; one override row. |
| TC-82 | BR-14.2 | Same as TC-79. | Cancel in the override dialog. | No override row; no TimeClock. |
| TC-83 | BR-14.2.2, BR-17 | P2 blocked; Project response = Require Override; User A lacks Override perm (Project) (has the WI perm only). | Clock in to P2. | **Project Clock-In Prevented**. No override dialog; no TimeClock. |
| TC-84 | BR-14.3 | P2 blocked; Project response = Prevent; User A has Override perm (Project). | Clock in to P2. | **Project Clock-In Prevented**: title "Project clock-in not allowed", snippets listed, only **Close**. No TimeClock. |
| TC-85 | BR-17 | Run TC-83 and TC-84 with the same conditions. | Compare. | Identical response; no hint that someone else could override. |
| TC-86 | BR-14 | P2 blocked; Project response = Prevent. WI response = Warning Only. | Clock in to P2. | Project response is used (Prevent), not the WI setting. |
| TC-87 | BR-12 | WI blocked; WI response = Prevent. Project response = Warning Only. | Clock in to WI. | WI response is used (Prevent), not the Project setting. |

## **11 Setting Resolution (BR-16, BR-12.4, BR-14.4)**

Precedence follows 62190 Resolve Setting Record (expected: User > Project > Account > Global — confirm in 62190).

| TC ID | Linked | Preconditions | Steps | Expected Results |
| ----- | ----- | ----- | ----- | ----- |
| TC-88 | BR-16 | WI blocked. WI response: Global = Warning Only only. | Clock in to WI. | Warning Only behavior. |
| TC-89 | BR-16 | Global = Warning Only; Account ACC = Prevent. | Clock in to WI. | Prevent (Account overrides Global). |
| TC-90 | BR-16 | Global = Warning Only; ACC = Prevent; Project P = Require Override; User A has perm. | Clock in to WI. | Override dialog (Project overrides Account). |
| TC-91 | BR-16 | As TC-90, plus User A = Warning Only. | Clock in to WI. | Warning Only (User overrides Project). |
| TC-92 | BR-16 | User B scope = Prevent; User A has no User-scope value; Global = Warning Only. | User A clocks in to WI. | Warning Only; User B's value does not apply to User A. |
| TC-93 | BR-16 | Account ACC-2 = Prevent (a different Account). Global = Warning Only. | Clock in to WI under ACC. | Warning Only; another Account's value is not used. |
| TC-94 | BR-16 | S has no Project; Project-scope values exist for other Projects. | Clock in to a blocked WI under S. | Resolves without error from Account / User / Global. |
| TC-95 | BR-16 | Repeat TC-88 – TC-91 for the Project response with P2. | Clock in to P2. | Same precedence results. |
| TC-96 | BR-12.4 | WI blocked; no WI response at any scope (or 62190 fails). | Clock in to WI. | Behaves as Prevent. Xeo staff alert is raised (check the alert / log). No TimeClock. |
| TC-97 | BR-14.4 | P2 blocked; Project response cannot be resolved. | Clock in to P2. | Behaves as Prevent; Xeo staff alert raised. |
| TC-98 | BR-12.4 | WI **not** blocked; WI response cannot be resolved. | Clock in to WI. | Clock-in succeeds. Setting is only read when the target is blocked; no alert. *(Confirm — Open Question 9.)* |
| TC-99 | BR-16 | Change the effective value from Warning Only to Prevent. | Clock in again (no app restart). | New value takes effect. |

## **12 Errors and Other Cases**

| TC ID | Linked | Preconditions | Steps | Expected Results |
| ----- | ----- | ----- | ----- | ----- |
| TC-100 | AF-4 (missing) | Force the TimeClock insert to fail (DB constraint / outage). | Clock in to WI. | Save-failure scenario shown; no partial row; user not shown as clocked in. (Original T-5; AF-4 is not in the use case — Open Question 2.) |
| TC-101 | BR-12.2 | Override succeeds but the TimeClock insert fails. | Clock in anyway. | No TimeClock. Override row is rolled back or kept as the use case decides (Open Question 10). |
| TC-102 | BR-9 (removed) | S's status is terminal (for example Cancelled) and `AllowsWorkItemExecution` = 0. | Clock in to WI. | Handled by BR-13 / BR-12 (service snippet + configured response), not a separate terminal-Service rule. (Replaces original T-6.) |
| TC-103 | MF-4 | — | Clock in to WI. | Success message is shown once and does not block the page. |

---

## **Mapping of the Use Case's Original Test Cases (Section 13)**

| Original | Covered by |
| ----- | ----- |
| T-1 Successful Clock In | TC-12 – TC-22, TC-27, TC-28 |
| T-2 Already clocked in | TC-32 – TC-36 |
| T-3 Permission denied | TC-01 – TC-04 |
| T-4 Invalid WorkItem | TC-05, TC-06 |
| T-5 Insert error | TC-100 |
| T-6 Terminal Service | TC-102 (BR-9 is struck out) |
| T-7 isManualEntry | TC-18, TC-19 |
| T-8 StartTimeUtc | TC-20, TC-21 |
| T-9 Single active TimeClock | TC-39 |
| T-10 PersonIDF | TC-16, TC-17 |
| T-11 Audit on WorkItem | TC-25, TC-26, TC-29 |
| T-12 Inaccessible WorkItem | TC-11 |

---

## **Open Questions for the Use Case Author**

1. **Missing scenarios.** MF-4 and the AFs call **Clock In Succeeded**, **Clock In Rejected — Active Session Exists**, **Clock In Permission Denied** and **Clock In Rejected — Invalid WorkItem**, but section 12 does not define them. What are their messages?
2. **AF-4 is missing.** T-5 links an insert error to AF-4, and the AF list jumps from AF-3 to AF-5.
3. **Invalid Project.** AF-3 covers an invalid WorkItem only. Which flow and scenario apply to an invalid ProjectID, or to a request with both or neither target (BR-4)?
4. **Two rule key names for the WI override.** BR-12.2.a uses `TASK.TimeClock.BlockedWorkItem`; AF-5 and BRD-1 use `BR.TASK.WorkItem.PreventClockInWhenBlocked`. Which is correct? BR-12.2.a and BR-12.2.b also say the same thing.
5. **Override Project scenario text.** Its Context and `BlockReasons` mention `AllowsWorkItemExecution` and "parent Service or Project", but BR-15 uses `AllowsDirectProjectTimeEntry` on the Project and Account. Should the text follow BR-15? BR-15 also says "the parent Project's" for the Project itself.
6. Is a soft-deleted WorkItem or Project an "existing" target under BR-5?
7. **Check order in MF-1.** Tests assume: permission → target → active session → eligibility. Is this order required (TC-03, TC-04, TC-36)?
8. BR-9 and BR-10 are struck out, but T-6 still tests a terminal Service. Is BR-13 (status `AllowsWorkItemExecution`) now the only check?
9. Is the setting read only when the target is blocked? If it cannot be resolved for an unblocked target, is Xeo staff still alerted (TC-98)?
10. If the override succeeds but the TimeClock insert fails, is the override row rolled back (TC-101)?
11. Under Warning Only, is the acknowledgement recorded anywhere (audit / activity)?
12. Does Project clock-in need its own permission or Project-level permission scope, or is `ClockIn&Out` enough?
