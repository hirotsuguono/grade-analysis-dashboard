'use strict';
// The app's own message dialog replaces alert() and its confirmation dialog replaces confirm() in
// expected situations. Browser tests record and answer them the way they record and accept native
// dialogs, using the same buttons a user presses. window.__appConfirmAnswer = false cancels confirmations.
function recordAppMessages() {
  window.__appMessages = [];
  window.__appNotices = [];
  window.__appConfirms = [];
  window.__appConfirmAnswer = true;
  const text = (root, selector) => root.querySelector(selector)?.textContent || '';
  new MutationObserver(records => {
    for (const { target, attributeName } of records) {
      if (target.id === 'appMessageDialog' && attributeName === 'open' && target.open) {
        window.__appMessages.push({ title: text(target, '#appMessageTitle'), text: text(target, '#appMessageBody'), tone: target.dataset.tone });
        // Close before control returns to the test, as an accepted native alert would be.
        target.querySelector('#appMessageClose')?.click();
      } else if (target.id === 'appConfirmDialog' && attributeName === 'open' && target.open) {
        window.__appConfirms.push({ title: text(target, '#appConfirmTitle'), text: text(target, '#appConfirmBody'), tone: target.dataset.tone });
        // Answer before control returns to the test, as an accepted or dismissed native confirm would be.
        target.querySelector(window.__appConfirmAnswer ? '#appConfirmOk' : '#appConfirmCancel')?.click();
      } else if (target.id === 'appNotice' && attributeName === 'hidden' && !target.hidden) {
        window.__appNotices.push({ title: text(target, '.app-notice-title'), text: text(target, '.app-notice-body') });
      }
    }
  }).observe(document, { subtree: true, attributes: true, attributeFilter: ['open', 'hidden'] });
}

const messages = page => page.evaluate(() => window.__appMessages.map(m => m.text));
const confirms = page => page.evaluate(() => window.__appConfirms.map(m => m.text));
const setConfirmAnswer = (page, accept) => page.evaluate(value => { window.__appConfirmAnswer = value; }, accept);
const notices = page => page.evaluate(() => window.__appNotices.map(m => `${m.title}\n${m.text}`));

// Runs an action and resolves with the first app message it shows.
async function expectAppMessage(page, action, pattern) {
  const before = await page.evaluate(() => window.__appMessages.length);
  await action();
  await page.waitForFunction(n => window.__appMessages.length > n, before);
  const message = await page.evaluate(n => window.__appMessages[n].text, before);
  if (pattern && !pattern.test(message)) throw new Error(`Unexpected app message: ${message}`);
  return message;
}

module.exports = { recordAppMessages, messages, notices, confirms, setConfirmAnswer, expectAppMessage };
