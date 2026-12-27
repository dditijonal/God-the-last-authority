/*
 * ? 플레이 가이드 모달 — 3탭: 10초 시작법 · 추천 노는 법 · 명령어 치트시트
 */
import { GUIDE_TABS, SCENARIOS, COMMAND_CHEATSHEET, KEYBOARD_HELP } from '../config/constants.js';

const START_STEPS = [
  ['1', '🌍 아래 <b>지형</b> 탭에서 브러시(바다·모래·초원·숲·산·용암…)를 골라 <b>손가락으로 드래그</b>해 칠하세요. S/M/L로 브러시 크기를 바꿉니다.'],
  ['2', '🧬 <b>생명</b> 탭: 🧑 인간을 육지에 놓으면 새 왕국이 건국되고, 기존 마을 근처에 놓으면 합류합니다. 🐑🐺🧟🐉🔪🦸🙏🎓도 놓아 보세요.'],
  ['3', '💥 <b>재난</b> 탭: ⚡번개 ☄️운석 ☢️핵폭탄 🌪️토네이도 🔥불 🌧️비 🧪역병 ✨축복 비 🎆폭죽 💢지진 — 화면 흔들림과 폭발이 실제로 일어납니다!'],
  ['4', '👑 <b>문명</b> 탭: ⚔️전쟁 선포를 골라 <b>왕국 두 곳을 차례로 탭</b>하면 실제 군사들이 칼·화살로 싸웁니다. 🕊️평화 🤝동맹 ✊혁명 🏛️시대 업도 있습니다.'],
  ['5', '👆 <b>선택/이동</b> 도구로 주민을 탭하면 <b>미니 카드</b>가 열려 인생 타임라인과 ✨축복·💀저주·👑왕으로·💰부자·♾불멸·💍결혼출산·🔪살인범화·⚡번개·🎮직접 조종 버튼을 누를 수 있습니다.'],
  ['6', '🎮 <b>직접 조종</b>: 조이스틱(PC는 WASD)으로 걷고, 아래 생활 액션 바(💼일·🏃운동·💬대화·🕶강도·🔫총·💍결혼출산·직업 전용)로 살아 있는 월드 위에서 직접 살아 보세요!'],
  ['7', '💬 맨 아래 <b>신의 말씀</b> 입력바에 “인구 50명 생성”, “엘프 20명”, “인구 2배”, “왕국 세워”, “거대화”, “전쟁 금지”, “오로라”처럼 한국어로 말하세요. 두 손가락으로 핀치 줌/이동, PC는 휠 줌·우클릭/스페이스 드래그 팬.'],
  ['8', '✨ 상단 <b>도감</b> 버튼: 💯 권능 100 · 📖 사건 240 · ⚖️ 세계 법칙 7종을 검색·원탭 실행. 🏳 <b>외교</b> 버튼: 모든 왕국 비교 + 전쟁/평화/동맹. ⚡ <b>절대권능</b> 브러시: 거대화·소인화·복제·왕국 건설·전체 정화·괴물 소멸·황금 시대·스냅샷/되돌리기.']
];

export class GuideModal {
  constructor(el) {
    this.el = el;
    this.activeTab = 'start';
    this.render();
  }

  open() {
    this.el.classList.remove('hidden');
    this.render();
  }

  close() {
    this.el.classList.add('hidden');
  }

  setTab(tab) {
    if (!GUIDE_TABS.some((t) => t.id === tab)) return;
    this.activeTab = tab;
    this.render();
  }

  render() {
    const tabs = GUIDE_TABS.map((t) =>
      `<button class="modal-tab${t.id === this.activeTab ? ' active' : ''}" data-action="guide-tab" data-tab="${t.id}">${t.emoji} ${t.label}</button>`
    ).join('');

    let body = '';
    if (this.activeTab === 'start') {
      body = `<div class="guide-steps">${START_STEPS.map(([n, text]) =>
        `<div class="guide-step"><span class="step-num">${n}</span><p>${text}</p></div>`
      ).join('')}</div>
      <div class="guide-tip">💡 맨 위 <b>속보 배너</b>를 탭하면 그 사건이 일어난 곳으로 카메라가 날아갑니다. 📜 연대기에서 모든 역사를 볼 수 있어요.</div>`;
    } else if (this.activeTab === 'play') {
      body = `<div class="scenario-grid">${SCENARIOS.map((s) =>
        `<div class="scenario-card"><div class="scenario-emoji">${s.emoji}</div>` +
        `<div class="scenario-body"><b>${s.title}</b><p>${s.desc}</p></div>` +
        `<button class="scenario-start" data-action="scenario" data-scenario="${s.id}">시작 ▶</button></div>`
      ).join('')}</div>`;
    } else {
      body = `<div class="cheat-sheet">${COMMAND_CHEATSHEET.map((g) =>
        `<div class="cheat-group"><div class="cheat-title">${g.group}</div><div class="cheat-chips">` +
        g.items.map((cmd) => `<button type="button" class="cheat-chip" data-action="chat-example" data-command="${cmd}">${cmd}</button>`).join('') +
        `</div></div>`
      ).join('')}</div>
      <div class="cheat-group"><div class="cheat-title">⌨️ PC 단축키</div>
        <div class="key-list">${KEYBOARD_HELP.map(([key, desc]) =>
          `<div class="key-row"><kbd>${key}</kbd><span>${desc}</span></div>`
        ).join('')}</div>
      </div>
      <div class="guide-tip">복합 명령도 됩니다: “운석 떨어뜨리고 좀비 30마리”, “비 내리고 눈 내려”. 알아듣지 못한 말은 아무 일도 일으키지 않고 예시 3개를 알려 줘요.</div>`;
    }

    this.el.innerHTML =
      `<div class="modal-head"><h2>📖 플레이 가이드 <small>GOD v3.1 · 월드박스 플러스 메가 확장</small></h2>` +
      `<button class="modal-close" data-action="close-modal" aria-label="닫기">✕</button></div>` +
      `<div class="modal-tabs">${tabs}</div>` +
      `<div class="modal-body">${body}</div>`;
  }
}
