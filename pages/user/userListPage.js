// Page object for View and Manage Users (use case 62332): Settings -> Security -> Users (/Setting/UserList).
// Locators were captured from the live sandbox. No assertions here -- methods act or return values; the spec asserts.

const { BasePage } = require('../basePage');
const { ROUTE } = require('../../testData/viewManageUsersData');

class UserListPage extends BasePage {
  /** @param {import('@playwright/test').Page} page */
  constructor(page) {
    super(page);

    // ---- Navigation -----------------------------------------------
    this.settingsSideLink = page.locator('a.side-link[href="/Setting"]');
    this.usersNavItem = page.locator('.settings-nav a.nav-item[href="/Setting/UserList"]');

    // ---- Header / controls -----------------------------------------
    this.heading = page.locator('.users-header .h4');
    this.resultsCount = page.locator('#resultsCount');
    this.statusFilter = page.locator('#userStatusFilter');
    this.searchInput = page.locator('#userSearch');
    this.createUserButton = page.locator('#btnCreateUser');

    // ---- Table -----------------------------------------------------
    this.table = page.locator('#usersTable');
    this.headerCells = page.locator('#usersTable thead th');
    this.headerTitles = page.locator('#usersTable thead .dt-column-title');
    this.rows = page.locator('#usersTbody tr[data-email]');
    this.noResults = page.locator('#noResults');
    this.pageSizeSelect = page.locator('#dt-length-0');
    this.nextPage = page.locator('.dt-paging .page-link.next');

    // ---- Create User scenario dialog ------------------------------
    this.createDialog = page.locator('#confirmModal.show');
    this.createDialogTitle = this.createDialog.locator('h5');
    this.createDialogMessage = this.createDialog.locator('p.text-muted');
    this.addPersonButton = page.locator('#btnCreateUserAddPerson');
    this.createCancelButton = this.createDialog.getByRole('button', { name: 'Cancel', exact: true });

    // ---- Manage Access target (opened from the row actions) --------
    this.manageAccessHeading = page.locator('main .page-title');
    this.resetAccessButton = page.locator('#resetAccessBtn');
  }

  // ---- Navigation ----------------------------------------------------
  async openUsers() {
    await this.openRecord(ROUTE.userList);
    await this.ready();
  }

  /** Side menu -> Settings (lands on the Users list for a user with User:List). */
  async openFromSettingsMenu() {
    await this.settingsSideLink.click();
    await this.ready();
  }

  /** The list is ready when the table body holds rows and the results label is filled. */
  async ready() {
    await this.table.waitFor();
    await this.rows.first().waitFor();
    await this.page.waitForLoadState('networkidle').catch(() => {});   // filter / search handlers must be bound
  }

  // ---- Create User scenario dialog -------------------------------------
  /**
   * Cancel on the Create User dialog. Bootstrap ignores a close request while the dialog is still animating open,
   * so wait until it is fully shown (focus has moved into it) before clicking.
   */
  async cancelCreateDialog() {
    await this.page.waitForFunction(() => document.querySelector('#confirmModal.show')?.contains(document.activeElement));
    await this.createCancelButton.click();
  }

  // ---- Filters / search ------------------------------------------------
  async selectStatus(value) {
    await this.statusFilter.selectOption(value);
  }

  /** The sandbox opens the list on "All": switch to "Active" and wait until only active users are listed. */
  async showActive() {
    await this.selectStatus('active');
    await this.page.waitForFunction(() => {
      const cells = [...document.querySelectorAll('#usersTbody tr[data-email] td:nth-child(3)')].map(c => c.innerText.trim());
      return cells.length > 0 && cells.every(t => t === 'Active');
    });
  }

  async search(text) {
    await this.searchInput.fill(text);
  }

  async clearSearch() {
    await this.searchInput.fill('');
  }

  /** "Rows per page" = 10 | 25 | 50 | All. */
  async setPageSize(label) {
    await this.pageSizeSelect.selectOption({ label });
  }

  /** Sorts by the n-th column header (1 = Name, 2 = Email ...); each call advances the sort direction. */
  async sortBy(columnIndex) {
    const header = this.headerCells.nth(columnIndex - 1);
    const before = await header.getAttribute('aria-sort');
    await header.click();
    // The table redraws shortly after the click: aria-sort changes together with the rows, so wait for it.
    const handle = await header.elementHandle();
    await this.page.waitForFunction(([th, old]) => th.getAttribute('aria-sort') !== old, [handle, before]);
  }

  // ---- Reading the table -------------------------------------------------
  /** Total of "Results: n". */
  async resultsTotal() {
    const text = await this.resultsCount.innerText();
    return Number((text.match(/(\d+)/) || [])[1]);
  }

  rowByEmail(email) {
    return this.rows.filter({ has: this.page.getByText(email, { exact: true }) });
  }

  nameLink(row) { return row.locator('a.name-link'); }
  statusCell(row) { return row.locator('td').nth(2); }
  actionsButton(row) { return row.locator('.kebab-btn'); }
  manageAccessItem(row) { return row.locator('.dropdown-menu a.dropdown-item'); }

  async emails() { return this.rows.evaluateAll(rs => rs.map(r => r.dataset.email)); }
  async names() { return this.rows.evaluateAll(rs => rs.map(r => r.dataset.name)); }
  async statuses() { return this.rows.evaluateAll(rs => rs.map(r => r.querySelector('td:nth-child(3)').innerText.trim())); }
}

module.exports = { UserListPage };
