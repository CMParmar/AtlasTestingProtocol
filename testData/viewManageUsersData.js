/**
 * Use case 62332 - View and Manage Users (Settings -> Security -> Users, /Setting/UserList).
 * Texts, ids and behaviour were captured from the live sandbox. Every test is READ-ONLY: it filters, searches, sorts and
 * navigates, but never changes a user (Manage Access is only opened; Create User stops at the dialog / Create Person page).
 */
const MODULE = 'View and Manage Users';

const ROUTE = Object.freeze({
  userList: '/Setting/UserList',
  createPerson: '/Person/Create',
  personEdit: /\/Person\/Edit\/\d+(?:[/?#]|$)/,
  manageAccess: /\/Person\/ManageAccess\/\d+(?:[/?#]|$)/,
});

const TEXT = {
  heading: 'Users',
  columns: ['Name', 'Email', 'Status', 'Security Role', 'Staff Role'],
  resultsLabel: /^Results:\s*\d+$/,
  searchPlaceholder: 'Search user',
  statusOptions: ['All', 'Active', 'Inactive'], // order and texts of the live sandbox (default selected: All)
  active: 'Active',
  inactive: 'Inactive',
  noResults: 'No users match your search.',
  createDialogTitle: 'Create User',
  createDialogMessage: "If the person is already in the system, load their record and select 'Grant Access' from the 'Actions' menu. Otherwise, you can add the person now.",
  manageAccessHeadingPrefix: 'Manage Access:',
  actionManageAccess: 'Manage Access',
  createPersonTitle: 'Create Person',
};

// <select id="userStatusFilter"> option values
const STATUS = Object.freeze({ active: 'active', inactive: 'in active', all: 'all' });

const DEFAULT_PAGE_SIZE = 10;

const cases = {
  menuEntry: {
    id: 'TC_VMU_001', severity: 'critical',
    name: 'Settings opens the Users list',
    description: 'Verify the Settings entry of the side menu opens the Users screen (/Setting/UserList) for a user with User:List (MF-1, MF-2).',
    condition: 'Admin signed in with User:List.',
    expected: 'The Settings page opens on Security -> Users, with the heading "Users" and the Users item highlighted.',
  },
  defaultFilter: {
    id: 'TC_VMU_002', severity: 'critical',
    name: 'Users list defaults to Active users',
    description: 'Verify the Status filter is "Active" on load and only active users are listed (MF-2).',
    condition: 'Users screen opened fresh.',
    expected: 'Status filter = Active; every listed user has the status "Active".',
  },
  columns: {
    id: 'TC_VMU_003', severity: 'normal',
    name: 'Users list shows the user columns',
    description: 'Verify the table columns Name, Email, Status, Security Role and Staff Role plus the row action column (MF-3).',
    condition: 'Users screen opened.',
    expected: `Column headers: ${TEXT.columns.join(', ')}.`,
  },
  rowContent: {
    id: 'TC_VMU_004', severity: 'critical',
    name: 'Each user row shows name, email, status and actions',
    description: 'Verify a user row shows a linked name, the sign-in email, a status badge and the row actions button (MF-3).',
    condition: 'At least one active user exists.',
    expected: 'Name link to /Person/Edit/{id}; email containing "@"; status badge "Active"; actions (three dots) button.',
  },
  resultsCount: {
    id: 'TC_VMU_005', severity: 'normal',
    name: 'Results count matches the number of listed users',
    description: 'Verify "Results: n" equals the number of users in the list when all rows are shown (MF-3).',
    condition: 'Users screen opened; Rows per page = All.',
    expected: 'The number in "Results: n" equals the number of table rows.',
  },
  personLink: {
    id: 'TC_VMU_006', severity: 'critical',
    name: 'The user name opens the linked Person record',
    description: 'Verify selecting the name of a user opens that person\'s detail page (MF-4).',
    condition: 'Users list shows the signed-in admin.',
    expected: 'The Person page (/Person/Edit/{id}) of the same person opens.',
  },
  filterInactive: {
    id: 'TC_VMU_007', severity: 'critical',
    name: 'Status filter "In active" lists only inactive users',
    description: 'Verify choosing Status = In active lists only users whose account is disabled (MF-2, Inactive User).',
    condition: 'Users screen opened.',
    expected: 'Every listed user has the status "In active"; the Results count changes.',
  },
  filterAll: {
    id: 'TC_VMU_008', severity: 'normal',
    name: 'Status filter "All" lists active and inactive users',
    description: 'Verify Status = All lists both active and inactive users and the total equals Active + In active.',
    condition: 'Users screen opened.',
    expected: 'Both "Active" and "In active" statuses are listed; Results(All) = Results(Active) + Results(In active).',
  },
  statusOptions: {
    id: 'TC_VMU_009', severity: 'minor',
    name: 'Status filter offers Active, In active and All',
    description: 'Verify the options of the Status filter.',
    condition: 'Users screen opened.',
    expected: `Options: ${TEXT.statusOptions.join(', ')}.`,
  },
  searchEmail: {
    id: 'TC_VMU_010', severity: 'critical',
    name: 'Search finds a user by sign-in email',
    description: 'Verify typing a sign-in email in "Search user" lists only that user (MF-3, Generic Search).',
    condition: 'Signed-in admin is an active user.',
    expected: 'One result - the admin; "Results: 1".',
  },
  searchName: {
    id: 'TC_VMU_011', severity: 'normal',
    name: 'Search finds a user by name, ignoring case',
    description: 'Verify the search matches part of the display name regardless of letter case.',
    condition: 'Signed-in admin is an active user.',
    expected: 'The admin is listed; every result contains the search text in its name or email.',
  },
  searchNoMatch: {
    id: 'TC_VMU_012', type: 'Negative', severity: 'normal',
    name: 'Search without a match shows an empty state',
    description: 'Verify a search text that matches no user shows the "No users match your search." message.',
    condition: 'Users screen opened.',
    expected: `"${TEXT.noResults}" and "Results: 0".`,
  },
  searchClear: {
    id: 'TC_VMU_013', severity: 'normal',
    name: 'Clearing the search restores the full list',
    description: 'Verify emptying "Search user" lists the users of the selected status again.',
    condition: 'A search without a match is applied.',
    expected: 'The empty-state message disappears and the original Results count returns.',
  },
  searchWithStatus: {
    id: 'TC_VMU_014', severity: 'normal',
    name: 'Search applies within the selected status',
    description: 'Verify the search text is combined with the Status filter (searching an active user under "In active" finds nothing).',
    condition: 'Signed-in admin is an active user.',
    expected: 'Status = In active + the admin\'s email -> no result; Status = All + the same text -> the admin.',
  },
  sortName: {
    id: 'TC_VMU_015', severity: 'normal',
    name: 'Users are sorted by name, ascending then descending',
    description: 'Verify the list is sorted by Name ascending by default and the Name header reverses the order.',
    condition: 'Users screen opened; Rows per page = All.',
    expected: 'Names ascending on load; descending after selecting the Name header.',
  },
  sortEmail: {
    id: 'TC_VMU_016', severity: 'minor',
    name: 'Users can be sorted by email',
    description: 'Verify selecting the Email header sorts ascending, and again descending.',
    condition: 'Users screen opened; Rows per page = All.',
    expected: 'Emails ascending, then descending.',
  },
  pagination: {
    id: 'TC_VMU_017', severity: 'normal',
    name: 'Users are paged ten per page',
    description: 'Verify the list shows 10 users per page, Next shows different users and Rows per page = All shows every user.',
    condition: 'More than 10 active users exist.',
    expected: 'Page 1: 10 users; page 2: different users; "All": every user (Results count).',
  },
  createDialog: {
    id: 'TC_VMU_018', severity: 'critical',
    name: 'Create User warns when the person may already exist',
    description: 'Verify Create User opens the "Create User" scenario message with Add Person and Cancel (MF-6, Create User scenario).',
    condition: 'Admin has User:Manage.',
    expected: `Dialog "${TEXT.createDialogTitle}": "${TEXT.createDialogMessage}" with Add Person and Cancel.`,
  },
  createAddPerson: {
    id: 'TC_VMU_019', severity: 'critical',
    name: 'Add Person opens the Create Person page',
    description: 'Verify Add Person in the Create User dialog redirects to the create person page (Create User scenario).',
    condition: 'Create User dialog open.',
    expected: 'The "Create Person" page (/Person/Create) opens.',
  },
  createCancel: {
    id: 'TC_VMU_020', type: 'Negative', severity: 'normal',
    name: 'Cancel on the Create User dialog returns to the list',
    description: 'Verify Cancel closes the Create User dialog and leaves the user on the Users list (Create User scenario).',
    condition: 'Create User dialog open.',
    expected: 'The dialog closes; the Users list is still shown.',
  },
  manageAccess: {
    id: 'TC_VMU_021', severity: 'critical',
    name: 'Row actions open Manage Access for the user',
    description: 'Verify the row actions menu offers Manage Access and opens /Person/ManageAccess/{id} of that user, which holds Reset Access (MF-5, MF-7, MF-8).',
    condition: 'Admin has User:Manage.',
    expected: 'Menu item "Manage Access"; "Manage Access: <name>" opens with the Reset Access option.',
  },
  statePreserved: {
    id: 'TC_VMU_022', severity: 'normal',
    name: 'Returning from a user record keeps the filter and search',
    description: 'Verify that after opening a user and going back, the Users list keeps its Status filter and search text (MF-9).',
    condition: 'Status = All and a search text applied.',
    expected: 'Status = All, the same search text and the same Results count after returning.',
  },
  freshReset: {
    id: 'TC_VMU_023', severity: 'minor',
    name: 'A fresh visit starts again from Active users',
    description: 'Verify opening the Users screen anew resets the Status filter to Active and the search to empty (MF-2).',
    condition: 'Filter / search changed in an earlier visit.',
    expected: 'Status = Active; "Search user" is empty.',
  },
};

module.exports = { MODULE, ROUTE, TEXT, STATUS, DEFAULT_PAGE_SIZE, cases };
