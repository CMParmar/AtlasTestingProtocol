# **Use Case: Resolve Effective Default Record**

URL:  https\://docs.google.com/document/d/1ziQlceSpW9CxgZvXYh3wV-PBhtO6AjQy6jNbX8cvBTM

**Goal:**  
 Ensure the system determines and returns the correct “default record” for a given list (from `ListRegistry`) using the precedence User → Account → Global, and enforces integrity when defaults are created or updated.

**Scope:**

* **In-scope:** Reading the effective default record; inserting/updating/deleting rows in `DefaultSelection`; validating `RowID` against the target list table; honoring precedence (User \> Account \> Global); ties and conflicts; cache behavior; audit hooks.

* **Out-of-scope:** UI for picking defaults, authorization UX, and management of list tables themselves; cross-tenant data access.

**Key Entities & Enums (grounding):**

* `DefaultSelection(DefaultSelectionID, AccountIDF, RowID, PersonIDF, SettingScopeIDF, ListRegistryIDF, …)`

* FK: `DefaultSelection` → `usysSettingScope(SettingScopeID)`

* FK: `DefaultSelection` → `usysListRegistry(ListRegistryID)`

* `usysSettingScope` seeded values: `Global`, `Account`, `User`

* `usysListRegistry` (enumerates list sources; seeded examples include `AccountRole`, `AccountStatus`; total \~40 planned)

---

## **Step-ID Legend**

| Step ID | Description |
| ----- | ----- |
| MF-1 | Client requests default for a specific list (`ListRegistry`) with optional context (User, Account). |
| MF-2 | System resolves effective default using precedence User → Account → Global. |
| MF-3 | System returns resolved `RowID` and provenance (which scope supplied it). |
| A1-1 | Insert new default: validate existence of `RowID` in target list table and write `DefaultSelection`. |
| A1-2 | Update default: validate, upsert behavior, and invalidate caches. |
| A2-1 | Conflict handling when multiple rows exist for the same scope. |
| A3-1 | No default found at any scope. |
| A4-1 | Stale/invalid default (referenced row deleted). |
| A5-1 | Cross-account access guardrails. |
| A6-1 | Bulk import of defaults with transactional validation. |
| A7-1 | Deleting a default. |
| A8-1 | Caching policy and cache busting. |

---

## **Main Flow (Happy Path)**

**MF-1 — Stimulus:** Client calls `GET /defaults/{listRegistryId}` with headers providing `UserID` and `AccountID`.  
 **System Response:** System identifies the requested list by `ListRegistryIDF` (from `usysListRegistry`) and loads context (`UserIDF`, `AccountIDF`).

**MF-2 — Stimulus:** System performs precedence resolution.  
 **System Response:**

1. Look for `DefaultSelection` with `SettingScopeIDF = User` and matching `PersonIDF/UserIDF` and `ListRegistryIDF`. If found, select it.

2. Else look for `SettingScopeIDF = Account` with matching `AccountIDF`.

3. Else look for `SettingScopeIDF = Global`.  
    `usysSettingScope` provides the defined scope values.

**MF-3 — Stimulus:** System finalizes the effective default.  
 **System Response:** Returns `200 OK` with `{ rowId, scope, listRegistryId, resolvedAtUtc }`. The response includes the `RowID` from `DefaultSelection` and the winning `SettingScopeIDF`.

---

## **Alternate / Exception Flows**

**A1-1 — Create default (any scope).**  
 **Stimulus:** Client calls `POST /defaults` with `{ listRegistryId, scope, rowId, userId?, accountId? }`.  
 **System Response:**

* Resolve target list table from `listRegistryId`.

* **Validation:** Verify `rowId` exists in the target list table before insert (hard requirement). If missing, respond `422 Unprocessable Entity` with `code="ROW_NOT_FOUND"`.

* Insert row into `DefaultSelection` with appropriate foreign keys (`AccountIDF`, `PersonIDF`, `SettingScopeIDF`, `ListRegistryIDF`).

**A1-2 — Update (upsert) default.**  
 **Stimulus:** Client calls `PUT /defaults` with the same payload shape as create.  
 **System Response:**

* Validate `rowId` exists.

* If a `DefaultSelection` already exists for the same `(listRegistryId, scope, userId?, accountId?)`, update `RowID`. Otherwise insert new.

* Return `200 OK` and invalidate caches for the `(listRegistryId, userId, accountId)` tuple.

**A2-1 — Conflict within a scope.**  
 **Stimulus:** System detects \>1 `DefaultSelection` rows for the same `(listRegistryId, scope, userId?, accountId?)`.  
 **System Response:**

* Apply deterministic tie-breaker: pick the most recently `DateCreated` (or `LastUpdated` if present).

* Log a corrective task to consolidate duplicates; return the winner and include a `warnings` array.

**A3-1 — No default available.**  
 **Stimulus:** No rows found at User, Account, or Global.  
 **System Response:** Return `204 No Content` (or `200` with `{ rowId: null, scope: null }`), plus `canSetDefault: true` metadata for UI affordance.

**A4-1 — Stale reference (row deleted).**  
 **Stimulus:** During resolution, the referenced `RowID` no longer exists in the target list table.  
 **System Response:**

* Mark the `DefaultSelection` row as invalid (soft-delete or corrective update) and continue precedence search (e.g., fall back from User to Account).

* Return the next valid default; include `warnings: ["User-scope default invalid; fell back to Account scope"]`.

**A5-1 — Cross-account guardrail.**  
 **Stimulus:** A `User` requests a default for an `Account` to which they do not belong.  
 **System Response:** Return `403 Forbidden`. No reads/writes performed.

**A6-1 — Bulk import.**  
 **Stimulus:** Admin uploads a CSV of defaults.  
 **System Response:**

* Validate each `rowId` exists in its mapped table.

* Perform transactional batches (e.g., 500 rows per transaction). On batch failure, return per-row errors.

* On success, return counts and a reconciliation report.

**A7-1 — Delete a default.**  
 **Stimulus:** Client calls `DELETE /defaults/{listRegistryId}?scope=…&userId?&accountId?`.  
 **System Response:**

* Delete matching `DefaultSelection` row(s).

* Invalidate caches.

* Next resolution will naturally fall back per precedence.

**A8-1 — Caching.**  
 **Stimulus:** High-traffic reads for defaults.  
 **System Response:**

* Cache the computed effective default keyed by `(listRegistryId, userId, accountId)`.

* Bust cache on insert/update/delete in `DefaultSelection` or when target list table changes the referenced row’s existence.

---

## **QA / Test Case Matrix**

| Step ID | Preconditions | Steps | Expected Results |
| ----- | ----- | ----- | ----- |
| MF-1 | Valid `listRegistryId`; user authenticated with `UserID`, `AccountID`. | Call `GET /defaults/{listRegistryId}`. | Request accepted; system loads context and proceeds to MF-2. |
| MF-2 | `DefaultSelection` has entries across scopes. | Observe resolution order. | User-scope takes precedence over Account, which takes precedence over Global. Correct `RowID` chosen. |
| MF-3 | A winning row exists. | Return response. | `200 OK` with `{ rowId, scope }`. |
| A1-1 | Target list table contains a row with the given `rowId`. | `POST /defaults` (User scope). | `201 Created`; `DefaultSelection` row written with FKs (`PersonIDF`, `ListRegistryIDF`, `SettingScopeIDF`). |
| A1-1 (neg) | Target list table lacks `rowId`. | `POST /defaults`. | `422`; no insert; error `ROW_NOT_FOUND`. |
| A1-2 | An existing default exists for same key. | `PUT /defaults` with a new `rowId`. | Upsert semantics; row updated; cache invalidated. |
| A2-1 | Two rows exist for the same `(list, scope, subject)`. | Read default. | Most recent wins; warning emitted; cleanup task created. |
| A3-1 | No rows in any scope. | Read default. | `204` or `{ rowId: null }`; `canSetDefault: true`. |
| A4-1 | Default references deleted `RowID`. | Read default. | System detects invalid; removes or flags; falls back to lower scope; warning included. |
| A5-1 | User not in `AccountID`. | Read or write default. | `403 Forbidden`. |
| A6-1 | Valid bulk CSV. | Import. | All rows validated; batched transactions; success summary. |
| A7-1 | Matching row exists. | Delete default. | Row deleted; cache invalidated. |
| A8-1 | Cache is warm. | Subsequent reads. | Reads served from cache; correctness preserved across writes via invalidation. |

---

## **Schema → Use Case Coverage Matrix**

| Schema Element | Where Covered |
| ----- | ----- |
| `DefaultSelection.DefaultSelectionID` | A1-1, A1-2, A7-1 (create/update/delete lifecycle). |
| `DefaultSelection.AccountIDF` | MF-2 (Account-scope resolution), A1-1/A1-2 (writes). |
| `DefaultSelection.PersonIDF` | MF-2 (User-scope resolution), A1-1/A1-2. |
| `DefaultSelection.RowID` | MF-3 (return), A1-1/A1-2 (validate/write), A4-1 (stale). |
| `DefaultSelection.SettingScopeIDF` | MF-2 precedence, FKs to `usysSettingScope`. |
| `DefaultSelection.ListRegistryIDF` | MF-1/MF-3 scoping; FK to `usysListRegistry`. |
| `usysSettingScope(Global, Account, User)` | Precedence rules MF-2. |
| `usysListRegistry` | Identifies list sources across \~40 enumerations; examples seeded. MF-1, A1-1. |
| `DateCreated/LastUpdated` | A2-1 tie-breaker logic. |

## Proposed SettingKey

| SrNo | OriginalKeyInUseCase | KeyName | DataTypeName | SettingLocationName | ModuleCode | AllowGlobal | AllowAccount | AllowProject | AllowUser | Description | UseCaseStep | SettingValue |
| ----- | ----- | ----- | ----- | ----- | ----- | ----- | ----- | ----- | ----- | ----- | ----- | ----- |
| 1 | *(none)* | SETT.DefaultSelection.BulkImportBatchSize | int | Local | SETT | 1 | 0 | 0 | 0 | Maximum number of `DefaultSelection` rows to process per transaction when importing defaults in bulk. | A6-1 | *(empty)* |

---

### Permissions \- New Section (62203 Resolve Effective Default Record)

| OriginalPermissionReference | ProposedPermissionCode | ModuleCode | Entity | Action | Description | Notes |
| :---- | :---- | :---- | :---- | :---- | :---- | :---- |
| A1-1/A1-2/A7-1 – Creating, updating, or deleting DefaultSelection rows | SET.SETT.DefaultSelection.Update | SETT | DefaultSelection | Update | Allows administrators to manage DefaultSelection records across User, Account, and Global scopes (create, update, delete). | New permission introduced for this use case. |

