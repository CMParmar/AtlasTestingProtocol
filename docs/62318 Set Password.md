# **Use Case: Set Password**

## **Goal**

Allow a user to set or update their password in a secure and consistent manner, ensuring compliance with NIST 800-63B and CIS recommendations.

## **Relevant BCMs**

* **Identity Provider BCM** – governs user authentication credentials.

* **Security Event BCM** – records successful password changes.

## **Permission Required**

Permission is governed by the parent use case that invokes "Set Password" (e.g., `User:Create`, `User:Reset`, `User:Update`).  
 "Set Password" itself does not require a separate permission code.

## **Relevant Settings**

* `SET.AUTH.PasswordPolicyJson` (Global) – serialized rules for password length, entropy, blocklist, and rotation.  This json will contain values specifying:  
     
  * ~~`PasswordMinLength` (int) – minimum password length (default: 14).~~  
  * The minimum password length will be set on the AspNetRoles table.  Each user will be required to set a password at least as long as their most restrictive (max length) role.  

  * `SET.AUTH.PasswordMaxLength` (int) – maximum password length (default: 64).

  * `SET.AUTH.PasswordBlocklistEnabled` (bit) – whether to reject common/compromised passwords.  (default true)  
  * ~~`EnforcePasswordHistory` (bit) \- determines whether reuse of previous passwords is allowed.  (default true)~~  
  * ~~`AUTH.EnforcePasswordHistoryCount` (int) \- determines how many previous passwords should be evaluated.  (default 24\)~~  
  * Note:  This standard does not support requiring a special character, capital letter, number, etc, as these rules are discouraged in the security standards.  We will only support the settings above.  

## **Language**

* **Sign in email** – email address used for authentication.

* **Blocklist** – curated list of disallowed passwords (e.g., “123456”, “qwerty”).

* **Entropy** – measure of password complexity and unpredictability.

## **Scope**

**In scope**

* Validation of password against configured standards.

* Storing password hash upon success.

* Logging successful password set/reset events.

**Out of scope**

* How the password entry UI is rendered.

* Distribution of reset tokens or links (covered by other use cases).

* User reauthentication before sensitive changes (handled elsewhere).

---

## **Main Flow (Happy Path)**

**MF-1**  
 Stimulus: User submits a password.  The user may paste the password into the interface.    
 System Response: Loads `AUTH.PasswordPolicyJson` and enforces configured rules.

**MF-2**  
 System validates password length:

* Rejects if shorter than `max(AspNetRoles.MinimumPasswordLength)` considering all the roles to which the user is assigned.  

* Rejects if longer than `[AUTH.PasswordMaxLength]`.

**MF-3**  
 System checks password does not contain:

* Login email.  
* Any of the user’s name field (first, last, middle, display)


**MF-4**  
 If `[PasswordBlocklistEnabled]` \= true, the system compares the password to the known compromised/common password list.  

This list will be stored in the ProhibitedPassword table.  A ‘Pepper’ secret (like salt, but unlike salt, the same pepper value is used for every prohibited password in the table) is stored in a Key Vault.  The code will retrieve the pepper from the key vault, combine it with the user’s password, hash the combined value, and compare against the prohibitedPassword record to determine if there is a match.  .  

* On match: reject with friendly message.

**MF-5**  
 On success:

* System salts and hashes password with approved algorithm.

* Stores hash in user credential record.

* Logs event in Security Event log with type `PasswordSet`.  
* Emails user confirming that the password was set or updated depending on the scenario.

* Returns control to invoking use case.

---

## **Alternate / Exception Flows**

**AF-1 (Too Short)**  
 Stimulus: User submits password shorter than `[PasswordMinLength]`.  
 System Response: Reject with `"Password must be at least [PasswordMinLength] characters.  Please try again."`

**AF-2 (Too Long)**  
 Stimulus: User submits password longer than `[AUTH.PasswordMaxLength]`.  
 System Response: Reject with `"Password must be no more than [AUTH.PasswordMaxLength] characters. Please try again."`

**AF-3 (Contains Disallowed Info)**  
 Stimulus: User submits password containing login email, display name, or company name.  
 System Response: Reject with `"Password cannot contain your email or name, or phone number."  (Note, we are not enforcing the phone number rule, but showing this in the message makes the message more vague, and thus more in compliance with standards.)`  

**AF-4 (Blocklist Match)**  
 Stimulus: Password matches known compromised/common list.  
 System Response: Reject with `"Password is too common — please choose a stronger one."`

---

## **QA / Test Case Matrix**

| Preconditions | Steps | Expected Results |
| ----- | ----- | ----- |
| User is at password entry screen | Enter password shorter than `[PasswordMinLength]` | System rejects with `VAL-003` and message `"Password must be at least X characters."` |
| User is at password entry screen | Enter password longer than `[AUTH.PasswordMaxLength]` | System rejects with `VAL-003` and message `"Password must be no more than X characters."` |
| User is at password entry screen | Enter password containing login email or display name | System rejects with `VAL-001` and message `"Password cannot contain your login email, name, or company name."` |
| `[PasswordBlocklistEnabled]` \= true | Enter password “123456” | System rejects with `VAL-001` and message `"Password is too common — please choose a stronger one."` |
| Entropy threshold \= 40 | Enter password “abcdefghi” | System rejects with `VAL-001` and message `"Password is too weak — please add more characters or variety."` |
| All policy checks pass | Enter password “L0ng\&Un1qu3\$Password” | System hashes and stores password, logs `PasswordChanged` event, and invokes success path of parent use case |

## Settings \- New Section (62318 Set Password)

| OriginalKeyInUseCase | KeyName (Corrected per Naming Convention) | ModuleCode | DataType | SettingLocation | DefaultValue | Description / Rationale |
| :---- | :---- | :---- | :---- | :---- | :---- | :---- |
| PasswordPolicyJson | AUTH.PasswordPolicyJson | AUTH | json | Local | NULL | Serialized password policy that defines max length, blocklist behavior, and rotation flags. |
| PasswordMaxLength | AUTH.PasswordMaxLength | AUTH | int | Local | 64 | Maximum password length enforced when users set or update passwords. |
| PasswordBlocklistEnabled | AUTH.PasswordBlocklistEnabled | AUTH | bit | Local | 1 | Enables checking passwords against the ProhibitedPassword list. |
| EnforcePasswordHistory | AUTH.EnforcePasswordHistory | AUTH | bit | Local | 1 | Determines whether reuse of previous passwords is disallowed. |
| EnforcePasswordHistoryCount | AUTH.EnforcePasswordHistoryCount | AUTH | int | Local | 24 | Number of previous passwords to compare against when enforcing history. |

