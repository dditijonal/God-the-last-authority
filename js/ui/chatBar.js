/*
 * 💬 신의 말씀 — 슬림 하단 자연어 명령 입력바 + 대화 버블 로그 + 예시 칩
 */
function esc(s) {
  return String(s === undefined || s === null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export class ChatBar {
  constructor({ formEl, inputEl, logEl }) {
    this.formEl = formEl;
    this.inputEl = inputEl;
    this.logEl = logEl;
    this.entries = [];
    this.onSubmit = null;
    this.hideTimer = 0;

    this.formEl.addEventListener('submit', (e) => {
      e.preventDefault();
      this.submit();
    });
    this.inputEl.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { this.inputEl.blur(); e.stopPropagation(); }
    });
    this.logEl.addEventListener('click', (e) => {
      const chip = e.target.closest('[data-command]');
      if (chip) {
        this.inputEl.value = chip.dataset.command || '';
        this.submit();
      }
    });
  }

  submit() {
    const text = this.inputEl.value.trim();
    if (!text) return;
    this.inputEl.value = '';
    if (this.onSubmit) this.onSubmit(text);
  }

  fillAndSubmit(text) {
    this.inputEl.value = text;
    this.submit();
  }

  focus() {
    this.inputEl.focus();
  }

  addUser(text) {
    this.push({ role: 'user', text });
  }

  addGod(text, suggestions) {
    this.push({ role: 'god', text, suggestions });
  }

  push(entry) {
    this.entries.push(entry);
    if (this.entries.length > 8) this.entries.shift();
    this.render();
    this.logEl.classList.remove('hidden');
    if (this.hideTimer) clearTimeout(this.hideTimer);
    this.hideTimer = setTimeout(() => { this.hideLog(); }, 16000);
  }

  hideLog() {
    this.logEl.classList.add('hidden');
  }

  clear() {
    this.entries = [];
    this.logEl.innerHTML = '';
    this.logEl.classList.add('hidden');
  }

  render() {
    this.logEl.innerHTML = this.entries.map((e) => {
      if (e.role === 'user') {
        return `<div class="chat-bubble user">🗣️ ${esc(e.text)}</div>`;
      }
      const sug = (e.suggestions && e.suggestions.length)
        ? `<div class="chat-chips">${e.suggestions.map((s) => {
          const word = String(s).split(' — ')[0];
          return `<button type="button" class="chat-chip" data-command="${esc(word)}">${esc(s)}</button>`;
        }).join('')}</div>`
        : '';
      return `<div class="chat-bubble god">${esc(e.text)}${sug}</div>`;
    }).join('');
    this.logEl.scrollTop = this.logEl.scrollHeight;
  }
}
