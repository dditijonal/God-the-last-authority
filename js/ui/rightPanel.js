/*
 * 우측 패널 렌더러 — 탭: 선택 정보 / 인간 정보 / 국가 정보 / 신의 권능 / 설정
 * 모든 버튼은 main.js 의 action() 레지스트리에 등록된 실제 동작과 연결됩니다.
 */
import {
  WEATHER_TYPES, WEATHER_KEYS, SEASONS, SEASON_KEYS, GOVERNMENTS, GOVERNMENT_KEYS,
  PERSONALITY_TRAITS, BELIEFS, JOBS, TALENTS, DATA_NOTICES, VERSION,
  QUALITY_PRESETS, ERAS, SCIENCE_FIELDS, HISTORY_TYPES
} from '../config/constants.js';
import {
  RELIGION_NAMES, ANIMAL_SPECIES, PLANT_SPECIES
} from '../data/names.js';
import {
  findCity, findHuman, findCountry, computeAge
} from '../sim/humans.js';
import {
  capitalOf, nearestCity, nearestCountry, governmentLabel
} from '../sim/civilization.js';
import {
  cityTemperature, getCityWeatherKey, weatherTypeOf, currentSeason
} from '../sim/climate.js';
import {
  statusLabel, DIPLOMACY_STATUS, relationsOfCountry, countryById, militaryPower, activeWars
} from '../sim/diplomacy.js';
import { getOrgByCountry } from '../sim/religion.js';
import { scienceProgress } from '../sim/science.js';
import { getWorldStats, listSnapshots, getRelativeTime, formatBytes } from '../sim/worldState.js';
import { secondsToParts } from '../sim/time.js';
import { formatLatLon } from '../sim/geo.js';
import { WEBGPU_NOTE } from '../config/constants.js';
import { POWERS100, POWERS100_CATEGORIES } from '../data/powers100.js';
import {
  esc, fmtInt, fmtPop, fmtNum, fmtMoney, fmtUsd, pct, barHtml, shortDate
} from './dom.js';
import {
  seasonLabelKo, govLabelKo, weatherLabelKo, eraKeyLabel, featureTypeLabel, humanStatusLabel
} from './labels.js';

/* ── 대상 해석 헬퍼 ─────────────────────────────────────── */
export function getSelectedHuman(app) {
  return app.state.selectedHumanId ? findHuman(app.world, app.state.selectedHumanId) : null;
}

export function getSelectedCountry(app) {
  return app.state.selectedCountryId ? findCountry(app.world, app.state.selectedCountryId) : null;
}

export function getTargetCity(app) {
  const w = app.world;
  return (app.state.powerCityId && findCity(w, app.state.powerCityId)) || (w.cities && w.cities[0]) || null;
}

export function getTargetLocation(app) {
  const sel = app.state.selected;
  const w = app.world;
  if (!sel) return null;
  if (sel.kind === 'location') return { lat: sel.lat, lon: sel.lon, label: formatLatLon(sel.lat, sel.lon) };
  if (sel.kind === 'city') { const c = findCity(w, sel.id); return c ? { lat: c.lat, lon: c.lon, label: c.name, cityId: c.id } : null; }
  if (sel.kind === 'human') { const h = findHuman(w, sel.id); const c = h ? findCity(w, h.cityId) : null; return c ? { lat: c.lat, lon: c.lon, label: c.name, cityId: c.id } : null; }
  if (sel.kind === 'country') { const c = findCountry(w, sel.id); return c ? { lat: c.center.lat, lon: c.center.lon, label: c.name } : null; }
  if (sel.kind === 'feature') { const f = (w.features || []).find((x) => x.id === sel.id); return f ? { lat: f.lat, lon: f.lon, label: f.name, featureId: f.id } : null; }
  return null;
}

export function renderRight(app) {
  const pane = app.state.rightTab;
  document.querySelectorAll('#right-tabs .tab-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.tab === pane);
  });
  document.querySelectorAll('#right-panel .tab-pane').forEach((p) => {
    p.classList.toggle('active', p.dataset.pane === pane);
  });
  if (pane === 'selection') document.getElementById('right-selection').innerHTML = htmlSelection(app);
  else if (pane === 'human') document.getElementById('right-human').innerHTML = htmlHumanTab(app);
  else if (pane === 'country') document.getElementById('right-country').innerHTML = htmlCountryTab(app);
  else if (pane === 'powers') document.getElementById('right-powers').innerHTML = htmlPowersTab(app);
  else if (pane === 'settings') document.getElementById('right-settings').innerHTML = htmlSettingsTab(app);
}

/* ── 선택 정보 탭 ───────────────────────────────────────── */
export function htmlSelection(app) {
  const w = app.world;
  const sel = app.state.selected;
  const parts = secondsToParts(w.clock.totalSeconds);
  if (!sel) {
    return `
    <div class="card">
      <div class="card-title">🧭 지구 사용법</div>
      <ul class="help-list">
        <li><b>한 손가락 드래그</b> — 지구 회전</li>
        <li><b>두 손가락 핀치</b> — 확대 / 축소</li>
        <li><b>두 손가락 이동</b> — 카메라 팬(타깃 이동)</li>
        <li><b>탭</b> — 도시·인물·지형 마커 선택 / 좌표 선택</li>
        <li><b>길게 누르기(0.5초)</b> — 상세 정보 열기</li>
        <li><b>PC</b> — 드래그 회전 · 휠 줌 · Shift/우클릭 드래그 팬</li>
      </ul>
      <div class="hint-line">왼쪽 목록(국가·도시·인간·역사)에서도 선택할 수 있습니다.</div>
    </div>
    <div class="card">
      <div class="card-title">🌍 현재 관측 중</div>
      <div class="kv-grid">
        <div class="kv"><span>날짜</span><b>${w.clock.year}.${String(w.clock.month).padStart(2, '0')}.${String(w.clock.day).padStart(2, '0')} ${String(w.clock.hour).padStart(2, '0')}:${String(w.clock.minute).padStart(2, '0')}</b></div>
        <div class="kv"><span>LOD</span><b>${esc(app.earth ? app.earth.getLOD() : '-')}</b></div>
        <div class="kv"><span>지구 회전</span><b>${Math.round((w.earth.rotation || 0) * 180 / Math.PI) % 360}°</b></div>
        <div class="kv"><span>태양 경도</span><b>${Math.round(w.earth.sunLon)}°</b></div>
      </div>
      <div class="hint-line">아래 버튼으로 빠르게 전 세계를 볼 수 있습니다.</div>
      <button class="btn-primary full" data-action="reset-view">🎯 지구 전체 보기</button>
    </div>
    <div class="card notice-card"><div class="notice-title">📌 데이터 안내</div>
      <p><b class="tag real">실제 기준</b> 도시·국가·위경도·대륙 윤곽·초기 통계 참고값</p>
      <p><b class="tag sim">절차 생성/가상</b> 텍스처·구름·경제·종교·인물·역사 시뮬레이션</p>
    </div>`;
  }

  if (sel.kind === 'location') {
    const near = nearestCity(w, sel.lat, sel.lon);
    const nc = nearestCountry(w, sel.lat, sel.lon);
    return `
    <div class="card">
      <div class="card-title">📍 선택한 좌표</div>
      <div class="kv-grid">
        <div class="kv"><span>위경도</span><b>${formatLatLon(sel.lat, sel.lon)}</b></div>
        <div class="kv"><span>가까운 도시</span><b>${near ? `${esc(near.city.name)} (${fmtInt(near.distanceKm)}km)` : '-'}</b></div>
        <div class="kv"><span>가까운 국가</span><b>${nc ? `${esc(nc.country.name)} (${fmtInt(nc.distanceKm)}km)` : '없음 (무국적 지대)'}</b></div>
        <div class="kv"><span>추정 기후대</span><b>${esc(biomeKo(sel.lat))}</b></div>
      </div>
    </div>
    <div class="card">
      <div class="card-title">✨ 이 위치에 창조</div>
      <div class="btn-grid">
        <button class="pw-btn" data-action="act-create-city-here">🏙 도시 창조</button>
        <button class="pw-btn" data-action="act-create-country-here">🏳 국가 창조</button>
        <button class="pw-btn" data-action="act-create-mountain-here">⛰ 산맥</button>
        <button class="pw-btn" data-action="act-create-sea-here">🌊 바다</button>
        <button class="pw-btn" data-action="act-create-river-here">🏞 강</button>
        <button class="pw-btn" data-action="act-create-island-here">🏝 섬</button>
      </div>
      <div class="hint-line">국가 영토 밖이면 도시 창조 시 새 국가가 함께 세워집니다.</div>
    </div>`;
  }

  if (sel.kind === 'city') {
    const city = findCity(w, sel.id);
    if (!city) return '<div class="hint-line">도시를 찾을 수 없습니다.</div>';
    const country = city.countryId ? findCountry(w, city.countryId) : null;
    const wk = getCityWeatherKey(w, city);
    const wt = weatherTypeOf(wk);
    const temp = cityTemperature(w, city, parts);
    const residents = (w.humans || []).filter((h) => h.alive && h.cityId === city.id).sort((a, b) => (b.isLeader ? 1 : 0) - (a.isLeader ? 1 : 0) || b.fame - a.fame).slice(0, 6);
    const feats = (w.features || []).filter((f) => f.cityId === city.id).slice(0, 6);
    return `
    <div class="card">
      <div class="card-title">🏙 ${city.isCapital ? '★ ' : ''}${esc(city.name)}</div>
      <div class="chip-row wrap">
        <span class="tag">${wt.icon} ${esc(wt.label)} ${temp}℃</span>
        <span class="tag">${esc(country ? country.flag + ' ' + country.name : '무국적')}</span>
        <span class="tag ${city.origin === 'real-ref' ? 'real' : 'sim'}">${city.origin === 'real-ref' ? '실제 지명 기준' : '신이 창조'}</span>
      </div>
      <div class="kv-grid">
        <div class="kv"><span>도시 인구</span><b>${fmtInt(city.population)}명</b></div>
        <div class="kv"><span>건물</span><b>${city.buildingCount}개</b></div>
        <div class="kv"><span>위경도</span><b>${formatLatLon(city.lat, city.lon)}</b></div>
        <div class="kv"><span>기후대</span><b>${esc(biomeKo(city.lat))}</b></div>
        <div class="kv"><span>연평균(참고)</span><b>${city.baseTemp}℃</b></div>
        <div class="kv"><span>건국</span><b>${city.foundedTotalSeconds ? shortDate(secondsToParts(city.foundedTotalSeconds)) : '기원전'}</b></div>
      </div>
      <div class="btn-row">
        ${country ? `<button class="btn-small" data-action="select-country" data-id="${country.id}">🏳 국가 정보 보기</button>` : ''}
        <button class="btn-small" data-action="act-enter-human-view">🚶 인간 시점 (선택 인간)</button>
        <button class="btn-small" data-action="act-delete-selected danger">🗑 이 도시 삭제</button>
      </div>
    </div>
    <div class="card">
      <div class="card-title">🌦 이 도시 날씨 바꾸기</div>
      <div class="btn-grid cols-3">
        ${WEATHER_KEYS.map((k) => {
          const t = WEATHER_TYPES[k];
          return `<button class="pw-btn ${wk === k ? 'active' : ''}" data-action="act-weather" data-weather="${k}" data-city="${city.id}">${t.icon} ${t.label}</button>`;
        }).join('')}
      </div>
      <div class="hint-line">변경 시 구름·강수 파티클·기온 수치·역사 기록이 즉시 반영됩니다.</div>
    </div>
    <div class="card">
      <div class="card-title">👤 거주 주요 인물</div>
      ${residents.length ? residents.map((h) => `<button class="mini-row" data-action="select-human" data-id="${h.id}">
        <span>${h.isLeader ? '👑 ' : ''}${esc(h.name)}</span><span class="dim">${esc(h.job)} · ${h.age}세</span>
      </button>`).join('') : '<div class="hint-line">이 도시에 거주하는 주요 인물이 없습니다.</div>'}
      <button class="btn-small" data-action="act-create-human" data-city="${city.id}">👤 이 도시에 인간 창조</button>
    </div>
    ${feats.length ? `<div class="card"><div class="card-title">🗺 주변 창조 지형</div>
      ${feats.map((f) => `<button class="mini-row" data-action="select-feature" data-id="${f.id}"><span>${esc(f.icon || '')} ${esc(f.name)}</span><span class="dim">${featureTypeLabel(f.type)}</span></button>`).join('')}
    </div>` : ''}`;
  }

  if (sel.kind === 'human') {
    const h = findHuman(w, sel.id);
    if (!h) return '<div class="hint-line">인간을 찾을 수 없습니다.</div>';
    const city = findCity(w, h.cityId);
    const country = h.countryId ? findCountry(w, h.countryId) : null;
    return `
    <div class="card">
      <div class="card-title">👤 ${esc(h.name)} <span class="tag ${h.alive ? '' : 'danger'}">${h.alive ? '생존' : '사망'}</span></div>
      <div class="kv-grid">
        <div class="kv"><span>나이 / 성별</span><b>${h.age}세 · ${h.gender === 'male' ? '남' : '여'}</b></div>
        <div class="kv"><span>직업 / 지위</span><b>${esc(h.job)} · ${esc(h.socialStatus)}</b></div>
        <div class="kv"><span>거주지</span><b>${esc(city ? city.name : '없음')}${country ? ' · ' + esc(country.name) : ''}</b></div>
        <div class="kv"><span>신념</span><b>${esc(h.belief)}</b></div>
        <div class="kv"><span>인생 목표</span><b>${esc(h.lifeGoal)}</b></div>
      </div>
      <div class="btn-row">
        <button class="btn-small" data-action="act-open-tab" data-tab="human">📜 인간 정보 전체 보기</button>
        <button class="btn-small" data-action="act-enter-human-view">🚶 인간 시점 진입</button>
        ${h.alive ? '' : '<button class="btn-small" data-action="act-revive">✨ 부활</button>'}
        <button class="btn-small danger" data-action="act-delete-selected">🗑 삭제</button>
      </div>
    </div>`;
  }

  if (sel.kind === 'country') {
    const c = findCountry(w, sel.id);
    if (!c) return '<div class="hint-line">국가를 찾을 수 없습니다.</div>';
    return `
    <div class="card">
      <div class="card-title">${esc(c.flag)} ${esc(c.name)}</div>
      <div class="chip-row wrap">
        <span class="tag">${esc(governmentLabel(c.government))}</span>
        <span class="tag ${c.origin === 'real-ref' ? 'real' : 'sim'}">${c.origin === 'real-ref' ? '실제 국가 기준' : '신이 창조'}</span>
        ${c.atWar ? '<span class="tag danger">⚔️ 전쟁 중</span>' : ''}
      </div>
      <div class="kv-grid">
        <div class="kv"><span>인구</span><b>${fmtInt(c.population)}명</b></div>
        <div class="kv"><span>GDP</span><b>${fmtMoney(c.economy.gdp)}</b></div>
        <div class="kv"><span>수도</span><b>${esc((capitalOf(w, c) || {}).name || '-')}</b></div>
        <div class="kv"><span>안정도</span><b>${Math.round(c.stability)} / 100</b></div>
      </div>
      <div class="btn-row">
        <button class="btn-small" data-action="act-open-tab" data-tab="country">📊 국가 정보 전체 보기</button>
        <button class="btn-small danger" data-action="act-delete-selected">🗑 국가 삭제</button>
      </div>
    </div>`;
  }

  if (sel.kind === 'feature') {
    const f = (w.features || []).find((x) => x.id === sel.id);
    if (!f) return '<div class="hint-line">지형을 찾을 수 없습니다.</div>';
    const city = f.cityId ? findCity(w, f.cityId) : null;
    return `
    <div class="card">
      <div class="card-title">${esc(f.icon || '🗺')} ${esc(f.name)}</div>
      <div class="kv-grid">
        <div class="kv"><span>종류</span><b>${featureTypeLabel(f.type)}</b></div>
        <div class="kv"><span>위경도</span><b>${formatLatLon(f.lat, f.lon)}</b></div>
        <div class="kv"><span>반경</span><b>약 ${fmtInt(f.radiusKm)} km</b></div>
        ${f.species ? `<div class="kv"><span>종</span><b>${esc(f.species)}</b></div>` : ''}
        ${f.count ? `<div class="kv"><span>개체 수</span><b>${fmtInt(f.count)}</b></div>` : ''}
        ${city ? `<div class="kv"><span>인근 도시</span><b>${esc(city.name)}</b></div>` : ''}
        <div class="kv"><span>창조 시각</span><b>${shortDate(secondsToParts(f.createdTotalSeconds || 0))}</b></div>
      </div>
      <div class="btn-row">
        <button class="btn-small" data-action="fly-selected">🎯 이 위치로 이동</button>
        <button class="btn-small danger" data-action="act-delete-selected">🗑 지형 삭제</button>
      </div>
    </div>`;
  }
  return '<div class="hint-line">알 수 없는 선택입니다.</div>';
}

function biomeKo(lat) {
  const a = Math.abs(lat);
  if (a > 68) return '극지·빙하';
  if (a > 55) return '한대(타이가)';
  if (a > 38) return '온대';
  if (a > 28) return '지중해·건조';
  if (a > 16) return '사바나·사막';
  return '열대';
}

/* ── 인간 정보 탭 ───────────────────────────────────────── */
export function htmlHumanTab(app) {
  const w = app.world;
  const h = getSelectedHuman(app);
  if (!h) {
    const leaders = (w.humans || []).filter((x) => x.alive && x.isLeader).slice(0, 8);
    return `<div class="card">
      <div class="card-title">👤 인간 정보</div>
      <div class="hint-line">왼쪽 <b>인간</b> 목록, 지구의 하늘색 마커, 또는 도시 거주 인물에서 인물을 선택하세요.</div>
      <div class="mini-list">${leaders.map((p) => `<button class="mini-row" data-action="select-human" data-id="${p.id}">
        <span>👑 ${esc(p.name)}</span><span class="dim">${esc(p.job)} · ${p.age}세</span></button>`).join('')}</div>
    </div>`;
  }
  const city = findCity(w, h.cityId);
  const country = h.countryId ? findCountry(w, h.countryId) : null;
  const birthCity = h.birthplace ? h.birthplace.cityName : '-';
  const relRows = Object.entries(h.relationships || {}).map(([id, rel]) => {
    const other = findHuman(w, id);
    const name = other ? other.name : (h.family.spouseId === id ? h.family.spouseName || '배우자' : '알 수 없음');
    const cls = rel.opinion >= 20 ? 'good' : rel.opinion <= -20 ? 'bad' : '';
    return `<div class="rel-row ${cls}"><b>${esc(name)}</b> <span class="tag">${esc(rel.type)}</span> <span class="dim">호감도 ${Math.round(rel.opinion)}</span></div>`;
  }).join('');
  const memories = (h.memories || []).slice().reverse().map((m) => `<li><span class="mem-year">${m.year}</span> ${esc(m.text)}</li>`).join('');
  const traits = PERSONALITY_TRAITS.map((t) => `<div class="trait-row"><span>${esc(t)}</span>${barHtml((h.personality[t] || 0) / 100, '#b8a4ff')}<b>${h.personality[t] || 0}</b></div>`).join('');
  const progress = Math.round(((h.age % 18) / 18) * 100);
  const otherHumans = (w.humans || []).filter((x) => x.id !== h.id && x.alive).slice(0, 80);
  const cityOpts = (w.cities || []).map((c) => `<option value="${c.id}" ${city && city.id === c.id ? 'selected' : ''}>${esc(c.name)}${c.countryId ? ' · ' + esc((findCountry(w, c.countryId) || {}).name || '') : ''}</option>`).join('');
  const jobOpts = JOBS.concat(['학생', '은퇴자']).map((j) => `<option value="${j}" ${h.job === j ? 'selected' : ''}>${j}</option>`).join('');
  const beliefOpts = BELIEFS.map((b) => `<option value="${esc(b)}" ${h.belief === b ? 'selected' : ''}>${esc(b)}</option>`).join('');
  const traitOpts = PERSONALITY_TRAITS.map((t) => `<option value="${esc(t)}">${esc(t)}</option>`).join('');
  const religionOpts = Array.from(new Set([h.religion].concat(RELIGION_NAMES, (w.countries || []).map((c) => c.religionName)))).map((r) => `<option value="${esc(r)}" ${h.religion === r ? 'selected' : ''}>${esc(r)}</option>`).join('');
  const otherOpts = otherHumans.map((o) => `<option value="${o.id}">${esc(o.name)} (${esc(o.job)})</option>`).join('');
  const talentChips = (h.talents || []).map((t) => `<span class="tag">✦ ${esc(t)}</span>`).join('') || '<span class="dim">없음</span>';
  const spouse = h.family && h.family.spouseId ? findHuman(w, h.family.spouseId) : null;
  const childNames = (h.family && h.family.childrenNames) || [];
  const parents = (h.family && h.family.parents) || [];

  return `
  <div class="card">
    <div class="card-title">👤 ${esc(h.name)}
      <span class="tag ${h.alive ? '' : 'danger'}" data-live="human-status">${h.alive ? '생존' : '사망 (' + esc(h.deathCause || '') + ')'}</span>
      ${h.isLeader ? '<span class="tag gold">👑 지도자</span>' : ''}
      ${h.specialRole ? `<span class="tag ${/살인범|범죄자|악당/.test(h.specialRole) ? 'danger' : 'gold'}">${/살인범|범죄자|악당/.test(h.specialRole) ? '🔪' : '⭐'} ${esc(h.specialRole)}</span>` : ''}
    </div>
    <div class="kv-grid">
      <div class="kv"><span>나이 / 성별</span><b><span data-live="human-age">${h.age}</span>세 · ${h.gender === 'male' ? '남' : '여'}</b></div>
      <div class="kv"><span>직업 / 지위</span><b><span data-live="human-job">${esc(h.job)}</span> · ${esc(h.socialStatus)}</b></div>
      <div class="kv"><span>건강</span><b data-live="human-health">${Math.round(h.health)} / 100</b></div>
      <div class="kv"><span>행복</span><b data-live="human-mood">${h.mood || 0} / 100</b></div>
      <div class="kv"><span>지능</span><b data-live="human-intel">${h.intelligence} / 100</b></div>
      <div class="kv"><span>재산</span><b data-live="human-wealth">${fmtUsd(h.wealth)}</b></div>
      <div class="kv"><span>거주지</span><b data-live="human-city">${esc(city ? city.name : '없음')}${country ? ' · ' + esc(country.name) : ' · 무국적'}</b></div>
      <div class="kv"><span>출생지</span><b>${esc(birthCity)} (${h.birthYear})</b></div>
      <div class="kv"><span>종교 / 신념</span><b data-live="human-belief">${esc(h.religion)} · ${esc(h.belief)}</b></div>
      <div class="kv"><span>인생 목표</span><b>${esc(h.lifeGoal)}</b></div>
      <div class="kv"><span>현재 행동</span><b data-live="human-action">${esc(h.action || '-')}</b></div>
      <div class="kv"><span>명성</span><b>${Math.round(h.fame || 0)}</b></div>
    </div>
    <div class="btn-row">
      <button class="btn-small" data-action="fly-selected">🎯 위치로 이동</button>
      <button class="btn-small" data-action="act-enter-human-view">🚶 이 인간 시점으로 진입</button>
      <button class="btn-small" data-action="act-family" data-human="${h.id}">💑 결혼·출산</button>
      <button class="btn-small" data-action="act-make-rival" data-human="${h.id}">⚔ 원수로</button>
      <button class="btn-small" data-action="act-reconcile" data-human="${h.id}">🤝 화해</button>
    </div>
  </div>

  <div class="card">
    <div class="card-title">🧠 성격 · 재능</div>
    <div class="trait-grid">${traits}</div>
    <div class="chip-row wrap">${talentChips}</div>
    <div class="hint-line">재능 숙련도: ${Object.entries(h.skills || {}).map(([k, v]) => `${esc(k)} ${Math.round(v)}`).join(' · ') || '없음'}</div>
  </div>

  <div class="card">
    <div class="card-title">👪 가족 · 관계</div>
    <div class="kv-grid">
      <div class="kv"><span>배우자</span><b>${spouse ? esc(spouse.name) : esc((h.family && h.family.spouseName) || '없음')}</b></div>
      <div class="kv"><span>자녀</span><b>${childNames.length ? esc(childNames.join(', ')) : '없음'}</b></div>
      <div class="kv"><span>부모</span><b>${parents.length ? esc(parents.join(', ')) : '알 수 없음'}</b></div>
      <div class="kv"><span>친구 / 라이벌</span><b>${(h.friends || []).length}명 / ${(h.rivals || []).length}명</b></div>
    </div>
    ${relRows || '<div class="hint-line">기록된 인간관계가 아직 없습니다.</div>'}
  </div>

  <div class="card">
    <div class="card-title">📖 기억</div>
    <ul class="memory-list">${memories || '<li>기억이 없습니다.</li>'}</ul>
  </div>

  <div class="card power-card">
    <div class="card-title">✨ 인간 개입 (신의 권능)</div>
    <div class="btn-grid cols-3">
      <button class="pw-btn" data-action="act-bless">🌟 축복</button>
      <button class="pw-btn" data-action="act-curse">💀 저주</button>
      <button class="pw-btn" data-action="act-revive">✨ 부활</button>
    </div>
    <div class="form-row">
      <label>순간이동</label>
      <select id="hi-teleport-city">${cityOpts}</select>
      <button class="btn-small" data-action="act-teleport">이동</button>
    </div>
    <div class="form-row">
      <label>나이 변경</label>
      <input id="hi-age" type="number" min="0" max="120" value="${h.age}" />
      <button class="btn-small" data-action="act-change-age">적용</button>
    </div>
    <div class="form-row">
      <label>직업 변경</label>
      <select id="hi-job">${jobOpts}</select>
      <button class="btn-small" data-action="act-change-job">적용</button>
    </div>
    <div class="form-row">
      <label>능력 변경</label>
      <button class="btn-small" data-action="act-change-ability">지능 +10 &amp; 새 재능 부여</button>
    </div>
    <div class="form-row">
      <label>기억 심기</label>
      <input id="hi-memory" type="text" maxlength="80" placeholder="예: 신의 목소리를 들었다" />
      <button class="btn-small" data-action="act-change-memory">심기</button>
      <button class="btn-small danger" data-action="act-erase-memory">기억 삭제</button>
    </div>
    <div class="form-row">
      <label>성격 변경</label>
      <select id="hi-trait">${traitOpts}</select>
      <input id="hi-trait-value" type="range" min="0" max="100" value="50" data-input="trait-preview" />
      <span id="hi-trait-value-show">50</span>
      <button class="btn-small" data-action="act-change-personality">적용</button>
    </div>
    <div class="form-row">
      <label>신념 변경</label>
      <select id="hi-belief">${beliefOpts}</select>
      <button class="btn-small" data-action="act-change-belief">적용</button>
    </div>
    <div class="form-row">
      <label>종교 변경</label>
      <select id="hi-religion">${religionOpts}</select>
      <button class="btn-small" data-action="act-change-religion">적용</button>
    </div>
    <div class="form-row">
      <label>관계 변경</label>
      <select id="hi-other">${otherOpts}</select>
      <select id="hi-rel-type">
        <option value="friend">친구</option>
        <option value="rival">라이벌</option>
        <option value="배우자">배우자</option>
      </select>
      <button class="btn-small" data-action="act-change-relationship">적용</button>
    </div>
    <div class="hint-line">인간 개입은 즉시 세계 데이터·역사 기록·신앙도(인간들의 해석)에 반영됩니다.</div>
  </div>`;
}

/* ── 국가 정보 탭 ───────────────────────────────────────── */
export function htmlCountryTab(app) {
  const w = app.world;
  const state = app.state;
  const c = getSelectedCountry(app);
  if (!c) {
    const list = (w.countries || []).slice().sort((a, b) => b.economy.gdp - a.economy.gdp).slice(0, 14);
    return `<div class="card">
      <div class="card-title">🏳 국가 정보</div>
      <div class="hint-line">왼쪽 <b>국가</b> 목록이나 지도에서 국가를 선택하세요.</div>
      <div class="mini-list">${list.map((x) => `<button class="mini-row" data-action="select-country" data-id="${x.id}">
        <span>${esc(x.flag)} ${esc(x.name)}</span><span class="dim">${fmtPop(x.population)}명</span></button>`).join('')}</div>
    </div>`;
  }
  const leader = c.leaderId ? findHuman(w, c.leaderId) : null;
  const cap = capitalOf(w, c);
  const org = getOrgByCountry(w, c.id);
  const orgLeader = org && org.leaderId ? findHuman(w, org.leaderId) : null;
  const eco = c.economy;
  const rels = relationsOfCountry(w, c.id);
  const sp = scienceProgress(w);
  const parts = secondsToParts(w.clock.totalSeconds);
  const cities = (w.cities || []).filter((x) => x.countryId === c.id);
  return `
  <div class="card">
    <div class="card-title">${esc(c.flag)} ${esc(c.name)}
      <span class="tag ${c.origin === 'real-ref' ? 'real' : 'sim'}">${c.origin === 'real-ref' ? '실제 기준' : '창조'}</span>
      ${c.atWar ? '<span class="tag danger">⚔️ 전쟁 중</span>' : ''}
    </div>
    <div class="kv-grid">
      <div class="kv"><span>정부 형태</span><b>${esc(governmentLabel(c.government))}</b></div>
      <div class="kv"><span>지도자</span><b>${leader ? esc(leader.name) + ` (${leader.age}세)` : '공석'}</b></div>
      <div class="kv"><span>수도</span><b>${esc(cap ? cap.name : '-')}</b></div>
      <div class="kv"><span>대륙 / 문화권</span><b>${esc(c.continent)} · ${esc(c.region)}</b></div>
      <div class="kv"><span>인구</span><b>${fmtInt(c.population)}명</b></div>
      <div class="kv"><span>안정도</span><b>${Math.round(c.stability)} / 100</b></div>
      <div class="kv"><span>군사력</span><b>${Math.round(c.military)} <small>(전력 ${Math.round(militaryPower(w, c))})</small></b></div>
      <div class="kv"><span>기술 수준</span><b>${c.techLevel} <small>(${esc(eraKeyLabel(sp.era))})</small></b></div>
      <div class="kv"><span>영토 반경</span><b>약 ${fmtInt(c.territoryRadiusKm)} km</b></div>
      <div class="kv"><span>문화</span><b>${esc(c.culture)}</b></div>
      <div class="kv"><span>종교 / 신앙도</span><b>${esc(c.religionName)} · ${c.devotion}</b></div>
      <div class="kv"><span>평균 기온</span><b>${c.avgTemp !== undefined ? c.avgTemp : '-'}℃ ${c.weatherSeverity > 0.3 ? '· 기상 악화' : ''}</b></div>
    </div>
    <div class="btn-row">
      <button class="btn-small" data-action="fly-selected">🎯 수도로 이동</button>
      <button class="btn-small" data-action="act-open-tab" data-tab="powers">✨ 이 국가/도시에 신의 권능</button>
      <button class="btn-small danger" data-action="act-delete-selected">🗑 국가 삭제</button>
    </div>
  </div>

  <div class="card">
    <div class="card-title">💰 경제 (시뮬레이션 계산)</div>
    <div class="kv-grid">
      <div class="kv"><span>GDP</span><b>${fmtMoney(eco.gdp)}</b></div>
      <div class="kv"><span>1인당 GDP</span><b>${fmtUsd(eco.gdpPerCapita)}</b></div>
      <div class="kv"><span>국가 재정</span><b>${fmtMoney(eco.treasury)}</b></div>
      <div class="kv"><span>세율</span><b>${pct(eco.taxRate, 0)}</b></div>
      <div class="kv"><span>실업률</span><b>${pct(eco.unemployment)}</b></div>
      <div class="kv"><span>물가상승률</span><b>${pct(eco.inflation)}</b></div>
      <div class="kv"><span>빈부격차(지니)</span><b>${(eco.gini || 0).toFixed(2)}</b></div>
      <div class="kv"><span>생산 / 소비</span><b>${fmtMoney(eco.production)} / ${fmtMoney(eco.consumption)}</b></div>
      <div class="kv"><span>무역 규모</span><b>${fmtMoney(eco.tradeVolume)}</b></div>
      <div class="kv"><span>화폐</span><b>${esc(eco.currency)}</b></div>
      <div class="kv"><span>산업 / 농업 / 자원</span><b>${Math.round(eco.industry)} / ${Math.round(eco.agriculture)} / ${Math.round(eco.resources)}</b></div>
      <div class="kv"><span>무역 보너스</span><b>${(c.tradeBonus || 0).toFixed(2)}</b></div>
    </div>
  </div>

  <div class="card">
    <div class="card-title">🕊️ 종교 조직</div>
    ${org ? `<div class="kv-grid">
      <div class="kv"><span>교단</span><b>${esc(org.name)}</b></div>
      <div class="kv"><span>지도자</span><b>${esc(orgLeader ? orgLeader.name : '공석')}</b></div>
      <div class="kv"><span>신도(추정)</span><b>${fmtInt(org.followers)}명</b></div>
      <div class="kv"><span>영향력</span><b>${org.influence}</b></div>
      <div class="kv"><span>교리</span><b>${esc(org.doctrine)}</b></div>
      <div class="kv"><span>개혁 횟수</span><b>${org.reformCount}</b></div>
    </div>` : '<div class="hint-line">등록된 종교 조직이 없습니다.</div>'}
  </div>

  <div class="card">
    <div class="card-title">🤝 외교 관계 (${rels.length})</div>
    ${rels.map(({ rel, other }) => {
      const meta = DIPLOMACY_STATUS[rel.status] || { label: rel.status, icon: '' };
      return `<button class="diplo-row" data-action="select-country" data-id="${other ? other.id : ''}">
        <span class="diplo-name">${esc(other ? other.flag + ' ' + other.name : '알 수 없음')}</span>
        <span class="diplo-status">${meta.icon} ${esc(meta.label)}</span>
        <span class="diplo-opinion ${rel.opinion >= 20 ? 'good' : rel.opinion <= -20 ? 'bad' : ''}">의견 ${Math.round(rel.opinion)}</span>
      </button>`;
    }).join('') || '<div class="hint-line">외교 관계가 없습니다.</div>'}
  </div>

  <div class="card">
    <div class="card-title">🏙 도시 (${cities.length})</div>
    ${cities.map((city) => {
      const wt = weatherTypeOf(getCityWeatherKey(w, city));
      return `<button class="mini-row" data-action="select-city" data-id="${city.id}">
        <span>${city.isCapital ? '★ ' : ''}${esc(city.name)}</span>
        <span class="dim">${fmtPop(city.population)}명 · ${wt.icon} ${cityTemperature(w, city, parts)}℃</span></button>`;
    }).join('') || '<div class="hint-line">도시가 없습니다.</div>'}
  </div>`;
}

/* ── 신의 권능 탭 ───────────────────────────────────────── */
export function htmlPowersTab(app) {
  const w = app.world;
  const state = app.state;
  const targetCity = getTargetCity(app);
  const loc = getTargetLocation(app);
  const human = getSelectedHuman(app);
  const cityOpts = (w.cities || []).map((c) => `<option value="${c.id}" ${targetCity && targetCity.id === c.id ? 'selected' : ''}>${esc(c.name)}${c.countryId ? ' · ' + esc((findCountry(w, c.countryId) || {}).name || '') : ''}</option>`).join('');
  const snaps = listSnapshots(w);
  const season = w.earth.season || 'auto';
  const selectedLabel = state.selected
    ? (state.selected.kind === 'city' ? '도시 ' + ((findCity(w, state.selected.id) || {}).name || '')
      : state.selected.kind === 'country' ? '국가 ' + ((findCountry(w, state.selected.id) || {}).name || '')
      : state.selected.kind === 'human' ? '인간 ' + ((findHuman(w, state.selected.id) || {}).name || '')
      : state.selected.kind === 'feature' ? '지형 ' + (((w.features || []).find((f) => f.id === state.selected.id) || {}).name || '')
      : '좌표 ' + formatLatLon(state.selected.lat, state.selected.lon))
    : '없음';
  return `
  <div class="card">
    <div class="card-title">🎯 권능 대상</div>
    <div class="form-row">
      <label>대상 도시</label>
      <select id="pw-city-select" data-change="power-city-change">${cityOpts}</select>
    </div>
    <label class="check-row"><input id="pw-weather-global" type="checkbox" data-change="weather-global-change" ${state.weatherGlobal ? 'checked' : ''} /> 날씨를 <b>전 세계</b>에 적용</label>
    <div class="hint-line">현재 선택: ${esc(selectedLabel)} · 현재 좌표: ${loc ? esc(loc.label) : '없음'}</div>
    ${state.createMode ? `<div class="arm-banner">🧭 <b>${esc(createModeLabel(state.createMode))}</b> — 지구를 탭하세요. <button class="btn-small danger" data-action="cancel-create-mode">취소</button></div>` : ''}
    <div class="mini-speed-row">
      <span class="dim">상세 배속</span>
      <button class="pw-btn small ${!w.clock.paused && w.clock.speed === 2 ? 'active' : ''}" data-action="set-speed" data-speed="2">2x</button>
      <button class="pw-btn small ${!w.clock.paused && w.clock.speed === 5 ? 'active' : ''}" data-action="set-speed" data-speed="5">5x</button>
      <button class="pw-btn small" data-action="act-snapshot">💾 스냅샷</button>
    </div>
  </div>

  <details class="card power-card pw100-card" ${state.pw100Open ? 'open' : ''} data-change="pw100-toggle">
    <summary class="card-title">💯 신의 권능 100가지 <span class="dim">(${POWERS100.length}개)</span></summary>
    <div class="search-row">
      <input id="pw100-search" type="search" placeholder="권능 검색 (예: 오로라, 시간, 부활…)" value="${esc(state.pw100Search || '')}" data-input="pw100-search" autocomplete="off" />
      <button class="btn-small" data-action="act-power100-random">🎲 랜덤</button>
    </div>
    <div class="chip-row wrap">
      <button class="cmd-chip ${!state.pw100Cat ? 'active' : ''}" data-action="pw100-cat" data-cat="">전체</button>
      ${POWERS100_CATEGORIES.map((c) => `<button class="cmd-chip ${state.pw100Cat === c ? 'active' : ''}" data-action="pw100-cat" data-cat="${esc(c)}">${esc(c)}</button>`).join('')}
    </div>
    <div class="pw100-list">
      ${(() => {
        const q = (state.pw100Search || '').trim();
        const list = POWERS100.filter((p) => {
          if (state.pw100Cat && p.category !== state.pw100Cat) return false;
          if (!q) return true;
          return p.name.includes(q) || p.desc.includes(q) || p.keywords.some((k) => k.includes(q) || q.includes(k));
        });
        if (!list.length) return '<div class="hint-line">검색 결과가 없습니다.</div>';
        return list.slice(0, 100).map((p) => `<button class="pw100-item" data-action="act-power100" data-n="${p.n}" title="${esc(p.desc)}">
          <span class="pw100-n">${p.n}</span><span class="pw100-name">${esc(p.name)}</span><span class="pw100-cat dim">${esc(p.category)}</span>
        </button>`).join('');
      })()}
    </div>
    <details class="pw100-intro"><summary class="dim">권능 목록은 출력되지 않고 카드에서 눌러 실행됩니다 · 총 ${POWERS100.length}개</summary></details>
  </details>

  <div class="card power-card">
    <div class="card-title">✨ 창조</div>
    <div class="btn-grid cols-2">
      <button class="pw-btn" data-action="act-create-human">👤 선택 도시에 인간 창조</button>
      <button class="pw-btn" data-action="act-create-animal">🦌 선택 도시에 동물 창조</button>
      <button class="pw-btn" data-action="act-create-plant">🌿 선택 도시에 식물 창조</button>
      <button class="pw-btn" data-action="arm-create-city">🏙 지구 탭으로 도시 창조</button>
      <button class="pw-btn" data-action="act-create-city-here">📍 현재 선택 위치에 도시 창조</button>
      <button class="pw-btn" data-action="arm-create-country">🏳 지구 탭으로 국가 창조</button>
      <button class="pw-btn" data-action="act-create-country-here">📍 현재 선택 위치에 국가 창조</button>
      <button class="pw-btn" data-action="arm-create-mountain">⛰ 지구 탭으로 산맥 창조</button>
      <button class="pw-btn" data-action="act-create-mountain-here">📍 현재 위치에 산맥</button>
      <button class="pw-btn" data-action="arm-create-sea">🌊 지구 탭으로 바다 창조</button>
      <button class="pw-btn" data-action="act-create-sea-here">📍 현재 위치에 바다</button>
      <button class="pw-btn" data-action="arm-create-river">🏞 지구 탭으로 강 창조</button>
      <button class="pw-btn" data-action="act-create-river-here">📍 현재 위치에 강</button>
      <button class="pw-btn" data-action="arm-create-island">🏝 지구 탭으로 섬 창조</button>
      <button class="pw-btn" data-action="act-create-island-here">📍 현재 위치에 섬</button>
    </div>
    <div class="hint-line">창조된 모든 요소는 3D 지구와 데이터·역사 기록에 즉시 나타납니다.</div>
  </div>

  <div class="card power-card">
    <div class="card-title">🗑 삭제</div>
    <div class="btn-grid cols-2">
      <button class="pw-btn danger" data-action="act-delete-selected">🗑 선택 대상 삭제 (${esc(selectedLabel)})</button>
      <button class="pw-btn" data-action="act-delete-animal">🦌 선택 도시의 동물 삭제</button>
      <button class="pw-btn" data-action="act-delete-plant">🌿 선택 도시의 식물 삭제</button>
      <button class="pw-btn" data-action="act-delete-building">🏢 선택 도시의 건물 1개 삭제</button>
      <button class="pw-btn" data-action="act-delete-animal-all">🦌 전 세계 동물 삭제</button>
      <button class="pw-btn" data-action="act-delete-plant-all">🌿 전 세계 식물 삭제</button>
    </div>
    <div class="hint-line">인간·도시·국가·지형 삭제는 각각 선택 정보 화면에서도 가능합니다.</div>
  </div>

  <div class="card power-card">
    <div class="card-title">👤 인간 개입</div>
    <div class="hint-line">대상 인간: <b>${human ? esc(human.name) + ` (${human.age}세, ${esc(human.job)})` : '선택되지 않음 — 왼쪽 인간 목록에서 선택'}</b></div>
    <div class="btn-grid cols-3">
      <button class="pw-btn" data-action="act-bless">🌟 축복</button>
      <button class="pw-btn" data-action="act-curse">💀 저주</button>
      <button class="pw-btn" data-action="act-revive">✨ 부활</button>
    </div>
    <button class="btn-small full" data-action="act-open-tab" data-tab="human">📜 나이·직업·능력·기억·성격·신념·종교·관계 변경은 [인간 정보] 탭에서</button>
  </div>

  <div class="card power-card">
    <div class="card-title">🌦 자연 조작</div>
    <div class="hint-line">적용 대상: <b>${state.weatherGlobal ? '전 세계' : (targetCity ? targetCity.name : '-')}</b></div>
    <div class="btn-grid cols-3">
      ${WEATHER_KEYS.map((k) => {
        const t = WEATHER_TYPES[k];
        return `<button class="pw-btn" data-action="act-weather" data-weather="${k}">${t.icon} ${t.label}</button>`;
      }).join('')}
    </div>
    <div class="form-row">
      <label>기온 <span id="pw-temp-value">${w.earth.temperatureOffset >= 0 ? '+' : ''}${w.earth.temperatureOffset}℃</span></label>
      <button class="btn-small" data-action="act-temp-step" data-delta="-5">-5</button>
      <button class="btn-small" data-action="act-temp-step" data-delta="-1">-1</button>
      <button class="btn-small" data-action="act-temp-step" data-delta="1">+1</button>
      <button class="btn-small" data-action="act-temp-step" data-delta="5">+5</button>
      <button class="btn-small" data-action="act-temp-reset">초기화</button>
    </div>
    <div class="form-row">
      <label>기온 슬라이더</label>
      <input id="pw-temp-slider" type="range" min="-30" max="30" step="0.5" value="${w.earth.temperatureOffset}" data-input="temp-preview" data-change="temp-change" />
    </div>
    <div class="form-row">
      <label>계절</label>
      <select id="pw-season-select" data-change="season-change">
        ${Object.keys(SEASONS).map((k) => `<option value="${k}" ${season === k ? 'selected' : ''}>${esc(SEASONS[k].label)}</option>`).join('')}
      </select>
      <span class="dim">현재: ${esc(seasonLabelKo(currentSeason(w, secondsToParts(w.clock.totalSeconds))))}</span>
    </div>
    <div class="form-row">
      <label>낮·밤(태양 경도) ${Math.round(w.earth.sunLon)}°</label>
      <input id="pw-sun-slider" type="range" min="-180" max="180" step="1" value="${Math.round(w.earth.sunLon)}" data-input="sun-preview" data-change="sun-change" />
    </div>
    <div class="btn-grid cols-4">
      <button class="pw-btn" data-action="act-sun-quick" data-deg="-120">🌅 아침</button>
      <button class="pw-btn" data-action="act-sun-quick" data-deg="0">☀️ 정오</button>
      <button class="pw-btn" data-action="act-sun-quick" data-deg="120">🌇 저녁</button>
      <button class="pw-btn" data-action="act-sun-quick" data-deg="180">🌙 자정</button>
    </div>
  </div>

  <div class="card power-card">
    <div class="card-title">🌌 세계 조작</div>
    <div class="hint-line">시간 조절은 하단 바(정지 / 1x / 2x / 5x / 10x / 100x)에서 할 수 있습니다. 현재 배속: <b>${w.clock.paused ? '일시정지' : (w.clock.speed === 0 ? '정지' : w.clock.speed + 'x')}</b></div>
    <div class="form-row">
      <label>스냅샷</label>
      <input id="pw-snapshot-label" type="text" maxlength="24" placeholder="스냅샷 이름 (선택)" />
      <button class="btn-small" data-action="act-snapshot">💾 저장</button>
    </div>
    <div class="snap-list">
      ${snaps.length ? snaps.map((s) => `<div class="snap-row">
        <span class="snap-name">${esc(s.label)}</span>
        <span class="dim">${esc(s.dateLabel)} · ${formatBytes(s.sizeBytes)}</span>
        <button class="btn-small" data-action="act-restore-snapshot" data-id="${s.id}">↩ 되돌리기</button>
        <button class="btn-small danger" data-action="act-delete-snapshot" data-id="${s.id}">삭제</button>
      </div>`).join('') : '<div class="hint-line">저장된 스냅샷이 없습니다. 최대 ' + '6개까지 보관됩니다.</div>'}
    </div>
    <div class="form-row">
      <label>중력 <span id="pw-gravity-value">${w.earth.gravity} m/s²</span></label>
      <input id="pw-gravity-slider" type="range" min="0.5" max="30" step="0.1" value="${w.earth.gravity}" data-input="gravity-preview" data-change="gravity-change" />
    </div>
    <div class="btn-grid cols-4">
      <button class="pw-btn" data-action="act-gravity-preset" data-gravity="1.62">🌕 달</button>
      <button class="pw-btn" data-action="act-gravity-preset" data-gravity="3.71">🔴 화성</button>
      <button class="pw-btn" data-action="act-gravity-preset" data-gravity="9.81">🌍 지구</button>
      <button class="pw-btn" data-action="act-gravity-preset" data-gravity="24.79">🪐 목성</button>
    </div>
    <div class="hint-line">중력은 인간 시점의 점프 높이와 시뮬레이션의 건강·출산율에 실제로 영향을 줍니다.</div>
    <button class="btn-small danger full" data-action="act-reset-world">♻ 세계 초기화 (새 세계 창조)</button>
  </div>`;
}

function createModeLabel(mode) {
  return {
    city: '도시를 창조할 위치', country: '국가를 창조할 위치', mountain: '산맥을 창조할 위치',
    sea: '바다를 창조할 위치', river: '강을 창조할 위치', island: '섬을 창조할 위치'
  }[mode] || '위치';
}

/* ── 설정 탭 ────────────────────────────────────────────── */
export function htmlSettingsTab(app) {
  const w = app.world;
  const state = app.state;
  const info = app.rendererInfo || { label: '-', note: '', webgpuDetected: false };
  const adv = app.adaptive;
  const quality = state.qualityMode || 'auto';
  const shadowSetting = w.settings.shadows;
  const postSetting = w.settings.postfx;
  const saveInfo = app.saveInfo || {};
  const texInfo = app.earth && app.earth.textureInfo ? app.earth.textureInfo : null;
  return `
  <div class="card">
    <div class="card-title">🖥 렌더러 정보 (실제 상태)</div>
    <div class="kv-grid">
      <div class="kv"><span>활성 렌더러</span><b>${esc(info.label)}</b></div>
      <div class="kv"><span>WebGPU 탐지</span><b>${info.webgpuDetected ? '감지됨' : (info.webgpuApi ? 'API 있음 · 어댑터 없음' : '미지원')}</b></div>
      <div class="kv"><span>화질 등급</span><b>${esc(QUALITY_PRESETS[adv ? adv.level : 'medium'].label)}${adv && adv.auto ? ' · 자동' : ' · 수동'}</b></div>
      <div class="kv"><span>pixelRatio</span><b>${adv ? adv.pixelRatio.toFixed(2) : '-'}</b></div>
      <div class="kv"><span>구름/파티클 밀도</span><b>${app.earth ? Math.round(app.earth.preset.particleScale * 100) + '%' : '-'}</b></div>
      <div class="kv"><span>지구 텍스처</span><b>${texInfo ? texInfo.size + '×' + (texInfo.size / 2) + ' (구름 ' + texInfo.cloudWidth + ')' : '-'}</b></div>
      <div class="kv"><span>장치 pixelRatio</span><b>${(typeof window !== 'undefined' ? (window.devicePixelRatio || 1) : 1).toFixed(2)}</b></div>
      <div class="kv"><span>LOD</span><b>${esc(app.earth ? app.earth.getLOD() : '-')}</b></div>
    </div>
    <div class="hint-line">${esc(info.note)}</div>
    <div class="hint-line">${esc(WEBGPU_NOTE)}</div>
  </div>

  <div class="card">
    <div class="card-title">🎚 화질 · 성능 (적응형 30~60 FPS)</div>
    <div class="btn-grid cols-4">
      <button class="pw-btn ${quality === 'auto' ? 'active' : ''}" data-action="set-quality" data-quality="auto">자동</button>
      <button class="pw-btn ${quality === 'high' ? 'active' : ''}" data-action="set-quality" data-quality="high">고</button>
      <button class="pw-btn ${quality === 'medium' ? 'active' : ''}" data-action="set-quality" data-quality="medium">중</button>
      <button class="pw-btn ${quality === 'low' ? 'active' : ''}" data-action="set-quality" data-quality="low">저</button>
    </div>
    <div class="kv-grid">
      <div class="kv"><span>프레임 EMA</span><b data-live="quality-ema">${adv ? adv.ema.toFixed(1) : '-'} ms</b></div>
      <div class="kv"><span>자동 조정 횟수</span><b data-live="quality-changes">${adv ? adv.changes : 0}</b></div>
      <div class="kv"><span>마지막 조정</span><b data-live="quality-reason">${esc(adv && adv.lastChangeReason ? adv.lastChangeReason : '-')}</b></div>
    </div>
    <div class="btn-grid cols-2">
      <button class="pw-btn" data-action="cycle-shadows">그림자: ${shadowSetting === null ? '자동' : shadowSetting ? '켬' : '끔'}</button>
      <button class="pw-btn" data-action="cycle-postfx">후처리(블룸·비네트): ${postSetting === null ? '자동' : postSetting ? '켬' : '끔'}</button>
      <button class="pw-btn" data-action="toggle-human-markers">주요 인물 마커: ${w.settings.showHumanMarkers !== false ? '표시' : '숨김'}</button>
      <button class="pw-btn" data-action="toggle-settlement-lod">정착지·인간 LOD: ${w.settings.showSettlementLOD !== false ? '표시' : '숨김'}</button>
      <button class="pw-btn" data-action="toggle-rotation">지구 자전: ${w.settings.earthRotation ? 'ON' : 'OFF'}</button>
      <button class="pw-btn" data-action="reset-view">시점 복귀</button>
    </div>
    <div class="hint-line">자동 모드에서는 최근 프레임 시간 EMA에 따라 pixelRatio(0.65~2.0)·화질 등급·파티클 밀도·그림자·후처리가 자동 조절됩니다.</div>
  </div>

  <div class="card">
    <div class="card-title">💾 저장 관리 (IndexedDB)</div>
    <div class="kv-grid">
      <div class="kv"><span>최근 저장</span><b data-live="save-last">${saveInfo.lastSavedText || '아직 없음'}</b></div>
      <div class="kv"><span>저장 방식</span><b data-live="save-mode">${esc(saveInfo.storage || 'IndexedDB')}</b></div>
      <div class="kv"><span>저장 용량(저장본)</span><b data-live="save-size">${saveInfo.saveSizeText || '-'}</b></div>
      <div class="kv"><span>현재 세계 크기</span><b data-live="save-current">${saveInfo.currentSizeText || '-'}</b></div>
      <div class="kv"><span>브라우저 사용량</span><b data-live="save-usage">${saveInfo.usageText || '-'} / ${saveInfo.quotaText || '-'}</b></div>
      <div class="kv"><span>자동 저장</span><b>게임 1일 · 15초 주기</b></div>
    </div>
    <div class="btn-grid cols-2">
      <button class="pw-btn" data-action="act-save-now">💾 지금 저장</button>
      <button class="pw-btn" data-action="act-load-save">📂 저장 불러오기</button>
      <button class="pw-btn" data-action="act-new-world">🌱 새 세계 시작</button>
      <button class="pw-btn danger" data-action="act-delete-save">🗑 저장 삭제</button>
    </div>
    <div class="hint-line">탭을 숨기거나 앱을 닫으면(<code>visibilitychange</code>·<code>pagehide</code>) 시뮬레이션이 자동 일시정지되고 즉시 저장됩니다.</div>
  </div>

  <div class="card notice-card">
    <div class="notice-title">ℹ️ 버전 정보</div>
    <p>GOD: THE LAST AUTHORITY <b>v${VERSION}</b> — PHASE 1~7 통합</p>
    <p>Three.js r169 (MIT, 로컬 벤더 <code>js/vendor/three.js</code>) · 외부 CDN·유료 API 없음</p>
    <p><b class="tag real">실제 기준</b> ${esc(DATA_NOTICES.real)}</p>
    <p><b class="tag sim">절차 생성/가상</b> ${esc(DATA_NOTICES.sim)}</p>
  </div>`;
}

/* ── 실시간 값 갱신 (입력 중인 폼을 깨지 않고 수치만 업데이트) ── */
export function updateRightLive(app) {
  const w = app.world;
  const h = getSelectedHuman(app);
  if (h) {
    const set = (key, text) => {
      const el = document.querySelector(`#right-panel [data-live="${key}"]`);
      if (el) el.textContent = text;
    };
    set('human-age', String(h.age));
    set('human-job', h.job);
    set('human-health', `${Math.round(h.health)} / 100`);
    set('human-mood', `${h.mood || 0} / 100`);
    set('human-intel', `${h.intelligence} / 100`);
    set('human-wealth', fmtUsd(h.wealth));
    const city = findCity(w, h.cityId);
    const country = h.countryId ? findCountry(w, h.countryId) : null;
    set('human-city', `${city ? city.name : '없음'}${country ? ' · ' + country.name : ' · 무국적'}`);
    set('human-belief', `${h.religion} · ${h.belief}`);
    set('human-action', h.action || '-');
    set('human-status', h.alive ? '생존' : `사망 (${h.deathCause || ''})`);
  }
  if (app.state.rightTab === 'settings') {
    const info = app.saveInfo || {};
    const set = (key, text) => {
      const el = document.querySelector(`#right-panel [data-live="${key}"]`);
      if (el) el.textContent = text;
    };
    set('save-last', info.lastSavedText || '아직 없음');
    set('save-mode', info.storage || 'IndexedDB');
    set('save-size', info.saveSizeText || '-');
    set('save-current', info.currentSizeText || '-');
    set('save-usage', `${info.usageText || '-'} / ${info.quotaText || '-'}`);
    if (app.adaptive) {
      set('quality-ema', `${app.adaptive.ema.toFixed(1)} ms`);
      set('quality-changes', String(app.adaptive.changes));
      set('quality-reason', app.adaptive.lastChangeReason || '-');
    }
  }
}
