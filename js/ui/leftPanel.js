/*
 * 좌측 패널 렌더러 — 탭: 세계 요약 / 국가 / 도시 / 인간 / 역사 기록
 */
import {
  HISTORY_TYPES, HISTORY_TYPE_KEYS, DATA_NOTICES, SCIENCE_FIELDS,
  GOVERNMENTS, SPEED_HINT
} from '../config/constants.js';
import { getWorldStats, formatBytes } from '../sim/worldState.js';
import { secondsToParts } from '../sim/time.js';
import { totalPopulation } from '../sim/civilization.js';
import { humanSummary } from '../sim/humans.js';
import { scienceProgress, scienceEffects } from '../sim/science.js';
import { religionSummary } from '../sim/religion.js';
import { activeWars, relationsOfCountry, countryById, statusLabel } from '../sim/diplomacy.js';
import {
  cityTemperature, getCityWeatherKey, weatherTypeOf, currentSeason
} from '../sim/climate.js';
import { scaleLabel, seasonLabelKo } from './labels.js';
import {
  esc, fmtInt, fmtPop, fmtNum, fmtMoney, pct, barHtml, shortDate
} from './dom.js';

export function renderLeft(app) {
  const state = app.state;
  const pane = state.leftTab;
  document.querySelectorAll('#left-tabs .tab-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.tab === pane);
  });
  document.querySelectorAll('#left-panel .tab-pane').forEach((p) => {
    p.classList.toggle('active', p.dataset.pane === pane);
  });
  if (pane === 'summary') document.getElementById('left-summary').innerHTML = htmlSummary(app);
  else if (pane === 'countries') document.getElementById('left-countries').innerHTML = htmlCountries(app);
  else if (pane === 'cities') document.getElementById('left-cities').innerHTML = htmlCities(app);
  else if (pane === 'humans') renderHumanList(app);
  else if (pane === 'history') {
    document.getElementById('history-filters').innerHTML = htmlHistoryFilters(app);
    document.getElementById('history-list').innerHTML = htmlHistoryList(app);
  }
}

export function htmlSummary(app) {
  const w = app.world;
  const stats = getWorldStats(w);
  const sp = scienceProgress(w);
  const rel = religionSummary(w);
  const wars = activeWars(w);
  const hs = humanSummary(w);
  const rels = Object.values(w.diplomacy.relations || {});
  const counts = { peace: 0, trade: 0, alliance: 0, hostile: 0, war: 0, truce: 0 };
  for (const r of rels) counts[r.status] = (counts[r.status] || 0) + 1;
  const parts = secondsToParts(w.clock.totalSeconds);
  const eff = scienceEffects(w);
  const lastInterp = rel.last;
  const fieldHtml = SCIENCE_FIELDS.map((f) => {
    const lv = w.science.fields[f.id] ? w.science.fields[f.id].level : 0;
    return `<div class="sci-row">
      <span class="sci-name">${f.icon} ${esc(f.label)}</span>
      <div class="sci-bar">${barHtml(lv / 100, '#6ee7f2')}</div>
      <span class="sci-val">${lv.toFixed(1)}</span>
    </div>`;
  }).join('');

  return `
  <div class="card">
    <div class="card-title">🌍 세계 현황</div>
    <div class="kv-grid">
      <div class="kv"><span>세계 인구</span><b>${fmtPop(stats.population)}명</b></div>
      <div class="kv"><span>국가 / 도시</span><b>${stats.countries} / ${stats.cities}</b></div>
      <div class="kv"><span>주요 인물</span><b>${hs.alive}명 생존 <small>/ 전체 ${hs.total}</small></b></div>
      <div class="kv"><span>신앙도</span><b>${stats.faith.toFixed(1)} / 100</b></div>
      <div class="kv"><span>과학 시대</span><b>${esc(sp.eraLabel)} <small>평균 ${sp.avg.toFixed(1)}</small></b></div>
      <div class="kv"><span>신의 개입</span><b>${fmtInt(stats.interventions)}회</b></div>
      <div class="kv"><span>진행 중 전쟁</span><b>${wars.length}건</b></div>
      <div class="kv"><span>역사 기록</span><b>${fmtInt(stats.historyCount)}건</b></div>
      <div class="kv"><span>계절 / 기온 보정</span><b>${esc(seasonLabelKo(currentSeason(w, parts)))} / ${w.earth.temperatureOffset >= 0 ? '+' : ''}${w.earth.temperatureOffset}℃</b></div>
      <div class="kv"><span>중력</span><b>${w.earth.gravity} m/s²</b></div>
      <div class="kv"><span>태양 경도</span><b>${Math.round(w.earth.sunLon)}°</b></div>
      <div class="kv"><span>자전</span><b>${w.settings.earthRotation ? 'ON' : 'OFF'}</b></div>
    </div>
    <div class="hint-line">${esc(SPEED_HINT)}</div>
  </div>

  <div class="card">
    <div class="card-title">🔬 과학 기술 <span class="tag">${esc(sp.eraLabel)}</span></div>
    <div class="era-line">${sp.nextEraLabel ? `다음 시대: <b>${esc(sp.nextEraLabel)}</b> (평균 ${sp.nextMin})` : '최종 시대 달성'}</div>
    ${barHtml(sp.progress, '#6ee7f2')}
    <div class="sci-grid">${fieldHtml}</div>
    <div class="hint-line">식량 ×${eff.food} · 의료 ×${eff.health} · 연구 ×${eff.research} · 군사 ×${eff.military} · 무역 ×${eff.trade} · 경제 ×${eff.economy}</div>
  </div>

  <div class="card">
    <div class="card-title">🕊️ 종교 · 신앙</div>
    <div class="kv-grid">
      <div class="kv"><span>전체 신앙도</span><b>${rel.faith.toFixed(1)}</b></div>
      <div class="kv"><span>교단 수</span><b>${rel.orgCount}</b></div>
      <div class="kv"><span>해석된 개입</span><b>${rel.interpretations}회</b></div>
    </div>
    ${lastInterp ? `<div class="interp-box">
      <div class="interp-head">최근 인간들의 해석 — <b>${esc(lastInterp.interpretation)}</b> ${lastInterp.aligned ? '<span class="tag ok">의도와 일치</span>' : '<span class="tag warn">의도와 다름</span>'}</div>
      <div class="interp-text">${esc(lastInterp.text)}</div>
    </div>` : '<div class="hint-line">아직 신의 개입에 대한 해석 기록이 없습니다. 신의 권능을 사용해 보세요.</div>'}
  </div>

  <div class="card">
    <div class="card-title">🤝 외교 현황</div>
    <div class="chip-row wrap">
      <span class="tag">🕊️ 평화 ${counts.peace}</span>
      <span class="tag">📦 무역 ${counts.trade}</span>
      <span class="tag">🤝 동맹 ${counts.alliance}</span>
      <span class="tag">😠 적대 ${counts.hostile}</span>
      <span class="tag danger">⚔️ 전쟁 ${counts.war}</span>
      <span class="tag">🏳️ 휴전 ${counts.truce}</span>
    </div>
    ${wars.length ? wars.map((r) => {
      const a = countryById(w, r.a), b = countryById(w, r.b);
      return `<div class="war-item">⚔️ <b>${esc(a ? a.name : r.a)}</b> vs <b>${esc(b ? b.name : r.b)}</b> — ${r.war ? r.war.months : 0}개월차</div>`;
    }).join('') : '<div class="hint-line">현재 진행 중인 전쟁이 없습니다.</div>'}
  </div>

  <div class="card notice-card">
    <div class="notice-title">📌 데이터 출처 표기</div>
    <p><b class="tag real">실제 기준</b> ${esc(DATA_NOTICES.real)}</p>
    <p><b class="tag sim">절차 생성/가상</b> ${esc(DATA_NOTICES.sim)}</p>
    <p><b class="tag sim">인간</b> ${esc(DATA_NOTICES.human)}</p>
    <p class="hint-line">${esc(DATA_NOTICES.note)}</p>
  </div>`;
}

export function htmlCountries(app) {
  const w = app.world;
  const sel = app.state.selected;
  const list = (w.countries || []).slice().sort((a, b) => b.population - a.population);
  const rows = list.map((c) => {
    const leader = c.leaderId ? (w.humans || []).find((h) => h.id === c.leaderId) : null;
    const gov = GOVERNMENTS[c.government] ? GOVERNMENTS[c.government].label : c.government;
    const active = sel && sel.kind === 'country' && sel.id === c.id;
    return `<div class="list-item ${active ? 'selected' : ''}" data-action="select-country" data-id="${c.id}">
      <div class="li-main">
        <span class="flag">${esc(c.flag)}</span>
        <span class="li-name">${esc(c.name)}</span>
        <span class="tag">${esc(gov)}</span>
        ${c.atWar ? '<span class="tag danger">⚔️ 전쟁</span>' : ''}
        <span class="tag ${c.origin === 'real-ref' ? 'real' : 'sim'}">${c.origin === 'real-ref' ? '실제 지명' : '창조'}</span>
      </div>
      <div class="li-sub">인구 ${fmtPop(c.population)} · GDP ${fmtMoney(c.economy.gdp)} · 지도자 ${esc(leader ? leader.name : '공석')} · 안정 ${Math.round(c.stability)}</div>
    </div>`;
  }).join('');
  return `<div class="list-head">국가 ${w.countries.length}개 · 인구순 <span class="hint-inline">탭하면 지구가 해당 국가로 이동합니다</span></div>${rows || '<div class="hint-line">국가가 없습니다.</div>'}`;
}

export function htmlCities(app) {
  const w = app.world;
  const sel = app.state.selected;
  const parts = secondsToParts(w.clock.totalSeconds);
  const list = (w.cities || []).slice().sort((a, b) => b.population - a.population);
  const rows = list.map((c) => {
    const country = c.countryId ? countryById(w, c.countryId) : null;
    const wk = getCityWeatherKey(w, c);
    const wt = weatherTypeOf(wk);
    const temp = cityTemperature(w, c, parts);
    const active = sel && (sel.kind === 'city' || sel.kind === 'location') && sel.kind === 'city' && sel.id === c.id;
    return `<div class="list-item ${active ? 'selected' : ''}" data-action="select-city" data-id="${c.id}">
      <div class="li-main">
        <span class="li-name">${c.isCapital ? '★ ' : ''}${esc(c.name)}</span>
        <span class="tag">${wt.icon} ${esc(wt.label)} ${temp}℃</span>
        ${c.origin === 'real-ref' ? '<span class="tag real">실제 지명</span>' : '<span class="tag sim">창조 도시</span>'}
      </div>
      <div class="li-sub">${esc(country ? country.name : '무국적')} · 인구 ${fmtPop(c.population)} · 건물 ${c.buildingCount} · ${esc(c.biome)}</div>
    </div>`;
  }).join('');
  return `<div class="list-head">도시 ${w.cities.length}개 · 인구순</div>${rows || '<div class="hint-line">도시가 없습니다. 신의 권능으로 도시를 창조해 보세요.</div>'}`;
}

export function renderHumanList(app) {
  const w = app.world;
  const state = app.state;
  const q = (state.humanSearch || '').trim().toLowerCase();
  const filter = state.humanFilter || 'alive';
  let list = (w.humans || []).slice();
  if (filter === 'alive') list = list.filter((h) => h.alive);
  else if (filter === 'dead') list = list.filter((h) => !h.alive);
  else if (filter === 'leaders') list = list.filter((h) => h.isLeader);
  if (q) {
    list = list.filter((h) => {
      const city = (w.cities || []).find((c) => c.id === h.cityId);
      return `${h.name} ${h.job} ${h.socialStatus} ${h.lifeGoal} ${city ? city.name : ''}`.toLowerCase().includes(q);
    });
  }
  list.sort((a, b) => (b.alive ? 1 : 0) - (a.alive ? 1 : 0) || (b.isLeader ? 1 : 0) - (a.isLeader ? 1 : 0) || b.fame - a.fame || b.age - a.age);
  const selId = state.selectedHumanId;
  const rows = list.slice(0, 160).map((h) => {
    const city = (w.cities || []).find((c) => c.id === h.cityId);
    const active = selId === h.id && state.selected && state.selected.kind === 'human';
    return `<div class="list-item ${active ? 'selected' : ''}" data-action="select-human" data-id="${h.id}">
      <div class="li-main">
        <span class="li-name">${h.isLeader ? '👑 ' : ''}${esc(h.name)}</span>
        <span class="tag ${h.alive ? '' : 'danger'}">${h.alive ? '' : '사망 · '}${h.age}세 ${h.gender === 'male' ? '남' : '여'}</span>
        <span class="tag">${esc(h.job)}</span>
      </div>
      <div class="li-sub">${esc(city ? city.name : '거주지 없음')} · ${esc(h.socialStatus)} · 지능 ${h.intelligence} · 재산 ${fmtMoney(h.wealth / 1e9)}</div>
    </div>`;
  }).join('');
  const html = `<div class="list-head">주요 인물 ${list.length}명 <span class="hint-inline">일반 인구는 도시·국가 집단 수치로 계산</span></div>${rows || '<div class="hint-line">조건에 맞는 인물이 없습니다.</div>'}`;
  document.getElementById('human-list').innerHTML = html;
}

export function htmlHistoryFilters(app) {
  const w = app.world;
  const active = app.state.historyType || 'all';
  const counts = {};
  for (const e of w.history || []) counts[e.type] = (counts[e.type] || 0) + 1;
  let html = `<button class="chip ${active === 'all' ? 'active' : ''}" data-action="history-filter" data-type="all">전체 ${(w.history || []).length}</button>`;
  for (const key of HISTORY_TYPE_KEYS) {
    const meta = HISTORY_TYPES[key];
    html += `<button class="chip ${active === key ? 'active' : ''}" data-action="history-filter" data-type="${key}">${meta.icon} ${meta.label} ${counts[key] || 0}</button>`;
  }
  return html;
}

export function htmlHistoryList(app) {
  const w = app.world;
  const type = app.state.historyType || 'all';
  const events = [];
  for (let i = w.history.length - 1; i >= 0; i--) {
    const e = w.history[i];
    if (type !== 'all' && e.type !== type) continue;
    events.push(e);
    if (events.length >= 180) break;
  }
  if (!events.length) return '<div class="hint-line">기록된 역사가 없습니다.</div>';
  return events.map((e) => {
    const meta = HISTORY_TYPES[e.type] || HISTORY_TYPES.milestone;
    const clickable = e.cityId || e.countryId || e.humanId || e.featureId;
    return `<div class="hist-item ${clickable ? 'clickable' : ''}" ${clickable ? `data-action="select-history" data-id="${e.id}"` : ''}>
      <div class="hist-head">
        <span class="hist-icon" style="color:${meta.color}">${meta.icon}</span>
        <span class="hist-date">${e.date.year}.${String(e.date.month).padStart(2, '0')}.${String(e.date.day).padStart(2, '0')} ${String(e.date.hour).padStart(2, '0')}:${String(e.date.minute).padStart(2, '0')}</span>
        <span class="hist-type" style="color:${meta.color}">${meta.label}</span>
      </div>
      <div class="hist-title">${esc(e.title)}</div>
      <div class="hist-text">${esc(e.text)}</div>
      ${e.place ? `<div class="hist-place">📍 ${esc(e.place)}</div>` : ''}
    </div>`;
  }).join('');
}

export function relationSummaryLine(app, countryId) {
  const w = app.world;
  const rels = relationsOfCountry(w, countryId).slice(0, 6);
  if (!rels.length) return '';
  return rels.map(({ rel, other }) => `${esc(other ? other.name : '?')} <span class="tag">${statusLabel(rel.status)}</span>`).join(' · ');
}
