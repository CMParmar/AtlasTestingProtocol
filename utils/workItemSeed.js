const { env } = require('./testData');
const { resolveServiceAccounts } = require('./serviceAccount');
const { ServiceEditPage } = require('../pages/service/serviceEditPage');
const { ITEMS } = require('../testData/serviceData');

/**
 * Creates the Deliverable (Service) that a View & Edit Work Item spec file puts its work items on:
 * "<keyword> WI <label> Deliverable <run tag>" on SERVICE_ACCOUNT_NAME (default "Stratym Test case factory"), first project of the
 * account, Deliverable Type without a default workflow template (so no work items are materialized).
 * Returns { serviceId, serviceName, account: { id, name }, project: { id, name } }.
 * @param {import('@playwright/test').Browser} browser
 */
async function seedDeliverable(browser, label) {
  const seed = await resolveServiceAccounts(browser);
  const context = await browser.newContext({ storageState: env.storageState, baseURL: env.baseURL, viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  try {
    const edit = new ServiceEditPage(page);
    const serviceName = `${env.keyword} WI ${label} Deliverable ${env.runTag}`;
    const project = seed.main.projects[0];
    const record = await edit.createDeliverable({
      accountId: seed.main.id, item: ITEMS.noDefaultTemplate.name, serviceName, stage: 'Planning', projectId: project.id,
    });
    return { serviceId: record.id, serviceName, url: record.url, account: { id: seed.main.id, name: seed.main.name }, project };
  } finally {
    await context.close();
  }
}

/**
 * Starts a View & Edit Work Item test: Allure labels, a fresh work item on the file's Deliverable (name from tc.data.label
 * unless fields.name is given), its URL and values in the report. Returns { id, name }.
 */
async function newWorkItem(test, wp, testInfo, { module, tc, deliverable, fields = {} }) {
  const { applyAllureLabels, recordUrl, recordTestValues } = require('./testCase');
  const { wiName } = require('../testData/workItemData');
  await applyAllureLabels(tc, module);
  // creating the work item can need a page reload on a slow sandbox; leave the test itself its usual time
  testInfo.setTimeout(Math.max(testInfo.timeout, 240_000));
  const name = fields.name || wiName(tc.data.label);
  const id = await test.step(`Create work item "${name}" on Deliverable #${deliverable.serviceId}`, () =>
    wp.createWorkItem(deliverable.serviceId, { ...fields, name }));
  await recordUrl(testInfo, `/WorkItem/Edit/${id}`, `Work Item #${id}`);
  await recordTestValues(testInfo, { name, serviceName: deliverable.serviceName, url: `/WorkItem/Edit/${id}` });
  return { id, name };
}

module.exports = { seedDeliverable, newWorkItem };
