/* In-app messages for situations the app expects. Unexpected failures keep the browser's alert(). */
(function (root) {
  'use strict';
  const doc = root.document;
  let dialog = null, notice = null, returnFocus = null;
  const queue = [];

  function canUseDialog() {
    return !!doc && typeof root.HTMLDialogElement === 'function' && !!doc.body;
  }

  function buildDialog() {
    const el = doc.createElement('dialog');
    el.id = 'appMessageDialog';
    el.className = 'app-message';
    el.setAttribute('aria-labelledby', 'appMessageTitle');
    el.setAttribute('aria-describedby', 'appMessageBody');
    el.innerHTML = '<div class="dialog-form">' +
      '<h2 id="appMessageTitle" class="app-message-title"></h2>' +
      '<div id="appMessageBody" class="app-message-body"></div>' +
      '<div class="dialog-actions"><button type="button" class="btn btn-primary" id="appMessageClose">閉じる</button></div>' +
      '</div>';
    el.querySelector('#appMessageClose').addEventListener('click', finish);
    // Escape closes the same way as the button, so focus and the queue stay in step.
    el.addEventListener('cancel', (event) => { event.preventDefault(); finish(); });
    doc.body.appendChild(el);
    return el;
  }

  // Close synchronously, return focus, then show the next queued message.
  function finish() {
    if (!dialog?.open) return;
    dialog.close();
    queue.shift()?.resolve();
    if (queue.length) { open(queue[0]); return; }
    // Return focus once the last queued message closes, to where the user was before the first one.
    const target = returnFocus;
    returnFocus = null;
    try { if (target?.isConnected) target.focus({ preventScroll: true }); } catch { /* focus target may be gone */ }
  }

  function open(item) {
    dialog.dataset.tone = item.tone;
    dialog.querySelector('#appMessageTitle').textContent = item.title;
    // textContent keeps names and file contents from being interpreted as HTML; CSS keeps line breaks.
    dialog.querySelector('#appMessageBody').textContent = item.text;
    dialog.showModal();
    dialog.querySelector('#appMessageClose').focus();
  }

  // Modal message for errors the user can fix and for step-by-step guidance.
  function message(text, options = {}) {
    text = String(text ?? '');
    if (!canUseDialog()) { root.alert(text); return Promise.resolve(); }
    let resolve;
    const shown = new Promise((r) => { resolve = r; });
    // Outside the Promise executor, so a failure to open reaches the alert() fallback below.
    try {
      dialog ||= buildDialog();
      if (!queue.length) {
        const active = doc.activeElement;
        returnFocus = active && active !== doc.body && !dialog.contains(active) ? active : null;
      }
      queue.push({ text, resolve, title: options.title || '確認してください', tone: options.tone || 'error' });
      if (queue.length === 1) open(queue[0]);
      return shown;
    } catch {
      // Drop this message from the queue so later messages are not left waiting behind it.
      const index = queue.findIndex((item) => item.resolve === resolve);
      if (index >= 0) queue.splice(index, 1);
      root.alert(text);
      resolve();
      return shown;
    }
  }

  function buildNotice() {
    const el = doc.createElement('div');
    el.id = 'appNotice';
    el.className = 'app-notice';
    el.setAttribute('role', 'status');
    el.setAttribute('aria-live', 'polite');
    el.hidden = true;
    el.innerHTML = '<div class="app-notice-text"><strong class="app-notice-title"></strong><span class="app-notice-body"></span></div>' +
      '<button type="button" class="app-notice-close" aria-label="お知らせを閉じる">×</button>';
    el.querySelector('.app-notice-close').addEventListener('click', () => { el.hidden = true; });
    doc.body.appendChild(el);
    return el;
  }

  // Non-blocking notice for short completion reports. It stays until closed or replaced.
  function notify(text, options = {}) {
    text = String(text ?? '');
    const title = options.title || '';
    // A notice under an open modal would be covered and unreachable, so use the message dialog instead.
    if (!canUseDialog() || doc.querySelector('dialog[open]')) return message(title ? `${title}\n${text}` : text, { title: 'お知らせ', tone: 'success' });
    try {
      notice ||= buildNotice();
      notice.hidden = true;
      notice.querySelector('.app-notice-title').textContent = title;
      notice.querySelector('.app-notice-title').hidden = !title;
      notice.querySelector('.app-notice-body').textContent = text;
      // Re-show on the next frame so screen readers announce a repeated notice again.
      const show = () => { notice.hidden = false; };
      if (typeof root.requestAnimationFrame === 'function') root.requestAnimationFrame(show); else show();
    } catch {
      root.alert(title ? `${title}\n${text}` : text);
    }
    return Promise.resolve();
  }

  function clearNotice() { if (notice) notice.hidden = true; }

  const api = { message, notify, clearNotice };
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.GD_NOTIFY = api;
})(typeof window !== 'undefined' ? window : globalThis);
