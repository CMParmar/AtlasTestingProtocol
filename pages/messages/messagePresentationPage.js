// User-Facing Message Presentation Standard (62727) - observed on the Report screens (/Report/Edit/{id}).
// Reuses the Report page locators and flows (ReportEditPage) and adds only what is needed to inspect HOW a message is shown:
// blocking pop-up (Bootstrap .modal) vs passive message (.alert / .toast), its actions, focus, backdrop and lifetime.
// Rules from BasePage apply: locators in the constructor, no assertions here.

const { ReportEditPage } = require('../report/reportEditPage');

const clean = s => (s || '').replace(/\s+/g, ' ').trim();

class MessagePresentationPage extends ReportEditPage {
  /** @param {import('@playwright/test').Page} page */
  constructor(page) {
    super(page);

    this.shownModals = page.locator('.modal.show');
    this.backdrop = page.locator('.modal-backdrop.show');
    this.toasts = page.locator('.toast.show, .toast-container .toast');
    this.alerts = page.locator('.alert').filter({ visible: true }).filter({ hasText: /\S/ });
  }

  /** Number of pop-ups open right now (the standard forbids stacked blocking dialogs). */
  async modalCount() {
    return this.shownModals.count();
  }

  /** What a pop-up offers: { title, body, actions[], hasDismiss, role, ariaModal, focusInside, backdrop }. */
  async dialogInfo(modal) {
    const info = await this.modalInfo(modal);
    const meta = await modal.evaluate(m => ({
      role: m.getAttribute('role') || m.querySelector('[role="dialog"]')?.getAttribute('role') || '',
      ariaModal: m.getAttribute('aria-modal') || m.querySelector('[aria-modal]')?.getAttribute('aria-modal') || '',
      focusInside: m.contains(document.activeElement) && document.activeElement !== m,
      actions: [...m.querySelectorAll('button, a.btn')].filter(b => b.offsetParent).map(b => (b.textContent || '').replace(/\s+/g, ' ').trim()).filter(Boolean),
      closeIcon: !!m.querySelector('.btn-close'),
    }));
    return {
      ...info, ...meta,
      hasDismiss: meta.closeIcon || meta.actions.some(a => /go back|cancel|close/i.test(a)),
      backdrop: await this.backdrop.count(),
    };
  }

  /** True when a click on the page element under the pop-up is intercepted by it (the pop-up blocks the workflow). */
  async blocksPage(target) {
    return target.click({ trial: true, timeout: 2_000 }).then(() => false, () => true);
  }

  /** Presses Escape and reports whether the pop-up closed. */
  async escapeCloses(modal) {
    await this.page.keyboard.press('Escape');
    return modal.waitFor({ state: 'hidden', timeout: 5_000 }).then(() => true, () => false);
  }

  /** The passive message on the page: { text, role, live, dismissible, blocking, kind }. */
  async passiveMessage() {
    const el = this.alerts.first();
    return el.evaluate(e => {
      const cs = getComputedStyle(e);
      return {
        text: (e.innerText || '').replace(/\s+/g, ' ').trim(),
        role: e.getAttribute('role') || '',
        live: e.getAttribute('aria-live') || '',
        dismissible: !!e.querySelector('.btn-close, [data-bs-dismiss]'),
        floating: cs.position === 'fixed' || cs.position === 'absolute',
        kind: e.classList.contains('toast') ? 'toast' : 'alert',
      };
    });
  }

  /** Waits for the passive message to disappear on its own. Returns the seconds it stayed (or null when it is still there). */
  async lifetimeSeconds(limitMs) {
    const started = Date.now();
    const gone = await this.alerts.first().waitFor({ state: 'hidden', timeout: limitMs }).then(() => true, () => false);
    return gone ? Math.round((Date.now() - started) / 1000) : null;
  }

  /** Closes the open pop-up with Go Back. */
  async dismiss(modal) {
    await this.goBack(modal);
  }
}

module.exports = { MessagePresentationPage };
