// On the CI runner the app's left sidebar expands over the page (it opens while the mouse pointer rests on it) and covers the
// form fields, so Playwright's actionability check keeps failing with "<div class=side-foot> / <a class=side-link> ...
// intercepts pointer events" until the test times out.
// This patches Locator.click once per worker: try a normal click first; for that failure only, move the pointer away from
// the sidebar so it collapses and click for real again; if it is still covered, fire the click natively.
// Every other failure (not visible, not enabled, detached, ...) is still retried for the full timeout and reported as before.

const INTERCEPT = /intercepts pointer events|outside of the viewport/;
const FIRST_ATTEMPT_MS = 5_000;
const DEFAULT_TIMEOUT_MS = 15_000;   // matches use.actionTimeout in playwright.config.js

const SIDEBAR_EXPANDED = 'document.querySelector("aside.sidebar") && document.querySelector("aside.sidebar").getBoundingClientRect().width > 150';

/**
 * The sidebar expands (about 300px wide) while the pointer rests on it and collapses a moment after the pointer leaves.
 * Playwright moves the pointer straight to the target, so a click right after leaving the sidebar still lands on the
 * expanding sidebar: on a dirty form that opens the "Unsaved Changes" modal instead of pressing Save/Continue.
 * Moves the pointer away and waits for the collapse first.
 */
async function collapseSidebar(page) {
  try {
    if (!(await page.evaluate(SIDEBAR_EXPANDED))) return;
    const size = page.viewportSize() || { width: 1280, height: 720 };
    await page.mouse.move(Math.round(size.width * 0.75), Math.round(size.height * 0.5));
    await page.waitForFunction(`!(${SIDEBAR_EXPANDED})`, undefined, { timeout: 2_000 });
  } catch { /* page navigating or closed: let the click report it */ }
}

/** @param {import('@playwright/test').Page} page - any page; used only to reach the Locator class. */
function installSafeClick(page) {
  const proto = Object.getPrototypeOf(page.locator('html'));
  if (proto.__safeClickInstalled) return;
  const original = proto.click;
  proto.click = async function safeClick(options = {}) {
    if (options.force || options.trial) return original.call(this, options);
    const total = options.timeout === undefined ? DEFAULT_TIMEOUT_MS : options.timeout;
    const first = total > 0 ? Math.min(total, FIRST_ATTEMPT_MS) : total;
    const started = Date.now();
    await collapseSidebar(this.page());
    try {
      return await original.call(this, { ...options, timeout: first });
    } catch (e) {
      if (INTERCEPT.test(String(e && e.message))) {
        const page = this.page();
        const size = page.viewportSize() || { width: 1280, height: 720 };
        await page.mouse.move(Math.round(size.width * 0.75), Math.round(size.height * 0.5)).catch(() => {});
        await page.waitForTimeout(500);
        try {
          return await original.call(this, { ...options, timeout: 3_000 });
        } catch (e2) {
          if (!INTERCEPT.test(String(e2 && e2.message))) throw e2;
        }
        return this.dispatchEvent('click', undefined, { timeout: Math.max(1_000, total - (Date.now() - started)) });
      }
      // The click itself was performed and only the wait for the navigation it started (a form POST + reload, slow on the
      // sandbox) ran out: do not click again - that would submit the form a second time. Callers wait for the response.
      if (/click action done/.test(String(e && e.message)) && /Timeout/.test(String(e && e.message))) return;
      const left = total - (Date.now() - started);
      if (total > 0 && left > 0 && /Timeout/.test(String(e && e.message))) return original.call(this, { ...options, timeout: left });
      throw e;
    }
  };
  proto.__safeClickInstalled = true;
}

module.exports = { installSafeClick };
