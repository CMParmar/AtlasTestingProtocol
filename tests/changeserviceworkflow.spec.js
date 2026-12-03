const fs = require('fs');
const path = require('path');
const { test, expect } = require('../fixtures/fixtures');
const { env } = require('../utils/testData');
const { MODULE, TEXT, SCENARIO, STEPS, TEMPLATES, DELIVERABLES, changeWorkflowCases: c } = require('../testData/changeServiceWorkflowData');
const { tcDetails, tcTitle, applyAllureLabels, knownDefectFor, recordTestValues, recordCreated, recordUpdated, recordUrl } = require('../utils/testCase');

/**
 * Use case 63073 - Change Service Workflow (module SERV). The UI calls a Service a "Deliverable".
 *
 * 36 test cases (TC_CSW_001 - TC_CSW_036):
 *   001-009  MF-1 / MF-2 the Change Workflow pop-up: Actions, title, offered templates (compatible, not the default, not
 *            the current version, not incompatible, not unpublished), confirmation, Go Back, Cancel
 *   010-017  MF-2 change to another template: message, pointer, materialization, untouched deleted, touched kept
 *            (status change / assignee), conversation message, all-untouched Deliverable
 *   018-020  new version of the same template: offered again, work items carried forward by lineage, conversation
 *   021-023  server refusals (Service Workflow Change Blocked): same version, incompatible, unpublished
 *   024-025  BR-7 / AF-4 Completed (terminal) Deliverable: change and removal blocked
 *   026-029  MF-5 Remove Workflow: pointer cleared, untouched deleted / touched kept, Actions afterwards, conversation
 *   030-036  MF-3 / MF-4 bulk change on the template: eligible list, exclusions, Cancel, result message, applied
 *            version, conversation, nothing left afterwards
 * Not automated: BR-1 / BR-18 permissions (need a user without PERM.SERV.Service.WorkflowTemplate.Update / UpdateBulk),
 * BR-16 transactional rollback (needs a failure injected on the server), BR-4 63085 project-template validity (covered
 * by the materialize / phase-gate tests), the database-only parts of BR-8 (TimeClock, reminders, documents, action items).
 *
 * ONE WORKER, in file order (mode 'default'; the npm scripts add --workers=1). The data (see
 * testData/changeServiceWorkflowData.js) is built once by the first test that needs it and reused; the builders are
 * cached in reports/.cache/change-workflow-<RUN_ID>.json, so a test that fails and restarts the worker does not build
 * them again. A builder interrupted half-way runs again with " R2", " R3", ... appended to its names.
 * NO CLEANUP: every record stays in the sandbox and is listed in
 * reports/excel/change-service-workflow/Atlas_ChangeServiceWorkflow_<date>.xlsx.
 */

const CACHE_FILE = path.join(process.cwd(), 'reports', '.cache', `change-workflow-${env.runId}.json`);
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
const sorted = list => [...list].sort();
const names = items => items.map(w => w.name);
const byName = (items, n) => items.find(w => w.name === n);
const NO_WORKFLOW = ['', TEXT.noWorkflow, '-'];

test.describe('Deliverable - Change Service Workflow (63073)', () => {
  test.describe.configure({ mode: 'default', timeout: 900_000 });

  // confirmed app defects (cases with `defect` in the test data: TC_CSW_010) are expected to fail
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

  /** Workflow template from scratch: description, Default Service Stage, steps, Version 1 published. */
  async function publishedTemplate(f, testInfo, tc, t, note) {
    return test.step(`Build and publish the template "${t.templateName}"`, async () => {
      const wfe = f.wfp;
      await wfe.gotoList();
      await wfe.openWizard();
      await wfe.chooseMethod('scratch');
      await wfe.fillStandard({ templateName: t.templateName, description: t.description });
      expect(await wfe.submitStandard(), `"${t.templateName}" created`).toBe('created');
      const record = wfe.record();
      await wfe.fillDetails({ defaultStage: t.defaultStage });
      expect((await wfe.saveDetails()).outcome, 'Default Service Stage saved').toBe('saved');
      await wfe.openWorkSteps();
      for (const s of t.steps) await wfe.addStep(s);
      await wfe.publishDraft();
      await logRecord(testInfo, tc, 'Workflow Template', t.templateName,
        `Version 1 published; steps: ${t.steps.map(s => s.stepName).join(', ')}${note ? `; ${note}` : ''}`, record);
      return { ...record, name: t.templateName };
    });
  }

  /** Deliverable Type -> Workflow Templates: the template becomes compatible (and the default). */
  async function makeCompatible(f, dtId, templateId, makeDefault) {
    await test.step(`Deliverable Type: template #${templateId} compatible${makeDefault ? ' + default' : ''}`, async () => {
      await f.sie.openEdit(dtId);
      await f.sie.openWorkflowTemplatesTab();
      await f.sie.setCompatible(templateId, true);
      if (makeDefault) await f.sie.setDefaultTemplate(templateId);
    });
  }

  /** One template of the catalog (see TEMPLATES), built, published, compatible / unpublished as the data says. */
  async function tpl(f, testInfo, tc, key) {
    cache.tpl = cache.tpl || {};
    if (cache.tpl[key]) return cache.tpl[key];
    const dt = await deliverableType(f, testInfo, tc);
    const n = nextAttempt(`tpl-${key}`);
    const t = { ...TEMPLATES[key], templateName: suffixed(TEMPLATES[key].templateName, n) };
    const note = { alpha: 'compatible + default', beta: 'compatible', versioned: 'compatible', incompatible: 'NOT compatible', unpublished: 'compatible, then unpublished' }[key];
    const record = await publishedTemplate(f, testInfo, tc, t, note);
    if (key !== 'incompatible') await makeCompatible(f, dt.id, record.id, key === 'alpha');
    if (key === 'unpublished') {
      await test.step(`Unpublish "${t.templateName}"`, async () => {
        await f.wfp.openTemplate(record.id);
        const { result } = await f.wfp.unpublish();
        expect(result.status, 'Unpublish posted').toBeLessThan(400);
        const cards = await f.wfp.reloadCards(record.id);
        expect(cards.map(v => v.status), 'No published version left').not.toContain('Published');
      });
    }
    cache.tpl[key] = record;
    saveCache();
    return record;
  }

  /** Every template of the catalog (the offered-list tests need them all). */
  async function catalog(f, testInfo, tc) {
    const all = {};
    for (const key of Object.keys(TEMPLATES)) all[key] = await tpl(f, testInfo, tc, key);
    return all;
  }

  /** Add Deliverable on the account with the Deliverable Type and the template of DELIVERABLES[key]. */
  async function deliverable(f, testInfo, tc, key) {
    cache.del = cache.del || {};
    if (cache.del[key]) return cache.del[key];
    const d = DELIVERABLES[key];
    const template = await tpl(f, testInfo, tc, d.template);
    const dt = await deliverableType(f, testInfo, tc);
    const n = nextAttempt(`del-${key}`);
    const delName = suffixed(d.name, n);
    const record = await test.step(`Create the Deliverable "${delName}" on "${template.name}"`, async () => {
      const wip = f.csw;
      let accountId = '';
      await expect(async () => {
        await wip.gotoCreate();
        accountId = await wip.account.locator('option').evaluateAll((os, a) => (os.find(o => o.text.trim() === a) || os.find(o => o.value) || {}).value, SCENARIO.account);
        await expect(wip.serviceItem.locator('option', { hasText: dt.name }), 'Deliverable Type offered').toHaveCount(1, { timeout: 5_000 });
      }).toPass({ timeout: 120_000, intervals: [5_000, 10_000] });
      await wip.selectAccount(accountId);
      await wip.selectItem(dt.name);
      await wip.chooseTemplate(template.name);
      await wip.serviceName.fill(delName);
      if (!(await wip.stage.isDisabled())) await wip.pick(wip.stage, { text: SCENARIO.stage });
      const values = await wip.formValues();
      const saved = await wip.submitNew();
      await logRecord(testInfo, tc, 'Deliverable', delName, `Deliverable Type ${dt.name}; workflow ${values.templateVersion || template.name}; account ${values.account}`, saved);
      return { ...saved, name: delName };
    });
    cache.del[key] = record;
    saveCache();
    return record;
  }

  async function userName(f) {
    if (!cache.user) {
      cache.user = (await f.csw.page.locator('#userMenu .user-name').first().textContent().catch(() => '') || '').replace(/\s+/g, ' ').trim();
      saveCache();
    }
    return cache.user;
  }

  /** Touches work items of a Deliverable: [{ step, status?, assign? }]. */
  async function touch(f, del, touches) {
    const user = await userName(f);
    for (const t of touches) {
      await test.step(`"${del.name}": ${t.step.stepName} ${t.status ? `status ${t.status}` : `assigned to ${user}`}`, async () => {
        await f.csw.openWorkItems(del.id);
        await f.csw.updateWorkItem(t.step.stepName, t.status ? { status: t.status } : { assignee: user });
      });
    }
  }

  async function changeAndLog(f, testInfo, tc, del, template) {
    const before = await f.csw.listWorkItems();
    const workflowBefore = await f.csw.currentWorkflow();
    const { preview, confirm, result } = await test.step(`"${del.name}": Change Workflow to "${template.name}"`, () => f.csw.changeTo(template.name));
    await snap(f.csw.page, testInfo, 'after-change');
    if (!result.success) throw new Error(`Change Workflow refused: ${result.message || result.error || JSON.stringify(result.json)}`);
    await f.csw.openWorkItems(del.id);
    const after = await f.csw.listWorkItems();
    const workflowAfter = await f.csw.currentWorkflow();
    await recordUpdated(testInfo, MODULE, tc, { serviceName: del.name, workflow: workflowBefore, workItems: names(before).join(', ') },
      { serviceName: del.name, workflow: workflowAfter, workItems: names(after).join(', ') }, del);
    return { before, after, workflowBefore, workflowAfter, preview, confirm, result };
  }

  /** Switch Deliverable: Alpha (Intake In Progress, Build assigned) -> Beta. */
  async function switchScenario(f, testInfo, tc) {
    if (cache.S) return cache.S;
    const del = await deliverable(f, testInfo, tc, 'switch');
    const beta = await tpl(f, testInfo, tc, 'beta');
    await touch(f, del, [{ step: STEPS.alpha.intake, status: SCENARIO.touchedStatus }, { step: STEPS.alpha.build, assign: true }]);
    await f.csw.openWorkItems(del.id);
    cache.S = { del, beta, user: await userName(f), ...(await changeAndLog(f, testInfo, tc, del, beta)) };
    saveCache();
    return cache.S;
  }

  /** Clean Switch Deliverable: Alpha untouched -> Beta. */
  async function cleanScenario(f, testInfo, tc) {
    if (cache.C) return cache.C;
    const del = await deliverable(f, testInfo, tc, 'clean');
    const beta = await tpl(f, testInfo, tc, 'beta');
    await f.csw.openWorkItems(del.id);
    cache.C = { del, beta, ...(await changeAndLog(f, testInfo, tc, del, beta)) };
    saveCache();
    return cache.C;
  }

  /**
   * Versioned Flow: the four Deliverables on v1 (Version: V Plan In Progress; Bulk Touched: V Plan assigned; Bulk Clean;
   * Completed: status Completed), then Version 2 = Create Draft from v1 + V Handover, published.
   */
  async function versionSetup(f, testInfo, tc) {
    if (cache.V) return cache.V;
    const template = await tpl(f, testInfo, tc, 'versioned');
    const dels = {};
    for (const key of ['version', 'bulkTouched', 'bulkClean', 'closed']) dels[key] = await deliverable(f, testInfo, tc, key);
    if (!cache.touchedV) {
      await touch(f, dels.version, [{ step: STEPS.versioned.plan, status: SCENARIO.touchedStatus }]);
      await touch(f, dels.bulkTouched, [{ step: STEPS.versioned.plan, assign: true }]);
      cache.touchedV = true;
      saveCache();
    }
    if (!cache.closedV) {
      await test.step(`"${dels.closed.name}": status ${SCENARIO.terminalStatus}`, async () => {
        await f.csw.gotoEdit(dels.closed.id);
        await f.csw.complete(SCENARIO.terminalStatus);
        expect(await f.csw.valueText(f.csw.status), 'Deliverable Completed').toBe(SCENARIO.terminalStatus);
        await recordUpdated(testInfo, MODULE, tc, { serviceName: dels.closed.name, status: 'Active' }, { serviceName: dels.closed.name, status: SCENARIO.terminalStatus }, dels.closed);
      });
      cache.closedV = true;
      saveCache();
    }
    await test.step(`"${template.name}": Version 2 = Create Draft from v1 + ${STEPS.handover.stepName}, published`, async () => {
      const wfp = f.wfp;
      await wfp.openTemplate(template.id);
      let cards = await wfp.cards();
      const v2 = cards.find(v => v.number === 2);
      if (!v2 || v2.status !== 'Published') {
        if (!v2) {
          // Create Draft reloads the page on the new Draft (Version 2)
          await wfp.openCreateDraft(1);
          await wfp.saveCreateDraft();
        } else {
          // an interrupted attempt left the draft: open that version
          await wfp.openCreatedRecord(`/WorkflowTemplate/Edit/${template.id}?versionId=${v2.id}`);
          await wfp.title.waitFor({ state: 'visible', timeout: 45_000 });
        }
        await wfp.openWorkSteps();
        if (!(await wfp.row(STEPS.handover.stepName).isVisible())) await wfp.addStep(STEPS.handover);
        await wfp.publishVersion(2);
        cards = await wfp.reloadCards(template.id);
      }
      expect(byNumberStatus(cards, 2), 'Version 2 published').toBe('Published');
      await recordUpdated(testInfo, MODULE, tc, { templateName: template.name, versions: 'v1 Published', steps: Object.values(STEPS.versioned).map(s => s.stepName).join(', ') },
        { templateName: template.name, versions: 'v1 Unpublished, v2 Published', steps: [...Object.values(STEPS.versioned), STEPS.handover].map(s => s.stepName).join(', ') }, template);
    });
    cache.V = { template, dels };
    saveCache();
    return cache.V;
  }

  function byNumberStatus(cards, n) {
    return (cards.find(v => v.number === n) || {}).status || '';
  }

  /** Version Deliverable changed (single) to Versioned Flow v2. */
  async function versionChange(f, testInfo, tc) {
    if (cache.VC) return cache.VC;
    const V = await versionSetup(f, testInfo, tc);
    await f.csw.openWorkItems(V.dels.version.id);
    cache.VC = { del: V.dels.version, template: V.template, ...(await changeAndLog(f, testInfo, tc, V.dels.version, V.template)) };
    saveCache();
    return cache.VC;
  }

  /** Remove Deliverable: Alpha (Intake In Progress) -> Remove Workflow. */
  async function removeScenario(f, testInfo, tc) {
    if (cache.R) return cache.R;
    const del = await deliverable(f, testInfo, tc, 'remove');
    await touch(f, del, [{ step: STEPS.alpha.intake, status: SCENARIO.touchedStatus }]);
    await f.csw.openWorkItems(del.id);
    const before = await f.csw.listWorkItems();
    const workflowBefore = await f.csw.currentWorkflow();
    const result = await test.step(`"${del.name}": Remove Workflow`, () => f.csw.removeWorkflow(del.id));
    await snap(f.csw.page, testInfo, 'after-remove');
    if (!result.success) throw new Error(`Remove Workflow refused: ${result.message || JSON.stringify(result.json)}`);
    const after = await f.csw.listWorkItems();
    const workflowAfter = await f.csw.currentWorkflow();
    await recordUpdated(testInfo, MODULE, tc, { serviceName: del.name, workflow: workflowBefore, workItems: names(before).join(', ') },
      { serviceName: del.name, workflow: workflowAfter || TEXT.noWorkflow, workItems: names(after).join(', ') }, del);
    cache.R = { del, user: await userName(f), before, after, workflowBefore, workflowAfter, result };
    saveCache();
    return cache.R;
  }

  /** Bulk change of Versioned Flow confirmed (after the Version Deliverable was moved to v2 on its own). */
  async function bulkScenario(f, testInfo, tc) {
    if (cache.B) return cache.B;
    const V = await versionSetup(f, testInfo, tc);
    await versionChange(f, testInfo, tc);
    await f.csw.openWorkItems(V.dels.bulkTouched.id);
    const touchedBefore = await f.csw.listWorkItems();
    const opened = await f.csw.openBulk(V.template.id);
    await snap(f.csw.page, testInfo, 'bulk-before-confirm');
    const result = await test.step('Confirm update', () => f.csw.confirmBulk());
    await snap(f.csw.page, testInfo, 'bulk-result');
    if (!result.success) throw new Error(`Bulk change refused: ${result.error || JSON.stringify(result.json)}`);
    for (const key of ['bulkTouched', 'bulkClean']) {
      const del = V.dels[key];
      await recordUpdated(testInfo, MODULE, tc, { serviceName: del.name, workflow: TEXT.display(V.template.name, 1) },
        { serviceName: del.name, workflow: await f.csw.reloadedWorkflow(del.id) }, del);
    }
    cache.B = { V, rows: opened.rows, title: opened.title, result, touchedBefore, user: await userName(f) };
    saveCache();
    return cache.B;
  }

  const fx = ({ changeServiceWorkflowPage, workflowPublishPage, serviceItemEditPage }) => ({ csw: changeServiceWorkflowPage, wfp: workflowPublishPage, sie: serviceItemEditPage });

  async function start(tc, testInfo, values, del) {
    await applyAllureLabels(tc, MODULE);
    await recordTestValues(testInfo, values);
    if (del) await recordUrl(testInfo, del.url || `/Service/Edit/${del.id}`, `Deliverable #${del.id}`);
  }

  /** The Offer Deliverable and the whole template catalog. */
  async function offer(f, testInfo, tc, values = {}) {
    const all = await catalog(f, testInfo, tc);
    const del = await deliverable(f, testInfo, tc, 'offer');
    await start(tc, testInfo, { Deliverable: `${del.name} (#${del.id})`, 'Current Workflow': TEXT.display(all.alpha.name, 1), ...values }, del);
    await f.csw.openWorkItems(del.id);
    return { del, all };
  }

  async function offeredOn(f, testInfo, label) {
    await f.csw.openChangeWorkflow();
    const offered = await f.csw.offeredTemplates();
    await observe(testInfo, `Offered: ${offered.join(', ') || '(none)'}`);
    await snap(f.csw.page, testInfo, label);
    await f.csw.cancelChange();
    return offered;
  }

  // ================================================================== MF-1 / MF-2 the pop-up (Offer Deliverable)
  test(tcTitle(c.actions), tcDetails(c.actions, MODULE), async ({ changeServiceWorkflowPage, workflowPublishPage, serviceItemEditPage }, testInfo) => {
    const f = fx({ changeServiceWorkflowPage, workflowPublishPage, serviceItemEditPage });
    await offer(f, testInfo, c.actions);
    const actions = await f.csw.workflowActions();
    await observe(testInfo, `Actions: Change Workflow ${actions.change ? 'shown' : 'hidden'}, Remove Workflow ${actions.remove ? 'shown' : 'hidden'}`);
    expect(actions.change, 'Change Workflow offered').toBe(true);
    expect(actions.remove, 'Remove Workflow offered (the Deliverable has a workflow)').toBe(true);
  });

  test(tcTitle(c.popupTitle), tcDetails(c.popupTitle, MODULE), async ({ changeServiceWorkflowPage, workflowPublishPage, serviceItemEditPage }, testInfo) => {
    const f = fx({ changeServiceWorkflowPage, workflowPublishPage, serviceItemEditPage });
    const { all } = await offer(f, testInfo, c.popupTitle);
    await f.csw.openChangeWorkflow();
    const title = await f.csw.popupTitle();
    await observe(testInfo, `Title: ${title}`);
    await f.csw.cancelChange();
    expect(title, 'Pop-up title').toBe(TEXT.selectTitle(TEXT.display(all.alpha.name, 1)));
  });

  test(tcTitle(c.compatibleOffered), tcDetails(c.compatibleOffered, MODULE), async ({ changeServiceWorkflowPage, workflowPublishPage, serviceItemEditPage }, testInfo) => {
    const f = fx({ changeServiceWorkflowPage, workflowPublishPage, serviceItemEditPage });
    const { all } = await offer(f, testInfo, c.compatibleOffered, { 'Expected Offered': [all_(cache, 'beta'), all_(cache, 'versioned')] });
    const offered = await offeredOn(f, testInfo, 'offered-templates');
    expect(offered, 'Beta Flow (compatible, not the default) offered').toContain(all.beta.name);
    expect(offered, 'Versioned Flow (compatible) offered').toContain(all.versioned.name);
  });

  test(tcTitle(c.currentNotOffered), tcDetails(c.currentNotOffered, MODULE), async ({ changeServiceWorkflowPage, workflowPublishPage, serviceItemEditPage }, testInfo) => {
    const f = fx({ changeServiceWorkflowPage, workflowPublishPage, serviceItemEditPage });
    const { all } = await offer(f, testInfo, c.currentNotOffered);
    expect(await offeredOn(f, testInfo, 'offered-templates'), 'The version in use is not offered').not.toContain(all.alpha.name);
  });

  test(tcTitle(c.incompatibleNotOffered), tcDetails(c.incompatibleNotOffered, MODULE), async ({ changeServiceWorkflowPage, workflowPublishPage, serviceItemEditPage }, testInfo) => {
    const f = fx({ changeServiceWorkflowPage, workflowPublishPage, serviceItemEditPage });
    const { all } = await offer(f, testInfo, c.incompatibleNotOffered, { 'Incompatible Template': all_(cache, 'incompatible') });
    expect(await offeredOn(f, testInfo, 'offered-templates'), 'Incompatible Flow not offered').not.toContain(all.incompatible.name);
  });

  test(tcTitle(c.unpublishedNotOffered), tcDetails(c.unpublishedNotOffered, MODULE), async ({ changeServiceWorkflowPage, workflowPublishPage, serviceItemEditPage }, testInfo) => {
    const f = fx({ changeServiceWorkflowPage, workflowPublishPage, serviceItemEditPage });
    const { all } = await offer(f, testInfo, c.unpublishedNotOffered, { 'Unpublished Template': all_(cache, 'unpublished') });
    expect(await offeredOn(f, testInfo, 'offered-templates'), 'Unpublished Flow not offered').not.toContain(all.unpublished.name);
  });

  test(tcTitle(c.confirmScreen), tcDetails(c.confirmScreen, MODULE), async ({ changeServiceWorkflowPage, workflowPublishPage, serviceItemEditPage }, testInfo) => {
    const f = fx({ changeServiceWorkflowPage, workflowPublishPage, serviceItemEditPage });
    const { all } = await offer(f, testInfo, c.confirmScreen, { 'Selected Template': all_(cache, 'beta'), 'Beta Steps': Object.values(STEPS.beta).map(s => s.stepName) });
    await f.csw.openChangeWorkflow();
    const preview = await f.csw.previewChange(all.beta.name);
    const confirm = await f.csw.confirmation();
    await observe(testInfo, `${confirm.title}: ${confirm.current} -> ${confirm.next}; ${confirm.info}; preview ${JSON.stringify({ create: preview.workItemsToCreateCount, touched: preview.touchedCount, untouched: preview.untouchedCount })}`);
    await snap(f.csw.page, testInfo, 'confirmation');
    await f.csw.cancelChange();
    expect(confirm.title, 'Confirmation title').toBe(TEXT.confirmTitle);
    expect(confirm.current, 'Current workflow').toBe(TEXT.display(all.alpha.name, 1));
    expect(confirm.next, 'New workflow').toBe(TEXT.display(all.beta.name, 1));
    expect(confirm.info, 'Work items to create').toContain(TEXT.infoStart(Object.keys(STEPS.beta).length));
  });

  test(tcTitle(c.goBack), tcDetails(c.goBack, MODULE), async ({ changeServiceWorkflowPage, workflowPublishPage, serviceItemEditPage }, testInfo) => {
    const f = fx({ changeServiceWorkflowPage, workflowPublishPage, serviceItemEditPage });
    const { all } = await offer(f, testInfo, c.goBack, { 'Selected Template': all_(cache, 'beta') });
    await f.csw.openChangeWorkflow();
    await f.csw.previewChange(all.beta.name);
    await f.csw.goBackToList();
    const title = await f.csw.popupTitle();
    const offered = await f.csw.offeredTemplates();
    await observe(testInfo, `After Go Back: "${title}"; offered ${offered.join(', ')}`);
    await f.csw.cancelChange();
    expect(title, 'Back on the template list').toBe(TEXT.selectTitle(TEXT.display(all.alpha.name, 1)));
    expect(offered, 'Beta Flow still offered').toContain(all.beta.name);
  });

  test(tcTitle(c.cancel), tcDetails(c.cancel, MODULE), async ({ changeServiceWorkflowPage, workflowPublishPage, serviceItemEditPage }, testInfo) => {
    const f = fx({ changeServiceWorkflowPage, workflowPublishPage, serviceItemEditPage });
    const { del, all } = await offer(f, testInfo, c.cancel, { 'Selected Template': all_(cache, 'beta'), Action: 'Cancel on the confirmation' });
    const before = await f.csw.listWorkItems();
    await f.csw.openChangeWorkflow();
    await f.csw.previewChange(all.beta.name);
    await f.csw.cancelChange();
    const workflow = await f.csw.reloadedWorkflow(del.id);
    const after = await f.csw.listWorkItems();
    await observe(testInfo, `After Cancel: ${workflow}; work items ${names(after).join(', ')}`);
    expect(workflow, 'Workflow unchanged').toBe(TEXT.display(all.alpha.name, 1));
    expect(sorted(after.map(w => w.id)), 'Work items unchanged').toEqual(sorted(before.map(w => w.id)));
  });

  // ================================================================== MF-2 change to another template (Switch Deliverable)
  async function switchStart(f, testInfo, tc, values = {}) {
    const S = await switchScenario(f, testInfo, tc);
    await start(tc, testInfo, { Deliverable: `${S.del.name} (#${S.del.id})`, 'Workflow Before': S.workflowBefore, 'New Template': S.beta.name,
      Touched: `${STEPS.alpha.intake.stepName} (${SCENARIO.touchedStatus}), ${STEPS.alpha.build.stepName} (assigned)`, Untouched: STEPS.alpha.close.stepName, ...values }, S.del);
    await f.csw.openWorkItems(S.del.id);
    return S;
  }

  test(tcTitle(c.changedMessage), tcDetails(c.changedMessage, MODULE), async ({ changeServiceWorkflowPage, workflowPublishPage, serviceItemEditPage }, testInfo) => {
    const f = fx({ changeServiceWorkflowPage, workflowPublishPage, serviceItemEditPage });
    const S = await switchStart(f, testInfo, c.changedMessage);
    await observe(testInfo, `Shown: "${S.result.shown}"; server message: "${S.result.message}"`);
    expect(S.result.success, 'Change saved').toBe(true);
    expect(S.result.shown, 'Service Workflow Change Confirmed').toContain(TEXT.changed(S.beta.name, 1));
  });

  test(tcTitle(c.pointer), tcDetails(c.pointer, MODULE), async ({ changeServiceWorkflowPage, workflowPublishPage, serviceItemEditPage }, testInfo) => {
    const f = fx({ changeServiceWorkflowPage, workflowPublishPage, serviceItemEditPage });
    const S = await switchStart(f, testInfo, c.pointer);
    const workflow = await f.csw.currentWorkflow();
    await observe(testInfo, `Workflow: ${S.workflowBefore} -> ${workflow}`);
    expect(workflow, 'Governed by Beta Flow v1').toBe(TEXT.display(S.beta.name, 1));
  });

  test(tcTitle(c.materialized), tcDetails(c.materialized, MODULE), async ({ changeServiceWorkflowPage, workflowPublishPage, serviceItemEditPage }, testInfo) => {
    const f = fx({ changeServiceWorkflowPage, workflowPublishPage, serviceItemEditPage });
    const S = await switchStart(f, testInfo, c.materialized, { 'Expected New Work Items': Object.values(STEPS.beta).map(s => s.stepName) });
    const items = await f.csw.listWorkItems();
    await observe(testInfo, `Work items: ${names(items).join(', ')}`);
    await snap(f.csw.page, testInfo, 'work-items');
    for (const s of Object.values(STEPS.beta)) {
      expect(names(items), `${s.stepName} materialized`).toContain(s.stepName);
      expect((await f.csw.readWorkItem(s.stepName)).status, `${s.stepName} - default status`).toBe(TEXT.defaultStatus);
    }
    expect(S.preview.workItemsToCreateCount, 'Preview announced 2 work items to create').toBe(Object.keys(STEPS.beta).length);
  });

  test(tcTitle(c.untouchedDeleted), tcDetails(c.untouchedDeleted, MODULE), async ({ changeServiceWorkflowPage, workflowPublishPage, serviceItemEditPage }, testInfo) => {
    const f = fx({ changeServiceWorkflowPage, workflowPublishPage, serviceItemEditPage });
    const S = await switchStart(f, testInfo, c.untouchedDeleted);
    const items = await f.csw.listWorkItems();
    await observe(testInfo, `Before: ${names(S.before).join(', ')} | after: ${names(items).join(', ')}; preview touched ${S.preview.touchedCount}, untouched ${S.preview.untouchedCount}`);
    expect(names(items), 'Alpha Close (untouched) deleted').not.toContain(STEPS.alpha.close.stepName);
    expect(items.map(w => w.id), 'Its work item id is gone').not.toContain(byName(S.before, STEPS.alpha.close.stepName).id);
  });

  test(tcTitle(c.touchedStatusKept), tcDetails(c.touchedStatusKept, MODULE), async ({ changeServiceWorkflowPage, workflowPublishPage, serviceItemEditPage }, testInfo) => {
    const f = fx({ changeServiceWorkflowPage, workflowPublishPage, serviceItemEditPage });
    const S = await switchStart(f, testInfo, c.touchedStatusKept, { 'Work Item': STEPS.alpha.intake.stepName, 'Status Before': SCENARIO.touchedStatus });
    const item = byName(await f.csw.listWorkItems(), STEPS.alpha.intake.stepName);
    expect(item, 'Alpha Intake kept').toBeTruthy();
    expect(item.id, 'Same work item').toBe(byName(S.before, STEPS.alpha.intake.stepName).id);
    const v = await f.csw.readWorkItem(STEPS.alpha.intake.stepName);
    await observe(testInfo, `Alpha Intake #${item.id}: status ${v.status}`);
    expect(v.status, 'Status preserved').toBe(SCENARIO.touchedStatus);
  });

  test(tcTitle(c.touchedAssigneeKept), tcDetails(c.touchedAssigneeKept, MODULE), async ({ changeServiceWorkflowPage, workflowPublishPage, serviceItemEditPage }, testInfo) => {
    const f = fx({ changeServiceWorkflowPage, workflowPublishPage, serviceItemEditPage });
    const S = await switchStart(f, testInfo, c.touchedAssigneeKept, { 'Work Item': STEPS.alpha.build.stepName, Assignee: cache.user || '(current user)' });
    const item = byName(await f.csw.listWorkItems(), STEPS.alpha.build.stepName);
    expect(item, 'Alpha Build kept').toBeTruthy();
    expect(item.id, 'Same work item').toBe(byName(S.before, STEPS.alpha.build.stepName).id);
    const v = await f.csw.readWorkItem(STEPS.alpha.build.stepName);
    await observe(testInfo, `Alpha Build #${item.id}: assignee ${v.assignee}, status ${v.status}`);
    expect(v.assignee, 'Assignee preserved').toBe(S.user);
  });

  test(tcTitle(c.conversationChanged), tcDetails(c.conversationChanged, MODULE), async ({ changeServiceWorkflowPage, workflowPublishPage, serviceItemEditPage }, testInfo) => {
    const f = fx({ changeServiceWorkflowPage, workflowPublishPage, serviceItemEditPage });
    const S = await switchStart(f, testInfo, c.conversationChanged);
    const expected = TEXT.conversationChanged(S.user, S.beta.name, 1);
    const texts = await f.csw.waitForConversationMessage(S.del.id, expected);
    await observe(testInfo, `Conversation: ${texts.join(' | ') || '(empty)'}`);
    expect(texts, 'Workflow Change Communication Message').toContain(expected);
  });

  test(tcTitle(c.allUntouched), tcDetails(c.allUntouched, MODULE), async ({ changeServiceWorkflowPage, workflowPublishPage, serviceItemEditPage }, testInfo) => {
    const f = fx({ changeServiceWorkflowPage, workflowPublishPage, serviceItemEditPage });
    const C = await cleanScenario(f, testInfo, c.allUntouched);
    await start(c.allUntouched, testInfo, { Deliverable: `${C.del.name} (#${C.del.id})`, 'Workflow Before': C.workflowBefore, 'New Template': C.beta.name,
      'Work Items Before': names(C.before) }, C.del);
    await f.csw.openWorkItems(C.del.id);
    const items = await f.csw.listWorkItems();
    await observe(testInfo, `Before: ${names(C.before).join(', ')} | after: ${names(items).join(', ')}`);
    expect(sorted(names(items)), 'Only the Beta work items').toEqual(sorted(Object.values(STEPS.beta).map(s => s.stepName)));
    for (const old of C.before) expect(items.map(w => w.id), `${old.name} deleted`).not.toContain(old.id);
  });

  // ================================================================== new version of the same template (DL-1)
  test(tcTitle(c.newVersionOffered), tcDetails(c.newVersionOffered, MODULE), async ({ changeServiceWorkflowPage, workflowPublishPage, serviceItemEditPage }, testInfo) => {
    const f = fx({ changeServiceWorkflowPage, workflowPublishPage, serviceItemEditPage });
    const V = await versionSetup(f, testInfo, c.newVersionOffered);
    // TC_CSW_019 moves this Deliverable to v2; when it already ran (single-test rerun), the Bulk Clean Deliverable - still on v1 until TC_CSW_033 - is used
    const del = cache.VC ? (cache.B ? null : V.dels.bulkClean) : V.dels.version;
    test.skip(!del, 'Every Versioned Flow Deliverable of this run is already on v2 - run the suite from the start');
    await start(c.newVersionOffered, testInfo, { Deliverable: `${del.name} (#${del.id})`, Template: V.template.name, 'Current Version': 1, 'Published Version': 2 }, del);
    await f.csw.openWorkItems(del.id);
    const current = await f.csw.currentWorkflow();
    const offered = await offeredOn(f, testInfo, 'offered-templates');
    await observe(testInfo, `Current: ${current}`);
    expect(current, 'Still on v1').toBe(TEXT.display(V.template.name, 1));
    expect(offered, 'The governing template offered again (new published version)').toContain(V.template.name);
  });

  test(tcTitle(c.lineageCarried), tcDetails(c.lineageCarried, MODULE), async ({ changeServiceWorkflowPage, workflowPublishPage, serviceItemEditPage }, testInfo) => {
    const f = fx({ changeServiceWorkflowPage, workflowPublishPage, serviceItemEditPage });
    const VC = await versionChange(f, testInfo, c.lineageCarried);
    await start(c.lineageCarried, testInfo, { Deliverable: `${VC.del.name} (#${VC.del.id})`, Template: VC.template.name, 'Version Before': 1, 'Version After': 2,
      'New Step': STEPS.handover.stepName }, VC.del);
    await f.csw.openWorkItems(VC.del.id);
    const items = await f.csw.listWorkItems();
    await observe(testInfo, `Preview: ${VC.confirm.info}; before ${VC.before.map(w => `${w.name}#${w.id}`).join(', ')} | after ${items.map(w => `${w.name}#${w.id}`).join(', ')}`);
    expect(VC.preview.workItemsToCreateCount, 'Only V Handover to create').toBe(1);
    expect(await f.csw.currentWorkflow(), 'Governed by v2').toBe(TEXT.display(VC.template.name, 2));
    expect(sorted(names(items)), 'v2 work items').toEqual(sorted([...Object.values(STEPS.versioned), STEPS.handover].map(s => s.stepName)));
    for (const s of Object.values(STEPS.versioned)) {
      expect(byName(items, s.stepName).id, `${s.stepName} carried forward (same id)`).toBe(byName(VC.before, s.stepName).id);
    }
    expect((await f.csw.readWorkItem(STEPS.versioned.plan.stepName)).status, 'V Plan keeps In Progress').toBe(SCENARIO.touchedStatus);
  });

  test(tcTitle(c.conversationVersion), tcDetails(c.conversationVersion, MODULE), async ({ changeServiceWorkflowPage, workflowPublishPage, serviceItemEditPage }, testInfo) => {
    const f = fx({ changeServiceWorkflowPage, workflowPublishPage, serviceItemEditPage });
    const VC = await versionChange(f, testInfo, c.conversationVersion);
    await start(c.conversationVersion, testInfo, { Deliverable: `${VC.del.name} (#${VC.del.id})`, Template: VC.template.name, Version: 2 }, VC.del);
    const expected = TEXT.conversationChanged(await userName(f), VC.template.name, 2);
    const texts = await f.csw.waitForConversationMessage(VC.del.id, expected);
    await observe(testInfo, `Conversation: ${texts.join(' | ') || '(empty)'}`);
    expect(texts, 'Workflow Change Communication Message').toContain(expected);
  });

  // ================================================================== server refusals (Service Workflow Change Blocked)
  async function refused(f, testInfo, tc, templateKey, label) {
    const { del, all } = await offer(f, testInfo, tc, { 'Requested Template': all_(cache, templateKey), Request: 'POST /Service/ChangeWorkflow (as the pop-up posts it)' });
    const before = await f.csw.listWorkItems();
    const json = await test.step(`Request the change to ${label}`, () => f.csw.postChange(del.id, all[templateKey].id));
    const workflow = await f.csw.reloadedWorkflow(del.id);
    const after = await f.csw.listWorkItems();
    const reason = json.message || (json.validityFailure && (json.validityFailure.fallbackMessage || json.validityFailure.title || JSON.stringify(json.validityFailure))) || '';
    await observe(testInfo, `Server: ${JSON.stringify({ success: json.success, status: json.status, message: reason })}; workflow ${workflow}; work items ${names(after).join(', ')}`);
    expect(workflow, 'Workflow unchanged').toBe(TEXT.display(all.alpha.name, 1));
    expect(sorted(after.map(w => w.id)), 'Work items unchanged').toEqual(sorted(before.map(w => w.id)));
    return { json, reason };
  }

  test(tcTitle(c.sameVersionRefused), tcDetails(c.sameVersionRefused, MODULE), async ({ changeServiceWorkflowPage, workflowPublishPage, serviceItemEditPage }, testInfo) => {
    const f = fx({ changeServiceWorkflowPage, workflowPublishPage, serviceItemEditPage });
    const { json, reason } = await refused(f, testInfo, c.sameVersionRefused, 'alpha', 'the version already in use');
    // BR-5: either refused with the "already uses the current version" message, or accepted as a no-op (nothing changed - checked above)
    if (json.success === false) expect(reason, 'BR-5 reason given').not.toBe('');
  });

  test(tcTitle(c.incompatibleRefused), tcDetails(c.incompatibleRefused, MODULE), async ({ changeServiceWorkflowPage, workflowPublishPage, serviceItemEditPage }, testInfo) => {
    const f = fx({ changeServiceWorkflowPage, workflowPublishPage, serviceItemEditPage });
    const { json, reason } = await refused(f, testInfo, c.incompatibleRefused, 'incompatible', 'Incompatible Flow');
    expect(json.success, 'Refused').toBe(false);
    expect(reason, 'A reason is given').not.toBe('');
  });

  test(tcTitle(c.unpublishedRefused), tcDetails(c.unpublishedRefused, MODULE), async ({ changeServiceWorkflowPage, workflowPublishPage, serviceItemEditPage }, testInfo) => {
    const f = fx({ changeServiceWorkflowPage, workflowPublishPage, serviceItemEditPage });
    const { json, reason } = await refused(f, testInfo, c.unpublishedRefused, 'unpublished', 'Unpublished Flow');
    expect(json.success, 'Refused').toBe(false);
    expect(reason, 'A reason is given').not.toBe('');
  });

  // ================================================================== BR-7 / AF-4 Completed Deliverable
  async function closedStart(f, testInfo, tc, values = {}) {
    const V = await versionSetup(f, testInfo, tc);
    const del = V.dels.closed;
    await start(tc, testInfo, { Deliverable: `${del.name} (#${del.id})`, Status: SCENARIO.terminalStatus, Template: V.template.name, 'Current Version': 1, 'Published Version': 2, ...values }, del);
    await f.csw.openWorkItems(del.id);
    return { V, del };
  }

  test(tcTitle(c.terminalChange), tcDetails(c.terminalChange, MODULE), async ({ changeServiceWorkflowPage, workflowPublishPage, serviceItemEditPage }, testInfo) => {
    const f = fx({ changeServiceWorkflowPage, workflowPublishPage, serviceItemEditPage });
    const { V, del } = await closedStart(f, testInfo, c.terminalChange);
    expect(await f.csw.valueText(f.csw.status), 'Deliverable is Completed').toBe(SCENARIO.terminalStatus);
    const before = await f.csw.listWorkItems();
    let blockedBy = '';
    const actions = await f.csw.workflowActions();
    if (!actions.change) blockedBy = 'Change Workflow not offered';
    else {
      const offered = await offeredOn(f, testInfo, 'terminal-offered');
      if (!offered.includes(V.template.name)) blockedBy = `Versioned Flow v2 not offered (offered: ${offered.join(', ') || 'none'})`;
      else {
        const preview = await f.csw.previewFor(del.id, V.template.id);
        if (!preview.success) blockedBy = `Refused at Continue: ${preview.message}`;
        else {
          await f.csw.openChangeWorkflow();
          await f.csw.previewChange(V.template.name);
          const result = await f.csw.saveChangeResult();
          await snap(f.csw.page, testInfo, 'terminal-save');
          await f.csw.cancelChange().catch(() => {});
          expect(result.success, `Save refused on a Completed Deliverable (${result.message || result.error})`).toBe(false);
          blockedBy = `Refused at Save: ${result.message || result.error}`;
        }
      }
    }
    const workflow = await f.csw.reloadedWorkflow(del.id);
    await observe(testInfo, `Blocked: ${blockedBy}; workflow ${workflow}`);
    expect(workflow, 'Still on v1').toBe(TEXT.display(V.template.name, 1));
    expect(sorted((await f.csw.listWorkItems()).map(w => w.id)), 'Work items unchanged').toEqual(sorted(before.map(w => w.id)));
  });

  test(tcTitle(c.terminalRemove), tcDetails(c.terminalRemove, MODULE), async ({ changeServiceWorkflowPage, workflowPublishPage, serviceItemEditPage }, testInfo) => {
    const f = fx({ changeServiceWorkflowPage, workflowPublishPage, serviceItemEditPage });
    const { V, del } = await closedStart(f, testInfo, c.terminalRemove);
    const actions = await f.csw.workflowActions();
    let blockedBy = 'Remove Workflow not offered';
    if (actions.remove) {
      const result = await f.csw.removeWorkflow(del.id);
      blockedBy = `Refused: ${result.message || JSON.stringify(result.json)}`;
      expect(result.success, `Remove refused on a Completed Deliverable (${result.message})`).toBe(false);
    }
    const workflow = await f.csw.reloadedWorkflow(del.id);
    await observe(testInfo, `${blockedBy}; workflow ${workflow}`);
    expect(workflow, 'Workflow kept').toBe(TEXT.display(V.template.name, 1));
  });

  // ================================================================== MF-5 Remove Workflow
  async function removeStart(f, testInfo, tc, values = {}) {
    const R = await removeScenario(f, testInfo, tc);
    await start(tc, testInfo, { Deliverable: `${R.del.name} (#${R.del.id})`, 'Workflow Before': R.workflowBefore, Action: 'Remove Workflow',
      Touched: `${STEPS.alpha.intake.stepName} (${SCENARIO.touchedStatus})`, Untouched: [STEPS.alpha.build.stepName, STEPS.alpha.close.stepName], ...values }, R.del);
    await f.csw.openWorkItems(R.del.id);
    return R;
  }

  test(tcTitle(c.removed), tcDetails(c.removed, MODULE), async ({ changeServiceWorkflowPage, workflowPublishPage, serviceItemEditPage }, testInfo) => {
    const f = fx({ changeServiceWorkflowPage, workflowPublishPage, serviceItemEditPage });
    const R = await removeStart(f, testInfo, c.removed);
    const workflow = await f.csw.currentWorkflow();
    await observe(testInfo, `Server: ${JSON.stringify({ success: R.result.success, message: R.result.message })}; toast "${R.result.toast}"; workflow ${R.workflowBefore} -> ${workflow}`);
    expect(R.result.success, 'Removed').toBe(true);
    expect(NO_WORKFLOW, `No workflow shown (got "${workflow}")`).toContain(workflow.trim());
  });

  test(tcTitle(c.removeUntouched), tcDetails(c.removeUntouched, MODULE), async ({ changeServiceWorkflowPage, workflowPublishPage, serviceItemEditPage }, testInfo) => {
    const f = fx({ changeServiceWorkflowPage, workflowPublishPage, serviceItemEditPage });
    const R = await removeStart(f, testInfo, c.removeUntouched);
    const items = await f.csw.listWorkItems();
    await observe(testInfo, `Before: ${names(R.before).join(', ')} | after: ${names(items).join(', ')}`);
    expect(names(items), 'Only the touched Alpha Intake kept').toEqual([STEPS.alpha.intake.stepName]);
    expect(items[0].id, 'Same work item').toBe(byName(R.before, STEPS.alpha.intake.stepName).id);
    expect((await f.csw.readWorkItem(STEPS.alpha.intake.stepName)).status, 'Status preserved').toBe(SCENARIO.touchedStatus);
  });

  test(tcTitle(c.removeActions), tcDetails(c.removeActions, MODULE), async ({ changeServiceWorkflowPage, workflowPublishPage, serviceItemEditPage }, testInfo) => {
    const f = fx({ changeServiceWorkflowPage, workflowPublishPage, serviceItemEditPage });
    await removeStart(f, testInfo, c.removeActions);
    const alpha = await tpl(f, testInfo, c.removeActions, 'alpha');
    const actions = await f.csw.workflowActions();
    await observe(testInfo, `Actions: Change Workflow ${actions.change ? 'shown' : 'hidden'}, Remove Workflow ${actions.remove ? 'shown' : 'hidden'}`);
    expect(actions.remove, 'Remove Workflow no longer offered').toBe(false);
    expect(actions.change, 'Change Workflow offered').toBe(true);
    expect(await offeredOn(f, testInfo, 'offered-after-remove'), 'Alpha Flow offered again').toContain(alpha.name);
  });

  test(tcTitle(c.conversationRemoved), tcDetails(c.conversationRemoved, MODULE), async ({ changeServiceWorkflowPage, workflowPublishPage, serviceItemEditPage }, testInfo) => {
    const f = fx({ changeServiceWorkflowPage, workflowPublishPage, serviceItemEditPage });
    const R = await removeStart(f, testInfo, c.conversationRemoved);
    const expected = TEXT.conversationRemoved(R.user);
    const texts = await f.csw.waitForConversationMessage(R.del.id, expected);
    await observe(testInfo, `Conversation: ${texts.join(' | ') || '(empty)'}`);
    expect(texts, 'Workflow Removal Communication Message').toContain(expected);
  });

  // ================================================================== MF-3 / MF-4 bulk change
  async function bulkStart(f, testInfo, tc, values = {}) {
    const V = await versionSetup(f, testInfo, tc);
    await versionChange(f, testInfo, tc);
    await start(tc, testInfo, { Template: V.template.name, 'Published Version': 2,
      'Expected Eligible': [V.dels.bulkTouched.name, V.dels.bulkClean.name], 'Not Eligible': [`${V.dels.closed.name} (Completed)`, `${V.dels.version.name} (already v2)`], ...values });
    await recordUrl(testInfo, `/WorkflowTemplate/Edit/${V.template.id}`, `Workflow Template #${V.template.id}`);
    return V;
  }

  test(tcTitle(c.bulkPreview), tcDetails(c.bulkPreview, MODULE), async ({ changeServiceWorkflowPage, workflowPublishPage, serviceItemEditPage }, testInfo) => {
    const f = fx({ changeServiceWorkflowPage, workflowPublishPage, serviceItemEditPage });
    const V = await bulkStart(f, testInfo, c.bulkPreview);
    test.skip(!!cache.B, 'The bulk change of this run was already confirmed (TC_CSW_033) - run the suite from the start');
    const opened = await f.csw.openBulk(V.template.id);
    await observe(testInfo, `${opened.title}: ${opened.rows.map(r => `${r.service} | ${r.status} | ${r.reason} | ${r.version}`).join('; ') || opened.empty}`);
    await snap(f.csw.page, testInfo, 'bulk-list');
    await f.csw.cancelBulk();
    expect(opened.title, 'Pop-up title').toBe(TEXT.bulkTitle(V.template.name));
    for (const key of ['bulkTouched', 'bulkClean']) {
      const row = opened.rows.find(r => r.serviceId === String(V.dels[key].id));
      expect(row, `${V.dels[key].name} listed`).toBeTruthy();
      expect(row.status, `${V.dels[key].name} - status`).toBe(TEXT.eligible);
      expect(row.version, `${V.dels[key].name} - current version`).toBe(TEXT.versionLabel(1));
    }
    expect(opened.confirmEnabled, 'Confirm update enabled').toBe(true);
  });

  test(tcTitle(c.bulkExcluded), tcDetails(c.bulkExcluded, MODULE), async ({ changeServiceWorkflowPage, workflowPublishPage, serviceItemEditPage }, testInfo) => {
    const f = fx({ changeServiceWorkflowPage, workflowPublishPage, serviceItemEditPage });
    const V = await bulkStart(f, testInfo, c.bulkExcluded);
    const opened = await f.csw.openBulk(V.template.id);
    await observe(testInfo, `Listed: ${opened.rows.map(r => `${r.service} (${r.status})`).join(', ') || opened.empty}`);
    await f.csw.cancelBulk();
    const eligibleIds = opened.rows.filter(r => r.status === TEXT.eligible).map(r => r.serviceId);
    expect(eligibleIds, 'Completed Deliverable not eligible').not.toContain(String(V.dels.closed.id));
    expect(eligibleIds, 'Deliverable already on v2 not eligible').not.toContain(String(V.dels.version.id));
  });

  test(tcTitle(c.bulkCancel), tcDetails(c.bulkCancel, MODULE), async ({ changeServiceWorkflowPage, workflowPublishPage, serviceItemEditPage }, testInfo) => {
    const f = fx({ changeServiceWorkflowPage, workflowPublishPage, serviceItemEditPage });
    const V = await bulkStart(f, testInfo, c.bulkCancel, { Action: 'Cancel' });
    test.skip(!!cache.B, 'The bulk change of this run was already confirmed (TC_CSW_033) - run the suite from the start');
    await f.csw.openBulk(V.template.id);
    await f.csw.cancelBulk();
    const workflow = await f.csw.reloadedWorkflow(V.dels.bulkClean.id);
    await observe(testInfo, `${V.dels.bulkClean.name}: ${workflow}`);
    expect(workflow, 'Still on v1').toBe(TEXT.display(V.template.name, 1));
  });

  test(tcTitle(c.bulkMessage), tcDetails(c.bulkMessage, MODULE), async ({ changeServiceWorkflowPage, workflowPublishPage, serviceItemEditPage }, testInfo) => {
    const f = fx({ changeServiceWorkflowPage, workflowPublishPage, serviceItemEditPage });
    const V = await bulkStart(f, testInfo, c.bulkMessage, { Action: 'Confirm update' });
    const B = await bulkScenario(f, testInfo, c.bulkMessage);
    await observe(testInfo, `Shown: "${B.result.shown}"; server ${JSON.stringify(B.result.json)}`);
    expect(B.result.success, 'Bulk change saved').toBe(true);
    expect(B.result.shown, 'Bulk Workflow Change Completed').toContain(TEXT.bulkDone(2, 2, V.template.name, 2, 0));
  });

  test(tcTitle(c.bulkApplied), tcDetails(c.bulkApplied, MODULE), async ({ changeServiceWorkflowPage, workflowPublishPage, serviceItemEditPage }, testInfo) => {
    const f = fx({ changeServiceWorkflowPage, workflowPublishPage, serviceItemEditPage });
    const V = await bulkStart(f, testInfo, c.bulkApplied);
    const B = await bulkScenario(f, testInfo, c.bulkApplied);
    for (const key of ['bulkTouched', 'bulkClean']) {
      const del = V.dels[key];
      const workflow = await f.csw.reloadedWorkflow(del.id);
      const items = await f.csw.listWorkItems();
      await observe(testInfo, `${del.name}: ${workflow}; ${items.map(w => `${w.name}#${w.id}`).join(', ')}`);
      expect(workflow, `${del.name} on v2`).toBe(TEXT.display(V.template.name, 2));
      expect(names(items), `${del.name} - V Handover materialized`).toContain(STEPS.handover.stepName);
    }
    await f.csw.openWorkItems(V.dels.bulkTouched.id);
    const plan = byName(await f.csw.listWorkItems(), STEPS.versioned.plan.stepName);
    expect(plan, 'V Plan listed on Bulk Touched').toBeTruthy();
    expect(plan.id, 'Assigned V Plan carried forward (same id)').toBe(byName(B.touchedBefore, STEPS.versioned.plan.stepName).id);
    expect((await f.csw.readWorkItem(STEPS.versioned.plan.stepName)).assignee, 'Assignee kept').toBe(B.user);
  });

  test(tcTitle(c.bulkConversation), tcDetails(c.bulkConversation, MODULE), async ({ changeServiceWorkflowPage, workflowPublishPage, serviceItemEditPage }, testInfo) => {
    const f = fx({ changeServiceWorkflowPage, workflowPublishPage, serviceItemEditPage });
    const V = await bulkStart(f, testInfo, c.bulkConversation);
    const B = await bulkScenario(f, testInfo, c.bulkConversation);
    const expected = TEXT.conversationChanged(B.user, V.template.name, 2);
    const texts = await f.csw.waitForConversationMessage(V.dels.bulkClean.id, expected);
    await observe(testInfo, `${V.dels.bulkClean.name} conversation: ${texts.join(' | ') || '(empty)'}`);
    expect(texts, 'Workflow Change Communication Message').toContain(expected);
  });

  test(tcTitle(c.bulkNothingLeft), tcDetails(c.bulkNothingLeft, MODULE), async ({ changeServiceWorkflowPage, workflowPublishPage, serviceItemEditPage }, testInfo) => {
    const f = fx({ changeServiceWorkflowPage, workflowPublishPage, serviceItemEditPage });
    const V = await bulkStart(f, testInfo, c.bulkNothingLeft);
    await bulkScenario(f, testInfo, c.bulkNothingLeft);
    const opened = await f.csw.openBulk(V.template.id);
    await observe(testInfo, `${opened.title}: ${opened.empty || opened.rows.map(r => r.service).join(', ')}`);
    await snap(f.csw.page, testInfo, 'bulk-empty');
    await f.csw.cancelBulk();
    expect(opened.rows, 'No eligible Deliverable left').toEqual([]);
    expect(opened.empty, 'Empty-list message').toContain(TEXT.bulkNone);
    expect(opened.confirmEnabled, 'Confirm update disabled').toBe(false);
  });
});

/** Name of a catalog template once built (for the Test Values column), else its planned name. */
function all_(cacheObj, key) {
  return (cacheObj.tpl && cacheObj.tpl[key] && cacheObj.tpl[key].name) || TEMPLATES[key].templateName;
}
