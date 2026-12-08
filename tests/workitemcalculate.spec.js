const fs = require('fs');
const path = require('path');
const { test, expect } = require('../fixtures/fixtures');
const { env } = require('../utils/testData');
const { MODULE, S, TEMPLATES, DELIVERABLES, MANUAL_ITEMS, SCENARIO, STATUS, STATE, readinessCases: c } = require('../testData/workItemReadinessData');
const { tcDetails, tcTitle, applyAllureLabels, knownDefectFor, recordTestValues, recordCreated, recordUpdated, recordUrl } = require('../utils/testCase');

/**
 * Spec 63072 - Calculate WorkItem Readiness Flags (module TASK). The two flags (isReadyToStart, isReadyToComplete) show
 * as the readiness icon of each work item on the Deliverable's Work Items tab: "Not ready to start" (start 0),
 * "Ready to start" (start 1, complete 0), "Ready to complete" (both 1). The tests build workflow templates with start /
 * completion gates, OR sets and project phase gates, materialize them on Deliverables, change work item statuses and the
 * project phase through the UI and check the recalculated icons.
 *
 * 34 test cases (TC_WRC_001 - TC_WRC_034):
 *   001-011  required start gates: no prerequisite, Completed / Started conditions unmet and met, two required
 *            prerequisites, completion never without start, every work item evaluated, Completed work items evaluated
 *   012-013  a prerequisite reopened after the dependent started (DL-2)
 *   014-019  completion gates (ready to start only / ready to complete)
 *   020-024  OR dependency sets, alone and mixed with a required prerequisite
 *   025-031  project phase gate: no gate, not reached, prerequisites met but phase not reached, equal, earlier, later,
 *            moved back
 *   032-034  work items outside a workflow (DL-4) and a Deliverable without work items (AF-1)
 * Not automated: BR-6 / BR-10 / BR-11 (WorkItemReadinessState rows, LastUpdatedUtc - database only), BR-3 (a dependency
 * across two Deliverables cannot be built from the UI), BR-13 for a phase-gated work item without a project (a template
 * with a phase gate is refused without a project), On Hold / Skipped status flags (not specified).
 *
 * ONE WORKER, in file order (mode 'default'; the npm scripts add --workers=1): the tests move each Deliverable forward
 * step by step (statuses, project phase), so the order matters. The data is built once by the first test that needs it
 * and cached in reports/.cache/readiness-<RUN_ID>.json; every status / phase change is idempotent (set only when
 * different), so a test that fails and restarts the worker continues from the current state.
 * NO CLEANUP: every record stays in the sandbox and is listed in
 * reports/excel/workitem-readiness/Atlas_WorkItemReadiness_<date>.xlsx.
 */

const CACHE_FILE = path.join(process.cwd(), 'reports', '.cache', `readiness-${env.runId}.json`);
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
const LABEL = { [STATE.notReady]: 'Not ready to start', [STATE.readyToStart]: 'Ready to start', [STATE.readyToComplete]: 'Ready to complete' };
const shown = r => `${r.name}: ${r.status || '?'} / ${r.label || r.state || 'no readiness icon'}`;

test.describe('Workflow - Calculate WorkItem Readiness Flags (63072)', () => {
  test.describe.configure({ mode: 'default', timeout: 900_000 });

  // confirmed app defects (cases with `defect` in the test data) are expected to fail
  test.beforeEach(async ({}, testInfo) => knownDefectFor(testInfo, c));

  async function snap(page, testInfo, label) {
    await testInfo.attach(label, { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' });
  }

  async function observe(testInfo, text) {
    testInfo.annotations.push({ type: 'Observed', description: text });
  }

  async function logRecord(testInfo, tc, type, recordName, details, record) {
    await recordCreated(testInfo, MODULE, tc, { 'Record Type': type, Name: recordName, Details: details }, record);
    await recordUrl(testInfo, record.url, `${type} #${record.id}`);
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

  const gateText = g => `${g.dependent.replace(/^\S+ /, '')} ${g.gate}: ${g.deps.map(d => `${d.step.replace(/^\S+ /, '')} ${d.condition} (${d.selection})`).join(', ') || '-'}${g.phase ? `; phase gate ${g.phase}` : ''}`;

  /** Template from scratch: Default Service Stage, steps, gates (start / completion, required / OR, phase), published, compatible. */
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
      for (const g of t.gates) {
        await wfe.openGate(g.dependent, g.gate);
        for (const d of g.deps) await wfe.setDependency(d.step, d.selection, d.condition);
        if (g.phase) await wfe.setPhase(g.phase);
        const r = await wfe.saveGate();
        expect(r.success, `${g.gate} gate of "${g.dependent}" saved (${r.error || r.message})`).toBe(true);
      }
      await wfe.publishDraft();
      await logRecord(testInfo, tc, 'Workflow Template', t.templateName,
        `Version 1 published; steps: ${t.steps.map(s => s.stepName).join(', ')}; gates: ${t.gates.map(gateText).join(' | ')}`, rec);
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

  /** Project "Playwright WRC Project <tag>" on the account, Active (Add Project defaults). */
  async function project(f, testInfo, tc) {
    if (cache.P) return cache.P;
    const n = nextAttempt('P');
    const projectName = suffixed(SCENARIO.project.projectName, n);
    cache.P = await test.step(`Create the Active project "${projectName}"`, async () => {
      await f.pp.gotoCreate();
      const account = (await f.pp.accountOptions()).find(a => a.name === SCENARIO.account);
      if (!account) throw new Error(`Account "${SCENARIO.account}" is not offered on Add Project`);
      const values = await f.pp.fillForm({ projectName, accountId: account.id });
      expect(values.projectStatus, 'Project Status').toBe('Active');
      const record = await f.pp.submitNew();
      const phase = await f.pp.currentPhaseText().catch(() => '');
      await logRecord(testInfo, tc, 'Project', projectName, `Account ${values.account}; status ${values.projectStatus}; template ${values.templateVersion}; phase ${phase || 'none'}`, record);
      return { ...record, name: projectName, phase };
    });
    saveCache();
    return cache.P;
  }

  /** Sets the project's Current Project Phase (View & Edit Project -> Save) unless it already has it. */
  async function projectPhase(f, testInfo, tc, phase) {
    const P = await project(f, testInfo, tc);
    await test.step(`Project "${P.name}": phase ${phase}`, async () => {
      await f.pe.gotoEdit(P.id);
      const before = (await f.pe.values()).currentPhase;
      if (before === phase) return;
      await f.pe.update({ currentPhase: phase });
      await f.pe.save();
      expect((await f.pe.values()).currentPhase, 'Project phase saved').toBe(phase);
      await recordUpdated(testInfo, MODULE, tc, { projectName: P.name, currentPhase: before }, { projectName: P.name, currentPhase: phase }, P);
    });
  }

  /** Add Deliverable on the account with the Deliverable Type (and the template / project of DELIVERABLES[key]). */
  async function deliverable(f, testInfo, tc, key) {
    cache.del = cache.del || {};
    if (cache.del[key]) return cache.del[key];
    const d = DELIVERABLES[key];
    const tpl = d.template ? await template(f, testInfo, tc, d.template) : null;
    const P = d.project ? await project(f, testInfo, tc) : null;
    if (P) await projectPhase(f, testInfo, tc, SCENARIO.phases.start);
    const dt = await deliverableType(f, testInfo, tc);
    const n = nextAttempt(`del-${key}`);
    const delName = suffixed(d.name, n);
    const record = await test.step(`Create the Deliverable "${delName}"${tpl ? ` on "${tpl.name}"` : ' without a workflow'}`, async () => {
      const wip = f.wr;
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
      if (tpl) await wip.chooseTemplate(tpl.name);
      else if (await wip.template.inputValue().catch(() => '')) await wip.clearSelect(wip.template);
      await wip.serviceName.fill(delName);
      if (!(await wip.stage.isDisabled())) await wip.pick(wip.stage, { text: SCENARIO.stage });
      const values = await wip.formValues();
      const saved = await wip.submitNew();
      await logRecord(testInfo, tc, 'Deliverable', delName,
        `Deliverable Type ${dt.name}; workflow ${tpl ? tpl.name : 'none'}${P ? `; project ${P.name}` : '; no project'}; account ${values.account}`, saved);
      return { ...saved, name: delName };
    });
    cache.del[key] = record;
    saveCache();
    return record;
  }

  /** Sets work item statuses in order (idempotent) and logs each change in the Updates sheet. */
  async function statuses(f, testInfo, tc, del, changes) {
    for (const [s, status] of changes) {
      await test.step(`"${del.name}": ${s.stepName} -> ${status}`, async () => {
        const before = await f.wr.ensureStatus(del.id, s.stepName, status);
        if (before !== status) {
          await recordUpdated(testInfo, MODULE, tc, { serviceName: del.name, workItem: `${s.stepName}: ${before}` }, { serviceName: del.name, workItem: `${s.stepName}: ${status}` }, del);
        }
      });
    }
  }

  const fx = ({ workItemReadinessPage, workflowPublishPage, serviceItemEditPage, projectPage, projectEditPage }) =>
    ({ wr: workItemReadinessPage, wfp: workflowPublishPage, sie: serviceItemEditPage, pp: projectPage, pe: projectEditPage });

  /** Builds / reuses the Deliverable, records the test values and opens its Work Items tab. */
  async function start(f, testInfo, tc, key, values = {}) {
    await applyAllureLabels(tc, MODULE);
    const del = await deliverable(f, testInfo, tc, key);
    const tpl = DELIVERABLES[key].template ? cache.tpl[DELIVERABLES[key].template] : null;
    await recordTestValues(testInfo, { Deliverable: `${del.name} (#${del.id})`, 'Workflow Template': tpl ? tpl.name : '(none)',
      ...(DELIVERABLES[key].project ? { Project: cache.P.name } : {}), ...values });
    await recordUrl(testInfo, del.url || `/Service/Edit/${del.id}`, `Deliverable #${del.id}`);
    await f.wr.openWorkItems(del.id);
    return del;
  }

  /** Waits for the readiness of `s` on the Deliverable and asserts it. */
  async function expectState(f, testInfo, del, s, expected, { stable = false } = {}) {
    const r = await f.wr.waitForState(del.id, s.stepName, expected, { stableMs: stable ? 5_000 : 0 });
    const all = await f.wr.readinessStates();
    await observe(testInfo, all.map(shown).join(' | '));
    await snap(f.wr.page, testInfo, `readiness-${s.stepName.replace(/\W+/g, '-')}`);
    expect(r.state, `${s.stepName} (${r.status}): expected "${LABEL[expected]}", shown "${r.label || 'no readiness icon'}"`).toBe(expected);
    return r;
  }

  // a test body: build / reuse the Deliverable, apply the status changes, check the expected readiness
  function readinessTest(tc, key, { changes = [], phase, target, expected, stable, values = {} }) {
    test(tcTitle(tc), tcDetails(tc, MODULE), async ({ workItemReadinessPage, workflowPublishPage, serviceItemEditPage, projectPage, projectEditPage }, testInfo) => {
      const f = fx({ workItemReadinessPage, workflowPublishPage, serviceItemEditPage, projectPage, projectEditPage });
      const del = await start(f, testInfo, tc, key, {
        ...(changes.length ? { 'Status Changes': changes.map(([s, st]) => `${s.stepName} -> ${st}`) } : {}),
        ...(phase ? { 'Project Phase': phase } : {}),
        'Work Item Checked': target.stepName, 'Expected Readiness': LABEL[expected], ...values,
      });
      await statuses(f, testInfo, tc, del, changes);
      if (phase) await projectPhase(f, testInfo, tc, phase);
      await expectState(f, testInfo, del, target, expected, { stable });
    });
  }

  // ================================================================== required start gates (Gate Deliverable)
  readinessTest(c.noPrereq, 'gate', { target: S.intake, expected: STATE.readyToComplete });
  readinessTest(c.completedUnmet, 'gate', { target: S.draft, expected: STATE.notReady, stable: true, values: { Prerequisite: `${S.intake.stepName} Completed (Not Started)` } });
  readinessTest(c.startedUnmet, 'gate', { target: S.review, expected: STATE.notReady, stable: true, values: { Prerequisite: `${S.draft.stepName} Started (Not Started)` } });
  readinessTest(c.notReadyNotComplete, 'gate', { target: S.publish, expected: STATE.notReady, stable: true,
    values: { Prerequisites: [`${S.intake.stepName} Completed`, `${S.review.stepName} Completed`] } });

  test(tcTitle(c.everyItem), tcDetails(c.everyItem, MODULE), async ({ workItemReadinessPage, workflowPublishPage, serviceItemEditPage, projectPage, projectEditPage }, testInfo) => {
    const f = fx({ workItemReadinessPage, workflowPublishPage, serviceItemEditPage, projectPage, projectEditPage });
    await start(f, testInfo, c.everyItem, 'gate', { 'Workflow Steps': TEMPLATES.gate.steps.map(s => s.stepName) });
    const all = await f.wr.readinessStates();
    await observe(testInfo, all.map(shown).join(' | '));
    await snap(f.wr.page, testInfo, 'work-items');
    for (const s of TEMPLATES.gate.steps) {
      const r = all.find(w => w.name === s.stepName);
      expect(r, `${s.stepName} listed`).toBeTruthy();
      expect(Object.values(STATE), `${s.stepName} has readiness flags (shown "${r.label}")`).toContain(r.state);
    }
  });

  readinessTest(c.startedNotEnough, 'gate', { changes: [[S.intake, STATUS.inProgress]], target: S.draft, expected: STATE.notReady, stable: true });
  readinessTest(c.completedMet, 'gate', { changes: [[S.intake, STATUS.completed]], target: S.draft, expected: STATE.readyToComplete });
  readinessTest(c.allRequired, 'gate', { changes: [[S.intake, STATUS.completed]], target: S.publish, expected: STATE.notReady, stable: true,
    values: { 'Met / Unmet': `${S.intake.stepName} Completed / ${S.review.stepName} Not Started` } });
  readinessTest(c.startedMet, 'gate', { changes: [[S.intake, STATUS.completed], [S.draft, STATUS.inProgress]], target: S.review, expected: STATE.readyToComplete });
  readinessTest(c.allRequiredMet, 'gate', { changes: [[S.intake, STATUS.completed], [S.draft, STATUS.inProgress], [S.review, STATUS.completed]], target: S.publish, expected: STATE.readyToComplete });

  test(tcTitle(c.terminalEvaluated), tcDetails(c.terminalEvaluated, MODULE), async ({ workItemReadinessPage, workflowPublishPage, serviceItemEditPage, projectPage, projectEditPage }, testInfo) => {
    const f = fx({ workItemReadinessPage, workflowPublishPage, serviceItemEditPage, projectPage, projectEditPage });
    const del = await start(f, testInfo, c.terminalEvaluated, 'gate', { 'Completed Work Items': [S.intake.stepName, S.review.stepName] });
    await statuses(f, testInfo, c.terminalEvaluated, del, [[S.intake, STATUS.completed], [S.draft, STATUS.inProgress], [S.review, STATUS.completed]]);
    await expectState(f, testInfo, del, S.publish, STATE.readyToComplete);
    const all = await f.wr.readinessStates();
    for (const s of [S.intake, S.review]) {
      const r = all.find(w => w.name === s.stepName);
      expect(r, `${s.stepName} still listed`).toBeTruthy();
      expect(r.status, `${s.stepName} Completed`).toBe(STATUS.completed);
    }
    expect(all.find(w => w.name === S.draft.stepName).state, `${S.draft.stepName} still ready (Intake Completed)`).toBe(STATE.readyToComplete);
  });

  // ================================================================== prerequisite reopened (Fallback Deliverable, DL-2)
  const FALLBACK_STEPS = [`${S.intake.stepName} -> Completed`, `${S.draft.stepName} -> In Progress`, `${S.intake.stepName} -> In Progress (reopened)`];

  /** Intake Completed -> Draft ready and set In Progress -> Intake reopened (In Progress). Runs once per Deliverable. */
  async function reopenFallback(f, testInfo, tc, del) {
    if (!cache.fallbackReopened) {
      await statuses(f, testInfo, tc, del, [[S.intake, STATUS.completed]]);
      await expectState(f, testInfo, del, S.draft, STATE.readyToComplete);
      await statuses(f, testInfo, tc, del, [[S.draft, STATUS.inProgress]]);
      cache.fallbackReopened = true;
      saveCache();
    }
    await statuses(f, testInfo, tc, del, [[S.intake, STATUS.inProgress]]);
  }

  test(tcTitle(c.fallback), tcDetails(c.fallback, MODULE), async ({ workItemReadinessPage, workflowPublishPage, serviceItemEditPage, projectPage, projectEditPage }, testInfo) => {
    const f = fx({ workItemReadinessPage, workflowPublishPage, serviceItemEditPage, projectPage, projectEditPage });
    const del = await start(f, testInfo, c.fallback, 'fallback', { 'Status Changes': FALLBACK_STEPS });
    await reopenFallback(f, testInfo, c.fallback, del);
    const r = await expectState(f, testInfo, del, S.draft, STATE.notReady);
    expect(r.status, 'Draft is still In Progress').toBe(STATUS.inProgress);
  });

  test(tcTitle(c.fallbackStatusOnly), tcDetails(c.fallbackStatusOnly, MODULE), async ({ workItemReadinessPage, workflowPublishPage, serviceItemEditPage, projectPage, projectEditPage }, testInfo) => {
    const f = fx({ workItemReadinessPage, workflowPublishPage, serviceItemEditPage, projectPage, projectEditPage });
    const del = await start(f, testInfo, c.fallbackStatusOnly, 'fallback', { 'Status Changes': FALLBACK_STEPS, 'Work Item Checked': S.review.stepName, 'Expected Readiness': LABEL[STATE.readyToComplete] });
    await reopenFallback(f, testInfo, c.fallbackStatusOnly, del);
    await expectState(f, testInfo, del, S.review, STATE.readyToComplete);
  });

  // ================================================================== completion gates (Completion Deliverable)
  readinessTest(c.completionGateOpen, 'completion', { target: S.assemble, expected: STATE.readyToStart });
  readinessTest(c.bothGatesUnmet, 'completion', { target: S.inspect, expected: STATE.notReady, stable: true });
  readinessTest(c.startGateMet, 'completion', { changes: [[S.prepare, STATUS.inProgress]], target: S.inspect, expected: STATE.readyToStart });
  readinessTest(c.completionStartedNotEnough, 'completion', { changes: [[S.prepare, STATUS.inProgress]], target: S.assemble, expected: STATE.readyToStart, stable: true });
  readinessTest(c.completionGateMet, 'completion', { changes: [[S.prepare, STATUS.completed]], target: S.assemble, expected: STATE.readyToComplete });
  readinessTest(c.bothGatesMet, 'completion', { changes: [[S.prepare, STATUS.completed], [S.assemble, STATUS.completed]], target: S.inspect, expected: STATE.readyToComplete });

  // ================================================================== OR dependency sets (Option Deliverable)
  readinessTest(c.orUnmet, 'option', { target: S.merge, expected: STATE.notReady, stable: true });
  readinessTest(c.orStartedNotEnough, 'option', { changes: [[S.routeA, STATUS.inProgress]], target: S.merge, expected: STATE.notReady, stable: true });
  readinessTest(c.orOneMet, 'option', { changes: [[S.routeA, STATUS.inProgress], [S.routeB, STATUS.completed]], target: S.merge, expected: STATE.readyToComplete });
  readinessTest(c.mixedRequiredUnmet, 'option', { changes: [[S.routeA, STATUS.inProgress], [S.routeB, STATUS.completed]], target: S.finalize, expected: STATE.notReady, stable: true });
  readinessTest(c.mixedAllMet, 'option', { changes: [[S.routeA, STATUS.inProgress], [S.routeB, STATUS.completed], [S.merge, STATUS.inProgress]], target: S.finalize, expected: STATE.readyToComplete });

  // ================================================================== project phase gate (Phase Deliverable)
  readinessTest(c.noGateOnProject, 'phase', { phase: SCENARIO.phases.start, target: S.kickoff, expected: STATE.readyToComplete });
  readinessTest(c.phaseNotReached, 'phase', { phase: SCENARIO.phases.start, target: S.phaseReview, expected: STATE.notReady, stable: true, values: { 'Phase Gate': SCENARIO.phases.review } });
  readinessTest(c.phaseBlocksDeps, 'phase', { changes: [[S.kickoff, STATUS.completed]], phase: SCENARIO.phases.start, target: S.phaseDesign, expected: STATE.notReady, stable: true,
    values: { 'Phase Gate': SCENARIO.phases.design } });
  readinessTest(c.phaseEqual, 'phase', { changes: [[S.kickoff, STATUS.completed]], phase: SCENARIO.phases.design, target: S.phaseDesign, expected: STATE.readyToComplete,
    values: { 'Phase Gate': SCENARIO.phases.design } });
  readinessTest(c.phaseEarlier, 'phase', { phase: SCENARIO.phases.design, target: S.phaseReview, expected: STATE.notReady, stable: true, values: { 'Phase Gate': SCENARIO.phases.review } });
  readinessTest(c.phaseLater, 'phase', { phase: SCENARIO.phases.acceptance, target: S.phaseReview, expected: STATE.readyToComplete, values: { 'Phase Gate': SCENARIO.phases.review } });
  readinessTest(c.phaseBack, 'phase', { phase: SCENARIO.phases.development, target: S.phaseReview, expected: STATE.notReady, values: { 'Phase Gate': SCENARIO.phases.review } });

  // ================================================================== work items outside a workflow (DL-4, AF-1)
  for (const [tc, key, item] of [[c.manualOnWorkflow, 'gate', MANUAL_ITEMS.onWorkflow], [c.manualNoWorkflow, 'manual', MANUAL_ITEMS.noWorkflow]]) {
    test(tcTitle(tc), tcDetails(tc, MODULE), async ({ workItemReadinessPage, workflowPublishPage, serviceItemEditPage, projectPage, projectEditPage }, testInfo) => {
      const f = fx({ workItemReadinessPage, workflowPublishPage, serviceItemEditPage, projectPage, projectEditPage });
      const del = await start(f, testInfo, tc, key, { 'Work Item Name': item.workItemName, 'Staff Role': item.staffRole, 'Estimated Hours': item.estimatedHours });
      cache.manual = cache.manual || {};
      if (!cache.manual[key]) {
        const added = await test.step(`"+ Work Item" ${item.workItemName}`, () => f.wr.addWorkItem(del.id, item));
        await recordCreated(testInfo, MODULE, tc, { 'Record Type': 'Work Item', Name: item.workItemName, Details: `Added by hand on ${del.name}; ${item.staffRole}; ${item.estimatedHours} h; no prerequisites` }, { ...added, url: del.url });
        cache.manual[key] = added;
        saveCache();
      }
      await expectState(f, testInfo, del, { stepName: item.workItemName }, STATE.readyToComplete);
    });
  }

  test(tcTitle(c.noWorkItems), tcDetails(c.noWorkItems, MODULE), async ({ workItemReadinessPage, workflowPublishPage, serviceItemEditPage, projectPage, projectEditPage }, testInfo) => {
    const f = fx({ workItemReadinessPage, workflowPublishPage, serviceItemEditPage, projectPage, projectEditPage });
    await start(f, testInfo, c.noWorkItems, 'empty');
    await snap(f.wr.page, testInfo, 'no-work-items');
    expect(await f.wr.readinessStates(), 'No work items').toEqual([]);
    expect(['', '—', '-'], 'No workflow').toContain((await f.wr.currentWorkflow()).trim());
    await expect(f.wr.pageErrors, 'No error shown').toHaveCount(0);
  });
});
