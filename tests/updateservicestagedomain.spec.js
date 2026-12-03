const fs = require('fs');
const path = require('path');
const { test, expect } = require('../fixtures/fixtures');
const { env } = require('../utils/testData');
const { UpdateServiceStagePage } = require('../pages/service/updateServiceStagePage');
const { MODULE, STAGES_OFFERED, WI, SERVICE_STATUS, TEMPLATES, DELIVERABLES, SCENARIO, PLANS, PROGRESS_HISTORY, RACE, INVALID, TEXT,
  stageCases: c } = require('../testData/updateServiceStageData');
const { tcDetails, tcTitle, applyAllureLabels, knownDefectFor, recordTestValues, recordCreated, recordUpdated, recordUrl } = require('../utils/testCase');

/**
 * Spec 62610 - Update Service.ServiceStage Domain Use Case (module SERV). The use case is driven through the UI channels
 * that invoke it: the Deliverable Stage of a Deliverable without a workflow (explicit stage update) and the work item
 * statuses of a Deliverable with a workflow (derived stage evaluation). Results are read from the Deliverable's stage and
 * the Stage records of its History tab (ServiceStageHistory).
 *
 * 31 test cases (TC_USS_001 - TC_USS_031):
 *   001-009  explicit: stage offered, valid change, one record with From / To, actor, save without change, same stage
 *            retried, rapid updates in order, status change (out of scope), two tabs at once (QA 1, 3, 4, 5, 11, 17, 18)
 *   010-014  negative: unknown stage, empty stage, no signed-in actor, unknown ServiceID on save / open (QA 2, 14, 15)
 *   015-024  derived (Progress Deliverable): template default stage, non-terminal status, progression, regression, Skipped,
 *            last step incomplete, all complete, full history (QA 6, 7, 13, 16, 19, 20)
 *   025-027  derived (Final Deliverable): earliest incomplete step decides, jump to the final stage, work item outside the
 *            workflow (QA 6, 13, 19)
 *   028-029  template default stage different from the first step (BR, 62850)
 *   030-031  no template -> no derivation (QA 8), concurrent work item completions (QA 5)
 * Not automated: QA Test Case 10 (SystemActor / isSystemGenerated - the History tab shows no such flag and a system actor
 * cannot act from the UI) and Test Case 12 (several active work items for one step - the UI adds work items outside steps).
 *
 * ONE WORKER, in file order (mode 'default'; the npm scripts add --workers=1). Records are built once by the first test
 * that needs them; the work item changes of the derived Deliverables follow testData PLANS and their progress is cached in
 * reports/.cache/update-service-stage-<RUN_ID>.json, so a restarted worker (or a single test run with --grep) continues
 * from the current state without replaying a change.
 * NO CLEANUP: every record stays in the sandbox and is listed in
 * reports/excel/update-service-stage/Atlas_UpdateServiceStage_<date>.xlsx.
 */

const CACHE_FILE = path.join(process.cwd(), 'reports', '.cache', `update-service-stage-${env.runId}.json`);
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
const states = records => records.map(r => r.state);
const describeRows = rows => rows.map(r => `${r.state} @ ${r.dateUtc} by ${r.user}`).join(' | ') || '(none)';
/** Adjacent Stage records with the same value (a duplicate record for one change). */
const duplicates = records => records.filter((r, i) => i > 0 && r.state === records[i - 1].state).map(r => `${r.state} @ ${r.dateUtc}`);

test.describe('Service - Update Service.ServiceStage Domain Use Case (62610)', () => {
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

  const fx = ({ updateServiceStagePage, lifecycleHistoryPage, workflowPublishPage, serviceItemEditPage }) =>
    ({ us: updateServiceStagePage, lh: lifecycleHistoryPage, wfp: workflowPublishPage, sie: serviceItemEditPage });
  const T = (tc, fn) => test(tcTitle(tc), tcDetails(tc, MODULE),
    async ({ updateServiceStagePage, lifecycleHistoryPage, workflowPublishPage, serviceItemEditPage }, testInfo) => {
      await applyAllureLabels(tc, MODULE);
      return fn(fx({ updateServiceStagePage, lifecycleHistoryPage, workflowPublishPage, serviceItemEditPage }), testInfo);
    });

  /** Initials of the signed-in user, as the History tab shows them. */
  async function userInitials(f) {
    if (!cache.user) {
      if (!(await f.us.page.locator('#userMenu').count())) await f.us.page.goto('/Task', { waitUntil: 'domcontentloaded' });
      cache.user = ((await f.us.page.locator('#userMenu .user-name').first().textContent().catch(() => '')) || '').replace(/\s+/g, ' ').trim();
      saveCache();
    }
    return cache.user.split(/\s+/).map(w => w[0]).join('').toUpperCase().slice(0, 2);
  }

  /** Lifecycle records of the Deliverable, newest first: { stage: [...], status: [...] } (History tab, all rows). */
  async function history(f, serviceId) {
    await f.lh.openEntityHistory('service', serviceId);
    await f.lh.showAllRows();
    const rows = await f.lh.historyEntries();
    return { stage: rows.filter(r => r.type === 'Stage'), status: rows.filter(r => r.type === 'Status') };
  }

  // ================================================================== builders (run once, reused)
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

  /** Template from scratch: Default Service Stage, steps (each with its Service Stage), published, compatible with the type. */
  async function template(f, testInfo, tc, key) {
    cache.tpl = cache.tpl || {};
    if (cache.tpl[key]) return cache.tpl[key];
    const dt = await deliverableType(f, testInfo, tc);
    const n = nextAttempt(`tpl-${key}`);
    const t = { ...TEMPLATES[key], templateName: suffixed(TEMPLATES[key].templateName, n) };
    const record = await test.step(`Build and publish the template "${t.templateName}"`, async () => {
      const wfe = f.wfp;
      await wfe.gotoList();
      await wfe.openWizard();
      await wfe.chooseMethod('scratch');
      await wfe.fillStandard({ templateName: t.templateName, description: t.description });
      expect(await wfe.submitStandard(), `"${t.templateName}" created`).toBe('created');
      const rec = wfe.record();
      await wfe.fillDetails({ defaultStage: t.defaultStage });
      expect((await wfe.saveDetails()).outcome, 'Default Service Stage saved').toBe('saved');
      await wfe.openWorkSteps();
      for (const s of t.steps) await wfe.addStep(s);
      await wfe.publishDraft();
      await logRecord(testInfo, tc, 'Workflow Template', t.templateName,
        `Version 1 published; default stage ${t.defaultStage}; steps: ${t.steps.map(s => `${s.stepName} (${s.serviceStage})`).join(', ')}`, rec);
      return { ...rec, name: t.templateName };
    });
    await test.step(`Deliverable Type: "${t.templateName}" compatible`, async () => {
      await f.sie.openEdit(dt.id);
      await f.sie.openWorkflowTemplatesTab();
      await f.sie.setCompatible(record.id, true);
    });
    cache.tpl[key] = record;
    saveCache();
    return record;
  }

  /** Add Deliverable on the account (DELIVERABLES[key]); keeps what it looked like right after the create in `created`. */
  async function deliverable(f, testInfo, tc, key) {
    cache.del = cache.del || {};
    if (cache.del[key]) return cache.del[key];
    const d = DELIVERABLES[key];
    const tpl = d.template ? await template(f, testInfo, tc, d.template) : null;
    const dt = await deliverableType(f, testInfo, tc);
    const n = nextAttempt(`del-${key}`);
    const delName = suffixed(d.name, n);
    const record = await test.step(`Create the Deliverable "${delName}"${tpl ? ` on "${tpl.name}"` : ' without a workflow'}`, async () => {
      const us = f.us;
      let accountId = '';
      await expect(async () => {
        await us.gotoCreate();
        accountId = await us.account.locator('option').evaluateAll((os, a) => (os.find(o => o.text.trim() === a) || os.find(o => o.value) || {}).value, SCENARIO.account);
        await expect(us.serviceItem.locator('option', { hasText: dt.name }), 'Deliverable Type offered').toHaveCount(1, { timeout: 5_000 });
      }).toPass({ timeout: 120_000, intervals: [5_000, 10_000] });
      await us.selectAccount(accountId);
      await us.selectItem(dt.name);
      if (tpl) await us.chooseTemplate(tpl.name);
      else if (await us.template.inputValue().catch(() => '')) await us.clearSelect(us.template);
      await us.serviceName.fill(delName);
      if (d.stage && !(await us.stage.isDisabled())) await us.pick(us.stage, { text: d.stage });
      const values = await us.formValues();
      const saved = await us.submitNew();
      await logRecord(testInfo, tc, 'Deliverable', delName,
        `Deliverable Type ${dt.name}; workflow ${tpl ? tpl.name : 'none'}; account ${values.account}; stage on the form ${values.serviceStage || '(set by the template)'}`, saved);
      return { ...saved, name: delName };
    });
    record.created = await test.step('Read the Deliverable right after the create', async () => {
      await f.us.gotoEdit(record.id);
      const st = await f.us.stageState();
      const h = await history(f, record.id);
      return { ...st, stageRecords: states(h.stage), statusRecords: states(h.status) };
    });
    cache.del[key] = record;
    saveCache();
    return record;
  }

  /** Builds / reuses the Deliverable and records the test values. */
  async function start(f, testInfo, tc, key, values = {}) {
    const del = await deliverable(f, testInfo, tc, key);
    const d = DELIVERABLES[key];
    await recordTestValues(testInfo, { Deliverable: `${del.name} (#${del.id})`,
      'Workflow Template': d.template ? cache.tpl[d.template].name : '(none - explicit mode)', ...values });
    await recordUrl(testInfo, del.url || `/Service/Edit/${del.id}`, `Deliverable #${del.id}`);
    return del;
  }

  /** Sets work item statuses in order (idempotent) and logs each change in the Updates sheet. */
  async function statuses(f, testInfo, tc, del, changes) {
    for (const [s, status] of changes) {
      await test.step(`"${del.name}": ${s.stepName} -> ${status}`, async () => {
        const before = await f.us.ensureStatus(del.id, s.stepName, status);
        if (before !== status) {
          await recordUpdated(testInfo, MODULE, tc, { serviceName: del.name, workItem: `${s.stepName}: ${before}` }, { serviceName: del.name, workItem: `${s.stepName}: ${status}` }, del);
        }
      });
    }
  }

  /**
   * Brings a derived-mode Deliverable to PLANS[planKey][entry]: earlier entries not yet made are applied first (waiting for
   * their stage, no assertion), then the entry itself. Each entry is applied once; the Stage records before it are cached.
   * Returns { del, before (Stage records before the entry, newest first), plan entry }.
   */
  async function advance(f, testInfo, tc, delKey, planKey, entry) {
    const del = await deliverable(f, testInfo, tc, delKey);
    const plan = PLANS[planKey];
    cache.plan = cache.plan || {};
    const done = (cache.plan[delKey] = cache.plan[delKey] || { done: [], before: {} });
    for (const k of Object.keys(plan)) {
      if (!done.done.includes(k)) {
        if (!done.before[k]) {
          done.before[k] = (await history(f, del.id)).stage;
          saveCache();
        }
        await statuses(f, testInfo, tc, del, plan[k].changes);
        await f.us.waitForStage(del.id, plan[k].stage, { timeout: 60_000 });
        done.done.push(k);
        saveCache();
      }
      if (k === entry) break;
    }
    return { del, before: done.before[entry] || [], step: plan[entry] };
  }

  /** Waits for the derived stage, logs what is shown and asserts it. */
  async function expectStage(f, testInfo, del, expected, { stable = false } = {}) {
    const shown = await f.us.waitForStage(del.id, expected, { stableMs: stable ? SCENARIO.stableMs : 0 });
    await f.us.openWorkItems(del.id).catch(() => {});
    const list = await f.us.readinessStates().catch(() => []);
    observe(testInfo, `Stage ${shown}; work items: ${list.map(w => `${w.name}=${w.status}`).join(' | ')}`);
    await snap(f.us.page, testInfo, `stage-${shown.replace(/\W+/g, '-')}`);
    expect(shown, `Deliverable Stage (expected ${expected})`).toBe(expected);
    return shown;
  }

  /** A derived-mode test: the plan entry, then the expected stage and Stage record (or none). */
  function derivedTest(tc, delKey, planKey, entry, extra) {
    T(tc, async (f, testInfo) => {
      const p = PLANS[planKey][entry];
      await start(f, testInfo, tc, delKey, {
        'Work Item Changes': p.changes.map(([s, st]) => `${s.stepName} -> ${st}`),
        'Expected Stage': p.stage, 'Expected Stage Record': p.record ? `+1 (${p.stage})` : 'none',
      });
      const { del, before, step } = await advance(f, testInfo, tc, delKey, planKey, entry);
      await expectStage(f, testInfo, del, step.stage, { stable: !step.record });
      const after = (await history(f, del.id)).stage;
      observe(testInfo, `Stage records before: ${describeRows(before)} || after: ${describeRows(after)}`);
      if (step.record) {
        expect(after.length, 'Exactly one new Stage record').toBe(before.length + 1);
        expect(after[0].state, 'Newest Stage record').toBe(step.stage);
        expect(after[1] ? after[1].state : '', 'Previous Stage record (From)').toBe(before[0] ? before[0].state : '');
      } else {
        expect(states(after), 'No new Stage record (No Change Required)').toEqual(states(before));
      }
      if (extra) await extra(f, testInfo, del, after);
    });
  }

  /** The explicit change of TC_USS_002 - 004 (made once): { before, after, result } histories around it. */
  async function explicitChange(f, testInfo, tc) {
    const M = await deliverable(f, testInfo, tc, 'manual');
    if (!cache.explicit) {
      if (!cache.explicitBefore) {
        cache.explicitBefore = await history(f, M.id);
        saveCache();
      }
      const result = await test.step(`Stage -> ${SCENARIO.explicit.change}, Save`, () => f.us.changeStage(M.id, SCENARIO.explicit.change));
      await recordUpdated(testInfo, MODULE, tc, { serviceName: M.name, serviceStage: result.before }, { serviceName: M.name, serviceStage: result.after }, M);
      cache.explicit = { before: cache.explicitBefore, after: await history(f, M.id), result };
      saveCache();
    }
    return cache.explicit;
  }

  /** Stage + Stage / Status records of the Manual Deliverable before a negative attempt. */
  async function snapshot(f, M) {
    // a rejected request can leave the user signed out for a few minutes; if the sandbox does not sign the user in again the
    // case cannot be checked (sandbox problem, not a failure of the case): skip it
    if (!(await f.us.ensureSession(M.id))) test.skip(true, 'Skipped: the sandbox kept the user signed out ("Something went wrong, and we signed you out") - the case could not be checked');
    const h = await history(f, M.id);
    return { stage: await f.us.stageOf(M.id), stageRecords: states(h.stage), statusRecords: states(h.status) };
  }
  async function expectUnchanged(f, testInfo, M, before) {
    const now = await snapshot(f, M);
    observe(testInfo, `Before: ${JSON.stringify(before)} || after: ${JSON.stringify(now)}`);
    expect(now.stage, 'Stage unchanged').toBe(before.stage);
    expect(now.stageRecords, 'No Stage record added').toEqual(before.stageRecords);
    expect(now.statusRecords, 'No Status record added').toEqual(before.statusRecords);
  }
  const otherStage = (current, ...preferred) => preferred.find(s => s !== current);

  // ================================================================== explicit stage update (Manual Deliverable)
  T(c.explicitOffered, async (f, testInfo) => {
    const M = await start(f, testInfo, c.explicitOffered, 'manual', { 'Expected Stages': STAGES_OFFERED, 'Created Stage': DELIVERABLES.manual.stage });
    await f.us.gotoEdit(M.id);
    const st = await f.us.stageState();
    const choices = await f.us.stageChoices();
    const required = await f.us.stage.getAttribute('data-val-required');
    observe(testInfo, `State ${JSON.stringify(st)}; offered ${choices.map(o => `${o.name}${o.terminal ? '*' : ''}`).join(', ')}; required "${required}"; created ${JSON.stringify(M.created)}`);
    await snap(f.us.page, testInfo, 'manual-deliverable');
    expect(st.locked, 'Deliverable Stage editable (no workflow)').toBe(false);
    expect(st.workflow, 'No workflow').toBe('');
    expect(choices.map(o => o.name), 'Stages offered').toEqual(expect.arrayContaining(STAGES_OFFERED));
    expect(required, 'Deliverable Stage required').toContain(TEXT.stageRequired);
    expect(M.created.stage, 'Stage right after the create').toBe(DELIVERABLES.manual.stage);
    expect(M.created.stageRecords, 'One Stage record right after the create').toEqual([DELIVERABLES.manual.stage]);
  });

  T(c.explicitChange, async (f, testInfo) => {
    await start(f, testInfo, c.explicitChange, 'manual', { 'Stage Before': DELIVERABLES.manual.stage, 'Requested Stage': SCENARIO.explicit.change });
    const { result } = await explicitChange(f, testInfo, c.explicitChange);
    observe(testInfo, JSON.stringify(result));
    await snap(f.us.page, testInfo, 'stage-saved');
    expect(result.http, 'Save accepted').toBeLessThan(400);
    expect(result.after, 'Stage saved').toBe(SCENARIO.explicit.change);
  });

  T(c.explicitHistory, async (f, testInfo) => {
    await start(f, testInfo, c.explicitHistory, 'manual', { From: DELIVERABLES.manual.stage, To: SCENARIO.explicit.change });
    const { before, after } = await explicitChange(f, testInfo, c.explicitHistory);
    observe(testInfo, `Stage records before: ${describeRows(before.stage)} || after: ${describeRows(after.stage)}`);
    expect(after.stage.length, 'Exactly one new Stage record').toBe(before.stage.length + 1);
    expect(after.stage[0].state, 'To (newest Stage record)').toBe(SCENARIO.explicit.change);
    expect(after.stage[1].state, 'From (previous Stage record)').toBe(before.stage[0].state);
    expect(before.stage[0].state, 'From = the stage before the change').toBe(DELIVERABLES.manual.stage);
    expect(states(after.status), 'No Status record added').toEqual(states(before.status));
  });

  T(c.explicitActor, async (f, testInfo) => {
    await start(f, testInfo, c.explicitActor, 'manual', { Actor: 'signed-in user (Person)' });
    const { after } = await explicitChange(f, testInfo, c.explicitActor);
    const initials = await userInitials(f);
    const r = after.stage[0];
    const age = Date.now() - Date.parse(`${r.dateUtc}Z`);
    observe(testInfo, `Record ${r.state} @ ${r.dateUtc} (${r.dateText}) by ${r.user}; user ${cache.user}`);
    expect(r.state, 'Record of the explicit change').toBe(SCENARIO.explicit.change);
    expect(r.user, `ChangedBy = ${cache.user}`).toBe(initials);
    expect(Number.isNaN(age), 'ChangedAtUtc shown').toBe(false);
    expect(age, 'ChangedAtUtc = time of the change (within a day)').toBeLessThan(24 * 3_600_000);
    expect(age, 'ChangedAtUtc not in the future').toBeGreaterThan(-5 * 60_000);
  });

  T(c.noChangeSave, async (f, testInfo) => {
    const M = await start(f, testInfo, c.noChangeSave, 'manual', { 'Field Changed': 'Description', 'New Description': SCENARIO.explicit.description });
    const before = await snapshot(f, M);
    await test.step('Edit the Description only, Save', async () => {
      await f.us.gotoEdit(M.id);
      const old = await f.us.description.inputValue();
      await f.us.description.fill(SCENARIO.explicit.description);
      expect(await f.us.save(), 'Save accepted').toBeLessThan(400);
      if (old !== SCENARIO.explicit.description) {
        await recordUpdated(testInfo, MODULE, c.noChangeSave, { serviceName: M.name, description: old }, { serviceName: M.name, description: SCENARIO.explicit.description }, M);
      }
    });
    await f.us.gotoEdit(M.id);
    expect(await f.us.description.inputValue(), 'Description saved').toBe(SCENARIO.explicit.description);
    await expectUnchanged(f, testInfo, M, before);
  });

  T(c.sameStageRetry, async (f, testInfo) => {
    const M = await start(f, testInfo, c.sameStageRetry, 'manual', { Action: 'Current stage re-selected, Save twice' });
    const before = await snapshot(f, M);
    await recordTestValues(testInfo, { 'Requested Stage': before.stage });
    for (const n of [1, 2]) {
      const r = await test.step(`Save ${n}: stage ${before.stage} (unchanged)`, () => f.us.changeStage(M.id, before.stage, { force: true }));
      expect(r.http, `Save ${n} accepted`).toBeLessThan(400);
    }
    await expectUnchanged(f, testInfo, M, before);
  });

  T(c.rapidUpdates, async (f, testInfo) => {
    const M = await start(f, testInfo, c.rapidUpdates, 'manual', { 'Stages (in order)': SCENARIO.explicit.rapid });
    const before = await history(f, M.id);
    for (const stage of SCENARIO.explicit.rapid) {
      const r = await test.step(`Stage -> ${stage}, Save (no pause)`, () => f.us.changeStage(M.id, stage));
      expect(r.after, `${stage} saved`).toBe(stage);
      await recordUpdated(testInfo, MODULE, c.rapidUpdates, { serviceName: M.name, serviceStage: r.before }, { serviceName: M.name, serviceStage: r.after }, M);
    }
    const after = await history(f, M.id);
    await snap(f.us.page, testInfo, 'rapid-history');
    observe(testInfo, `Stage records: ${describeRows(after.stage)}`);
    const expected = [...SCENARIO.explicit.rapid].reverse();
    expect(after.stage.length, `${expected.length} new Stage records`).toBe(before.stage.length + expected.length);
    expect(states(after.stage.slice(0, expected.length)), 'Newest records in the order of the saves').toEqual(expected);
    const t = after.stage.slice(0, expected.length).map(r => Date.parse(`${r.dateUtc}Z`));
    expect(t.every((n, i) => i === 0 || n <= t[i - 1]), `Timestamps in order (${after.stage.slice(0, 3).map(r => r.dateUtc).join(', ')})`).toBe(true);
    expect(await f.us.stageOf(M.id), 'Final stage').toBe(SCENARIO.explicit.rapid[SCENARIO.explicit.rapid.length - 1]);
  });

  T(c.statusNoStage, async (f, testInfo) => {
    const M = await start(f, testInfo, c.statusNoStage, 'manual', { 'Status Changes': [`${SERVICE_STATUS.active} -> ${SERVICE_STATUS.paused}`, `${SERVICE_STATUS.paused} -> ${SERVICE_STATUS.active}`] });
    const before = await snapshot(f, M);
    for (const status of [SERVICE_STATUS.paused, SERVICE_STATUS.active]) {
      await test.step(`Status -> ${status}, Save`, async () => {
        await f.us.gotoEdit(M.id);
        const old = await f.us.valueText(f.us.status);
        await f.us.pick(f.us.status, { text: status });
        expect(await f.us.save(), 'Save accepted').toBeLessThan(400);
        await recordUpdated(testInfo, MODULE, c.statusNoStage, { serviceName: M.name, serviceStatus: old }, { serviceName: M.name, serviceStatus: status }, M);
      });
    }
    const now = await snapshot(f, M);
    observe(testInfo, `Before: ${JSON.stringify(before)} || after: ${JSON.stringify(now)}`);
    expect(now.stage, 'Stage unchanged').toBe(before.stage);
    expect(now.stageRecords, 'No Stage record added').toEqual(before.stageRecords);
    expect(now.statusRecords.slice(0, 2), 'Two Status records (Pause, Active)').toEqual([SERVICE_STATUS.active, SERVICE_STATUS.paused]);
  });

  T(c.explicitConcurrency, async (f, testInfo) => {
    const M = await start(f, testInfo, c.explicitConcurrency, 'manual');
    const before = await history(f, M.id);
    const current = await f.us.stageOf(M.id);
    // two requested stages, both different from the current one (a rerun may start from either)
    const [first, stalePick] = [SCENARIO.explicit.race.first, SCENARIO.explicit.race.stale, 'Review', 'Waiting'].filter(s => s !== current);
    await recordTestValues(testInfo, { 'Stage Before': current, 'Tab A Saves': first, 'Tab B Saves (stale form)': stalePick });
    const tabB = new UpdateServiceStagePage(await f.us.page.context().newPage());
    let a; let b;
    try {
      await f.us.gotoEdit(M.id);
      await tabB.gotoEdit(M.id);
      await f.us.pick(f.us.stage, { text: first });
      await tabB.pick(tabB.stage, { text: stalePick });
      a = await test.step(`Tab A: ${first}, Save`, () => f.us.save());
      b = await test.step(`Tab B (stale ServiceTS): ${stalePick}, Save`, () => tabB.attemptStageSave());
      await snap(tabB.page, testInfo, 'tab-b-after-save');
    } finally {
      await tabB.page.close().catch(() => {});
    }
    const final = await f.us.stageOf(M.id);
    const after = await history(f, M.id);
    observe(testInfo, `Tab A HTTP ${a}; tab B ${JSON.stringify(b)}; final stage ${final}; Stage records: ${describeRows(after.stage)}`);
    await recordUpdated(testInfo, MODULE, c.explicitConcurrency, { serviceName: M.name, serviceStage: current }, { serviceName: M.name, serviceStage: final }, M);
    expect([first, stalePick], 'Final stage = one of the requested stages').toContain(final);
    expect(after.stage[0].state, 'Newest Stage record = the stage saved').toBe(final);
    expect(after.stage.length - before.stage.length, 'One Stage record per applied change').toBe(final === stalePick ? 2 : 1);
    expect(duplicates(after.stage), 'No duplicate Stage record').toEqual([]);
  });

  // ================================================================== negative (Manual Deliverable)
  T(c.invalidStage, async (f, testInfo) => {
    const M = await start(f, testInfo, c.invalidStage, 'manual', { 'Requested Stage ID': INVALID.stageId, 'Requested Stage': INVALID.stageText });
    const before = await snapshot(f, M);
    await f.us.gotoEdit(M.id);
    const value = await f.us.injectStageOption(INVALID.stageId, INVALID.stageText);
    expect(value, 'Unknown stage selected in the form').toBe(INVALID.stageId);
    const r = await test.step(`Save with stage id ${INVALID.stageId}`, () => f.us.attemptStageSave());
    observe(testInfo, `Response ${JSON.stringify(r)}`);
    await snap(f.us.page, testInfo, 'invalid-stage');
    await expectUnchanged(f, testInfo, M, before);
  });

  T(c.emptyStage, async (f, testInfo) => {
    const M = await start(f, testInfo, c.emptyStage, 'manual', { 'Requested Stage': '(empty - "Select")', 'Expected Message': TEXT.stageRequired });
    const before = await snapshot(f, M);
    await f.us.gotoEdit(M.id);
    expect(await f.us.clearSelect(f.us.stage), 'Empty option offered').toBe(true);
    const r = await test.step('Save with no stage', () => f.us.attemptStageSave());
    observe(testInfo, `Response ${JSON.stringify(r)}`);
    await snap(f.us.page, testInfo, 'empty-stage');
    expect(r.validation.join(' '), 'Required message').toContain(TEXT.stageRequired);
    await expectUnchanged(f, testInfo, M, before);
  });

  T(c.missingActor, async (f, testInfo) => {
    const M = await start(f, testInfo, c.missingActor, 'manual', { Actor: '(none - session cookies removed)' });
    const before = await snapshot(f, M);
    const target = otherStage(before.stage, 'Review', 'Design');
    await recordTestValues(testInfo, { 'Requested Stage': target });
    const context = f.us.page.context();
    const cookies = await context.cookies();
    let r;
    await f.us.gotoEdit(M.id);
    await f.us.pick(f.us.stage, { text: target });
    try {
      await context.clearCookies();
      r = await test.step(`Save ${target} without a session`, () => f.us.attemptStageSave());
      await snap(f.us.page, testInfo, 'no-actor');
    } finally {
      await context.addCookies(cookies);
    }
    observe(testInfo, `Response ${JSON.stringify(r)}`);
    const refused = r.http >= 400 || /login|signin|AccessDenied|Identity\/Account/i.test(`${r.url} ${r.location}`);
    expect(refused, `Refused (HTTP ${r.http}, ${r.location || r.url})`).toBe(true);
    await expectUnchanged(f, testInfo, M, before);
  });

  T(c.invalidServiceSave, async (f, testInfo) => {
    const M = await start(f, testInfo, c.invalidServiceSave, 'manual', { 'Posted ServiceID': INVALID.serviceId });
    const before = await snapshot(f, M);
    const target = otherStage(before.stage, 'Review', 'Design');
    await recordTestValues(testInfo, { 'Requested Stage': target });
    await f.us.gotoEdit(M.id);
    await f.us.pick(f.us.stage, { text: target });
    const form = await f.us.retargetForm(INVALID.serviceId);
    expect(form.serviceId, 'Hidden ServiceID').toBe(INVALID.serviceId);
    const r = await test.step(`Save for ServiceID ${INVALID.serviceId}`, () => f.us.attemptStageSave());
    observe(testInfo, `Form ${JSON.stringify(form)}; response ${JSON.stringify(r)}`);
    await snap(f.us.page, testInfo, 'unknown-service-save');
    const refused = r.http >= 400 || r.alerts.length > 0 || /AccessDenied|Error|NotFound/i.test(`${r.url} ${r.location}`);
    expect(refused, `Refused (HTTP ${r.http}, ${r.location || r.url}${r.alerts.length ? `, ${r.alerts.join(' / ')}` : ''})`).toBe(true);
    await expectUnchanged(f, testInfo, M, before);
  });

  T(c.invalidServiceOpen, async (f, testInfo) => {
    await recordTestValues(testInfo, { ServiceID: INVALID.serviceId, 'Expected Page': INVALID.accessDenied });
    const status = await f.lh.openEntity('service', INVALID.serviceId);
    const denied = await f.lh.isAccessDenied();
    observe(testInfo, `HTTP ${status}; ${f.us.page.url()}; ${(await f.lh.mainText()).slice(0, 200)}`);
    await snap(f.us.page, testInfo, 'unknown-service');
    expect(denied, 'Access Denied shown').toBe(true);
    await expect(f.us.stage, 'No Deliverable Stage control').toHaveCount(0);
    await expect(f.us.saveButton, 'No Save').toHaveCount(0);
  });

  // ================================================================== derived stage evaluation (Progress Deliverable)
  T(c.defaultStage, async (f, testInfo) => {
    const P = await start(f, testInfo, c.defaultStage, 'progress', { 'Template Default Stage': TEMPLATES.stage.defaultStage,
      Steps: TEMPLATES.stage.steps.map(s => `${s.stepName} (${s.serviceStage})`) });
    observe(testInfo, `Right after the create: ${JSON.stringify(P.created)}`);
    await f.us.openWorkItems(P.id);
    const items = await f.us.readinessStates();
    await snap(f.us.page, testInfo, 'progress-created');
    expect(P.created.stage, 'Stage = template default').toBe(TEMPLATES.stage.defaultStage);
    expect(P.created.locked, 'Stage read-only (derived mode)').toBe(true);
    expect(P.created.stageRecords, 'One Stage record').toEqual([TEMPLATES.stage.defaultStage]);
    expect(items.map(w => w.name).sort(), 'One work item per step').toEqual(TEMPLATES.stage.steps.map(s => s.stepName).sort());
  });

  derivedTest(c.nonTerminalNoChange, 'progress', 'progress', 'scopeStarted');
  derivedTest(c.progression, 'progress', 'progress', 'scopeDone');
  derivedTest(c.progressionNext, 'progress', 'progress', 'designDone');
  derivedTest(c.regression, 'progress', 'progress', 'scopeReopened');
  derivedTest(c.recovery, 'progress', 'progress', 'scopeDoneAgain');
  derivedTest(c.skippedTerminal, 'progress', 'progress', 'buildSkipped');
  derivedTest(c.lastStepIncomplete, 'progress', 'progress', 'verifyOnHold');
  derivedTest(c.allComplete, 'progress', 'progress', 'verifyDone', async (f, testInfo, del) => {
    await f.us.openWorkItems(del.id);
    const items = await f.us.readinessStates();
    for (const s of TEMPLATES.stage.steps) {
      const w = items.find(i => i.name === s.stepName);
      expect([WI.completed, WI.skipped], `${s.stepName} terminal (shown ${w && w.status})`).toContain(w && w.status);
    }
  });

  T(c.derivedHistory, async (f, testInfo) => {
    const P = await start(f, testInfo, c.derivedHistory, 'progress', { 'Expected Stage Records (oldest first)': PROGRESS_HISTORY });
    await advance(f, testInfo, c.derivedHistory, 'progress', 'progress', 'verifyDone');
    const initials = await userInitials(f);
    const h = await history(f, P.id);
    await f.lh.chooseViewMode('Stage');
    await snap(f.us.page, testInfo, 'progress-stage-history');
    observe(testInfo, `Stage records (newest first): ${describeRows(h.stage)}`);
    expect(states(h.stage).reverse(), 'Stage records, oldest first').toEqual(PROGRESS_HISTORY);
    for (const r of h.stage) expect.soft(r.user, `${r.state} @ ${r.dateUtc}: by ${cache.user}`).toBe(initials);
    expect(duplicates(h.stage), 'No duplicate Stage record').toEqual([]);
    expect(testInfo.errors, 'Every record attributed to the user').toHaveLength(0);
  });

  // ================================================================== derived: completion order (Final Deliverable)
  /** The Final Deliverable with its hand-made work item (added once, before any step changes, left Not Started). */
  async function finalDeliverable(f, testInfo, tc) {
    const F = await deliverable(f, testInfo, tc, 'final');
    if (!cache.adHoc) {
      const item = SCENARIO.adHocItem;
      const added = await test.step(`"+ Work Item" ${item.workItemName}`, () => f.us.addWorkItem(F.id, item));
      await recordCreated(testInfo, MODULE, tc, { 'Record Type': 'Work Item', Name: item.workItemName, Details: `Added by hand on ${F.name} (not a workflow step); ${item.staffRole}; ${item.estimatedHours} h; left Not Started` }, { ...added, url: F.url });
      cache.adHoc = added;
      saveCache();
    }
    return F;
  }
  function finalTest(tc, entry, extra) {
    T(tc, async (f, testInfo) => {
      await finalDeliverable(f, testInfo, tc);
      const p = PLANS.final[entry];
      await start(f, testInfo, tc, 'final', { 'Work Item Changes': p.changes.map(([s, st]) => `${s.stepName} -> ${st}`), 'Expected Stage': p.stage });
      const { del, before, step } = await advance(f, testInfo, tc, 'final', 'final', entry);
      await expectStage(f, testInfo, del, step.stage, { stable: !step.record });
      const after = (await history(f, del.id)).stage;
      observe(testInfo, `Stage records before: ${describeRows(before)} || after: ${describeRows(after)}`);
      if (step.record) {
        expect(after.length, 'Exactly one new Stage record').toBe(before.length + 1);
        expect(after[0].state, 'Newest Stage record').toBe(step.stage);
      } else {
        expect(states(after), 'No new Stage record').toEqual(states(before));
      }
      if (extra) await extra(f, testInfo, del);
    });
  }
  finalTest(c.earliestIncomplete, 'laterFirst');
  finalTest(c.jumpToFinal, 'lastOne');

  T(c.outsideWorkflow, async (f, testInfo) => {
    await finalDeliverable(f, testInfo, c.outsideWorkflow);
    const F = await start(f, testInfo, c.outsideWorkflow, 'final', { 'Work Item Outside The Workflow': `${SCENARIO.adHocItem.workItemName} (Not Started)`, 'Expected Stage': PLANS.final.lastOne.stage });
    await advance(f, testInfo, c.outsideWorkflow, 'final', 'final', 'lastOne');
    await expectStage(f, testInfo, F, PLANS.final.lastOne.stage);
    await f.us.openWorkItems(F.id);
    const items = await f.us.readinessStates();
    const adHoc = items.find(w => w.name === SCENARIO.adHocItem.workItemName);
    expect(adHoc, 'Hand-made work item listed').toBeTruthy();
    expect(adHoc.status, 'Hand-made work item still Not Started').toBe(WI.notStarted);
    for (const s of TEMPLATES.stage.steps) expect((items.find(w => w.name === s.stepName) || {}).status, `${s.stepName} Completed`).toBe(WI.completed);
  });

  // ================================================================== template default stage (Default Deliverable)
  T(c.templateDefault, async (f, testInfo) => {
    const D = await start(f, testInfo, c.templateDefault, 'defaulted', { 'Template Default Stage': TEMPLATES.default.defaultStage,
      'First Step': `${TEMPLATES.default.steps[0].stepName} (${TEMPLATES.default.steps[0].serviceStage})` });
    observe(testInfo, `Right after the create: ${JSON.stringify(D.created)}`);
    await f.us.gotoEdit(D.id);
    await snap(f.us.page, testInfo, 'default-created');
    expect(D.created.stage, 'Stage = WorkflowTemplate.DefaultServiceStageIDF').toBe(TEMPLATES.default.defaultStage);
    expect(D.created.stageRecords, 'One Stage record').toEqual([TEMPLATES.default.defaultStage]);
  });

  derivedTest(c.defaultThenDerived, 'defaulted', 'defaulted', 'planDone');

  // ================================================================== no template / concurrency
  T(c.noTemplate, async (f, testInfo) => {
    const M = await start(f, testInfo, c.noTemplate, 'manual', { 'Work Item': `${SCENARIO.manualItem.workItemName} -> ${WI.completed}` });
    if (!cache.manualItem) {
      const item = SCENARIO.manualItem;
      const added = await test.step(`"+ Work Item" ${item.workItemName}`, () => f.us.addWorkItem(M.id, item));
      await recordCreated(testInfo, MODULE, c.noTemplate, { 'Record Type': 'Work Item', Name: item.workItemName, Details: `Added by hand on ${M.name} (no workflow); ${item.staffRole}; ${item.estimatedHours} h` }, { ...added, url: M.url });
      cache.manualItem = added;
      saveCache();
    }
    const before = cache.noTemplateBefore || (cache.noTemplateBefore = await snapshot(f, M));
    saveCache();
    await statuses(f, testInfo, c.noTemplate, M, [[{ stepName: SCENARIO.manualItem.workItemName }, WI.completed]]);
    await f.us.page.waitForTimeout(SCENARIO.stableMs);
    await f.us.openWorkItems(M.id);
    expect((await f.us.readinessOf(SCENARIO.manualItem.workItemName)).status, 'Work item Completed').toBe(WI.completed);
    await snap(f.us.page, testInfo, 'no-template-work-item');
    await expectUnchanged(f, testInfo, M, before);
  });

  T(c.derivedConcurrency, async (f, testInfo) => {
    const R = await start(f, testInfo, c.derivedConcurrency, 'race', {
      'Tab A': `${RACE.steps[0].stepName} -> ${RACE.status}`, 'Tab B': `${RACE.steps[1].stepName} -> ${RACE.status}`, 'Expected Stage': RACE.expected });
    if (!cache.raceDone) {
      cache.raceBefore = cache.raceBefore || (await history(f, R.id)).stage;
      saveCache();
      const tabB = new UpdateServiceStagePage(await f.us.page.context().newPage());
      const posted = /\/WorkItem\/AddEditWorkItem/i;
      try {
        await f.us.openWorkItems(R.id);
        await tabB.openWorkItems(R.id);
        // both drawers opened and filled first, then both saves clicked at once
        const open = [];
        for (const [p, s] of [[f.us, RACE.steps[0]], [tabB, RACE.steps[1]]]) {
          if ((await p.readinessOf(s.stepName)).status === RACE.status) continue;
          await p.openWorkItem(s.stepName);
          await p.workItemForm.locator('#WorkItemStatusIDF').selectOption({ label: RACE.status }, { force: true });
          open.push([p, s]);
        }
        const answers = await test.step('Save both work items at the same time', () => Promise.all(open.map(async ([p, s]) => {
          const [response] = await Promise.all([
            p.page.waitForResponse(r => r.request().method() === 'POST' && posted.test(r.url()), { timeout: 60_000 }),
            p.saveWorkItemButton.click(),
          ]);
          return `${s.stepName}: HTTP ${response.status()} ${JSON.stringify(await response.json().catch(() => ({}))).slice(0, 200)}`;
        })));
        observe(testInfo, `Saves: ${answers.join(' | ')}`);
      } finally {
        await tabB.page.close().catch(() => {});
      }
      for (const s of RACE.steps) {
        await recordUpdated(testInfo, MODULE, c.derivedConcurrency, { serviceName: R.name, workItem: `${s.stepName}: ${WI.notStarted}` }, { serviceName: R.name, workItem: `${s.stepName}: ${RACE.status}` }, R);
      }
      cache.raceDone = true;
      saveCache();
    }
    await f.us.openWorkItems(R.id);
    const items = await f.us.readinessStates();
    for (const s of RACE.steps) expect((items.find(w => w.name === s.stepName) || {}).status, `${s.stepName} saved ${RACE.status}`).toBe(RACE.status);
    await expectStage(f, testInfo, R, RACE.expected);
    const after = (await history(f, R.id)).stage;
    observe(testInfo, `Stage records before: ${describeRows(cache.raceBefore)} || after: ${describeRows(after)}`);
    expect(after[0].state, 'Newest Stage record = the final stage').toBe(RACE.expected);
    expect(duplicates(after), 'No duplicate Stage record').toEqual([]);
    expect(states(after).slice(after.length - cache.raceBefore.length), 'Earlier records kept').toEqual(states(cache.raceBefore));
  });
});
