# **Use Case: Reset Password via Email Token**

## **Goal**

Allow a Stratym user who has forgotten their password to securely reset it without administrator assistance by requesting a reset link via their email and then completing the process with MFA (TOTP) before setting a new password.

## **Permission Required**

None.  
 Password reset is available to any valid account but requires proof via email token and TOTP.

## **Relevant BCMs**

* **AUTH \> Authentication \> Security Event BCM**

## **Relevant Settings (Global Scope)**

**A. Token Settings**

* `AUTH.PasswordResetTokenExpiryMinutes` (int, default 15\) – Token lifetime in minutes.

* ~~`AUTH.PasswordResetTokenMaxUses` (int, default 1\) – Maximum uses per token.~~  
  NOT SUPPORTED

* `AUTH.PasswordResetRequestThrottleMinutes` (int, default 5\) – Minimum wait before another request.

**B. Password Policy Settings**

* `AUTH.PasswordPolicyJson` (json) – Password complexity rules (validated in Create User use case).

**C. Logging & Retention**

* `AUTH.PasswordResetLogRetentionDays` (int, default 365\) – Retention period for reset records.

**D. Authentication Settings**

* `AUTH.SignInFailedAttemptsLimit` (int, default 5\) – Maximum number of failed password/TOTP attempts allowed.

**E. Support Contact Settings**

* `SETT.SupportContactUrl` / `SETT.SupportContactEmail`

## **Language**

* **Reset Token**: Single-use, time-limited URL sent via email.

* **MFA**: Requires TOTP in addition to reset token.

* **TOTP**: Time-based one-time password from authenticator app.

* **Throttle**: Waiting period enforced between reset requests.

## **Scope**

**In Scope**

* Reset via email token delivery.

* Enforcement of expiry, single-use, and throttle.

* MFA (TOTP) challenge.

* Logging to `SecurityEventLog` and `PasswordResetRequest`.

* Support contact messaging.

**Out of Scope**

* Password policy validation details (delegated to Create User use case).

* SMS resets.

* Admin-initiated resets.

* API authentication.

---

## **Main Flow (Happy Path)**

**MF-1**

* **Stimulus**: User clicks “Forgot password?” on Sign In page.

* **System Response**: Prompts for email.  If the user types their email address into the control on the sign in page, then clicks the link to reset password, the system must preserve the email address that was typed in so that the user does not need to retype it.

**MF-2**

* **Stimulus**: User enters email.

* **System Response**:

  * Validates email format.

  * If format is valid and email exists in DB:

    * Inserts row into `PasswordResetRequest` (with token, expiry, throttle start).

    * Inserts `SecurityEventLog` with `EventType = PasswordResetRequested`.

    * Sends reset email (containing token).

  * Displays:   “If an account exists for that email, a password reset link has been sent.”

**MF-3**

* **Stimulus**: User clicks reset link in email.

* **System Response**:

  * Validates token.

  * If valid, not expired, and unused:

    * Updates `PasswordResetRequest.ResetTokenConsumedUtc`.

    * System invokes [62302 TOTP Authentication ](https://docs.google.com/document/d/1ORS89rxBAbcBzVAXzb9wvmaAEeFBhPUZYNrXsdFr5YE/edit?tab=t.0#heading=h.uwvnnbvmpzg1)

**MF-4**

* **Stimulus**: User passes TOTP authentication.

* **System Response**: Prompts for new password.

**MF-5**

* **Stimulus**: User enters new password.

* **System Response**:  System invokes [62318 Set Password](https://docs.google.com/document/d/1Fpth5aGLdDemYYm_51Kn-Ba_SI_rjieOs-UB8L0KUww/edit?tab=t.0)

  * If valid:

    * Updates `PasswordResetRequest.wasSuccessful = 1`.

    * Inserts `SecurityEventLog` with `EventType = PasswordResetCompleted`.

    * Displays:

       “Your password has been reset successfully.”

    * **Redirects user to sign-in page**. User must log in with the new password to access the application.

---

## **Alternate / Exception Flows**

**AF-1 Invalid Email Format**

* **Response**: `"The email address is not in a valid format."`

* **Effect**: No DB lookup, no log, no `PasswordResetRequest`.

**AF-2 Throttle on Reset Request**

* **Response**: `"A reset request was recently submitted. You may request another after {X:MM:SS} minutes."`

* **Effect**: No new `PasswordResetRequest`.

* Insert `SecurityEventLog` with `EventType = PasswordResetFailed`, `FailureReason = "Throttle limit exceeded"`.

**AF-3 Email Not Found**

* **Condition**: Email valid format but not in DB.

* **Response**: Same as MF-2.

* **Effect**: No `PasswordResetRequest`.

* Insert `SecurityEventLog` with `EventType = PasswordResetFailed`, `FailureReason = "Email not found"`.

**AF-4 Expired Token**

* **Response**: `"This password reset link has expired. Please request a new one."`

* **Effect**: Update `PasswordResetRequest.wasSuccessful = 0`.

* Insert `SecurityEventLog` with `EventType = PasswordResetFailed`, `FailureReason = "Expired token"`.

**AF-5 Invalid or Missing Token**

* **Response**: `"This password reset link is invalid. Please request a new one."`

* **Effect**: Update `PasswordResetRequest.wasSuccessful = 0`.

* Insert `SecurityEventLog` with `EventType = PasswordResetFailed`, `FailureReason = "Invalid or missing token"`.

**AF-6 Invalid TOTP**

* **Response**: `"Verification code is invalid or expired. Please try again."`

* **Effect**: Insert `SecurityEventLog` with `EventType = PasswordResetFailed`, `FailureReason = "Invalid TOTP"`.

* User may retry until reaching the limit defined by `AUTH.SignInFailedAttemptsLimit`.

**AF-6b Too Many Invalid TOTPs**

* **Condition**: User exceeds `AUTH.SignInFailedAttemptsLimit`.

* **Response**: `"Too many invalid verification attempts. Please request a new password reset link."`

* **Effect**: Update `PasswordResetRequest.wasSuccessful = 0`; invalidate token.

* Insert `SecurityEventLog` with `EventType = PasswordResetFailed`, `FailureReason = "Exceeded TOTP attempts"`.

**AF-7 Weak Password**

* **Response**: `"Your password does not meet the complexity requirements."`

* **Effect**: User remains on password entry step.

* **No log entry**. User may retry until compliant password is entered.

**AF-8 System Error**

* **Response**: `"We’re sorry, something went wrong. Please try again later."` \+ Support contact message.

* **Effect**: Update `PasswordResetRequest.wasSuccessful = 0`.

* Insert `SecurityEventLog` with `EventType = PasswordResetFailed`, `FailureReason = "System error"`.

---

## **Error Handling Reference**

From Stratym Error Code Catalog:

* `VAL-001` Invalid field value (invalid email, weak password).

* `VAL-002` Missing required field (email, password).

* `AUTH-002` Token expired.

* `AUTH-004` Missing token.

* `AUTH-001` Invalid token (reset link invalid, TOTP invalid).

* `SYS-001` Unexpected error.

---

## **QA / Test Case Matrix**

| Step ID | Preconditions | Steps | Expected Result |
| ----- | ----- | ----- | ----- |
| MF-2 | Valid account exists | Enter email and submit | `PasswordResetRequest` inserted; SecurityEventLog PasswordResetRequested; reset email sent |
| AF-3 | Valid format, no account | Enter email | No `PasswordResetRequest`; SecurityEventLog PasswordResetFailed (FailureReason \= Email not found); generic message shown |
| AF-1 | Invalid format | Enter “abc@” | Inline error; no log record |
| MF-3 | Token valid | Click reset link | `ResetTokenConsumedUtc` updated; prompt for TOTP |
| AF-4 | Token expired | Click reset link after expiry | `wasSuccessful = 0`; SecurityEventLog PasswordResetFailed (FailureReason \= Expired token) |
| AF-5 | Token invalid/missing | Use altered link | `wasSuccessful = 0`; SecurityEventLog PasswordResetFailed (FailureReason \= Invalid or missing token) |
| MF-4 | Valid TOTP | Enter code | Prompt for new password |
| AF-6 | Invalid TOTP | Enter wrong code | SecurityEventLog PasswordResetFailed (FailureReason \= Invalid TOTP); user may retry |
| AF-6b | Too many invalid TOTPs | Exceed `AUTH.SignInFailedAttemptsLimit` | `wasSuccessful = 0`; SecurityEventLog PasswordResetFailed (FailureReason \= Exceeded TOTP attempts); token invalidated |
| MF-5 | Strong password | Enter new password | Password updated; `wasSuccessful = 1`; SecurityEventLog PasswordResetCompleted; redirect to sign-in |
| AF-7 | Weak password | Enter noncompliant password | Error message only; no log; user may retry |
| AF-2 | Throttle window | Submit reset again | No new request; SecurityEventLog PasswordResetFailed (FailureReason \= Throttle limit exceeded) |
| AF-8 | System error | Attempt reset during outage | `wasSuccessful = 0`; SecurityEventLog PasswordResetFailed (FailureReason \= System error) |

---

## **Schema → Use Case Coverage Matrix**

* **PasswordResetRequest**

  * `Insert` → MF-2

  * `ResetTokenConsumedUtc` → MF-3

  * `wasSuccessful = 1` → MF-5

  * `wasSuccessful = 0` → AF-2–AF-8, AF-3, AF-6b

* **SecurityEventLog**

  * `Insert: PasswordResetRequested` → MF-2

  * `Insert: PasswordResetCompleted` → MF-5

  * `Insert: PasswordResetFailed` (with FailureReason) → AF-2–AF-8, AF-3, AF-6b

* **AspNetUsers**

  * `PasswordHash` → MF-5

  * `TwoFactorEnabled` → MF-4

* **TOTPProvider**

  * Used for validation in MF-4 / AF-6

## **Citations**

* **Error Codes**: Stratym Error Code Catalog

* **External References**:

  * [NIST SP 800-63B §5.1.1.2 – Reset secrets must be time-limited, single-use](https://pages.nist.gov/800-63-3/sp800-63b.html)

  * [OWASP ASVS 4.0 V2.1.7 – Password reset must require MFA](https://owasp.org/www-project-application-security-verification-standard/)

---

## **Compliance Appendix**

### **NIST SP 800-63B (Digital Identity Guidelines)**

| Requirement | Reference | Satisfaction in Use Case |
| ----- | ----- | ----- |
| **§5.1.1.2 – Password reset tokens must be time-limited** | AUTH.PasswordResetTokenExpiryMinutes | MF-2 issues token, AF-4 enforces expiry (default 15 minutes). |
| **§5.1.1.2 – Password reset tokens must be single-use** | AUTH.PasswordResetTokenMaxUses | MF-3 validates token; once consumed, marked in `PasswordResetRequest.ResetTokenConsumedUtc`. |
| **§5.1.1.2 – Password reset requires separate authentication factor** | MFA with TOTP | MF-4 requires valid TOTP before password entry. |
| **§5.1.1.2 – User must authenticate again after reset** | MF-5 | User redirected to sign-in page and must authenticate with new password. |

---

### **OWASP ASVS 4.0**

| Requirement | Reference | Satisfaction in Use Case |
| ----- | ----- | ----- |
| **V2.1.7 – Password reset must require MFA** | MFA (TOTP) | MF-4 requires TOTP before password reset. |
| **V2.1.8 – Password reset links must expire after a short period** | AUTH.PasswordResetTokenExpiryMinutes | AF-4 Expired Token flow. |
| **V2.1.9 – Password reset tokens must be single-use** | AUTH.PasswordResetTokenMaxUses | MF-3 updates `ResetTokenConsumedUtc`. |
| **V2.1.10 – Applications must require re-authentication after reset** | MF-5 | Redirects user to sign-in after reset. |
| **V2.1.12 – Applications must not disclose whether an account exists** | AF-3 | User-facing message is generic; `Email not found` logged internally only. |
| **V2.2 – Account lockout / throttling after repeated failures** | AUTH.PasswordResetRequestThrottleMinutes, AUTH.SignInFailedAttemptsLimit | AF-2 throttles reset requests; AF-6b enforces max failed TOTP attempts. |

---

## **Settings Insert Statements**

INSERT INTO SettingKey  
    (KeyName, AllowGlobal, AllowAccount, AllowProject, AllowUser, DataTypeIDF, SettingLocationIDF, SignInIDF)  
VALUES  
('PasswordResetTokenExpiryMinutes', 1, 0, 0, 0, 7, 2, NULL),  
('PasswordResetTokenMaxUses', 1, 0, 0, 0, 7, 2, NULL),  
('PasswordResetRequestThrottleMinutes', 1, 0, 0, 0, 7, 2, NULL),  
('PasswordResetLogRetentionDays', 1, 0, 0, 0, 7, 2, NULL),  
('PasswordPolicyJson', 1, 0, 0, 0, 10, 2, NULL);  
GO

INSERT INTO Setting (SettingValue, SettingKeyIDF, SettingScopeIDF, AccountIDF, ProjectIDF, UserIDF, SignInIDF)  
SELECT '15', SettingKeyID, 2, NULL, NULL, NULL, NULL  
FROM SettingKey WHERE KeyName \= 'PasswordResetTokenExpiryMinutes'  
UNION ALL  
SELECT '1', SettingKeyID, 2, NULL, NULL, NULL, NULL  
FROM SettingKey WHERE KeyName \= 'PasswordResetTokenMaxUses'  
UNION ALL  
SELECT '5', SettingKeyID, 2, NULL, NULL, NULL, NULL  
FROM SettingKey WHERE KeyName \= 'PasswordResetRequestThrottleMinutes'  
UNION ALL  
SELECT '365', SettingKeyID, 2, NULL, NULL, NULL, NULL  
FROM SettingKey WHERE KeyName \= 'PasswordResetLogRetentionDays'

### Proposed SettingKey

| OriginalKeyInUseCase | KeyName (Corrected per Naming Convention) | ModuleCode | DataType | SettingLocation | AllowGlobal | AllowAccount | AllowProject | AllowUser | DefaultValue | Description / Rationale |
| ----- | ----- | ----- | ----- | ----- | ----- | ----- | ----- | ----- | ----- | ----- |
| PasswordResetTokenExpiryMinutes | **AUTH.PasswordResetTokenExpiryMinutes** | AUTH | int | Local | Yes | No | No | No | 15 | Lifetime of a reset token in minutes; owned by Authorization. |
| PasswordResetTokenMaxUses | **AUTH.PasswordResetTokenMaxUses** | AUTH | int | Local | Yes | No | No | No | 1 | Number of times a token can be used. |
| PasswordResetRequestThrottleMinutes | **AUTH.PasswordResetRequestThrottleMinutes** | AUTH | int | Local | Yes | No | No | No | 5 | Throttle window to request another reset. |
| PasswordResetLogRetentionDays | **AUTH.PasswordResetLogRetentionDays** | AUTH | int | Local | Yes | No | No | No | 365 | Audit retention for password reset events (days). |

---

### Permissions \- New Section (62286 Reset Password via Email Token)

| OriginalPermissionReference | ProposedPermissionCode | ModuleCode | Entity | Action | Description | Notes |
| :---- | :---- | :---- | :---- | :---- | :---- | :---- |

*Self-service password resets rely on possession of the email token plus MFA; no Stratym permission record is required.*