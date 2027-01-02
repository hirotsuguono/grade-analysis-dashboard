'use strict';

// 最初の画面。自分のデータを使ったことがあるかどうかで、目立たせる入口だけを変える。どちらの画面にも、すべての入口がある。
// ブラウザに残すのは「使ったことがある」という印と、前回保存した日時だけ。氏名・点数・ファイル名は残さない。
window.GD_START = (() => {
  const KEY = 'grade-dashboard-last-used';
  const read = () => { try { return localStorage.getItem(KEY) || ''; } catch (_) { return ''; } };
  const write = value => { try { localStorage.setItem(KEY, value); } catch (_) { /* Storage is optional. */ } };

  // 練習用のデータと同梱のサンプルは、自分のデータに数えない
  const isOwn = dataset => !window.GD_TUTORIAL?.isPractice()
    && !(dataset.students.length && dataset.students.every(s => /^demo-student-/.test(s.id)));

  function savedText(value) {
    const at = new Date(value);
    if (!value || Number.isNaN(at.getTime())) return '';
    const year = at.getFullYear() === new Date().getFullYear() ? '' : `${at.getFullYear()}年`;
    return `${year}${at.getMonth() + 1}月${at.getDate()}日（${'日月火水木金土'[at.getDay()]}）${at.getHours()}:${String(at.getMinutes()).padStart(2, '0')}`;
  }

  // ボタンは画面に1組だけ。2回目からの画面では、それぞれの置き場所へ移す
  function render() {
    const screen = document.getElementById('emptyState'), used = read();
    if (used) {
      const [first, again] = ['first', 'again'].map(name => screen.querySelector(`[data-start-view="${name}"]`));
      for (const slot of again.querySelectorAll('[data-slot]')) {
        const button = document.getElementById(slot.dataset.slot);
        button.className = slot.className;
        if (slot.textContent) button.textContent = slot.textContent;
        if (slot.ariaLabel) button.ariaLabel = slot.ariaLabel;
        slot.replaceWith(button);
      }
      const saved = savedText(used);
      document.getElementById('startSaved').textContent = saved;
      document.getElementById('startSavedKnown').hidden = !saved;
      document.getElementById('startSavedUnknown').hidden = !!saved;
      first.hidden = true; again.hidden = false;
      screen.setAttribute('aria-labelledby', 'startAgainTitle');
    }
    screen.dataset.start = used ? 'again' : 'first';
  }
  render();

  return {
    savedText,
    opened(dataset) { if (isOwn(dataset) && !read()) write('opened'); },
    saved(dataset) { if (isOwn(dataset)) write(new Date().toISOString()); },
  };
})();
