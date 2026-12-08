/**
 * Use case 62316 - Manage User Access (Person -> Actions -> "Access & Roles" -> /Person/ManageAccess/{id}).
 * Texts and ids were captured from the live sandbox. Target = the dedicated test user RESET_TARGET_PERSON_ID (594, jack sparrow).
 * Every test is NON-DESTRUCTIVE: it stops at the confirmation dialog and presses Back / Cancel, so nothing is saved
 * (applying a change needs TOTP re-authentication; Revoke / Update confirmations are never confirmed).
 */
const MODULE = 'Manage User Access';

const ROUTE = Object.freeze({
  manageAccess: id => `/Person/ManageAccess/${id}`,
  updateUser: id => `/Person/UpdateUser/${id}`,
  revokeAccess: id => `/Person/RevokeAccess/${id}`,
});

const TEXT = {
  headingPrefix: 'Manage Access:',
  userTypeHelp: /Currently this user is a\s+(Staff|Customer)\s+user\. You may change them to a\s+(Staff|Customer)\s+user\./i,
  invalidEmail: 'This is not a valid email. Please try again.',     // VAL-001 (AF-2)
  noRoles: 'Please select at least one role.',                      // VAL-002 (AF-3)
  confirmTitle: 'Confirm changes',                                  // MF-4
  confirmIntro: /You are about to update this person's\s+access details/i,
  notifyUser: 'Notify user about changes',
  partyTypeTitle: /^Change to (Staff|Customer)\?$/,                 // Confirm Party Type Change scenario
  partyTypeMessage: 'This changes the type of access this person has. Their roles will need to be reviewed after the change.',
  revokeTitle: /Confirm Access Revocation for/i,
  revokeWarning: /Revoking access will block this person from signing in\./i,
  revokeMessage: 'Are you sure you want to revoke all access for this user? They will no longer be able to log into the system.',
};

// Roles / staff roles the sandbox offers on /Person/UpdateUser/{id}
const SECURITY_ROLES_STAFF = ['Admin', 'Billing', 'Billing Admin', 'Staff', 'Super Admin', 'User'];
const STAFF_ROLES = ['AI Engineer', 'Architect', 'Client Success', 'DBA', 'Deployment Manager', 'Developer', 'Project Manager', 'QA Reviewer', 'Tester', 'UI Designer'];

const invalidEmails = ['not-an-email', 'user@', '@example.com', 'user name@example.com'];

const cases = {
  menu: {
    id: 'TC_MUA_001', severity: 'critical',
    name: 'Manage Access offers the four access options',
    description: 'Verify Manage Access shows Update User Type, Update Email & Roles, Reset Access and Revoke Access (MF-1).',
    condition: 'Admin signed in; target person has user access.',
    expected: '"Manage Access: <name>" with Update User Type, Update Email & Roles, Reset Access and Revoke Access.',
  },
  userTypeHelp: {
    id: 'TC_MUA_002', severity: 'normal',
    name: 'Update User Type shows the current and the new user type',
    description: 'Verify the help text under Update User Type names the current party type and the opposite one (MF-1).',
    condition: 'Admin signed in; target is a Staff or Customer user.',
    expected: '"Currently this user is a [PartyType] user. You may change them to a [PartyType] user." with two different types.',
  },
  viaActions: {
    id: 'TC_MUA_003', severity: 'normal',
    name: 'Manage Access opens from the Person Actions menu',
    description: 'Verify Person -> Actions -> Access & Roles opens /Person/ManageAccess/{id} (MF-1 entry point).',
    condition: 'Admin has AUTH.User.Update.',
    expected: 'The Manage Access page of the same person opens.',
  },
  formFields: {
    id: 'TC_MUA_004', severity: 'critical',
    name: 'Update Email & Roles shows the sign-in email, security roles and staff roles',
    description: 'Verify the form shows the current sign-in email, the security roles and, for a Staff user, the Staff Roles section (MF-3).',
    condition: 'Target is a Staff user.',
    expected: 'Sign In Email pre-filled; Security Roles list; Staff Roles list with 10 roles; Continue and Go to Person Details.',
  },
  rolesMatchPartyType: {
    id: 'TC_MUA_005', severity: 'normal',
    name: 'Only the security roles that match the Staff party type are listed',
    description: 'Verify the Security Roles list contains only roles of the user\'s party type (MF-3).',
    condition: 'Target is a Staff user.',
    expected: `Security roles: ${SECURITY_ROLES_STAFF.join(', ')}.`,
  },
  invalidEmail: {
    id: 'TC_MUA_006', type: 'Negative', severity: 'critical',
    name: 'Invalid sign-in email is rejected (VAL-001)',
    description: 'Verify an email with an invalid format shows the inline error and the confirmation is not shown (AF-2).',
    condition: 'Update Email & Roles open.',
    expected: `"${TEXT.invalidEmail}" is shown inline; no confirmation dialog.`,
  },
  emptyEmail: {
    id: 'TC_MUA_007', type: 'Negative', severity: 'normal',
    name: 'Empty sign-in email is rejected',
    description: 'Verify clearing the sign-in email and clicking Continue does not reach the confirmation (AF-2).',
    condition: 'Update Email & Roles open.',
    expected: 'An email error is shown; no confirmation dialog.',
  },
  noRoles: {
    id: 'TC_MUA_008', type: 'Negative', severity: 'critical',
    name: 'No security role selected is rejected (VAL-002)',
    description: 'Verify unticking every security role shows the inline error and no confirmation (AF-3).',
    condition: 'Update Email & Roles open.',
    expected: `"${TEXT.noRoles}" is shown inline; no confirmation dialog.`,
  },
  confirmSummary: {
    id: 'TC_MUA_009', severity: 'critical',
    name: 'Continue shows a read-only summary of the proposed changes',
    description: 'Verify changing one staff role and clicking Continue shows the Confirm changes summary with Confirm and Back (MF-4). The change is not confirmed.',
    condition: 'Update Email & Roles open; a staff role was ticked.',
    expected: '"Confirm changes" dialog describing the staff role change, "Notify user about changes" ticked, Confirm and Back offered.',
  },
  backKeepsNothing: {
    id: 'TC_MUA_010', type: 'Negative', severity: 'critical',
    name: 'Back on the summary saves nothing',
    description: 'Verify Back closes the summary and a reload shows the original roles (MF-4 Back, no changes saved before MF-6).',
    condition: 'Summary dialog open for a staff role change.',
    expected: 'The dialog closes; after reload the staff role is still unticked.',
  },
  staffRoleNoValidation: {
    id: 'TC_MUA_011', severity: 'normal',
    name: 'A Staff user may have no staff role',
    description: 'Verify unticking every staff role is accepted and reaches the confirmation (staff roles are not validated, MF-3). Not confirmed.',
    condition: 'Target is a Staff user with staff roles.',
    expected: 'The "Confirm changes" summary is shown with a staff role removal; no error.',
  },
  partyTypeDialog: {
    id: 'TC_MUA_012', severity: 'critical',
    name: 'Update User Type asks to confirm the change to the other party type',
    description: 'Verify Update User Type, selecting the other party type and Continue opens "Change to [New type]?" with Cancel (Confirm Party Type Change scenario).',
    condition: 'Target is a Staff user.',
    expected: `"Change to Customer?" with "${TEXT.partyTypeMessage}", Change to Customer and Cancel.`,
  },
  partyTypeCancel: {
    id: 'TC_MUA_013', type: 'Negative', severity: 'normal',
    name: 'Cancel on the party type dialog leaves the user type unchanged',
    description: 'Verify Cancel closes the dialog without changing the type (Confirm Party Type Change - Cancel).',
    condition: 'Party type dialog open.',
    expected: 'The dialog closes; Manage Access still shows the user as Staff.',
  },
  revokeConfirm: {
    id: 'TC_MUA_014', severity: 'critical',
    name: 'Revoke Access asks for confirmation',
    description: 'Verify Revoke Access shows the warning and, on click, a confirmation dialog with Revoke Access and Cancel. Not confirmed.',
    condition: 'Target account is enabled.',
    expected: `Warning "Revoking access will block this person from signing in." and a "Confirm Access Revocation for <name>" dialog.`,
  },
  revokeCancel: {
    id: 'TC_MUA_015', type: 'Negative', severity: 'critical',
    name: 'Cancel on the revoke dialog keeps the account enabled',
    description: 'Verify Cancel closes the revoke dialog and Manage Access still offers Revoke Access.',
    condition: 'Revoke confirmation open.',
    expected: 'The dialog closes; Revoke Access (not Restore Access) is still offered.',
  },
  goToPerson: {
    id: 'TC_MUA_016', severity: 'minor',
    name: 'Go to Person Details returns to the person record',
    description: 'Verify Go to Person Details on Update Email & Roles opens /Person/Edit/{id}.',
    condition: 'Update Email & Roles open.',
    expected: 'The Person page of the same person opens.',
  },
};

module.exports = { MODULE, ROUTE, TEXT, SECURITY_ROLES_STAFF, STAFF_ROLES, invalidEmails, cases };
