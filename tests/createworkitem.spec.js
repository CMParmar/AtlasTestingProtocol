const fs = require('fs');
const path = require('path');
const { test, expect } = require('../fixtures/fixtures');
const { env } = require('../utils/testData');
const { MODULE, ITEMS, INVALID, MSG, STATUS, STATUSES, ROLES, SCENARIO, DELIVERABLES, workItemCases: c } = require('../testData/createWorkItemData');
const { tcDetails, tcTitle, applyAllureLabels, knownDefectFor, recordTestValues, recordCreated, recordUpdated, recordUrl } = require('../utils/testCase');

/**
 * Spec 62493 - Create Work Item (module TASK): an authorized user adds a manual work item to a Deliverable (Service):
 * /Service/Edit/{id} -> Work Items tab -> "+ Work Item" -> drawer "Add Work Item" -> Save (POST /WorkItem/AddEditWorkItem).
 *
 * 31 test cases (TC_CWI_001 - TC_CWI_031):
 *   001-005  the Add Work Item drawer: opens for an Active Deliverable, fields, default status, empty optional fields, lists
 *   006-020  saved work items: required fields only, every field, chosen status, 0 hours, past due date, unassigned,
 *            decimal hours, 250-character name, special characters, ServiceIDF, no workflow step, status history row,
 *            audit, return to the Deliverable, save after a corrected validation error
 *   021-027  negative - validation: missing name / role / status, negative hours, name over 250 characters, drawer closed
 *   028-031  negative - business rules: terminal Deliverable (AF-1), terminal project, unknown / invalid ServiceID (TC-20)
 * Not automated: TC-6 / TC-8 / TC-14 (need a second user without TASK.WorkItem.Create or without visibility of the
 * Deliverable), MF-7 WorkItem.Created trigger internals (no UI - TC_CWI_019 checks the visible post-save behaviour),
 * DefaultSelection scope rows (database setup).
 *
 * ONE WORKER, in file order (mode 'default'; the npm scripts add --workers=1). The Deliverable Type, the Deliverables and
 * the project are built once by the first test that needs them and cached in reports/.cache/create-workitem-<RUN_ID>.json;
 * every saved work item is saved once per run (cached), so a test that fails and restarts the worker does not add it twice.
 * NO CLEANUP: every record stays in the sandbox and is listed in
 * reports/excel/create-work-item/Atlas_CreateWorkItem_<date>.xlsx.
 */

const CACHE_FILE = path.join(process.cwd(), 'reports', '.cache', `create-workitem-${env.runId}.json`);
const cache = (() => { try { return JSON.parse(fs.readFileSync(CACHE_FILE, 'utf8')); } catch { return {}; } })();
function saveCache() {
  fs.mkdirSync(path.dirname(CACHE_FILE), { recursive: true });
  fs.writeFileSync(CACHE_FILE, JSON.stringify(cache, null, 2));
}
function nextAttempt(key) {
  cache.attempts = cache.attempts || {};
  cache.attempts[key] = (cache.attempts[key] || 0) + 1;
  saveCache();
  return cache.attempts[key];
}
const suffixed = (text, n) => (n > 1 ? `${text} R${n}` : text);
const num = v => (v === '' || v === undefined || v === null ? NaN : Number(v));

test.describe('Task - Create Work Item (62493)', () => {
  test.describe.configure({ mode: 'default', timeout: 600_000 });

  // confirmed app defects (cases with `defect` in the test data) are expected to fail
  test.beforeEach(async ({}, testInfo) => knownDefectFor(testInfo, c));

  async function snap(page, testInfo, label) {
    await testInfo.attach(label, { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' });
  }

  function observe(testInfo, text) {
    testInfo.annotations.push({ type: 'Observed', description: text });
  }

  async function logRecord(testInfo, tc, type, recordName, details, record) {
    await recordCreated(testInfo, MODULE, tc, { 'Record Type': type, Name: recordName, Details: details }, record);
    await recordUrl(testInfo, record.url, `${type} #${record.id}`);
  }

  const fx = ({ createWorkItemPage, serviceItemEditPage, projectPage, projectEditPage }) =>
    ({ cw: createWorkItemPage, sie: serviceItemEditPage, pp: projectPage, pe: projectEditPage });

  // ================================================================== builders (run once, reused)
  async function userName(f) {
    if (!cache.user) {
      cache.user = await f.cw.currentUser();
      saveCache();
    }
    return cache.user;
  }

  async function deliverableType(f, testInfo, tc) {
    if (cache.dt) return cache.dt;
    const n = nextAttempt('dt');
    const d = { ...SCENARIO.deliverableType, serviceItemName: suffixed(SCENARIO.deliverableType.serviceItemName, n),
      accountingId: n > 1 ? `${SCENARIO.deliverableType.accountingId}-R${n}` : SCENARIO.deliverableType.accountingId };
    cache.dt = await test.step(`Build the Deliverable Type "${d.serviceItemName}"`, async () => {
      await f.sie.gotoCreate();
      await f.sie.fillForm(d);
      const record = await f.sie.saveNew();
      await logRecord(testInfo, tc, 'Deliverable Type', d.serviceItemName, `${d.allowedBillingTypes.join(', ')}; ${d.unitOfMeasure}`, record);
      return { ...record, name: d.serviceItemName };
    });
    saveCache();
    return cache.dt;
  }

  /** Project "Playwright CWI Project <tag>" on the account, Active (Add Project defaults). */
  async function project(f, testInfo, tc) {
    if (cache.P) return cache.P;
    const n = nextAttempt('P');
    const projectName = suffixed(SCENARIO.project.projectName, n);
    cache.P = await test.step(`Create the Active project "${projectName}"`, async () => {
      await f.pp.gotoCreate();
      const account = (await f.pp.accountOptions()).find(a => a.name === SCENARIO.account);
      if (!account) throw new Error(`Account "${SCENARIO.account}" is not offered on Add Project`);
      const values = await f.pp.fillForm({ projectName, accountId: account.id });
      const record = await f.pp.submitNew();
      await logRecord(testInfo, tc, 'Project', projectName, `Account ${values.account}; status ${values.projectStatus}; template ${values.templateVersion || '-'}`, record);
      return { ...record, name: projectName, status: values.projectStatus };
    });
    saveCache();
    return cache.P;
  }

  /** Add Deliverable on the account with the Deliverable Type, no workflow (and the project for DELIVERABLES[key].project). */
  async function deliverable(f, testInfo, tc, key) {
    cache.del = cache.del || {};
    if (cache.del[key]) return cache.del[key];
    const d = DELIVERABLES[key];
    const P = d.project ? await project(f, testInfo, tc) : null;
    const dt = await deliverableType(f, testInfo, tc);
    const n = nextAttempt(`del-${key}`);
    const delName = suffixed(d.name, n);
    const record = await test.step(`Create the Deliverable "${delName}"`, async () => {
      const wip = f.cw;
      let accountId = '';
      await expect(async () => {
        await wip.gotoCreate();
        accountId = await wip.account.locator('option').evaluateAll((os, a) => (os.find(o => o.text.trim() === a) || os.find(o => o.value) || {}).value, SCENARIO.account);
        await expect(wip.serviceItem.locator('option', { hasText: dt.name }), 'Deliverable Type offered').toHaveCount(1, { timeout: 5_000 });
      }).toPass({ timeout: 120_000, intervals: [5_000, 10_000] });
      const projects = await wip.selectAccount(accountId);
      if (P) {
        expect(projects.map(String), `Project "${P.name}" offered for the account`).toContain(String(P.id));
        await wip.selectProject(P.id);
      }
      await wip.selectItem(dt.name);
      if (await wip.template.inputValue().catch(() => '')) await wip.clearSelect(wip.template);
      await wip.serviceName.fill(delName);
      if (!(await wip.stage.isDisabled())) await wip.pick(wip.stage, { text: SCENARIO.stage });
      const values = await wip.formValues();
      const saved = await wip.submitNew();
      await logRecord(testInfo, tc, 'Deliverable', delName,
        `Deliverable Type ${dt.name}; no workflow${P ? `; project ${P.name}` : '; no project'}; account ${values.account}`, saved);
      return { ...saved, name: delName };
    });
    cache.del[key] = record;
    saveCache();
    return record;
  }

  /** The Completed Deliverable: created, then moved to the terminal status Completed (once). */
  async function completedDeliverable(f, testInfo, tc) {
    const del = await deliverable(f, testInfo, tc, 'completed');
    if (!cache.completedDone) {
      await test.step(`"${del.name}": status ${SCENARIO.terminalService}`, async () => {
        await f.cw.gotoEdit(del.id);
        await f.cw.complete(SCENARIO.terminalService);
        await recordUpdated(testInfo, MODULE, tc, { serviceName: del.name, serviceStatus: 'Active' }, { serviceName: del.name, serviceStatus: SCENARIO.terminalService }, del);
      });
      cache.completedDone = true;
      saveCache();
    }
    return del;
  }

  /** The Project Deliverable, with its project moved to a terminal status (Completed, else Canceled) once. */
  async function terminalProjectDeliverable(f, testInfo, tc) {
    const del = await deliverable(f, testInfo, tc, 'project');
    const P = cache.P;
    if (!cache.projectClosed) {
      await test.step(`Project "${P.name}": terminal status`, async () => {
        const errors = [];
        for (const status of SCENARIO.terminalProject) {
          await f.pe.gotoEdit(P.id);
          const terminal = await f.pe.terminalStatuses();
          if (!terminal.includes(status)) { errors.push(`${status}: not a terminal option (${terminal.join(', ')})`); continue; }
          const before = (await f.pe.values()).projectStatus;
          await f.pe.update({ projectStatus: status });
          try {
            await f.pe.save();
            await f.pe.gotoEdit(P.id);
            const after = (await f.pe.values()).projectStatus;
            if (after === status) {
              await recordUpdated(testInfo, MODULE, tc, { projectName: P.name, projectStatus: before }, { projectName: P.name, projectStatus: status }, P);
              cache.projectClosed = status;
              saveCache();
              return;
            }
            errors.push(`${status}: saved but shown as ${after}`);
          } catch (e) {
            errors.push(`${status}: ${e.message.split('\n')[0]}`);
          }
        }
        throw new Error(`Project "${P.name}" could not be moved to a terminal status - ${errors.join(' | ')}`);
      });
    }
    return { del, P, status: cache.projectClosed };
  }

  /** Records the test values, opens the Main Deliverable's Add Work Item drawer. */
  async function start(f, testInfo, tc, values = {}, { open = true } = {}) {
    await applyAllureLabels(tc, MODULE);
    const del = await deliverable(f, testInfo, tc, 'main');
    await recordTestValues(testInfo, { Deliverable: `${del.name} (#${del.id})`, ...values });
    await recordUrl(testInfo, del.url || `/Service/Edit/${del.id}`, `Deliverable #${del.id}`);
    if (open) await f.cw.openAdd(del.id);
    else await f.cw.openWorkItems(del.id);
    return del;
  }

  /** Item data with '@me' replaced by the signed-in user. */
  async function resolve(f, item) {
    return { ...item, ...(item.assignee === '@me' ? { assignee: await userName(f) } : {}) };
  }

  const testValues = item => ({
    'Work Item Name': item.name, 'Staff Role': item.role || '(Select)', Status: item.status || `${STATUS.notStarted} (default)`,
    ...(item.estimatedHours !== undefined ? { 'Estimated Hours': item.estimatedHours } : {}),
    ...(item.dueDate ? { 'Due Date': item.dueDate } : {}),
    ...(item.assignee !== undefined ? { 'Assigned Person': item.assignee || '(none)' } : {}),
    ...(item.description ? { Description: item.description } : {}),
  });

  /**
   * Saves `key` of ITEMS on the Main Deliverable once per run (cached) and returns
   * { id, name, row, result, item, serviceUrl } - result / serviceUrl only on the run that saved it.
   */
  async function addItem(f, testInfo, tc, del, key, { prepare } = {}) {
    cache.items = cache.items || {};
    if (cache.items[key]) return cache.items[key];
    const item = await resolve(f, ITEMS[key]);
    const saved = await test.step(`Add work item "${item.name.slice(0, 80)}"`, async () => {
      if (!(await f.cw.f.name.isVisible().catch(() => false))) await f.cw.openAdd(del.id);
      if (prepare) await prepare();
      const { name, role, status, estimatedHours, dueDate, description, assignee } = item;
      await f.cw.fill({ name, role, status, estimatedHours, dueDate, description, assignee });
      await snap(f.cw.page, testInfo, `entered-${key}`);
      const result = await f.cw.save();
      expect(result.status, 'POST /WorkItem/AddEditWorkItem').toBeLessThan(400);
      expect(result.success, `Work item saved (${result.message || result.toast})`).toBe(true);
      await expect(f.cw.drawer, 'Drawer closes after Save').toHaveCount(0, { timeout: 30_000 });
      const serviceUrl = f.cw.page.url();
      const row = await f.cw.waitForRow(del.id, item.name, { reopen: false }).catch(() => f.cw.waitForRow(del.id, item.name));
      await snap(f.cw.page, testInfo, `saved-${key}`);
      const record = { id: row.id, url: `${new URL(f.cw.page.url()).origin}/WorkItem/Edit/${row.id}` };
      await logRecord(testInfo, tc, 'Work Item', item.name,
        `Deliverable ${del.name}; Role ${role}; Status ${status || STATUS.notStarted}; Est. ${estimatedHours || '-'} h; Due ${dueDate || '-'}; Assigned ${assignee || '-'}`, record);
      return { id: row.id, name: item.name, url: record.url, row, result: { success: result.success, message: result.message, toast: result.toast }, serviceUrl, savedAt: Date.now() };
    });
    cache.items[key] = saved;
    saveCache();
    return saved;
  }

  /** Re-opens the saved work item and compares every value with the entered data. */
  async function expectSaved(f, testInfo, del, item, saved) {
    const v = await test.step('Re-open the saved work item', () => f.cw.savedValues(del.id, item.name, saved.id));
    await recordUrl(testInfo, saved.url, `Work Item #${saved.id}`);
    observe(testInfo, `Saved: ${JSON.stringify(v)}`);
    expect.soft(v.name, 'Work Item Name').toBe(item.name);
    expect.soft(v.role, 'Role').toBe(item.role);
    expect.soft(v.status, 'Status').toBe(item.status || STATUS.notStarted);
    expect.soft(v.description, 'Description').toBe(item.description || '');
    if (item.estimatedHours !== undefined && item.estimatedHours !== '') expect.soft(num(v.estimatedHours), 'Estimated Hours').toBe(num(item.estimatedHours));
    else expect.soft(v.estimatedHours === '' || num(v.estimatedHours) === 0, `Estimated Hours not entered: empty (shown "${v.estimatedHours}")`).toBe(true);
    expect.soft(v.dueDate, 'Due Date').toBe(item.dueDate || '');
    expect.soft(v.assignee, 'Assigned Person').toBe(item.assignee || '');
    expect.soft(v.serviceId, 'ServiceIDF').toBe(String(del.id));
    expect(test.info().errors, 'Every saved value matches the entered value').toHaveLength(0);
    return v;
  }

  // a test that saves ITEMS[key] and checks every value
  function savedItemTest(tc, key) {
    test(tcTitle(tc), tcDetails(tc, MODULE), async ({ createWorkItemPage, serviceItemEditPage, projectPage, projectEditPage }, testInfo) => {
      const f = fx({ createWorkItemPage, serviceItemEditPage, projectPage, projectEditPage });
      const item = await resolve(f, ITEMS[key]);
      const del = await start(f, testInfo, tc, testValues(item), { open: false });
      const saved = await addItem(f, testInfo, tc, del, key);
      await expectSaved(f, testInfo, del, item, saved);
    });
  }

  // a validation test: enter the values, Save, expect the message, no POST and no new work item
  function invalidTest(tc, data, field, message) {
    test(tcTitle(tc), tcDetails(tc, MODULE), async ({ createWorkItemPage, serviceItemEditPage, projectPage, projectEditPage }, testInfo) => {
      const f = fx({ createWorkItemPage, serviceItemEditPage, projectPage, projectEditPage });
      const del = await start(f, testInfo, tc, { ...testValues(data), 'Expected Message': message }, { open: false });
      const before = (await f.cw.gridRows()).length;
      await f.cw.openAdd(del.id);
      await f.cw.fill(data);
      const r = await test.step('Save', () => f.cw.trySave());
      await snap(f.cw.page, testInfo, 'validation');
      observe(testInfo, `Messages: ${JSON.stringify(r.errors)}; posted: ${r.posted}`);
      expect(r.errors[field], `${field} message`).toBe(message);
      expect(r.posted, 'Nothing is posted').toBe(false);
      await expect(f.cw.f.name, 'Drawer stays open').toBeVisible();
      await f.cw.discard();
      expect(await f.cw.countRows(del.id), 'No work item added').toBe(before);
      if (data.name) expect((await f.cw.gridRows()).map(w => w.name), 'Name not listed').not.toContain(data.name);
    });
  }

  // ================================================================== MF-1 - MF-3: the Add Work Item drawer
  test(tcTitle(c.drawerOpens), tcDetails(c.drawerOpens, MODULE), async ({ createWorkItemPage, serviceItemEditPage, projectPage, projectEditPage }, testInfo) => {
    const f = fx({ createWorkItemPage, serviceItemEditPage, projectPage, projectEditPage });
    const del = await start(f, testInfo, c.drawerOpens, { 'Opened From': 'Work Items tab -> + Work Item' });
    const v = await f.cw.drawerValues();
    await snap(f.cw.page, testInfo, 'add-work-item');
    observe(testInfo, `Drawer: ${v.title}; ServiceIDF ${v.serviceId}; WorkItemID "${v.workItemId}"`);
    expect(v.title, 'Drawer title').toBe('Add Work Item');
    expect(v.serviceId, 'ServiceIDF = the Deliverable').toBe(String(del.id));
    expect(v.workItemId, 'New record (no WorkItemID)').toBe('');
    await f.cw.discard();
  });

  test(tcTitle(c.fieldsRendered), tcDetails(c.fieldsRendered, MODULE), async ({ createWorkItemPage, serviceItemEditPage, projectPage, projectEditPage }, testInfo) => {
    const f = fx({ createWorkItemPage, serviceItemEditPage, projectPage, projectEditPage });
    await start(f, testInfo, c.fieldsRendered, { 'Expected Fields': ['Work Item Name *', 'Description', 'Estimated Hours', 'Due Date', 'Status *', 'Assigned to', 'Role *'] });
    const ids = await f.cw.drawerFieldIds();
    const captions = await f.cw.captions();
    observe(testInfo, `Fields: ${ids.join(', ')} | Captions: ${JSON.stringify(captions)}`);
    for (const key of ['name', 'description', 'estimatedHours', 'dueDate', 'status', 'assignee', 'role']) {
      await expect.soft(f.cw.f[key], `${key} rendered`).toBeVisible();
    }
    for (const id of ['WorkItemName', 'WorkItemStatusIDF', 'StaffRoleIDF']) expect.soft(captions[id] || '', `${id} marked required`).toContain('*');
    for (const id of ['Description', 'EstimatedHours', 'DueDate', 'AssignedPersonIDF']) expect.soft(captions[id] || '', `${id} optional`).not.toContain('*');
    expect.soft(ids.filter(i => /TemplateStep/i.test(i)), 'No WorkItemTemplateStep field').toEqual([]);
    await f.cw.discard();
    expect(testInfo.errors, 'Every field rendered as specified').toHaveLength(0);
  });

  test(tcTitle(c.defaultStatus), tcDetails(c.defaultStatus, MODULE), async ({ createWorkItemPage, serviceItemEditPage, projectPage, projectEditPage }, testInfo) => {
    const f = fx({ createWorkItemPage, serviceItemEditPage, projectPage, projectEditPage });
    await start(f, testInfo, c.defaultStatus, { 'Expected Default Status': STATUS.notStarted });
    const v = await f.cw.drawerValues();
    observe(testInfo, `Status on open: ${v.status || '(Select)'}`);
    expect(v.status, 'Default status').toBe(STATUS.notStarted);
    await f.cw.discard();
  });

  test(tcTitle(c.notPrepopulated), tcDetails(c.notPrepopulated, MODULE), async ({ createWorkItemPage, serviceItemEditPage, projectPage, projectEditPage }, testInfo) => {
    const f = fx({ createWorkItemPage, serviceItemEditPage, projectPage, projectEditPage });
    await start(f, testInfo, c.notPrepopulated, { 'Checked Fields': ['Work Item Name', 'Description', 'Estimated Hours', 'Due Date', 'Assigned to', 'Role'] });
    const v = await f.cw.drawerValues();
    observe(testInfo, JSON.stringify(v));
    expect({ name: v.name, description: v.description, estimatedHours: v.estimatedHours, dueDate: v.dueDate, assignee: v.assignee, role: v.role }, 'Empty on open')
      .toEqual({ name: '', description: '', estimatedHours: '', dueDate: '', assignee: '', role: '' });
    await f.cw.discard();
  });

  test(tcTitle(c.listsOffered), tcDetails(c.listsOffered, MODULE), async ({ createWorkItemPage, serviceItemEditPage, projectPage, projectEditPage }, testInfo) => {
    const f = fx({ createWorkItemPage, serviceItemEditPage, projectPage, projectEditPage });
    await start(f, testInfo, c.listsOffered, { 'Expected Roles': ROLES, 'Expected Statuses': STATUSES });
    const me = await userName(f);
    const roles = await f.cw.options('role');
    const people = await f.cw.options('assignee');
    const statuses = await f.cw.options('status');
    const peopleIds = await f.cw.f.assignee.locator('option').evaluateAll(os => os.filter(o => o.value).map(o => o.value));
    observe(testInfo, `Roles: ${roles.join(', ')} | Assigned to (${people.length}): ${people.join(', ')} | Statuses: ${statuses.join(', ')}`);
    expect.soft(roles, 'Active staff roles offered').toEqual(expect.arrayContaining(ROLES));
    expect.soft(new Set(roles).size, 'No duplicate role').toBe(roles.length);
    expect.soft(people, 'Signed-in user (can view the Deliverable) offered').toContain(me);
    expect.soft(new Set(peopleIds).size, 'No person offered twice').toBe(peopleIds.length);
    expect.soft(statuses, 'Work item statuses').toEqual(STATUSES);
    await f.cw.discard();
    expect(testInfo.errors, 'Every list as specified').toHaveLength(0);
  });

  // ================================================================== MF-4 - MF-7: saved work items
  savedItemTest(c.requiredOnly, 'requiredOnly');
  savedItemTest(c.allFields, 'allFields');
  savedItemTest(c.selectedStatus, 'selectedStatus');
  savedItemTest(c.zeroHours, 'zeroHours');
  savedItemTest(c.pastDue, 'pastDue');
  savedItemTest(c.unassigned, 'unassigned');
  savedItemTest(c.decimalHours, 'decimalHours');

  test(tcTitle(c.maxLength), tcDetails(c.maxLength, MODULE), async ({ createWorkItemPage, serviceItemEditPage, projectPage, projectEditPage }, testInfo) => {
    const f = fx({ createWorkItemPage, serviceItemEditPage, projectPage, projectEditPage });
    const item = ITEMS.maxLength;
    const del = await start(f, testInfo, c.maxLength, { ...testValues(item), 'Name Length': item.name.length }, { open: false });
    expect(item.name, 'Test data: 250 characters').toHaveLength(250);
    const saved = await addItem(f, testInfo, c.maxLength, del, 'maxLength');
    const v = await expectSaved(f, testInfo, del, item, saved);
    expect(v.name, 'Name stored in full').toHaveLength(250);
  });

  savedItemTest(c.specialChars, 'specialChars');

  test(tcTitle(c.linkedToService), tcDetails(c.linkedToService, MODULE), async ({ createWorkItemPage, serviceItemEditPage, projectPage, projectEditPage }, testInfo) => {
    const f = fx({ createWorkItemPage, serviceItemEditPage, projectPage, projectEditPage });
    const del = await start(f, testInfo, c.linkedToService, { 'Work Item': ITEMS.requiredOnly.name }, { open: false });
    const saved = await addItem(f, testInfo, c.linkedToService, del, 'requiredOnly');
    const v = await f.cw.savedValues(del.id, saved.name, saved.id);
    expect(v.serviceId, 'ServiceIDF in the drawer').toBe(String(del.id));
    await f.cw.openRecordPage(saved.id);
    await recordUrl(testInfo, saved.url, `Work Item #${saved.id}`);
    const header = await f.cw.recordHeader();
    const link = await f.cw.deliverableLink();
    await snap(f.cw.page, testInfo, 'work-item-page');
    observe(testInfo, `Header: ${header} | Deliverable link: ${link.text} ${link.href}`);
    expect(header, 'Work item page names the Deliverable').toContain(del.name);
    if (link.href) expect(link.href, 'Deliverable link').toContain(`/Service/Edit/${del.id}`);
  });

  test(tcTitle(c.noTemplateStep), tcDetails(c.noTemplateStep, MODULE), async ({ createWorkItemPage, serviceItemEditPage, projectPage, projectEditPage }, testInfo) => {
    const f = fx({ createWorkItemPage, serviceItemEditPage, projectPage, projectEditPage });
    const del = await start(f, testInfo, c.noTemplateStep, { 'Work Item': ITEMS.allFields.name }, { open: false });
    const saved = await addItem(f, testInfo, c.noTemplateStep, del, 'allFields');
    await f.cw.openRecordPage(saved.id);
    await recordUrl(testInfo, saved.url, `Work Item #${saved.id}`);
    const audit = await f.cw.auditGroups();
    await snap(f.cw.page, testInfo, 'audit');
    const created = audit.find(g => g.changes.some(ch => ch.field === 'WorkItemName' && /add/i.test(ch.action)));
    observe(testInfo, `Create audit: ${created ? created.changes.map(ch => `${ch.field}=${ch.newValue}`).join('; ') : 'not found'}`);
    expect(created, 'Create audit entry').toBeTruthy();
    const step = created.changes.find(ch => /TemplateStep/i.test(ch.field));
    expect(step ? step.newValue : '', 'WorkItemTemplateStepIDF not set').toMatch(/^(|—|-|null)$/i);
    expect(await f.cw.page.locator('#pane-details [id*="TemplateStep" i], #pane-details [name*="TemplateStep" i]').count(), 'No workflow step field').toBe(0);
  });

  test(tcTitle(c.statusHistory), tcDetails(c.statusHistory, MODULE), async ({ createWorkItemPage, serviceItemEditPage, projectPage, projectEditPage }, testInfo) => {
    const f = fx({ createWorkItemPage, serviceItemEditPage, projectPage, projectEditPage });
    const del = await start(f, testInfo, c.statusHistory, testValues(await resolve(f, ITEMS.audited)), { open: false });
    const me = await userName(f);
    const saved = await addItem(f, testInfo, c.statusHistory, del, 'audited');
    await f.cw.openRecordPage(saved.id);
    await recordUrl(testInfo, saved.url, `Work Item #${saved.id}`);
    const rows = await f.cw.workItemHistory();
    await snap(f.cw.page, testInfo, 'history');
    observe(testInfo, `History: ${rows.map(r => `${r.type} ${r.state} ${r.justification} ${r.dateUtc} ${r.user}`).join(' | ')}`);
    const status = rows.filter(r => /status/i.test(r.type) || !r.type);
    expect(status, 'One status history row on create').toHaveLength(1);
    expect(status[0].state, 'TO status').toBe(STATUS.notStarted);
    expect(status[0].justification, 'No business rule override').toMatch(/^(|—|-)$/);
    const initials = me.split(/\s+/).filter(Boolean).map(w => w[0].toUpperCase()).join('');
    expect(status[0].user.toUpperCase(), `Current user (${me})`).toBe(initials);
    const changedAt = Date.parse(`${status[0].dateUtc.replace(/Z?$/, '')}Z`);
    expect(Number.isNaN(changedAt), `ChangedAtUTC shown (${status[0].dateUtc})`).toBe(false);
    expect(Math.abs(changedAt - saved.savedAt) / 60_000, `ChangedAtUTC ${status[0].dateUtc} = save time ${new Date(saved.savedAt).toISOString()} (minutes apart)`).toBeLessThan(15);
  });

  test(tcTitle(c.auditOnCreate), tcDetails(c.auditOnCreate, MODULE), async ({ createWorkItemPage, serviceItemEditPage, projectPage, projectEditPage }, testInfo) => {
    const f = fx({ createWorkItemPage, serviceItemEditPage, projectPage, projectEditPage });
    const item = await resolve(f, ITEMS.audited);
    const del = await start(f, testInfo, c.auditOnCreate, testValues(item), { open: false });
    const me = await userName(f);
    const saved = await addItem(f, testInfo, c.auditOnCreate, del, 'audited');
    await f.cw.openRecordPage(saved.id);
    await recordUrl(testInfo, saved.url, `Work Item #${saved.id}`);
    const audit = await f.cw.auditGroups();
    await snap(f.cw.page, testInfo, 'audit');
    const created = audit.find(g => g.changes.some(ch => ch.field === 'WorkItemName' && /add/i.test(ch.action)));
    observe(testInfo, `Audit: ${audit.map(g => `${g.date} by ${g.user}: ${g.changes.map(ch => `${ch.field} ${ch.action} ${ch.newValue}`).join('; ')}`).join(' || ')}`);
    expect(created, 'Create audit entry').toBeTruthy();
    expect(created.user, 'Changed by the signed-in user').toBe(me);
    const added = Object.fromEntries(created.changes.filter(ch => /add/i.test(ch.action)).map(ch => [ch.field, ch.newValue]));
    expect.soft(added.WorkItemName, 'WorkItemName').toBe(item.name);
    expect.soft(added.Description, 'Description').toBe(item.description);
    expect.soft(num(added.EstimatedHours), 'EstimatedHours').toBe(num(item.estimatedHours));
    expect.soft(added.WorkItemStatusIDF, 'WorkItemStatusIDF').toBe(STATUS.notStarted);
    expect.soft(added.StaffRoleIDF, 'StaffRoleIDF').toBe(item.role);
    expect.soft(added.ServiceIDF, 'ServiceIDF').toBe(del.name);
    expect.soft(added.AssignedPersonIDF || '', 'AssignedPersonIDF').toBe(item.assignee);
    expect(testInfo.errors, 'Every entered field audited').toHaveLength(0);
  });

  test(tcTitle(c.postSave), tcDetails(c.postSave, MODULE), async ({ createWorkItemPage, serviceItemEditPage, projectPage, projectEditPage }, testInfo) => {
    const f = fx({ createWorkItemPage, serviceItemEditPage, projectPage, projectEditPage });
    const del = await start(f, testInfo, c.postSave, { 'Work Item': ITEMS.requiredOnly.name }, { open: false });
    const saved = await addItem(f, testInfo, c.postSave, del, 'requiredOnly');
    observe(testInfo, `Save result: ${JSON.stringify(saved.result)}; page after Save: ${saved.serviceUrl}`);
    expect(saved.result.success, 'Save succeeded').toBe(true);
    expect(saved.serviceUrl, 'Still on the Deliverable').toContain(`/Service/Edit/${del.id}`);
    expect(saved.result.toast || saved.result.message, 'Success message shown').not.toBe('');
    await f.cw.openWorkItems(del.id);
    const row = (await f.cw.gridRows()).find(w => w.id === String(saved.id));
    await snap(f.cw.page, testInfo, 'work-items');
    expect(row, 'Listed on the Work Items tab').toBeTruthy();
    expect(row.role, 'Role column').toBe(ITEMS.requiredOnly.role);
    expect(row.status, 'Status column').toBe(STATUS.notStarted);
  });

  test(tcTitle(c.recovered), tcDetails(c.recovered, MODULE), async ({ createWorkItemPage, serviceItemEditPage, projectPage, projectEditPage }, testInfo) => {
    const f = fx({ createWorkItemPage, serviceItemEditPage, projectPage, projectEditPage });
    const item = ITEMS.recovered;
    const del = await start(f, testInfo, c.recovered, { ...testValues(item), 'First Save': 'Work Item Name empty' }, { open: false });
    const saved = await addItem(f, testInfo, c.recovered, del, 'recovered', {
      prepare: async () => {
        await f.cw.fill({ ...item, name: '' });
        const r = await f.cw.trySave(3_000);
        observe(testInfo, `First Save: ${JSON.stringify(r.errors)}; posted: ${r.posted}`);
        expect(r.errors.WorkItemName, 'Name message').toBe(MSG.nameRequired);
        expect(r.posted, 'Nothing posted').toBe(false);
        const kept = await f.cw.drawerValues();
        expect({ role: kept.role, estimatedHours: kept.estimatedHours, description: kept.description }, 'Entered values kept')
          .toEqual({ role: item.role, estimatedHours: item.estimatedHours, description: item.description });
      },
    });
    await expectSaved(f, testInfo, del, item, saved);
  });

  // ================================================================== negative: validation
  invalidTest(c.missingName, INVALID.noName, 'WorkItemName', MSG.nameRequired);
  invalidTest(c.missingRole, INVALID.noRole, 'StaffRoleIDF', MSG.roleRequired);
  invalidTest(c.missingStatus, INVALID.noStatus, 'WorkItemStatusIDF', MSG.statusRequired);
  invalidTest(c.negativeHours, INVALID.negativeHours, 'EstimatedHours', MSG.hoursMin);
  invalidTest(c.negativeFraction, INVALID.negativeFraction, 'EstimatedHours', MSG.hoursMin);

  test(tcTitle(c.tooLong), tcDetails(c.tooLong, MODULE), async ({ createWorkItemPage, serviceItemEditPage, projectPage, projectEditPage }, testInfo) => {
    const f = fx({ createWorkItemPage, serviceItemEditPage, projectPage, projectEditPage });
    await start(f, testInfo, c.tooLong, { 'Typed Name Length': INVALID.tooLong.name.length, 'Expected Length': 250 });
    expect(await f.cw.f.name.getAttribute('maxlength'), 'maxlength').toBe('250');
    await f.cw.fill({ name: INVALID.tooLong.name });
    const shown = await f.cw.f.name.inputValue();
    observe(testInfo, `Typed ${INVALID.tooLong.name.length} characters, field holds ${shown.length}`);
    expect(shown, 'Cut at 250 characters').toHaveLength(250);
    expect(shown, 'The first 250 characters kept').toBe(INVALID.tooLong.name.slice(0, 250));
    await f.cw.discard();
  });

  test(tcTitle(c.discarded), tcDetails(c.discarded, MODULE), async ({ createWorkItemPage, serviceItemEditPage, projectPage, projectEditPage }, testInfo) => {
    const f = fx({ createWorkItemPage, serviceItemEditPage, projectPage, projectEditPage });
    const data = INVALID.discarded;
    const del = await start(f, testInfo, c.discarded, testValues(data), { open: false });
    const before = (await f.cw.gridRows()).length;
    await f.cw.openAdd(del.id);
    await f.cw.fill(data);
    let posted = false;
    const onRequest = r => { if (r.method() === 'POST' && /\/WorkItem\/AddEditWorkItem/i.test(r.url())) posted = true; };
    f.cw.page.on('request', onRequest);
    const prompted = await test.step('Close the drawer -> Continue Without Saving', () => f.cw.discard());
    f.cw.page.off('request', onRequest);
    observe(testInfo, `Unsaved Changes prompt shown: ${prompted}; posted: ${posted}`);
    expect(prompted, '"Unsaved Changes" prompt before the entered values are dropped').toBe(true);
    expect(posted, 'Nothing posted').toBe(false);
    const after = await f.cw.countRows(del.id);
    await snap(f.cw.page, testInfo, 'work-items');
    expect(after, 'Work item count unchanged').toBe(before);
    expect((await f.cw.gridRows()).map(w => w.name), 'Not listed').not.toContain(data.name);
  });

  // ================================================================== negative: business rules
  test(tcTitle(c.terminalService), tcDetails(c.terminalService, MODULE), async ({ createWorkItemPage, serviceItemEditPage, projectPage, projectEditPage }, testInfo) => {
    const f = fx({ createWorkItemPage, serviceItemEditPage, projectPage, projectEditPage });
    await applyAllureLabels(c.terminalService, MODULE);
    const del = await completedDeliverable(f, testInfo, c.terminalService);
    await recordTestValues(testInfo, { Deliverable: `${del.name} (#${del.id})`, 'Deliverable Status': SCENARIO.terminalService, 'Expected Message': MSG.terminalService });
    await recordUrl(testInfo, del.url, `Deliverable #${del.id}`);
    const before = await f.cw.countRows(del.id);
    const r = await f.cw.tryOpenAdd(del.id);
    await snap(f.cw.page, testInfo, 'refused');
    observe(testInfo, `Response: ${JSON.stringify(r)}`);
    expect(r.success, 'Add Work Item refused').toBe(false);
    expect(r.message, 'Message').toBe(MSG.terminalService);
    expect(r.toast, 'Message shown to the user').toContain(MSG.terminalService);
    expect(r.drawerOpened, 'Add Work Item drawer not shown').toBe(false);
    expect(await f.cw.countRows(del.id), 'No work item added').toBe(before);
  });

  test(tcTitle(c.terminalProject), tcDetails(c.terminalProject, MODULE), async ({ createWorkItemPage, serviceItemEditPage, projectPage, projectEditPage }, testInfo) => {
    const f = fx({ createWorkItemPage, serviceItemEditPage, projectPage, projectEditPage });
    await applyAllureLabels(c.terminalProject, MODULE);
    const { del, P, status } = await terminalProjectDeliverable(f, testInfo, c.terminalProject);
    await recordTestValues(testInfo, { Deliverable: `${del.name} (#${del.id})`, Project: `${P.name} (#${P.id})`, 'Project Status': status });
    await recordUrl(testInfo, del.url, `Deliverable #${del.id}`);
    const before = await f.cw.countRows(del.id);
    const r = await f.cw.tryOpenAdd(del.id);
    await snap(f.cw.page, testInfo, 'refused');
    observe(testInfo, `Project ${status}; response: ${JSON.stringify(r)}`);
    expect(r.drawerOpened, 'Add Work Item drawer not shown').toBe(false);
    expect(r.success, 'Add Work Item refused').toBe(false);
    expect(r.message, 'Message: work items cannot be added').toMatch(/cannot be added/i);
    expect(r.toast, 'Message shown to the user').toContain(r.message);
    expect(await f.cw.countRows(del.id), 'No work item added').toBe(before);
  });

  test(tcTitle(c.unknownService), tcDetails(c.unknownService, MODULE), async ({ createWorkItemPage, serviceItemEditPage, projectPage, projectEditPage }, testInfo) => {
    const f = fx({ createWorkItemPage, serviceItemEditPage, projectPage, projectEditPage });
    await start(f, testInfo, c.unknownService, { ServiceID: INVALID.unknownService, 'Expected Message': MSG.notFound }, { open: false });
    const r = await f.cw.requestAdd(INVALID.unknownService);
    observe(testInfo, `ServiceID ${INVALID.unknownService}: ${JSON.stringify(r)}`);
    expect(r.isDrawer, 'No Add Work Item drawer').toBe(false);
    expect(r.success, 'Refused').toBe(false);
    expect(r.message, 'Message').toBe(MSG.notFound);
  });

  test(tcTitle(c.invalidService), tcDetails(c.invalidService, MODULE), async ({ createWorkItemPage, serviceItemEditPage, projectPage, projectEditPage }, testInfo) => {
    const f = fx({ createWorkItemPage, serviceItemEditPage, projectPage, projectEditPage });
    await start(f, testInfo, c.invalidService, { ServiceID: [INVALID.textService, '(empty)'], 'Expected Message': MSG.notFound }, { open: false });
    for (const id of [INVALID.textService, '']) {
      const r = await f.cw.requestAdd(id);
      observe(testInfo, `ServiceID "${id}": ${JSON.stringify(r)}`);
      expect.soft(r.isDrawer, `"${id}": no drawer`).toBe(false);
      expect.soft(r.success, `"${id}": refused`).toBe(false);
      expect.soft(r.message, `"${id}": message`).toBe(MSG.notFound);
    }
    expect(testInfo.errors, 'Both ServiceIDs refused').toHaveLength(0);
  });
});
