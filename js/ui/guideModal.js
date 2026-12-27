/*
 * 📖 플레이 가이드 모달 (? 버튼 · Esc · 배경 탭으로 닫기, 자동으로 열리지 않음)
 *  탭 1: 기본 조작 (지구 조작 · 인간 시점 · 신의 말씀 · PC 단축키)
 *  탭 2: 추천 플레이 모드 (⚔ 전쟁 / 🏛 문명 키우기 / ☄ 대재난 심판 / 🚶 인간 시점 인생극장 / 🕊 평화 유토피아 / ⚔→🤝 원수에서 화해)
 *  탭 3: 신의 말씀 명령어 모음 (예시 칩을 누르면 명령창에 입력·실행)
 */
import { esc } from './dom.js';
import { EXAMPLES_GOD, EXAMPLES_HUMAN } from '../sim/commandParser.js';

export const GUIDE_TABS = [
  { id: 'basics', icon: '🎮', label: '기본 조작' },
  { id: 'modes', icon: '🎬', label: '추천 플레이' },
  { id: 'commands', icon: '💬', label: '신의 말씀 예시' }
];

export const GUIDE_MODES = [
  {
    id: 'war', icon: '⚔', title: '전쟁 버전', tone: '#ff6b5a',
    lines: ['강대국끼리 세계대전을 일으켜 지구 위 붉은 포격 아크를 지켜보세요.', '지구를 확대하면 전선의 착탄 섬광·사상자 수치가 보입니다.', '번개·운석·휴전으로 직접 개입해 전쟁의 향방을 바꿔 보세요.'],
    action: 'guide-start-war', button: '▶ 전쟁 시작하기'
  },
  {
    id: 'civ', icon: '🏛', title: '문명 키우기 버전', tone: '#ffd76a',
    lines: ['100x 배속으로 시간을 흘리며 도시가 스카이라인으로 솟는 걸 지켜보세요.', '과학·신앙·축복 권능으로 문명을 우주 시대로 이끌어 보세요.', '지구를 가까이 확대하면 움직이는 사람들과 항로 불빛이 보입니다.'],
    action: 'guide-start-civ', button: '▶ 문명 육성 시작'
  },
  {
    id: 'disaster', icon: '☄', title: '대재난 · 심판 버전', tone: '#ff9a3c',
    lines: ['운석·지진·화산·홍수·역병·핵폭발로 세계를 시험해 보세요.', '신의 말씀 창에 "서울에 운석"처럼 말하면 3D 재난이 바로 터집니다.', '전 세계 축복·부활·평화로 심판 뒤의 재건도 함께 즐겨 보세요.'],
    action: 'guide-start-disaster', button: '▶ 대재난 시작'
  },
  {
    id: 'life', icon: '🚶', title: '인간 시점 인생극장 버전', tone: '#7fd1ff',
    lines: ['한 인간의 삶에 빙의해 밝은 거리를 걷고 NPC와 대화해 보세요.', '일·운동·공부·강도·총기·결혼·출산까지 직접 행동할 수 있습니다.', '신의 말씀 창에서 "일해", "운동해", "총 쏴"처럼 말해도 실행됩니다.'],
    action: 'guide-start-life', button: '▶ 인간 시점 시작'
  },
  {
    id: 'peace', icon: '🕊', title: '평화 · 유토피아 버전', tone: '#8fe0a8',
    lines: ['전 세계 휴전과 동맹으로 모든 전쟁을 끝내고 날씨도 맑게 돌려 놓습니다.', '축복·황금빛 번영·신앙 고양으로 세상을 풍요롭게 만들어 보세요.', '오로라·정원·새 행성 권능으로 낙원을 연출할 수 있습니다.'],
    action: 'guide-start-peace', button: '▶ 평화 시작'
  },
  {
    id: 'reconcile', icon: '⚔→🤝', title: '원수에서 화해 시나리오', tone: '#f2b84c',
    lines: ['한 도시의 두 인물이 깊은 원수(호감도 -72, 갈등의 기억)가 됩니다.', '축복·화해·운명적 만남·평화 협정 권능으로 갈등을 녹여 보세요.', '"화해시켜"처럼 말해도 됩니다! 두 사람의 관계가 우정에서 사랑으로 바뀌면 성공!'],
    action: 'guide-start-reconcile', button: '▶ 원수 시나리오 시작'
  }
];

function basicsHtml() {
  return `
  <div class="guide-section">
    <h4>🌍 지구 조작 (신의 시점)</h4>
    <ul>
      <li><b>드래그</b> — 지구 회전 · <b>두 손가락 핀치 / 휠</b> — 확대·축소</li>
      <li><b>탭</b> — 도시·국가·인물·지형 선택 · <b>길게 누르기</b> — 그곳으로 날아가기</li>
      <li>화면이 가까워지면(확대) <b>산맥·숲 → 도시 스카이라인 → 움직이는 사람들·항로 불빛</b>이 차례로 나타납니다</li>
      <li>상단 <b>◧ ◨</b> — 좌·우 패널 열기(기본은 접혀 있어 지구를 85% 이상 보여 줍니다)</li>
      <li>하단 바 — <b>정지 / 1x / 10x / 100x</b> · <b>🚶 인간 시점</b> · <b>⚡ 신의 말씀</b> · <b>🎯 시점 복귀</b></li>
    </ul>
  </div>
  <div class="guide-section">
    <h4>💬 신의 말씀 (한국어 자연어 명령)</h4>
    <ul>
      <li>하단 <b>⚡ 신의 말씀</b> 또는 우측 「신의 권능」 탭 맨 위 입력창에 평소 말하듯 적으면 됩니다</li>
      <li>예: <code>서울에 운석 떨어뜨려</code> · <code>한국과 일본 전쟁</code> · <code>전 세계 평화</code> · <code>시간 10배속</code> · <code>살인범 등장</code></li>
      <li><b>그리고 / 하고 / ,</b>로 이어 최대 4개 명령을 한 번에 실행합니다: <code>서울에 비 내리고 도쿄에 눈 내려</code></li>
      <li>못 알아들으면 정직하게 안내하고 예시 3개를 제시합니다 — 가짜 성공은 없습니다</li>
    </ul>
  </div>
  <div class="guide-section">
    <h4>🚶 인간 시점</h4>
    <ul>
      <li><b>드래그</b> 시점 회전 · <b>조이스틱 / WASD · 방향키</b> 이동 · <b>점프</b> · <b>상호작용</b>(NPC 대화·건물 입장)</li>
      <li>하단 <b>행동 바</b>에서 직업 행동·일·운동·공부·대화·강도·결혼·출산·총기를 누르세요</li>
      <li>신의 말씀 창은 인간 시점에서도 그대로 작동합니다: <code>일해</code> <code>운동해</code> <code>총 쏴</code> <code>신의 시점으로</code></li>
      <li>가까운 <b>빨간 옷 🔪 살인범</b>은 총으로 제압할 수 있습니다 (일반 NPC를 쏘면 큰 혼란이 생깁니다)</li>
    </ul>
  </div>
  <div class="guide-section">
    <h4>⌨️ PC 단축키</h4>
    <div class="shortcut-grid">
      <span><kbd>Space</kbd> 일시정지 / 재개 (인간 시점: 점프)</span>
      <span><kbd>1</kbd> <kbd>2</kbd> <kbd>3</kbd> <kbd>4</kbd> 배속 정지 / 1x / 10x / 100x</span>
      <span><kbd>Enter</kbd> 신의 말씀 입력창에 포커스</span>
      <span><kbd>H</kbd> 또는 <kbd>?</kbd> 이 가이드 열기/닫기</span>
      <span><kbd>W A S D</kbd> / 방향키 인간 시점 이동</span>
      <span><kbd>E</kbd> 상호작용 · <kbd>V</kbd> 1인칭/3인칭 · <kbd>F</kbd> 총 쏘기 · <kbd>G</kbd> 총 들기</span>
      <span><kbd>Esc</kbd> 모달/명령 기록 닫기 · 인간 시점 나가기</span>
    </div>
  </div>`;
}

function modesHtml() {
  return `
  <div class="guide-modes">
    ${GUIDE_MODES.map((m) => `
      <div class="guide-mode-card" style="--tone:${m.tone}">
        <div class="guide-mode-head"><span class="guide-mode-icon">${m.icon}</span><b>${esc(m.title)}</b></div>
        <ul>${m.lines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>
        <button class="btn-primary guide-mode-btn" data-action="${m.action}">${esc(m.button)}</button>
      </div>`).join('')}
  </div>`;
}

function commandGroups() {
  return [
    { cat: '☄ 대재난', items: ['서울에 운석을 떨어뜨려', '도쿄에 지진', '화산 폭발', '번개를 내려', '대홍수', '역병 퍼뜨려', '핵폭발', '지구 멸망'] },
    { cat: '🌦 날씨 · 시간', items: ['서울에 비 내려', '서울에 눈 내려', '태풍 불어', '가뭄', '맑게 해', '기온 -20도로', '봄으로 만들어', '밤으로 해', '시간 10배속', '시간 정지'] },
    { cat: '⚔ 외교 · 전쟁', items: ['한국과 일본 전쟁', '세계대전', '내전', '한국과 미국 동맹', '한국과 일본 무역 협정', '한국과 일본 휴전', '전 세계 평화', '원수에서 화해 시나리오'] },
    { cat: '👤 창조 · 생명', items: ['서울에 사람 5명 만들어', '한국 인구 2배로', '서울에 도시 만들어', '일본에 나라 만들어', '서울에 산맥 만들어', '바다 만들어', '숲 만들어', '동물 만들어', '서울에 살인범 등장', '영웅 등장', '천재 등장', '독재자 등장'] },
    { cat: '✨ 권능 · 문명', items: ['전 세계 축복', '서울 사람들 저주', '전 세계 부활', '과학 올려', '신앙 높여', '혁명 일으켜', '서울 부자로 만들어', '오로라', '하늘에 문구 "내가 신이다"', '달 빨강', '새 행성', '관찰자 모드'] },
    { cat: '🗑 삭제 · 세계', items: ['일본 멸망시켜', '서울 삭제', '서울 산맥 지워', '스냅샷 저장', '되돌리기', '서울로 이동', '세계 초기화'] },
    { cat: '🚶 인간 시점 행동', items: [...EXAMPLES_HUMAN] },
    { cat: '🎲 인생 사건', items: ['복권 당첨', '올림픽 개최', '노벨상 수상', '쌍둥이 출산', '세계 경제 대공황', '쿠데타', '유학', '이혼', '파산'] }
  ];
}

function commandsHtml() {
  const groups = commandGroups();
  return `
  <div class="guide-cmd-hint">예시를 누르면 <b>신의 말씀</b> 입력창에 바로 들어가고 실행됩니다. 직접 응용해서 말해 보세요! (자유 문장 ${EXAMPLES_GOD.length + EXAMPLES_HUMAN.length}개 예시 이상 지원)</div>
  ${groups.map((g) => `
    <div class="guide-section">
      <h4>${esc(g.cat)}</h4>
      <div class="chip-row wrap">
        ${g.items.map((c) => `<button class="cmd-chip" data-action="cmd-chip" data-cmd="${esc(c)}">${esc(c)}</button>`).join('')}
      </div>
    </div>`).join('')}`;
}

export function renderGuideModal(app) {
  const body = document.getElementById('guide-modal-body');
  const tabs = document.getElementById('guide-tabs');
  if (!body || !tabs) return;
  const tab = app.state.guideTab || 'basics';
  tabs.innerHTML = GUIDE_TABS.map((t) => `<button class="tab-btn ${t.id === tab ? 'active' : ''}" data-action="guide-tab" data-tab="${t.id}">${t.icon} ${esc(t.label)}</button>`).join('');
  body.innerHTML = tab === 'basics' ? basicsHtml() : tab === 'modes' ? modesHtml() : commandsHtml();
  body.scrollTop = 0;
}

export function openGuide(app, tab = null) {
  if (tab) app.state.guideTab = tab;
  if (!app.state.guideTab) app.state.guideTab = 'basics';
  app.state.guideOpen = true;
  const backdrop = document.getElementById('guide-backdrop');
  if (backdrop) backdrop.classList.remove('hidden');
  renderGuideModal(app);
}

export function closeGuide(app) {
  app.state.guideOpen = false;
  const backdrop = document.getElementById('guide-backdrop');
  if (backdrop) backdrop.classList.add('hidden');
}

export function isGuideOpen(app) {
  return !!app.state.guideOpen;
}
