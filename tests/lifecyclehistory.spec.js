const fs = require('fs');
const path = require('path');
const { test, expect } = require('../fixtures/fixtures');
const { env } = require('../utils/testData');
const { MODULE, SCENARIO, EXPECTED, VIEW, SORT, INVALID, TEXT, historyCases: c } = require('../testData/lifecycleHistoryData');
const { tcDetails, tcTitle, applyAllureLabels, knownDefectFor, recordTestValues, recordCreated, recordUpdated, recordUrl } = require('../utils/testCase');

/**
 * Spec 62594 - View Lifecycle History (module CORE): the History tab of a Project, a Deliverable (Service) and a Work Item.
 *
 * 28 test cases (TC_LCH_001 - TC_LCH_028):
 *   001-005  Project: every status change, status only, newest first, record details, initial status (TC-1, BR-3)
 *   006-009  Work Item: every status change, status only, initial status, inverted sort (TC-2, BR-3)
 *   010-020  Deliverable: Both by default, Status / Stage view modes, back to Both, merged chronological order, inverted,
 *            initial status + stage, sort within a mode, mode not kept (BR-6), sort back, sort preference saved
 *            (KNOWN DEFECT) (TC-3, TC-4, TC-5, BR-4, BR-5)
 *   021-024  rules: field change adds no record (BR-2), records not editable (BR-1), unchanged Deliverable (AF-2), type icons
 *   025-028  negative: unknown Project / Deliverable / Work Item and a non-numeric id -> Access Denied (AF-1, TC-7)
 * Not automated: the Global / User scopes of SET.CORE.LifecycleHistory.SortOrder (no settings screen in the sandbox),
 * AF-1 with a second user who lacks view permission on an existing record (the unknown id gives the same refusal),
 * TC-6 "No history" (n/a per AF-2: covered by TC_LCH_005 / 008 / 016 / 023).
 *
 * ONE WORKER, in file order (mode 'default'; the npm scripts add --workers=1). The records are built once by the first test
 * that needs them; each lifecycle change is made through the UI, with a pause between changes, and its progress is cached in
 * reports/.cache/lifecycle-history-<RUN_ID>.json so a restarted worker continues where it stopped.
 * Expected sequences come from testData EXPECTED; records written by one save (a new Deliverable's status and stage) may be
 * a second apart, so the comparison groups records less than SAME_SAVE_MS apart and ignores their order within a group.
 * NO CLEANUP: every record stays in the sandbox and is listed in reports/excel/lifecycle-history/Atlas_LifecycleHistory_<date>.xlsx.
 */

const CACHE_FILE = path.join(process.cwd(), 'reports', '.cache', `lifecycle-history-${env.runId}.json`);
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

// ---------------------------------------------------------------- comparison helpers
const key = e => `${e.type}: ${e.state}`;
// Records written by ONE save (a new Deliverable's status + stage) can straddle a second boundary (observed: Status 09:21:53,
// Stage 09:21:54), while the changes the tests make are more than 10 s apart (pause + page load + save).
const SAME_SAVE_MS = 3_000;
/**
 * Listed records grouped by save, top to bottom: consecutive records within SAME_SAVE_MS of the group's first record form one
 * group, sorted (records of one save have no defined order between them).
 */
function shownGroups(entries) {
  const groups = [];
  for (const e of entries) {
    const at = Date.parse(`${e.dateUtc}Z`);
    const last = groups[groups.length - 1];
    if (last && Math.abs(at - last.at) <= SAME_SAVE_MS) last.items.push(key(e));
    else groups.push({ at, items: [key(e)] });
  }
  return groups.map(g => g.items.sort());
}
/** Expected events grouped by save, newest first ('descending') or oldest first. */
function expectedGroups(events, direction = SORT.newest) {
  const byGroup = [];
  for (const e of events) (byGroup[e.group] = byGroup[e.group] || []).push(key(e));
  const groups = byGroup.filter(Boolean).map(g => g.sort());
  return direction === SORT.newest ? groups.reverse() : groups;
}
const only = (events, type) => events.filter(e => e.type === type).map((e, i) => ({ ...e, group: i }));
const stamps = entries => entries.map(e => Date.parse(`${e.dateUtc}Z`));
const describeRows = entries => entries.map(e => `${key(e)} @ ${e.dateUtc} by ${e.user}`).join(' | ');

test.describe('Core - View Lifecycle History (62594)', () => {
  test.describe.configure({ mode: 'default', timeout: 900_000 });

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
  const pause = page => page.waitForTimeout(SCENARIO.pauseMs);

  const fx = ({ lifecycleHistoryPage, projectPage, projectEditPage, serviceItemEditPage, serviceEditPage, createWorkItemPage }) =>
    ({ lh: lifecycleHistoryPage, pp: projectPage, pe: projectEditPage, sie: serviceItemEditPage, sp: serviceEditPage, cw: createWorkItemPage });

  async function userName(f) {
    if (!cache.user) {
      cache.user = ((await f.lh.page.locator('#userMenu .user-name').first().textContent().catch(() => '')) || '').replace(/\s+/g, ' ').trim();
      saveCache();
    }
    return cache.user;
  }

  // ================================================================== builders (run once, reused)
  /** Project: created Active, then each status of SCENARIO.project.changes saved one after the other. */
  async function project(f, testInfo, tc) {
    if (!cache.P) {
      const n = nextAttempt('P');
      const projectName = suffixed(SCENARIO.project.projectName, n);
      cache.P = await test.step(`Create the project "${projectName}"`, async () => {
        await f.pp.gotoCreate();
        const account = (await f.pp.accountOptions()).find(a => a.name === SCENARIO.account);
        if (!account) throw new Error(`Account "${SCENARIO.account}" is not offered on Add Project`);
        const values = await f.pp.fillForm({ projectName, accountId: account.id });
        expect(values.projectStatus, 'Project created Active').toBe(SCENARIO.project.initial);
        const record = await f.pp.submitNew();
        await logRecord(testInfo, tc, 'Project', projectName, `Account ${values.account}; status ${values.projectStatus}`, record);
        return { ...record, name: projectName, done: 0 };
      });
      saveCache();
    }
    const P = cache.P;
    while (P.done < SCENARIO.project.changes.length) {
      const to = SCENARIO.project.changes[P.done];
      const from = P.done ? SCENARIO.project.changes[P.done - 1] : SCENARIO.project.initial;
      await test.step(`Project status ${from} -> ${to}`, async () => {
        await pause(f.pp.page);
        await f.pe.gotoEdit(P.id);
        if ((await f.pe.values()).projectStatus !== to) {
          await f.pe.update({ projectStatus: to });
          await f.pe.save();
          await f.pe.gotoEdit(P.id);
        }
        expect((await f.pe.values()).projectStatus, `Project saved ${to}`).toBe(to);
        await recordUpdated(testInfo, MODULE, tc, { projectName: P.name, projectStatus: from }, { projectName: P.name, projectStatus: to }, P);
      });
      P.done++;
      saveCache();
    }
    return P;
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

  /** Add Deliverable (no workflow, no project) with SCENARIO[key]: status Active, stage Planning. */
  async function createDeliverable(f, testInfo, tc, key) {
    cache.del = cache.del || {};
    if (cache.del[key]) return cache.del[key];
    const dt = await deliverableType(f, testInfo, tc);
    const s = SCENARIO[key];
    const n = nextAttempt(`del-${key}`);
    const delName = suffixed(s.serviceName, n);
    const record = await test.step(`Create the Deliverable "${delName}"`, async () => {
      const sp = f.sp;
      let accountId = '';
      await expect(async () => {
        await sp.gotoCreate();
        accountId = await sp.account.locator('option').evaluateAll((os, a) => (os.find(o => o.text.trim() === a) || os.find(o => o.value) || {}).value, SCENARIO.account);
        await expect(sp.serviceItem.locator('option', { hasText: dt.name }), 'Deliverable Type offered').toHaveCount(1, { timeout: 5_000 });
      }).toPass({ timeout: 120_000, intervals: [5_000, 10_000] });
      await sp.selectAccount(accountId);
      await sp.selectItem(dt.name);
      if (await sp.template.inputValue().catch(() => '')) await sp.clearSelect(sp.template);
      await sp.serviceName.fill(delName);
      if (!(await sp.stage.isDisabled())) await sp.pick(sp.stage, { text: s.initialStage });
      const values = await sp.formValues();
      const saved = await sp.submitNew();
      await logRecord(testInfo, tc, 'Deliverable', delName, `Deliverable Type ${dt.name}; no workflow; account ${values.account}; created ${s.initialStatus} / ${s.initialStage}`, saved);
      return { ...saved, name: delName, done: 0 };
    });
    await test.step('Created with the expected status and stage', async () => {
      await f.sp.gotoEdit(record.id);
      expect(await f.sp.valueText(f.sp.status), 'Status on create').toBe(s.initialStatus);
      expect(await f.sp.valueText(f.sp.stage), 'Stage on create').toBe(s.initialStage);
    });
    cache.del[key] = record;
    saveCache();
    return record;
  }

  /** The lifecycle Deliverable: created, then each status / stage change of SCENARIO.service.changes saved separately. */
  async function service(f, testInfo, tc) {
    const S = await createDeliverable(f, testInfo, tc, 'service');
    const changes = SCENARIO.service.changes;
    while (S.done < changes.length) {
      const ch = changes[S.done];
      const [field, label, value] = ch.stage ? ['stage', 'serviceStage', ch.stage] : ['status', 'serviceStatus', ch.status];
      await test.step(`Deliverable ${field} -> ${value}`, async () => {
        await pause(f.sp.page);
        await f.sp.gotoEdit(S.id);
        const before = await f.sp.valueText(f.sp[field]);
        if (before !== value) {
          await f.sp.pick(f.sp[field], { text: value });
          await f.sp.save();
          await f.sp.gotoEdit(S.id);
        }
        expect(await f.sp.valueText(f.sp[field]), `${field} saved`).toBe(value);
        await recordUpdated(testInfo, MODULE, tc, { serviceName: S.name, [label]: before }, { serviceName: S.name, [label]: value }, S);
      });
      S.done++;
      saveCache();
    }
    return S;
  }

  /** Work item on its own Deliverable: created Not Started, then each status of SCENARIO.workItem.changes. */
  async function workItem(f, testInfo, tc) {
    const D = await createDeliverable(f, testInfo, tc, 'workItemService');
    const w = SCENARIO.workItem;
    if (!cache.W) {
      cache.W = await test.step(`Add the work item "${w.name}"`, async () => {
        await f.cw.openAdd(D.id);
        await f.cw.fill({ name: w.name, role: w.role, estimatedHours: w.estimatedHours, description: w.description });
        const r = await f.cw.save();
        expect(r.success, `Work item saved (${r.message || r.toast})`).toBe(true);
        const row = await f.cw.waitForRow(D.id, w.name);
        const record = { id: row.id, url: `${new URL(f.cw.page.url()).origin}/WorkItem/Edit/${row.id}` };
        await logRecord(testInfo, tc, 'Work Item', w.name, `Deliverable ${D.name}; Role ${w.role}; ${w.estimatedHours} h; status ${w.initial}`, record);
        return { ...record, name: w.name, done: 0 };
      });
      saveCache();
    }
    const W = cache.W;
    while (W.done < w.changes.length) {
      const to = w.changes[W.done];
      const from = W.done ? w.changes[W.done - 1] : w.initial;
      await test.step(`Work item status ${from} -> ${to}`, async () => {
        await pause(f.cw.page);
        await f.cw.openWorkItems(D.id);
        const row = (await f.cw.gridRows()).find(r => r.id === String(W.id));
        if (!row || row.status !== to) await f.cw.updateWorkItem(w.name, { status: to });
        await f.cw.openWorkItems(D.id);
        await expect.poll(async () => ((await f.cw.gridRows()).find(r => r.id === String(W.id)) || {}).status, { message: `Work item ${to}`, timeout: 30_000 }).toBe(to);
        await recordUpdated(testInfo, MODULE, tc, { serviceName: D.name, workItem: `${w.name}: ${from}` }, { serviceName: D.name, workItem: `${w.name}: ${to}` }, W);
      });
      W.done++;
      saveCache();
    }
    return W;
  }

  const BUILD = { project, service, workItem, freshService: (f, testInfo, tc) => createDeliverable(f, testInfo, tc, 'freshService') };
  const KIND = { project: 'project', service: 'service', workItem: 'workItem', freshService: 'service' };

  /** Builds / reuses the record, records the test values and opens its History tab (all rows shown). */
  async function start(f, testInfo, tc, which, values = {}) {
    await applyAllureLabels(tc, MODULE);
    const rec = await BUILD[which](f, testInfo, tc);
    const expected = EXPECTED[which];
    await recordTestValues(testInfo, { Record: `${rec.name} (#${rec.id})`, 'Lifecycle Events (oldest first)': expected.map(key), ...values });
    await recordUrl(testInfo, rec.url || '', `${which} #${rec.id}`);
    await f.lh.openEntityHistory(KIND[which], rec.id);
    await f.lh.showAllRows();
    return rec;
  }

  /** Records listed now, logged as an observation. */
  async function listed(f, testInfo, label = 'History') {
    const rows = await f.lh.historyEntries();
    observe(testInfo, `${label} (${await f.lh.dateSort()}): ${describeRows(rows)}`);
    return rows;
  }

  function expectChronological(rows, direction, what) {
    const t = stamps(rows);
    expect(t.every(n => !Number.isNaN(n)), `${what}: every record has a timestamp`).toBe(true);
    const ok = t.every((n, i) => i === 0 || (direction === SORT.newest ? n <= t[i - 1] : n >= t[i - 1]));
    expect(ok, `${what}: timestamps ${direction === SORT.newest ? 'never increase' : 'never decrease'} down the list (${rows.map(r => r.dateUtc).join(', ')})`).toBe(true);
  }

  const T = (tc, fn) => test(tcTitle(tc), tcDetails(tc, MODULE), async ({ lifecycleHistoryPage, projectPage, projectEditPage, serviceItemEditPage, serviceEditPage, createWorkItemPage }, testInfo) =>
    fn(fx({ lifecycleHistoryPage, projectPage, projectEditPage, serviceItemEditPage, serviceEditPage, createWorkItemPage }), testInfo));

  // ================================================================== Project (TC-1, BR-3)
  T(c.projectHistory, async (f, testInfo) => {
    await start(f, testInfo, c.projectHistory, 'project');
    const rows = await listed(f, testInfo);
    await snap(f.lh.page, testInfo, 'project-history');
    expect(shownGroups(rows), 'Every status change, newest first').toEqual(expectedGroups(EXPECTED.project));
  });

  T(c.projectStatusOnly, async (f, testInfo) => {
    await start(f, testInfo, c.projectStatusOnly, 'project');
    const rows = await listed(f, testInfo);
    expect(rows.length, 'Records listed').toBeGreaterThan(0);
    expect([...new Set(rows.map(r => r.type))], 'Status records only').toEqual(['Status']);
    expect(await f.lh.viewModes(), 'No Stage / Status / Both control').toEqual([]);
  });

  T(c.projectNewestFirst, async (f, testInfo) => {
    await start(f, testInfo, c.projectNewestFirst, 'project', { 'Expected Sort': 'Newest first (Descending)' });
    expect(await f.lh.dateSort(), 'Date sorted descending').toBe(SORT.newest);
    const rows = await listed(f, testInfo);
    expectChronological(rows, SORT.newest, 'Project');
    expect(key(rows[0]), 'Newest record first').toBe(key(EXPECTED.project[EXPECTED.project.length - 1]));
  });

  T(c.projectRowDetails, async (f, testInfo) => {
    await start(f, testInfo, c.projectRowDetails, 'project');
    const me = await userName(f);
    const initials = me.split(/\s+/).map(w => w[0]).join('').toUpperCase().slice(0, 2);
    const rows = await listed(f, testInfo);
    for (const r of rows) {
      expect.soft(r.state, 'State shown').not.toBe('');
      expect.soft(r.dateText, `${key(r)}: date shown`).not.toBe('');
      expect.soft(Number.isNaN(Date.parse(`${r.dateUtc}Z`)), `${key(r)}: change timestamp`).toBe(false);
      expect.soft(r.user, `${key(r)}: changed by ${me}`).toBe(initials);
      expect.soft(r.justification, `${key(r)}: no justification`).toBe(TEXT.noJustification);
    }
    expect(testInfo.errors, 'Every record shows state, date and user').toHaveLength(0);
  });

  T(c.projectInitial, async (f, testInfo) => {
    await start(f, testInfo, c.projectInitial, 'project', { 'Initial Status': SCENARIO.project.initial });
    const rows = await listed(f, testInfo);
    expect(key(rows[rows.length - 1]), 'Oldest record = the initial status').toBe(`Status: ${SCENARIO.project.initial}`);
  });

  // ================================================================== Work Item (TC-2, BR-3)
  T(c.workItemHistory, async (f, testInfo) => {
    await start(f, testInfo, c.workItemHistory, 'workItem');
    const rows = await listed(f, testInfo);
    await snap(f.lh.page, testInfo, 'work-item-history');
    expect(shownGroups(rows), 'Every status change, newest first').toEqual(expectedGroups(EXPECTED.workItem));
    expectChronological(rows, SORT.newest, 'Work Item');
  });

  T(c.workItemStatusOnly, async (f, testInfo) => {
    await start(f, testInfo, c.workItemStatusOnly, 'workItem');
    const rows = await listed(f, testInfo);
    expect([...new Set(rows.map(r => r.type))], 'Status records only').toEqual(['Status']);
    expect(await f.lh.viewModes(), 'No view mode control').toEqual([]);
  });

  T(c.workItemInitial, async (f, testInfo) => {
    await start(f, testInfo, c.workItemInitial, 'workItem', { 'Initial Status': SCENARIO.workItem.initial });
    const rows = await listed(f, testInfo);
    expect(key(rows[rows.length - 1]), 'Oldest record = the initial status').toBe(`Status: ${SCENARIO.workItem.initial}`);
  });

  T(c.workItemOldestFirst, async (f, testInfo) => {
    await start(f, testInfo, c.workItemOldestFirst, 'workItem', { Action: 'Click the Date header once' });
    const flip = await f.lh.flipDateSort();
    const rows = await listed(f, testInfo, 'After the click');
    await snap(f.lh.page, testInfo, 'oldest-first');
    expect(flip.sort, 'Ascending').toBe(SORT.oldest);
    expect(shownGroups(rows), 'Oldest first').toEqual(expectedGroups(EXPECTED.workItem, SORT.oldest));
    expectChronological(rows, SORT.oldest, 'Work Item');
  });

  // ================================================================== Deliverable (TC-3 / 4 / 5, BR-4 / 5 / 6)
  T(c.serviceDefaultBoth, async (f, testInfo) => {
    await start(f, testInfo, c.serviceDefaultBoth, 'service', { 'Expected View Mode': VIEW.both });
    const modes = await f.lh.viewModes();
    const rows = await listed(f, testInfo);
    await snap(f.lh.page, testInfo, 'deliverable-both');
    observe(testInfo, `View modes: ${JSON.stringify(modes)}`);
    expect(modes.map(m => m.value).sort(), 'Stage / Status / Both offered').toEqual([VIEW.both, VIEW.stage, VIEW.status].sort());
    expect(modes.filter(m => m.checked).map(m => m.value), 'Both selected').toEqual([VIEW.both]);
    expect(rows.filter(r => r.type === 'Status').length, 'Status records').toBe(only(EXPECTED.service, 'Status').length);
    expect(rows.filter(r => r.type === 'Stage').length, 'Stage records').toBe(only(EXPECTED.service, 'Stage').length);
  });

  T(c.serviceStatusMode, async (f, testInfo) => {
    await start(f, testInfo, c.serviceStatusMode, 'service', { 'View Mode': VIEW.status });
    await f.lh.chooseViewMode(VIEW.status);
    const rows = await listed(f, testInfo, 'Status view');
    await snap(f.lh.page, testInfo, 'status-view');
    expect([...new Set(rows.map(r => r.type))], 'Status records only').toEqual(['Status']);
    expect(shownGroups(rows), 'Every status change, newest first').toEqual(expectedGroups(only(EXPECTED.service, 'Status')));
  });

  T(c.serviceStageMode, async (f, testInfo) => {
    await start(f, testInfo, c.serviceStageMode, 'service', { 'View Mode': VIEW.stage });
    await f.lh.chooseViewMode(VIEW.stage);
    const rows = await listed(f, testInfo, 'Stage view');
    await snap(f.lh.page, testInfo, 'stage-view');
    expect([...new Set(rows.map(r => r.type))], 'Stage records only').toEqual(['Stage']);
    expect(shownGroups(rows), 'Every stage change, newest first').toEqual(expectedGroups(only(EXPECTED.service, 'Stage')));
  });

  T(c.serviceBothAgain, async (f, testInfo) => {
    await start(f, testInfo, c.serviceBothAgain, 'service', { 'View Modes': [VIEW.stage, VIEW.status, VIEW.both] });
    const all = (await f.lh.historyEntries()).length;
    const counts = {};
    for (const mode of [VIEW.stage, VIEW.status, VIEW.both]) {
      await f.lh.chooseViewMode(mode);
      counts[mode] = (await f.lh.historyEntries()).length;
    }
    observe(testInfo, `Records on open ${all}; ${JSON.stringify(counts)}`);
    expect(counts[VIEW.stage] + counts[VIEW.status], 'Stage + Status = all').toBe(all);
    expect(counts[VIEW.both], 'Both shows every record again').toBe(all);
    expect(all, 'All records').toBe(EXPECTED.service.length);
  });

  T(c.serviceMergedOrder, async (f, testInfo) => {
    await start(f, testInfo, c.serviceMergedOrder, 'service', { 'View Mode': VIEW.both, Sort: 'Newest first' });
    const rows = await listed(f, testInfo);
    expectChronological(rows, SORT.newest, 'Merged history');
    expect(shownGroups(rows), 'Merged chronological sequence').toEqual(expectedGroups(EXPECTED.service));
  });

  T(c.serviceOldestFirst, async (f, testInfo) => {
    await start(f, testInfo, c.serviceOldestFirst, 'service', { Action: 'Click the Date header once' });
    const flip = await f.lh.flipDateSort();
    const rows = await listed(f, testInfo, 'After the click');
    await snap(f.lh.page, testInfo, 'merged-oldest-first');
    expect(flip.sort, 'Ascending').toBe(SORT.oldest);
    expectChronological(rows, SORT.oldest, 'Merged history');
    expect(shownGroups(rows), 'Oldest first').toEqual(expectedGroups(EXPECTED.service, SORT.oldest));
  });

  T(c.serviceInitial, async (f, testInfo) => {
    await start(f, testInfo, c.serviceInitial, 'service', { 'Initial Status': SCENARIO.service.initialStatus, 'Initial Stage': SCENARIO.service.initialStage });
    const rows = await listed(f, testInfo);
    const groups = shownGroups(rows);
    expect(groups[groups.length - 1], 'Oldest: initial status and stage, saved together')
      .toEqual([`Stage: ${SCENARIO.service.initialStage}`, `Status: ${SCENARIO.service.initialStatus}`].sort());
  });

  T(c.modeAndSort, async (f, testInfo) => {
    await start(f, testInfo, c.modeAndSort, 'service', { 'View Mode': VIEW.status, Action: 'Click the Date header once' });
    await f.lh.chooseViewMode(VIEW.status);
    const flip = await f.lh.flipDateSort();
    const rows = await listed(f, testInfo, 'Status view, inverted');
    expect(flip.sort, 'Ascending').toBe(SORT.oldest);
    expect([...new Set(rows.map(r => r.type))], 'Still Status records only').toEqual(['Status']);
    expect(shownGroups(rows), 'Status changes oldest first').toEqual(expectedGroups(only(EXPECTED.service, 'Status'), SORT.oldest));
  });

  T(c.modeNotPersisted, async (f, testInfo) => {
    await start(f, testInfo, c.modeNotPersisted, 'service', { 'View Mode Before Reload': VIEW.stage });
    await f.lh.chooseViewMode(VIEW.stage);
    expect((await f.lh.viewModes()).find(m => m.checked).value, 'Stage chosen').toBe(VIEW.stage);
    await f.lh.reloadHistory();
    await f.lh.showAllRows();
    const modes = await f.lh.viewModes();
    const rows = await listed(f, testInfo, 'After the reload');
    expect(modes.filter(m => m.checked).map(m => m.value), 'Both again after the reload').toEqual([VIEW.both]);
    expect(rows.length, 'Every record listed').toBe(EXPECTED.service.length);
  });

  T(c.sortBack, async (f, testInfo) => {
    await start(f, testInfo, c.sortBack, 'service', { Action: 'Click the Date header twice' });
    const first = shownGroups(await f.lh.historyEntries());
    const a = await f.lh.flipDateSort();
    const b = await f.lh.flipDateSort();
    const rows = await listed(f, testInfo, 'After two clicks');
    expect([a.sort, b.sort], 'Ascending, then descending').toEqual([SORT.oldest, SORT.newest]);
    expect(shownGroups(rows), 'Same order as on open').toEqual(first);
  });

  T(c.sortPreference, async (f, testInfo) => {
    await start(f, testInfo, c.sortPreference, 'service', { Action: 'Click the Date header once, reload the page', 'Expected After Reload': 'Oldest first' });
    const flip = await f.lh.flipDateSort();
    observe(testInfo, `Sort after the click: ${flip.sort}; request sent: ${flip.requested}`);
    expect(flip.sort, 'Ascending').toBe(SORT.oldest);
    try {
      await f.lh.reloadHistory();
      await f.lh.showAllRows();
      const rows = await listed(f, testInfo, 'After the reload');
      expect(await f.lh.dateSort(), 'Preferred sort (oldest first) kept after the reload').toBe(SORT.oldest);
      expectChronological(rows, SORT.oldest, 'After the reload');
    } finally {
      // leave the user's preference as it was (newest first) in case the app does save it
      if ((await f.lh.dateSort().catch(() => '')) === SORT.oldest) await f.lh.sortByDate(SORT.newest).catch(() => {});
    }
  });

  // ================================================================== rules
  T(c.fieldChangeExcluded, async (f, testInfo) => {
    const S = await start(f, testInfo, c.fieldChangeExcluded, 'service', { 'Field Changed': 'Description', 'New Description': SCENARIO.service.description });
    const before = await listed(f, testInfo, 'Before the Description change');
    if (!cache.descriptionEdited) {
      await test.step('Edit the Deliverable Description (field-level change)', async () => {
        await pause(f.sp.page);
        await f.sp.gotoEdit(S.id);
        const old = await f.sp.description.inputValue();
        await f.sp.description.fill(SCENARIO.service.description);
        await f.sp.save();
        await f.sp.gotoEdit(S.id);
        expect(await f.sp.description.inputValue(), 'Description saved').toBe(SCENARIO.service.description);
        await recordUpdated(testInfo, MODULE, c.fieldChangeExcluded, { serviceName: S.name, description: old }, { serviceName: S.name, description: SCENARIO.service.description }, S);
      });
      cache.descriptionEdited = true;
      saveCache();
    }
    await f.lh.openEntityHistory('service', S.id);
    await f.lh.showAllRows();
    const after = await listed(f, testInfo, 'After the Description change');
    expect(after.length, 'No new lifecycle record').toBe(EXPECTED.service.length);
    expect(shownGroups(after), 'Same lifecycle records').toEqual(shownGroups(before));
    expect(after.map(r => r.state).join(' '), 'Description not listed').not.toContain(SCENARIO.service.description);
  });

  T(c.immutable, async (f, testInfo) => {
    await applyAllureLabels(c.immutable, MODULE);
    const found = {};
    for (const which of ['project', 'service', 'workItem']) {
      const rec = await BUILD[which](f, testInfo, c.immutable);
      await f.lh.openEntityHistory(KIND[which], rec.id);
      await f.lh.showAllRows();
      const rows = await f.lh.historyEntries();
      found[which] = { records: rows.length, controls: rows.reduce((n, r) => n + r.controls, 0) };
      await recordUrl(testInfo, rec.url || '', `${which} #${rec.id}`);
    }
    await recordTestValues(testInfo, { Records: Object.keys(found), Checked: 'Buttons, links and inputs inside lifecycle rows' });
    observe(testInfo, JSON.stringify(found));
    for (const [which, r] of Object.entries(found)) {
      expect.soft(r.records, `${which}: records listed`).toBeGreaterThan(0);
      expect.soft(r.controls, `${which}: no edit / delete control in a record`).toBe(0);
    }
    expect(testInfo.errors, 'No record can be edited or deleted').toHaveLength(0);
  });

  T(c.newServiceHistory, async (f, testInfo) => {
    await start(f, testInfo, c.newServiceHistory, 'freshService');
    const rows = await listed(f, testInfo);
    expect(shownGroups(rows), 'Initial status and stage only').toEqual(expectedGroups(EXPECTED.freshService));
  });

  T(c.typeIcons, async (f, testInfo) => {
    await start(f, testInfo, c.typeIcons, 'service');
    const rows = await listed(f, testInfo);
    for (const r of rows) expect.soft(r.iconTitle, `${key(r)}: type icon`).toBe(r.type);
    expect(testInfo.errors, 'Every record shows its type').toHaveLength(0);
  });

  // ================================================================== negative (AF-1, TC-7)
  for (const [tc, kind] of [[c.noAccessProject, 'project'], [c.noAccessService, 'service'], [c.noAccessWorkItem, 'workItem']]) {
    T(tc, async (f, testInfo) => {
      await applyAllureLabels(tc, MODULE);
      await recordTestValues(testInfo, { 'Record Type': kind, 'Record ID': INVALID.id, 'Expected Page': TEXT.accessDenied });
      await f.lh.openEntity(kind, INVALID.id);
      const denied = await f.lh.isAccessDenied();
      await snap(f.lh.page, testInfo, 'access-denied');
      observe(testInfo, `${f.lh.page.url()} - ${(await f.lh.mainText()).slice(0, 200)}`);
      expect(denied, 'Access Denied shown').toBe(true);
      expect(await f.lh.mainText(), 'Message').toContain(TEXT.accessDenied);
      await expect(f.lh.historyPane, 'No History tab').toHaveCount(0);
      await expect(f.lh.historyBodyRows, 'No lifecycle record').toHaveCount(0);
    });
  }

  T(c.invalidId, async (f, testInfo) => {
    await applyAllureLabels(c.invalidId, MODULE);
    await recordTestValues(testInfo, { 'Record ID': INVALID.text, 'Record Types': ['project', 'service', 'workItem'] });
    for (const kind of ['project', 'service', 'workItem']) {
      const status = await f.lh.openEntity(kind, INVALID.text).catch(() => -1);
      observe(testInfo, `${kind} "${INVALID.text}": HTTP ${status}; ${f.lh.page.url()}; denied ${await f.lh.isAccessDenied()}`);
      expect.soft(await f.lh.historyPane.count(), `${kind}: no History tab`).toBe(0);
      expect.soft(await f.lh.historyBodyRows.count(), `${kind}: no lifecycle record`).toBe(0);
    }
    expect(testInfo.errors, 'No lifecycle history for an invalid id').toHaveLength(0);
  });
});
