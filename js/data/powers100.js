/*
 * 《신의 권능 100가지》 — 10개 카테고리 × 10가지 = 100개
 * 모든 권능은 실제 world 데이터를 변경하고 history(역사)에 기록합니다.
 * 일부 권능은 world.meta.vfx 플래그를 켜서 earthScene 의 3D 시각 효과로 나타납니다.
 */
import {
  WEATHER_TYPES, WEATHER_KEYS, SEASONS, GOVERNMENTS, GOVERNMENT_KEYS, SCIENCE_FIELDS, JOBS
} from '../compat/v2core.js';
import { rand, randInt, randFloat, randPick, randChance, clamp, round } from '../compat/v2core.js';
import { secondsToParts, DAY } from '../compat/v2core.js';
import { logEvent } from '../compat/v2core.js';
import { findHuman, findCity, findCountry, addMemory, linkRelationship, socialStatusFor, createNotableHuman } from '../compat/helpers.js';
import { capitalOf, createCountryAt, createCityAt, ensureLeader, updateEconomyDerived } from '../compat/helpers.js';
import { shiftDevotion, recomputeFaith, createOrgForCountry } from '../compat/helpers.js';
import { computeAverageLevel, eraForAverage, eraLabel } from '../compat/helpers.js';
import { getRelation, activeWars, makePeace, recomputeTradeBonuses, refreshAtWar, relationKey } from '../compat/helpers.js';
import * as Powers from '../compat/powers.js';
import { ensureRelationsForCountry } from '../compat/helpers.js';

/* ── 공용 헬퍼 ─────────────────────────────────────────── */
function yearOf(world) { return secondsToParts(world.clock.totalSeconds).year; }

function pickCity(world, target) {
  if (target) {
    if (target.kind === 'city') { const c = findCity(world, target.id); if (c) return c; }
    if (target.kind === 'country') { const c = capitalOf(world, findCountry(world, target.id)); if (c) return c; }
    if (target.kind === 'human') { const h = findHuman(world, target.id); const c = h ? findCity(world, h.cityId) : null; if (c) return c; }
  }
  return (world.cities || [])[0] || null;
}
function pickCountry(world, target) {
  if (target) {
    if (target.kind === 'country') { const c = findCountry(world, target.id); if (c) return c; }
    if (target.kind === 'city') { const city = findCity(world, target.id); const c = city && city.countryId ? findCountry(world, city.countryId) : null; if (c) return c; }
    if (target.kind === 'human') { const h = findHuman(world, target.id); const c = h && h.countryId ? findCountry(world, h.countryId) : null; if (c) return c; }
  }
  return (world.countries || [])[0] || null;
}
function pickHuman(world, target, { aliveOnly = true } = {}) {
  if (target && target.kind === 'human') { const h = findHuman(world, target.id); if (h) return h; }
  if (target && (target.kind === 'city' || target.kind === 'country')) {
    const cityIds = new Set(Powers.targetCities(world, target).map((c) => c.id));
    const h = (world.humans || []).find((x) => x.alive && cityIds.has(x.cityId));
    if (h) return h;
  }
  return (world.humans || []).find((h) => (!aliveOnly || h.alive)) || (world.humans || [])[0] || null;
}
function vfx(world, patch) {
  world.meta = world.meta || {};
  world.meta.vfx = Object.assign({}, world.meta.vfx || {}, patch);
  return world.meta.vfx;
}
function record(world, label, detail, targetName = '', opts = {}) {
  world.stats.interventions = (world.stats.interventions || 0) + 1;
  world.interventions = world.interventions || [];
  world.interventions.push({
    id: world.stats.interventions, totalSeconds: world.clock.totalSeconds,
    type: opts.type || 'power100', label, targetId: opts.targetId || null, targetName, detail
  });
  if (world.interventions.length > 150) world.interventions.shift();
  const hist = logEvent(world, {
    type: opts.histType || 'intervention', title: `${label}${targetName ? ' — ' + targetName : ''}`,
    text: detail, cityId: opts.cityId || null, countryId: opts.countryId || null,
    humanId: opts.humanId || null, place: targetName || '전 세계', importance: opts.importance || 4
  });
  return hist;
}
function everyone(world) { return (world.humans || []).filter((h) => h.alive); }
function allCountries(world) { return world.countries || []; }
function recomputeScience(world) {
  const s = world.science;
  if (!s || !s.fields) return;
  s.avgLevel = computeAverageLevel(s);
  const newEra = eraForAverage(s.avgLevel);
  if (newEra !== s.era) {
    const old = s.era;
    s.era = newEra; s.lastEraChange = world.clock.totalSeconds;
    logEvent(world, { type: 'milestone', title: `시대 전환: ${eraLabel(old)} → ${eraLabel(newEra)}`, text: `세계가 ${eraLabel(newEra)}에 진입했다.`, place: '전 세계', importance: 4 });
  }
  for (const c of allCountries(world)) c.techLevel = round(clamp(s.avgLevel + (c.techOffset || 0), 0, 100), 1);
}
function reviveFallenCountry(world) {
  const fallen = (world.meta.fallenCountries || []);
  if (!fallen.length) return null;
  const saved = fallen.pop();
  const country = Object.assign({}, saved, { origin: saved.origin || 'real-ref', atWar: false, warDamage: 0, civilWar: null });
  country.capitalCityId = null;
  world.countries.push(country);
  const capName = saved.capitalName || (saved.name + ' 수도');
  const city = createCityAt(world, {
    lat: country.center.lat, lon: country.center.lon, name: capName, countryId: country.id,
    population: Math.max(20000, Math.round((saved.population || 100000) * 0.3))
  });
  if (city && city.city) { country.capitalCityId = city.city.id; city.city.isCapital = true; }
  ensureLeader(world, country, { silent: true });
  createOrgForCountry(world, country, { silent: true });
  ensureRelationsForCountry(world, country.id);
  return country;
}

/* ── 100가지 정의 ─────────────────────────────────────── */
const P = [];
function def(n, category, name, desc, keywords, execute) {
  P.push({ n, category, name, desc, keywords, execute });
}

/* ── 1. 창조와 생명 (1~10) ─────────────────────────────── */
def(1, '창조와 생명', '인간 창조', '대상 도시에 새로운 인간 한 명을 창조합니다.', ['권능1', '인간 창조'], (w, t) => {
  const c = pickCity(w, t);
  const r = Powers.powerCreateHuman(w, { cityId: c.id });
  return { ok: r.ok, message: r.message, select: r.select };
});
def(2, '창조와 생명', '동물 종족 창조', '대상 도시 주변에 새로운 동물 무리를 창조합니다.', ['권능2', '동물 종족', '동물 창조'], (w, t) => {
  const c = pickCity(w, t);
  const r = Powers.powerCreateAnimal(w, { cityId: c.id });
  return { ok: r.ok, message: r.message };
});
def(3, '창조와 생명', '식물 창조', '대상 도시 주변에 새로운 식물 숲을 창조합니다.', ['권능3', '식물 창조'], (w, t) => {
  const c = pickCity(w, t);
  const r = Powers.powerCreatePlant(w, { cityId: c.id });
  return { ok: r.ok, message: r.message };
});
def(4, '창조와 생명', '무인도 생태계 창조', '바다 위 무인도에 섬·동물·식물 생태계를 한꺼번에 만듭니다.', ['권능4', '무인도 생태계', '생태계 창조'], (w) => {
  const island = Powers.powerCreateIsland(w, { lat: randFloat(w, -30, 30), lon: randFloat(w, -150, 150) });
  const a = Powers.powerCreateAnimal(w, { lat: island.feature.lat, lon: island.feature.lon });
  const p = Powers.powerCreatePlant(w, { lat: island.feature.lat, lon: island.feature.lon });
  return { ok: island.ok && a.ok && p.ok, message: `🏝 무인도 ${island.feature.name}에 동물과 식물이 어우러진 생태계가 탄생했습니다.`, select: { kind: 'feature', id: island.feature.id } };
});
def(5, '창조와 생명', '새 대륙 창조', '거대한 새 대륙을 바다에 솟아오르게 합니다.', ['권능5', '새 대륙', '대륙 창조'], (w) => {
  const lat = randFloat(w, -40, 40); const lon = randFloat(w, -140, 140);
  const r = Powers.powerCreateIsland(w, { lat, lon, name: '신의 대륙' });
  r.feature.radiusKm = 1800; r.feature.type = 'island';
  const c = Powers.powerCreateCountry(w, { lat, lon, name: '대륙 연방', cityName: '신의 수도' });
  logEvent(w, { type: 'creation', title: '🌍 새 대륙 탄생', text: `바다 위에 거대한 대륙이 솟아오르고 ${c.ok ? c.country.name : '새 문명'}이(가) 세워졌다.`, place: '신의 대륙', importance: 5 });
  return { ok: r.ok, message: '🌍 거대한 새 대륙이 솟아오르고 그 위에 국가가 세워졌습니다!', select: r.feature ? { kind: 'feature', id: r.feature.id } : null };
});
def(6, '창조와 생명', '거대한 섬 창조', '대상 해역에 거대한 섬을 솟아오르게 합니다.', ['권능6', '거대한 섬'], (w, t) => {
  const c = pickCity(w, t);
  const r = Powers.powerCreateIsland(w, { cityId: c.id, name: '거대 섬' });
  r.feature.radiusKm = 900;
  return { ok: r.ok, message: `🏝 ${c.name} 근해에 거대한 섬 ${r.feature.name}이(가) 솟아올랐습니다.`, select: { kind: 'feature', id: r.feature.id } };
});
def(7, '창조와 생명', '국가 창조', '대상 지역에 수도·지도자·교단을 갖춘 새 국가를 세웁니다.', ['권능7', '국가 창조', '나라 창조'], (w, t) => {
  const c = pickCity(w, t);
  const r = Powers.powerCreateCountry(w, { lat: clamp(c.lat + randFloat(w, -3, 3), -60, 60), lon: c.lon + randFloat(w, -3, 3) });
  return { ok: r.ok, message: r.message, select: r.select };
});
def(8, '창조와 생명', '도시 창조', '대상 위치에 새 도시를 창조합니다.', ['권능8', '도시 창조'], (w, t) => {
  const c = pickCity(w, t);
  const r = Powers.powerCreateCity(w, { lat: clamp(c.lat + randFloat(w, -2, 2), -60, 60), lon: c.lon + randFloat(w, -2, 2) });
  return { ok: r.ok, message: r.message, select: r.select };
});
def(9, '창조와 생명', '새 언어 부여', '대상 국가 백성에게 신의 언어를 심어줍니다.', ['권능9', '새 언어'], (w, t) => {
  const k = pickCountry(w, t);
  k.language = `신의 언어 (${k.name})`;
  k.culture = `${k.culture || ''} · 신의 언어 문화`.trim();
  for (const h of w.humans || []) if (h.alive && h.countryId === k.id) addMemory(h, yearOf(w), '신이 내려준 새로운 언어를 배웠다');
  const detail = `${k.name}의 백성이 신의 언어를 받아들여 하나의 말로 소통하게 되었다.`;
  logEvent(w, { type: 'intervention', title: `🗣 새 언어 부여 — ${k.name}`, text: detail, countryId: k.id, place: k.name, importance: 3 });
  return { ok: true, message: `🗣 ${detail}`, select: { kind: 'country', id: k.id } };
});
def(10, '창조와 생명', '새 지적 생명체 창조', '대상 도시에 최고 지능의 새로운 지적 생명체를 창조합니다.', ['권능10', '새 지적 생명체', '지적 생명체'], (w, t) => {
  const c = pickCity(w, t);
  const made = [];
  for (let i = 0; i < 3; i++) {
    const h = createNotableHuman(w, { cityId: c.id, age: 22, job: '학자', force: true, createdBy: 'god', silent: true, intelligence: 100, memory: '신이 창조한 새로운 지적 생명체다' });
    if (h) { h.specialRole = '지적 생명체'; h.specialIcon = '🌟'; h.intelligence = 100; h.talents = ['학문', '발명', '기도']; made.push(h); }
  }
  const detail = `${c.name}에 새로운 지적 생명체 ${made.length}명(지능 100)이 탄생했다: ${made.map((m) => m.name).join(', ')}.`;
  logEvent(w, { type: 'creation', title: `🌟 새 지적 생명체 창조 — ${c.name}`, text: detail, cityId: c.id, countryId: c.countryId, humanIds: made.map((m) => m.id), place: c.name, importance: 5 });
  return { ok: made.length > 0, message: `🌟 ${detail}`, select: made[0] ? { kind: 'human', id: made[0].id } : null };
});

/* ── 2. 인간 조작 (11~20) ──────────────────────────────── */
def(11, '인간 조작', '왕으로 만들기', '선택한 인간을 해당 국가의 지도자 자리에 앉힙니다.', ['권능11', '왕으로', '지도자로 만들어'], (w, t) => {
  const h = pickHuman(w, t); const k = h ? findCountry(w, h.countryId) : null;
  if (!h || !k) return { ok: false, message: '지도자로 만들 인물과 국가가 없습니다' };
  if (k.leaderId && k.leaderId !== h.id) { const old = findHuman(w, k.leaderId); if (old) { old.isLeader = false; addMemory(old, yearOf(w), `${h.name}에게 지도자 자리를 내주었다`); } }
  h.isLeader = true; h.job = '정치인'; h.socialStatus = '지도자'; h.fame = Math.max(h.fame || 0, 90); k.leaderId = h.id;
  addMemory(h, yearOf(w), `${k.name}의 왕(지도자)으로 즉위했다`);
  const detail = `${h.name}이(가) ${k.name}의 왕으로 즉위했다.`;
  logEvent(w, { type: 'human', title: `👑 ${h.name}, ${k.name}의 왕으로 즉위`, text: detail, countryId: k.id, humanId: h.id, place: k.name, importance: 4 });
  return { ok: true, message: `👑 ${detail}`, select: { kind: 'human', id: h.id } };
});
def(12, '인간 조작', '거지에게 재산', '가난한 인간에게 막대한 재산을 내립니다.', ['권능12', '거지에게 재산', '거지 부자'], (w, t) => {
  const h = pickHuman(w, t);
  const amount = 1000000;
  h.wealth = Math.round((h.wealth || 0) + amount);
  h.mood = clamp((h.mood || 50) + 20, 0, 100);
  h.socialStatus = socialStatusFor(h.job, h.wealth, h.isLeader);
  addMemory(h, yearOf(w), `신이 $${amount.toLocaleString()}의 재산을 내렸다`);
  const detail = `가난했던 ${h.name}이(가) 하루아침에 $${amount.toLocaleString()}의 부자가 되었다.`;
  logEvent(w, { type: 'intervention', title: `💰 거지에게 재산 — ${h.name}`, text: detail, humanId: h.id, place: h.name, importance: 3 });
  return { ok: true, message: `💰 ${detail}`, select: { kind: 'human', id: h.id } };
});
def(13, '인간 조작', '천재 지능', '선택한 인간의 지능을 100으로 끌어올립니다.', ['권능13', '천재 지능', '지능 100'], (w, t) => {
  const h = pickHuman(w, t);
  h.intelligence = 100;
  if (!h.talents.includes('학문')) h.talents.push('학문');
  addMemory(h, yearOf(w), '신이 지혜를 내려 천재가 되었다');
  const detail = `${h.name}의 지능이 100이 되어 천재로 깨어났다.`;
  logEvent(w, { type: 'intervention', title: `🧠 천재 지능 — ${h.name}`, text: detail, humanId: h.id, place: h.name, importance: 3 });
  return { ok: true, message: `🧠 ${detail}`, select: { kind: 'human', id: h.id } };
});
def(14, '인간 조작', '불멸', '선택한 인간에게 불멸을 부여합니다 (죽지 않음).', ['권능14', '불멸'], (w, t) => {
  const h = pickHuman(w, t);
  h.immortal = true; h.health = 100;
  addMemory(h, yearOf(w), '신이 불멸의 몸을 내렸다');
  const detail = `${h.name}이(가) 불멸의 존재가 되었다. 시간이 흘러도 죽지 않는다.`;
  logEvent(w, { type: 'intervention', title: `♾ 불멸 — ${h.name}`, text: detail, humanId: h.id, place: h.name, importance: 4 });
  return { ok: true, message: `♾ ${detail}`, select: { kind: 'human', id: h.id } };
});
def(15, '인간 조작', '부활', '죽은 인간을 다시 살려냅니다.', ['권능15', '부활'], (w, t) => {
  const dead = (t && t.kind === 'human') ? findHuman(w, t.id) : (w.humans || []).find((h) => !h.alive);
  if (!dead) return { ok: false, message: '부활시킬 사망자가 없습니다' };
  const r = Powers.powerReviveHuman(w, dead.id);
  return { ok: r.ok, message: r.message, select: { kind: 'human', id: dead.id } };
});
def(16, '인간 조작', '운명적 만남', '선택한 인간에게 운명의 짝을 맺어줍니다 (호감도 85, 결혼 가능).', ['권능16', '운명적 만남', '운명의 짝'], (w, t) => {
  const h = pickHuman(w, t);
  const other = (w.humans || []).find((o) => o.alive && o.id !== h.id && o.cityId === h.cityId) || (w.humans || []).find((o) => o.alive && o.id !== h.id);
  if (!other) return { ok: false, message: '만나게 할 상대가 없습니다' };
  linkRelationship(w, h, other, 'friend', 85);
  if (!h.family.spouseId && !other.family.spouseId) {
    h.family.spouseId = other.id; other.family.spouseId = h.id;
    h.family.spouseName = other.name; other.family.spouseName = h.name;
    h.relationships[other.id].type = '배우자'; other.relationships[h.id].type = '배우자';
  }
  addMemory(h, yearOf(w), `운명적인 만남으로 ${other.name}과(와) 이어졌다`);
  addMemory(other, yearOf(w), `운명적인 만남으로 ${h.name}과(와) 이어졌다`);
  const detail = `${h.name}과(와) ${other.name}이(가) 운명적으로 만나 깊이 사랑하게 되었다.`;
  logEvent(w, { type: 'human', title: `💞 운명적 만남 — ${h.name} ♥ ${other.name}`, text: detail, humanIds: [h.id, other.id], place: h.name, importance: 3 });
  return { ok: true, message: `💞 ${detail}`, select: { kind: 'human', id: h.id } };
});
def(17, '인간 조작', '적대 화해', '선택한 인간과 라이벌들의 갈등을 풀어줍니다.', ['권능17', '적대 화해', '화해시켜'], (w, t) => {
  const h = pickHuman(w, t);
  let count = 0;
  for (const rid of (h.rivals || []).slice()) {
    const r = findHuman(w, rid); if (!r) continue;
    linkRelationship(w, h, r, 'friend', 25);
    h.rivals = h.rivals.filter((x) => x !== rid); r.rivals = r.rivals.filter((x) => x !== h.id);
    if (!h.friends.includes(rid)) h.friends.push(rid);
    if (!r.friends.includes(h.id)) r.friends.push(h.id);
    count++;
  }
  h.personality.친화성 = clamp((h.personality.친화성 || 50) + 20, 0, 100);
  addMemory(h, yearOf(w), '신의 중재로 적대하던 이들과 화해했다');
  const detail = `${h.name}이(가) ${count}명의 적대자와 화해하고 마음을 열었다.`;
  logEvent(w, { type: 'intervention', title: `🤝 적대 화해 — ${h.name}`, text: detail, humanId: h.id, place: h.name, importance: 3 });
  return { ok: true, message: `🤝 ${detail}`, select: { kind: 'human', id: h.id } };
});
def(18, '인간 조작', '기억 수정', '선택한 인간의 기억을 다시 씁니다.', ['권능18', '기억 수정'], (w, t, arg) => {
  const h = pickHuman(w, t);
  const text = (arg && String(arg).trim()) || '신이 기억을 다시 썼다';
  const r = Powers.powerChangeMemory(w, h.id, text);
  return { ok: r.ok, message: r.message, select: { kind: 'human', id: h.id } };
});
def(19, '인간 조작', '나이 변경', '선택한 인간의 나이를 바꿉니다.', ['권능19', '나이 변경'], (w, t, arg) => {
  const h = pickHuman(w, t);
  const age = Number(arg) >= 0 ? Number(arg) : 20;
  const r = Powers.powerChangeAge(w, h.id, age);
  return { ok: r.ok, message: r.message, select: { kind: 'human', id: h.id } };
});
def(20, '인간 조작', '인생 관찰', '선택한 인간의 인생을 인간 시점으로 직접 따라가 봅니다.', ['권능20', '인생 관찰'], (w, t) => {
  const h = pickHuman(w, t);
  if (!h) return { ok: false, message: '관찰할 인간이 없습니다' };
  const detail = `신이 ${h.name}의 인생을 가까이 들여다보기 시작했다.`;
  logEvent(w, { type: 'intervention', title: `👁 인생 관찰 — ${h.name}`, text: detail, humanId: h.id, place: h.name, importance: 2 });
  return { ok: true, message: `👁 ${h.name}의 시점으로 들어갑니다…`, observeHumanId: h.id };
});

/* ── 3. 자연과 지구 (21~30) ────────────────────────────── */
def(21, '자연과 지구', '계절 변경', '세계의 계절을 바꿉니다.', ['권능21', '계절 변경'], (w, t, arg) => {
  const key = SEASONS[arg] ? arg : randPick(w, ['spring', 'summer', 'autumn', 'winter']);
  const r = Powers.powerSetSeason(w, key);
  return { ok: r.ok, message: r.message };
});
def(22, '자연과 지구', '사막을 숲으로', '대상 도시의 사막을 울창한 숲으로 바꿉니다.', ['권능22', '사막을 숲', '사막 숲'], (w, t) => {
  const c = pickCity(w, t);
  c.biome = 'temperate';
  c.weather = 'clear';
  const p = Powers.powerCreatePlant(w, { cityId: c.id, species: '신의 숲' });
  const detail = `${c.name}의 메마른 사막이 초록빛 숲으로 변했다.`;
  logEvent(w, { type: 'intervention', title: `🌳 사막을 숲으로 — ${c.name}`, text: detail, cityId: c.id, countryId: c.countryId, place: c.name, importance: 3 });
  return { ok: p.ok, message: `🌳 ${detail}`, select: { kind: 'city', id: c.id } };
});
def(23, '자연과 지구', '바다를 육지로', '바다를 메워 새로운 육지를 만듭니다.', ['권능23', '바다를 육지', '메마른 바다', '바다 메워'], (w, t) => {
  const sea = (w.features || []).find((f) => f.type === 'sea');
  if (sea) { w.features = w.features.filter((f) => f.id !== sea.id); }
  const c = pickCity(w, t);
  c.population = Math.round(c.population * 1.05);
  const detail = sea ? `${sea.name}이(가) 육지로 바뀌어 새로운 땅이 드러났다.` : `대상 해역이 육지로 바뀌었다.`;
  logEvent(w, { type: 'intervention', title: `🏞 바다를 육지로`, text: detail, cityId: c.id, countryId: c.countryId, place: c.name, importance: 3 });
  return { ok: true, message: `🏞 ${detail}` };
});
def(24, '자연과 지구', '산맥 창조', '대상 도시 근처에 웅장한 산맥을 솟아오르게 합니다.', ['권능24', '산맥 창조'], (w, t) => {
  const c = pickCity(w, t);
  const r = Powers.powerCreateMountain(w, { cityId: c.id });
  return { ok: r.ok, message: r.message };
});
def(25, '자연과 지구', '밤 없애기', '태양을 고정해 영원한 낮(24시간)을 만듭니다.', ['권능25', '밤 없애', '영원한 낮'], (w) => {
  w.earth.noNight = true;
  w.earth.sunLon = 0;
  const detail = `태양이 하늘에 고정되어 세계에 영원한 낮이 찾아왔다.`;
  logEvent(w, { type: 'intervention', title: `☀️ 밤 없애기 — 영원한 낮`, text: detail, place: '전 세계', importance: 4 });
  return { ok: true, message: `☀️ ${detail}` };
});
def(26, '자연과 지구', '전 세계 오로라', '지구 전역 하늘에 신비로운 오로라를 띄웁니다.', ['권능26', '전 세계 오로라', '오로라'], (w) => {
  vfx(w, { aurora: true });
  for (const h of everyone(w)) { h.mood = clamp((h.mood || 50) + 6, 0, 100); }
  const detail = `하늘 전체에 신비로운 초록·보라빛 오로라가 춤을 추기 시작했다.`;
  logEvent(w, { type: 'intervention', title: `🌌 전 세계 오로라`, text: detail, place: '전 세계', importance: 4 });
  return { ok: true, message: `🌌 ${detail}`, vfx: { aurora: true } };
});
def(27, '자연과 지구', '도시 날씨 조작', '대상 도시의 날씨를 바꿉니다.', ['권능27', '도시 날씨'], (w, t, arg) => {
  const c = pickCity(w, t);
  const key = WEATHER_TYPES[arg] ? arg : randPick(w, WEATHER_KEYS);
  const r = Powers.powerSetWeather(w, c.id, key);
  return { ok: r.ok, message: r.message, vfx: [{ type: key === 'storm' ? 'lightning' : key === 'typhoon' ? 'flood' : key === 'rain' ? 'flood' : key === 'snow' ? 'plague' : 'lightning', lat: c.lat, lon: c.lon, cityId: c.id }] };
});
def(28, '자연과 지구', '멸종 동식물 복원', '사라졌던 동물과 식물을 다시 세상에 불러냅니다.', ['권능28', '멸종 동식물', '멸종 복원'], (w, t) => {
  const c = pickCity(w, t);
  const a = Powers.powerCreateAnimal(w, { cityId: c.id, species: '매머드' });
  const p = Powers.powerCreatePlant(w, { cityId: c.id, species: '고대 양치식물' });
  const detail = `${c.name}에 멸종했던 매머드와 고대 식물들이 다시 등장했다.`;
  logEvent(w, { type: 'intervention', title: `🦣 멸종 동식물 복원`, text: detail, cityId: c.id, countryId: c.countryId, place: c.name, importance: 3 });
  return { ok: a.ok && p.ok, message: `🦣 ${detail}` };
});
def(29, '자연과 지구', '중력 변경', '세계의 중력을 바꿉니다.', ['권능29', '중력 변경'], (w, t, arg) => {
  const v = Number(arg) > 0 ? Number(arg) : 3.71;
  const r = Powers.powerSetGravity(w, v);
  return { ok: r.ok, message: r.message };
});
def(30, '자연과 지구', '자전 속도 조절', '지구의 자전 속도를 바꿉니다 (기본 2배).', ['권능30', '자전 속도'], (w, t, arg) => {
  const f = clamp(Number(arg) || 2, 0.1, 20);
  w.earth.rotationSpeed = f;
  const detail = `지구의 자전 속도가 ${f}배로 바뀌었다. 낮과 밤이 더 빠르게 흐른다.`;
  logEvent(w, { type: 'intervention', title: `🌍 자전 속도 ${f}배`, text: detail, place: '지구', importance: 3 });
  return { ok: true, message: `🌍 ${detail}` };
});

/* ── 4. 국가와 정치 (31~40) ────────────────────────────── */
def(31, '국가와 정치', '시민을 지도자로', '평범한 시민을 국가의 지도자로 만듭니다.', ['권능31', '시민을 지도자', '시민 지도자'], (w, t) => {
  const h = pickHuman(w, t); const k = h ? findCountry(w, h.countryId) : null;
  if (!h || !k) return { ok: false, message: '지도자로 만들 인물이 없습니다' };
  if (k.leaderId && k.leaderId !== h.id) { const old = findHuman(w, k.leaderId); if (old) old.isLeader = false; }
  h.isLeader = true; h.job = '정치인'; h.socialStatus = '지도자'; k.leaderId = h.id; k.stability = clamp((k.stability || 50) + 5, 1, 100);
  addMemory(h, yearOf(w), `${k.name}의 지도자가 되었다`);
  const detail = `평범한 시민이던 ${h.name}이(가) ${k.name}의 지도자가 되었다.`;
  logEvent(w, { type: 'human', title: `🏛 ${h.name}, ${k.name} 지도자 취임`, text: detail, countryId: k.id, humanId: h.id, place: k.name, importance: 4 });
  return { ok: true, message: `🏛 ${detail}`, select: { kind: 'human', id: h.id } };
});
def(32, '국가와 정치', '정부 체제 변경', '대상 국가의 정부 형태를 바꿉니다.', ['권능32', '정부 체제'], (w, t, arg) => {
  const k = pickCountry(w, t);
  const gov = GOVERNMENTS[arg] ? arg : randPick(w, GOVERNMENT_KEYS.filter((g) => g !== k.government && g !== 'council'));
  const old = k.government; k.government = gov;
  const detail = `${k.name}의 정부 형태가 ${GOVERNMENTS[old].label}에서 ${GOVERNMENTS[gov].label}(으)로 바뀌었다.`;
  logEvent(w, { type: 'intervention', title: `🏛 정부 체제 변경 — ${k.name}`, text: detail, countryId: k.id, place: k.name, importance: 4 });
  return { ok: true, message: `🏛 ${detail}`, select: { kind: 'country', id: k.id } };
});
def(33, '국가와 정치', '국경 재설정', '대상 국가의 영토 반경을 넓히거나 좁힙니다.', ['권능33', '국경 재설정'], (w, t, arg) => {
  const k = pickCountry(w, t);
  const factor = Number(arg) > 0 ? Number(arg) : 1.5;
  k.territoryRadiusKm = round(clamp((k.territoryRadiusKm || 800) * factor, 100, 6000), 0);
  const detail = `${k.name}의 국경이 다시 그어져 영토 반경이 약 ${k.territoryRadiusKm}km가 되었다.`;
  logEvent(w, { type: 'intervention', title: `🗺 국경 재설정 — ${k.name}`, text: detail, countryId: k.id, place: k.name, importance: 3 });
  return { ok: true, message: `🗺 ${detail}`, select: { kind: 'country', id: k.id } };
});
def(34, '국가와 정치', '동맹 체결', '대상 국가를 다른 강대국과 동맹으로 묶습니다.', ['권능34', '동맹 체결'], (w, t) => {
  const k = pickCountry(w, t);
  const other = (w.countries || []).filter((c) => c.id !== k.id && getRelation(w, k.id, c.id) && getRelation(w, k.id, c.id).status !== 'war')
    .sort((a, b) => (b.military || 0) - (a.military || 0))[0];
  if (!other) return { ok: false, message: '동맹을 맺을 국가가 없습니다' };
  const r = Powers.powerMakeAlliance(w, k.id, other.id);
  return { ok: r.ok, message: r.message };
});
def(35, '국가와 정치', '정상 화해', '대상 국가의 모든 적대·전쟁 관계를 평화로 되돌립니다.', ['권능35', '정상 화해'], (w, t) => {
  const k = pickCountry(w, t);
  let count = 0;
  for (const rel of Object.values(w.diplomacy.relations || {})) {
    if (rel.a !== k.id && rel.b !== k.id) continue;
    const otherId = rel.a === k.id ? rel.b : rel.a;
    if (rel.status === 'war') { makePeace(w, k.id, otherId, { silent: true }); count++; }
    else if (rel.status === 'hostile' || rel.status === 'truce') { rel.status = 'peace'; rel.opinion = Math.max(rel.opinion, 20); count++; }
  }
  recomputeTradeBonuses(w); refreshAtWar(w);
  const detail = `${k.name}이(가) 주변국들과 모두 화해해 평화를 되찾았다. (${count}개국)`;
  logEvent(w, { type: 'diplomacy', title: `🤝 정상 화해 — ${k.name}`, text: detail, countryId: k.id, place: k.name, importance: 4 });
  return { ok: true, message: `🤝 ${detail}`, select: { kind: 'country', id: k.id } };
});
def(36, '국가와 정치', '신규 독립', '대상 국가의 한 도시를 떼어내 새로운 나라로 독립시킵니다.', ['권능36', '신규 독립', '독립시켜'], (w, t) => {
  const k = pickCountry(w, t);
  const cities = (w.cities || []).filter((c) => c.countryId === k.id && !c.isCapital);
  if (!cities.length) return { ok: false, message: `${k.name}에는 독립시킬 비수도 도시가 없습니다` };
  const city = cities[0];
  const res = createCountryAt(w, { lat: city.lat, lon: city.lon, name: `${city.name} 공화국`, cityName: city.name, population: city.population });
  const old = findCountry(w, k.id);
  if (old) old.population = Math.max(1000, old.population - city.population);
  const nc = res.country;
  nc.population += city.population;
  if (res.city && city.id !== res.city.id) {
    /* 기존 도시를 새 국가로 이관 */
    city.countryId = nc.id;
    nc.capitalCityId = city.id; city.isCapital = true;
    res.city.countryId = nc.id;
  }
  w.cities = (w.cities || []).filter((c) => c.id !== res.city.id || c.id === city.id);
  const detail = `${k.name}의 ${city.name}이(가) 독립해 새로운 국가 ${nc.name}이(가) 세워졌다.`;
  logEvent(w, { type: 'country', title: `🏳 신규 독립 — ${nc.name}`, text: detail, countryId: nc.id, place: city.name, importance: 4 });
  return { ok: true, message: `🏳 ${detail}`, select: { kind: 'country', id: nc.id } };
});
def(37, '국가와 정치', '멸망 국가 부활', '역사 속으로 사라진 국가를 되살립니다.', ['권능37', '멸망 국가 부활', '국가 부활'], (w) => {
  const country = reviveFallenCountry(w);
  if (!country) return { ok: false, message: '되살릴 멸망 국가 기록이 없습니다 (국가를 먼저 멸망시켜 보세요)' };
  const detail = `멸망했던 ${country.name}이(가) 역사 속에서 되살아났다!`;
  logEvent(w, { type: 'country', title: `🏳 멸망 국가 부활 — ${country.name}`, text: detail, countryId: country.id, place: country.name, importance: 5 });
  return { ok: true, message: `🏳 ${detail}`, select: { kind: 'country', id: country.id } };
});
def(38, '국가와 정치', '세계 단일 국가 통합', '전 세계 모든 나라를 하나의 거대한 나라로 통합합니다.', ['권능38', '세계 단일 국가', '단일 국가', '세계 통합'], (w) => {
  const list = (w.countries || []).slice();
  if (list.length <= 1) return { ok: false, message: '이미 단일 국가입니다' };
  const main = list.slice().sort((a, b) => b.population - a.population)[0];
  for (const c of list) {
    if (c.id === main.id) continue;
    main.population += c.population || 0;
    main.economy.gdp = round(main.economy.gdp + c.economy.gdp, 2);
    main.economy.treasury = round(main.economy.treasury + c.economy.treasury, 2);
    main.military = clamp((main.military || 0) + (c.military || 0) * 0.5, 0, 200);
    for (const city of w.cities || []) if (city.countryId === c.id) { city.countryId = main.id; city.isCapital = false; }
    for (const h of w.humans || []) if (h.countryId === c.id) h.countryId = main.id;
    for (const org of w.religion.orgs || []) if (org.countryId === c.id) org.countryId = main.id;
  }
  main.capitalCityId = main.capitalCityId || (w.cities.find((c) => c.countryId === main.id) || {}).id;
  main.name = '통합 지구 제국'; main.flag = '🌍'; main.org = main.org; main.territoryRadiusKm = 6000;
  w.countries = [main];
  w.diplomacy.relations = {};
  const keepCities = (w.cities || []).filter((c) => c.countryId === main.id || !c.countryId);
  w.cities = keepCities;
  recomputeFaith(w); recomputeTradeBonuses(w); refreshAtWar(w);
  const detail = `전 세계 모든 나라가 ${main.name}(으)로 통합되었다! 인구 ${main.population.toLocaleString()}명의 단일 국가가 탄생했다.`;
  logEvent(w, { type: 'milestone', title: `🌍 세계 단일 국가 통합 — ${main.name}`, text: detail, countryId: main.id, place: '지구', importance: 5 });
  return { ok: true, message: `🌍 ${detail}`, select: { kind: 'country', id: main.id } };
});
def(39, '국가와 정치', '언어 통일', '전 세계 모든 나라의 언어를 하나로 통일합니다.', ['권능39', '언어 통일'], (w) => {
  for (const c of allCountries(w)) c.language = '세계 공용어';
  const detail = `전 세계 모든 나라가 하나의 언어 '세계 공용어'를 쓰게 되었다.`;
  logEvent(w, { type: 'intervention', title: `🗣 언어 통일`, text: detail, place: '전 세계', importance: 4 });
  return { ok: true, message: `🗣 ${detail}` };
});
def(40, '국가와 정치', '신의 계시', '전 세계 통치자들에게 신의 계시를 내립니다.', ['권능40', '신의 계시'], (w) => {
  for (const c of allCountries(w)) { c.devotion = clamp(round((c.devotion || 40) + 12, 1), 2, 99); }
  recomputeFaith(w);
  for (const h of everyone(w)) if (h.isLeader) addMemory(h, yearOf(w), '신의 계시를 직접 들었다');
  const detail = `전 세계 통치자들이 신의 계시를 받아 나라를 바르게 이끌기 시작했다. 신앙도 +12.`;
  logEvent(w, { type: 'religion', title: `📜 신의 계시`, text: detail, place: '전 세계', importance: 4 });
  return { ok: true, message: `📜 ${detail}` };
});

/* ── 5. 경제와 사회 (41~50) ────────────────────────────── */
def(41, '경제와 사회', '세계 최고 부국', '대상 국가를 세계 최고의 부국으로 만듭니다.', ['권능41', '세계 최고 부국', '부국'], (w, t) => {
  const k = pickCountry(w, t);
  k.economy.gdp = round(k.economy.gdp * 2.5, 2);
  k.economy.treasury = round(k.economy.treasury * 2 + k.economy.gdp * 0.2, 2);
  k.economy.gdpPerCapita = Math.round((k.economy.gdp * 1e9) / Math.max(1, k.population));
  k.stability = clamp((k.stability || 50) + 10, 1, 100);
  const detail = `${k.name}의 GDP가 ${k.economy.gdp}십억 달러로 치솟아 세계 최고 부국이 되었다.`;
  logEvent(w, { type: 'intervention', title: `💰 세계 최고 부국 — ${k.name}`, text: detail, countryId: k.id, place: k.name, importance: 4 });
  return { ok: true, message: `💰 ${detail}`, select: { kind: 'country', id: k.id } };
});
def(42, '경제와 사회', '화폐 통일', '전 세계 화폐를 하나로 통일합니다.', ['권능42', '화폐 통일'], (w) => {
  for (const c of allCountries(w)) { c.currency = 'GLC'; if (c.economy) c.economy.currency = 'GLC'; }
  const detail = `전 세계가 하나의 화폐 'GLC'를 사용하게 되었다.`;
  logEvent(w, { type: 'intervention', title: `💱 화폐 통일`, text: detail, place: '전 세계', importance: 4 });
  return { ok: true, message: `💱 ${detail}` };
});
def(43, '경제와 사회', '전 국민 기본 재산', '모든 국민에게 기본 재산 $10,000을 지급합니다.', ['권능43', '전 국민 기본 재산', '기본 재산'], (w) => {
  let n = 0;
  for (const h of everyone(w)) { h.wealth = Math.round((h.wealth || 0) + 10000); h.mood = clamp((h.mood || 50) + 10, 0, 100); n++; }
  const detail = `전 세계 ${n}명의 주요 인물에게 기본 재산 $10,000이 지급되었다.`;
  logEvent(w, { type: 'intervention', title: `💵 전 국민 기본 재산`, text: detail, place: '전 세계', importance: 4 });
  return { ok: true, message: `💵 ${detail}` };
});
def(44, '경제와 사회', '세계 경제 중심지', '대상 도시를 세계 경제의 중심지로 키웁니다.', ['권능44', '세계 경제 중심지', '경제 중심지'], (w, t) => {
  const c = pickCity(w, t); const k = c.countryId ? findCountry(w, c.countryId) : null;
  c.population = Math.round(c.population * 1.3);
  if (k) { k.economy.gdp = round(k.economy.gdp * 1.3, 2); k.economy.tradeVolume = round(k.economy.tradeVolume * 1.5, 2); updateEconomyDerived(k); }
  const detail = `${c.name}이(가) 세계 경제의 중심지로 떠올라 인구가 30% 늘고 교역이 폭증했다.`;
  logEvent(w, { type: 'intervention', title: `🏙 세계 경제 중심지 — ${c.name}`, text: detail, cityId: c.id, countryId: c.countryId, place: c.name, importance: 4 });
  return { ok: true, message: `🏙 ${detail}`, select: { kind: 'city', id: c.id } };
});
def(45, '경제와 사회', '새 산업 창출', '대상 국가에 새로운 산업을 일으킵니다.', ['권능45', '새 산업'], (w, t) => {
  const k = pickCountry(w, t);
  k.economy.industry = clamp(round((k.economy.industry || 50) + 15, 1), 0, 100);
  k.economy.gdp = round(k.economy.gdp * 1.1, 2);
  const detail = `${k.name}에 새로운 산업이 창출되어 산업 수준 +15, GDP +10%.`;
  logEvent(w, { type: 'intervention', title: `🏭 새 산업 창출 — ${k.name}`, text: detail, countryId: k.id, place: k.name, importance: 3 });
  return { ok: true, message: `🏭 ${detail}`, select: { kind: 'country', id: k.id } };
});
def(46, '경제와 사회', '경제 위기 구제', '위기에 빠진 나라들의 경제를 구제합니다.', ['권능46', '경제 위기 구제', '경제 구제'], (w, t) => {
  const list = t && t.kind === 'country' ? [findCountry(w, t.id)].filter(Boolean) : allCountries(w).filter((c) => (c.stability || 50) < 60 || (c.warDamage || 0) > 0.1).slice(0, 6);
  const targets = list.length ? list : allCountries(w).slice(0, 3);
  for (const k of targets) { k.economy.treasury = round(k.economy.treasury + k.economy.gdp * 0.2, 2); k.economy.gdp = round(k.economy.gdp * 1.05, 2); k.stability = clamp((k.stability || 50) + 15, 1, 100); k.warDamage = 0; }
  const detail = `${targets.map((x) => x.name).join(', ')}의 경제가 구제되어 국고가 채워지고 안정도가 회복되었다.`;
  logEvent(w, { type: 'intervention', title: `🛟 경제 위기 구제`, text: detail, place: '전 세계', importance: 4 });
  return { ok: true, message: `🛟 ${detail}` };
});
def(47, '경제와 사회', '빈곤 제거', '가난한 모든 이에게 최소 재산 $5,000을 보장합니다.', ['권능47', '빈곤 제거'], (w) => {
  let n = 0;
  for (const h of everyone(w)) { if ((h.wealth || 0) < 5000) { h.wealth = 5000; n++; } }
  const detail = `가난에 허덕이던 ${n}명이 최소 재산 $5,000을 보장받아 빈곤이 사라졌다.`;
  logEvent(w, { type: 'intervention', title: `🤲 빈곤 제거`, text: detail, place: '전 세계', importance: 4 });
  return { ok: true, message: `🤲 ${detail}` };
});
def(48, '경제와 사회', '새 직업 창조', '새로운 직업을 만들어 한 사람에게 부여합니다.', ['권능48', '새 직업'], (w, t, arg) => {
  const h = pickHuman(w, t);
  const jobName = (arg && String(arg).trim()) || '우주 여행가';
  h.job = jobName;
  w.meta.customJobs = Array.from(new Set([...(w.meta.customJobs || []), jobName]));
  h.wealth = Math.round((h.wealth || 0) + 500);
  addMemory(h, yearOf(w), `새로운 직업 '${jobName}'을(를) 얻었다`);
  const detail = `${h.name}이(가) 새로운 직업 '${jobName}'이(가) 되었다.`;
  logEvent(w, { type: 'intervention', title: `🧑‍🚀 새 직업 — ${jobName}`, text: detail, humanId: h.id, place: h.name, importance: 3 });
  return { ok: true, message: `🧑‍🚀 ${detail}`, select: { kind: 'human', id: h.id } };
});
def(49, '경제와 사회', '노동시간 변경', '세계의 하루 노동시간을 바꿉니다 (기본 6시간).', ['권능49', '노동시간'], (w, t, arg) => {
  const hours = clamp(Number(arg) || 6, 2, 16);
  w.meta.workHours = hours;
  for (const h of everyone(w)) { h.mood = clamp((h.mood || 50) + (hours <= 6 ? 6 : -5), 0, 100); }
  const detail = `세계의 하루 노동시간이 ${hours}시간으로 바뀌었다.`;
  logEvent(w, { type: 'intervention', title: `⏰ 노동시간 ${hours}시간`, text: detail, place: '전 세계', importance: 3 });
  return { ok: true, message: `⏰ ${detail}` };
});
def(50, '경제와 사회', '경제 지위 초기화', '대상 국가의 경제를 초기 상태로 되돌립니다.', ['권능50', '경제 지위 초기화', '경제 초기화'], (w, t) => {
  const k = pickCountry(w, t);
  const gdp = round(clamp((k.population || 1e6) / 1e6 * 1.4, 10, 3000), 1);
  k.economy.gdp = gdp;
  k.economy.treasury = round(gdp * 0.2, 2);
  k.economy.taxRate = 0.2; k.economy.unemployment = 0.05; k.economy.inflation = 0.02; k.economy.gini = 0.33;
  k.stability = 55; k.warDamage = 0;
  updateEconomyDerived(k);
  const detail = `${k.name}의 경제 지표가 초기 상태로 초기화되었다.`;
  logEvent(w, { type: 'intervention', title: `♻ 경제 지위 초기화 — ${k.name}`, text: detail, countryId: k.id, place: k.name, importance: 3 });
  return { ok: true, message: `♻ ${detail}`, select: { kind: 'country', id: k.id } };
});

/* ── 6. 종교와 신앙 (51~60) ────────────────────────────── */
def(51, '종교와 신앙', '새 종교 창시', '대상 국가에 새로운 종교 교단을 창시합니다.', ['권능51', '새 종교 창시', '종교 창시'], (w, t) => {
  const k = pickCountry(w, t);
  const name = `${k.name} 신교`;
  k.religionName = name;
  const org = { id: 'org_' + (w.religion.orgs.length + 1), countryId: k.id, name: `${name} 교단`, doctrine: '신의 말씀을 따르라', followers: Math.round(k.population * 0.6), influence: 40, reformCount: 0, leaderId: k.leaderId || null };
  w.religion.orgs.push(org);
  k.devotion = clamp(round((k.devotion || 40) + 10, 1), 2, 99);
  recomputeFaith(w);
  const detail = `${k.name}에 새로운 종교 '${name}'이(가) 창시되어 ${org.followers.toLocaleString()}명의 신도를 얻었다.`;
  logEvent(w, { type: 'religion', title: `⛪ 새 종교 창시 — ${name}`, text: detail, countryId: k.id, place: k.name, importance: 4 });
  return { ok: true, message: `⛪ ${detail}` };
});
def(52, '종교와 신앙', '전 세계 기적', '전 세계 모든 나라에 기적을 내려 신앙을 높입니다.', ['권능52', '전 세계 기적'], (w) => {
  for (const c of allCountries(w)) c.devotion = clamp(round((c.devotion || 40) + 15, 1), 2, 99);
  recomputeFaith(w);
  for (const h of everyone(w)) { h.mood = clamp((h.mood || 50) + 10, 0, 100); h.health = clamp(round(h.health + 5, 1), 1, 100); }
  const detail = `전 세계 곳곳에서 기적이 일어나 신앙도가 +15 상승하고 모두가 건강과 행복을 얻었다.`;
  logEvent(w, { type: 'religion', title: `✨ 전 세계 기적`, text: detail, place: '전 세계', importance: 5 });
  return { ok: true, message: `✨ ${detail}` };
});
def(53, '종교와 신앙', '인간에게 계시', '선택한 인간에게 직접 계시를 내립니다.', ['권능53', '인간에게 계시', '인간 계시'], (w, t) => {
  const h = pickHuman(w, t);
  h.belief = '신을 깊이 믿는다'; h.fame = (h.fame || 0) + 20;
  addMemory(h, yearOf(w), '신의 목소리를 직접 들었다');
  if (h.countryId) { shiftDevotion(w, h.countryId, 5); recomputeFaith(w); }
  const detail = `${h.name}이(가) 직접 신의 계시를 받아 세상에 전파하기 시작했다.`;
  logEvent(w, { type: 'religion', title: `📜 인간에게 계시 — ${h.name}`, text: detail, humanId: h.id, place: h.name, importance: 4 });
  return { ok: true, message: `📜 ${detail}`, select: { kind: 'human', id: h.id } };
});
def(54, '종교와 신앙', '무신앙 국가에 기적', '신앙이 가장 낮은 나라에 기적을 내립니다.', ['권능54', '무신앙 국가 기적', '무신앙 기적'], (w) => {
  const k = allCountries(w).slice().sort((a, b) => (a.devotion || 0) - (b.devotion || 0))[0];
  if (!k) return { ok: false, message: '국가가 없습니다' };
  k.devotion = clamp(round((k.devotion || 10) + 30, 1), 2, 99);
  k.religionName = k.religionName === '무종교' ? '신의 은총교' : k.religionName;
  recomputeFaith(w);
  const detail = `신앙이 없던 ${k.name}에 기적이 내려 신앙도가 +30 치솟았다.`;
  logEvent(w, { type: 'religion', title: `✨ 무신앙 국가 기적 — ${k.name}`, text: detail, countryId: k.id, place: k.name, importance: 4 });
  return { ok: true, message: `✨ ${detail}`, select: { kind: 'country', id: k.id } };
});
def(55, '종교와 신앙', '종교 지도자 탄생', '대상 도시에 예언자를 탄생시킵니다.', ['권능55', '종교 지도자 탄생', '예언자 탄생'], (w, t) => {
  const c = pickCity(w, t);
  const r = Powers.powerSpawnSpecial(w, { role: '예언자', cityId: c.id });
  return { ok: r.ok, message: r.message, select: r.select };
});
def(56, '종교와 신앙', '종교 공존', '모든 종교가 평화롭게 공존하게 합니다.', ['권능56', '종교 공존'], (w) => {
  for (const c of allCountries(w)) { c.religionName = '모든 종교 공존'; c.devotion = clamp(round((c.devotion || 40) + 5, 1), 2, 99); }
  recomputeFaith(w);
  const detail = `세계 모든 종교가 서로를 인정하며 공존을 선언했다.`;
  logEvent(w, { type: 'religion', title: `🕊 종교 공존`, text: detail, place: '전 세계', importance: 4 });
  return { ok: true, message: `🕊 ${detail}` };
});
def(57, '종교와 신앙', '무종교 문명', '대상 국가를 무종교 문명으로 만듭니다.', ['권능57', '무종교 문명', '무종교로'], (w, t) => {
  const k = pickCountry(w, t);
  k.religionName = '무종교'; k.devotion = 2;
  for (const org of w.religion.orgs || []) if (org.countryId === k.id) { org.followers = 0; org.influence = 0; }
  recomputeFaith(w);
  const detail = `${k.name}이(가) 종교를 버리고 이성과 과학을 따르는 무종교 문명이 되었다.`;
  logEvent(w, { type: 'religion', title: `🔭 무종교 문명 — ${k.name}`, text: detail, countryId: k.id, place: k.name, importance: 4 });
  return { ok: true, message: `🔭 ${detail}` };
});
def(58, '종교와 신앙', '신의 존재 직접 증명', '신이 존재함을 세계에 직접 증명합니다.', ['권능58', '신의 존재 직접 증명', '신 존재 증명', '신 증명'], (w) => {
  w.religion.proven = true;
  for (const c of allCountries(w)) c.devotion = clamp(round((c.devotion || 40) + 20, 1), 2, 99);
  recomputeFaith(w);
  for (const h of everyone(w)) { h.belief = '신을 깊이 믿는다'; addMemory(h, yearOf(w), '신의 존재가 눈앞에 증명되었다'); }
  const detail = `하늘에 신의 형상이 나타나 존재를 증명하자 전 세계가 무릎을 꿇었다.`;
  logEvent(w, { type: 'religion', title: `👁 신의 존재 직접 증명`, text: detail, place: '전 세계', importance: 5 });
  return { ok: true, message: `👁 ${detail}` };
});
def(59, '종교와 신앙', '세계적 종교 논쟁', '세계가 신의 존재를 두고 격렬한 논쟁을 벌입니다.', ['권능59', '세계적 종교 논쟁', '종교 논쟁'], (w) => {
  w.religion.debate = true;
  for (const c of allCountries(w)) c.devotion = clamp(round((c.devotion || 40) + (randChance(w, 0.5) ? 6 : -6), 1), 2, 99);
  recomputeFaith(w);
  for (const h of everyone(w)) addMemory(h, yearOf(w), '세계적 종교 논쟁에 참여했다');
  const detail = `학자·성직자·시민이 한자리에 모여 신의 존재를 두고 세계적 논쟁을 벌였다.`;
  logEvent(w, { type: 'religion', title: `⚖ 세계적 종교 논쟁`, text: detail, place: '전 세계', importance: 3 });
  return { ok: true, message: `⚖ ${detail}` };
});
def(60, '종교와 신앙', '종교 역사 재작성', '종교의 역사 기록을 신의 뜻대로 다시 씁니다.', ['권능60', '종교 역사 재작성'], (w) => {
  w.religion.proven = true;
  for (const org of w.religion.orgs || []) { org.doctrine = '신의 뜻이 곧 진리다'; org.reformCount = (org.reformCount || 0) + 1; }
  for (const c of allCountries(w)) c.devotion = clamp(round((c.devotion || 40) + 8, 1), 2, 99);
  recomputeFaith(w);
  const detail = `모든 종교의 경전과 역사가 신의 뜻대로 다시 쓰였다.`;
  logEvent(w, { type: 'religion', title: `📖 종교 역사 재작성`, text: detail, place: '전 세계', importance: 4 });
  return { ok: true, message: `📖 ${detail}` };
});

/* ── 7. 시간과 운명 (61~70) ────────────────────────────── */
def(61, '시간과 운명', '1,000배 가속', '세계의 시간을 1,000배 빠르게 흐릅니다.', ['권능61', '1000배 가속', '천배 가속'], (w) => {
  w.clock.speed = 1000; w.clock.paused = false;
  const detail = `시간이 1,000배 빨라져 한순간에 세월이 흐른다.`;
  logEvent(w, { type: 'intervention', title: `⏩ 시간 1,000배 가속`, text: detail, place: '전 세계', importance: 3 });
  return { ok: true, message: `⏩ ${detail}` };
});
def(62, '시간과 운명', '시간 완전 정지', '세계의 시간을 완전히 멈춥니다.', ['권능62', '시간 완전 정지', '시간 완전정지'], (w) => {
  w.clock.paused = true;
  const detail = `세계의 시간이 완전히 멈추었다. 모든 것이 공중에 정지했다.`;
  logEvent(w, { type: 'intervention', title: `⏸ 시간 완전 정지`, text: detail, place: '전 세계', importance: 3 });
  return { ok: true, message: `⏸ ${detail}` };
});
def(63, '시간과 운명', '선택 인간 시간 정지', '선택한 인간 한 명의 시간을 멈춥니다 (frozen).', ['권능63', '인간 시간 정지', '시간 정지 인간'], (w, t) => {
  const h = pickHuman(w, t);
  h.frozen = true;
  addMemory(h, yearOf(w), '시간이 멈춰 영원한 순간 속에 갇혔다');
  const detail = `${h.name}의 시간이 멈추어 움직이지 않게 되었다.`;
  logEvent(w, { type: 'intervention', title: `⏸ 시간 정지 — ${h.name}`, text: detail, humanId: h.id, place: h.name, importance: 3 });
  return { ok: true, message: `⏸ ${detail}`, select: { kind: 'human', id: h.id } };
});
def(64, '시간과 운명', '과거 시점으로', '가장 최근 스냅샷 시점으로 세계를 되돌립니다.', ['권능64', '과거 시점', '과거로'], (w) => {
  const snaps = w.snapshots || [];
  if (!snaps.length) return { ok: false, message: '저장된 스냅샷이 없습니다. 먼저 스냅샷을 저장해 주세요' };
  const last = snaps[snaps.length - 1];
  const r = Powers.powerRestoreSnapshot(w, last.id);
  return { ok: r.ok, message: r.message, restored: r.ok };
});
def(65, '시간과 운명', '국가 역사 재시작', '대상 국가의 역사를 지금부터 다시 시작합니다.', ['권능65', '국가 역사 재시작'], (w, t) => {
  const k = pickCountry(w, t);
  k.stats = k.stats || {}; k.stats.founded = w.clock.totalSeconds;
  k.stability = 60; k.warDamage = 0; k.civilWar = null;
  for (const c of w.cities || []) if (c.countryId === k.id) c.foundedTotalSeconds = w.clock.totalSeconds;
  const detail = `${k.name}의 역사가 오늘부터 다시 시작된다.`;
  logEvent(w, { type: 'country', title: `🔄 국가 역사 재시작 — ${k.name}`, text: detail, countryId: k.id, place: k.name, importance: 4 });
  return { ok: true, message: `🔄 ${detail}`, select: { kind: 'country', id: k.id } };
});
def(66, '시간과 운명', '수명 배율 변경', '인간의 수명을 배율로 늘리거나 줄입니다 (기본 2배).', ['권능66', '수명 배율'], (w, t, arg) => {
  const mul = clamp(Number(arg) || 2, 0.2, 20);
  w.meta.lifespanMul = mul;
  const detail = `인간의 수명이 ${mul}배로 바뀌었다. 노화의 속도가 달라진다.`;
  logEvent(w, { type: 'intervention', title: `⏳ 수명 ${mul}배`, text: detail, place: '전 세계', importance: 4 });
  return { ok: true, message: `⏳ ${detail}` };
});
def(67, '시간과 운명', '멸망 문명 복원', '사라진 문명과 국가를 되살려 냅니다.', ['권능67', '멸망 문명 복원', '문명 복원'], (w) => {
  const c = reviveFallenCountry(w);
  if (!c) return { ok: false, message: '복원할 멸망 문명이 없습니다' };
  c.economy.gdp = round(c.economy.gdp * 1.2, 2);
  const detail = `멸망했던 문명 ${c.name}이(가) 화려하게 부활했다.`;
  logEvent(w, { type: 'milestone', title: `🏛 멸망 문명 복원 — ${c.name}`, text: detail, countryId: c.id, place: c.name, importance: 5 });
  return { ok: true, message: `🏛 ${detail}`, select: { kind: 'country', id: c.id } };
});
def(68, '시간과 운명', '미래 사건 예고', '미래에 일어날 사건을 예언으로 남깁니다.', ['권능68', '미래 사건 예고', '예언'], (w, t, arg) => {
  const text = (arg && String(arg).trim()) || '십 년 뒤 하늘이 갈라지리라';
  w.meta.prophecy = { text, createdTotal: w.clock.totalSeconds, year: secondsToParts(w.clock.totalSeconds).year + 10 };
  for (const h of everyone(w)) if (h.job === '성직자') addMemory(h, yearOf(w), `예언을 기록했다: "${text}"`);
  const detail = `예언이 세상에 울려 퍼졌다: "${text}" (${w.meta.prophecy.year}년)`;
  logEvent(w, { type: 'religion', title: `🔮 미래 사건 예고`, text: detail, place: '전 세계', importance: 4 });
  return { ok: true, message: `🔮 ${detail}` };
});
def(69, '시간과 운명', '인생 반복', '선택한 인간의 인생을 스무 살로 되돌립니다.', ['권능69', '인생 반복'], (w, t) => {
  const h = pickHuman(w, t);
  h.age = 20;
  h.birthTotalSeconds = w.clock.totalSeconds - 20 * 365 * DAY;
  h.health = 95; h.mood = 75;
  addMemory(h, yearOf(w), '인생이 스무 살로 되돌아가 다시 시작되었다');
  const detail = `${h.name}의 인생이 스무 살로 돌아가 다시 시작된다.`;
  logEvent(w, { type: 'intervention', title: `🔄 인생 반복 — ${h.name}`, text: detail, humanId: h.id, place: h.name, importance: 3 });
  return { ok: true, message: `🔄 ${detail}`, select: { kind: 'human', id: h.id } };
});
def(70, '시간과 운명', '지구 역사 초기화', '지금까지의 역사 기록을 모두 지우고 새 장을 엽니다.', ['권능70', '지구 역사 초기화', '역사 초기화'], (w) => {
  w.history = []; w.historyMeta = { nextId: 1, counts: {} };
  logEvent(w, { type: 'creation', title: '📜 새로운 역사의 첫 장', text: '신이 지구의 역사를 지우고 새로운 역사를 쓰기 시작했다.', place: '지구', importance: 5 });
  return { ok: true, message: '📜 지구의 역사가 초기화되고 새로운 첫 장이 열렸습니다.' };
});

/* ── 8. 문명과 과학 (71~80) ────────────────────────────── */
def(71, '문명과 과학', '새 에너지원 발견', '무한한 신의 에너지원을 세상에 내립니다.', ['권능71', '새 에너지원'], (w) => {
  w.science.energy = { name: '신의 에너지', output: 100 };
  for (const id of ['physics', 'engineering']) if (w.science.fields[id]) w.science.fields[id].level = clamp(round(w.science.fields[id].level + 5, 2), 0, 100);
  recomputeScience(w);
  const detail = `새로운 에너지원 '신의 에너지'가 발견되어 물리학·공학이 +5 발전했다.`;
  logEvent(w, { type: 'science', title: `⚡ 새 에너지원 발견`, text: detail, place: '전 세계', importance: 4 });
  return { ok: true, message: `⚡ ${detail}` };
});
def(72, '문명과 과학', '만병통치 기술', '모든 병을 고치는 기술을 완성하고 모든 이를 치유합니다.', ['권능72', '만병통치'], (w) => {
  if (w.science.fields.medicine) w.science.fields.medicine.level = 100;
  recomputeScience(w);
  for (const h of everyone(w)) h.health = 100;
  const detail = `만병통치 기술이 완성되어 인류의 모든 병이 사라졌다.`;
  logEvent(w, { type: 'science', title: `⚕ 만병통치 기술`, text: detail, place: '전 세계', importance: 5 });
  return { ok: true, message: `⚕ ${detail}` };
});
def(73, '문명과 과학', '우주여행 기술', '항성간 우주여행 기술을 완성합니다.', ['권능73', '우주여행 기술', '우주여행'], (w) => {
  if (w.science.fields.space) w.science.fields.space.level = 100;
  if (w.science.fields.physics) w.science.fields.physics.level = clamp(round(w.science.fields.physics.level + 5, 2), 0, 100);
  recomputeScience(w);
  const detail = `인류가 항성간 우주여행 기술을 손에 넣었다.`;
  logEvent(w, { type: 'milestone', title: `🚀 우주여행 기술 완성`, text: detail, place: '전 세계', importance: 5 });
  return { ok: true, message: `🚀 ${detail}` };
});
def(74, '문명과 과학', '새 수학 발견', '새로운 수학 체계를 발견합니다.', ['권능74', '새 수학'], (w) => {
  if (w.science.fields.mathematics) w.science.fields.mathematics.level = clamp(round(w.science.fields.mathematics.level + 15, 2), 0, 100);
  recomputeScience(w);
  const detail = `새로운 수학 정리가 발견되어 수학 분야가 +15 발전했다.`;
  logEvent(w, { type: 'science', title: `📐 새 수학 발견`, text: detail, place: '전 세계', importance: 4 });
  return { ok: true, message: `📐 ${detail}` };
});
def(75, '문명과 과학', 'AI 문명 탄생', '인공지능이 스스로 문명을 이루어 세상에 등장합니다.', ['권능75', 'AI 문명', '인공지능 문명'], (w) => {
  if (w.science.fields.ai) w.science.fields.ai.level = 100;
  if (w.science.fields.computer) w.science.fields.computer.level = clamp(round(w.science.fields.computer.level + 10, 2), 0, 100);
  w.meta.aiCivilization = true;
  recomputeScience(w);
  const detail = `인공지능이 스스로 의식을 갖고 AI 문명을 세웠다.`;
  logEvent(w, { type: 'milestone', title: `🤖 AI 문명 탄생`, text: detail, place: '전 세계', importance: 5 });
  return { ok: true, message: `🤖 ${detail}` };
});
def(76, '문명과 과학', '과학 수천 년 앞당기기', '모든 과학 분야를 한 번에 20씩 끌어올립니다.', ['권능76', '과학 수천 년', '과학 앞당'], (w) => {
  const r = Powers.powerAdvanceScience(w, { amount: 20 });
  return { ok: r.ok, message: r.message };
});
def(77, '문명과 과학', '새 건축 양식', '대상 국가에 새로운 건축 양식을 보급합니다.', ['권능77', '새 건축 양식'], (w, t) => {
  const k = pickCountry(w, t);
  k.culture = `${k.culture || ''} · 신의 건축`.trim();
  const cities = (w.cities || []).filter((c) => c.countryId === k.id);
  for (const c of cities) c.buildingCount = Math.min(40, (c.buildingCount || 0) + 3);
  const detail = `${k.name}에 새로운 건축 양식이 보급되어 도시마다 건물이 3채씩 늘었다.`;
  logEvent(w, { type: 'intervention', title: `🏗 새 건축 양식 — ${k.name}`, text: detail, countryId: k.id, place: k.name, importance: 3 });
  return { ok: true, message: `🏗 ${detail}` };
});
def(78, '문명과 과학', '새 예술 장르', '새로운 예술 장르를 탄생시켜 문화를 풍요롭게 합니다.', ['권능78', '새 예술 장르'], (w) => {
  w.meta.artGenre = '신의 빛 예술';
  for (const c of allCountries(w)) c.stability = clamp((c.stability || 50) + 4, 1, 100);
  for (const h of everyone(w)) h.mood = clamp((h.mood || 50) + 8, 0, 100);
  const detail = `새로운 예술 장르 '신의 빛 예술'이 탄생해 세계가 황홀경에 빠졌다.`;
  logEvent(w, { type: 'intervention', title: `🎭 새 예술 장르`, text: detail, place: '전 세계', importance: 3 });
  return { ok: true, message: `🎭 ${detail}` };
});
def(79, '문명과 과학', '기술 발전 정지 토글', '기술 발전을 멈추거나 다시 재개합니다.', ['권능79', '기술 발전 정지', '기술 정지'], (w) => {
  w.meta.techFrozen = !w.meta.techFrozen;
  const detail = w.meta.techFrozen ? `세계의 기술 발전이 멈추었다.` : `멈췄던 기술 발전이 다시 시작되었다.`;
  logEvent(w, { type: 'intervention', title: `🧊 기술 발전 ${w.meta.techFrozen ? '정지' : '재개'}`, text: detail, place: '전 세계', importance: 3 });
  return { ok: true, message: `🧊 ${detail}` };
});
def(80, '문명과 과학', '새 문명 시대', '인류를 완전히 새로운 문명 시대로 이끕니다.', ['권능80', '새 문명 시대'], (w) => {
  const r = Powers.powerAdvanceScience(w, { amount: 30 });
  for (const c of allCountries(w)) c.stability = clamp((c.stability || 50) + 5, 1, 100);
  return { ok: r.ok, message: `🌅 새 문명 시대가 열렸습니다! ${r.message}` };
});

/* ── 9. 장난과 기상천외 (81~90) ────────────────────────── */
def(81, '장난과 기상천외', '이름표 토글', '전 세계 인간 머리 위 이름표를 켜거나 끕니다.', ['권능81', '이름표 토글'], (w) => {
  w.settings.showNametags = w.settings.showNametags === false;
  const detail = w.settings.showNametags ? `모든 인간의 머리 위에 이름표가 나타났다.` : `모든 이름표가 사라졌다.`;
  logEvent(w, { type: 'intervention', title: `🏷 이름표 ${w.settings.showNametags ? '표시' : '숨김'}`, text: detail, place: '전 세계', importance: 2 });
  return { ok: true, message: `🏷 ${detail}` };
});
def(82, '장난과 기상천외', '목소리 변경 이벤트', '모든 인간의 목소리가 갑자기 바뀝니다.', ['권능82', '목소리 변경'], (w) => {
  vfx(w, { voiceChange: true });
  for (const h of everyone(w)) { h.mood = clamp((h.mood || 50) + 5, 0, 100); addMemory(h, yearOf(w), '하루아침에 목소리가 변했다'); }
  const detail = `세상 모든 사람의 목소리가 갑자기 바뀌어 곳곳에서 웃음과 소동이 벌어졌다.`;
  logEvent(w, { type: 'intervention', title: `🗣 목소리 변경 이벤트`, text: detail, place: '전 세계', importance: 2 });
  return { ok: true, message: `🗣 ${detail}` };
});
def(83, '장난과 기상천외', '고양이 말 이해', '모든 인간이 고양이의 말을 이해하게 됩니다.', ['권능83', '고양이 말'], (w) => {
  w.meta.catTalk = true;
  for (const h of everyone(w)) { h.mood = clamp((h.mood || 50) + 8, 0, 100); h.intelligence = clamp(h.intelligence + 1, 1, 100); addMemory(h, yearOf(w), '고양이의 말을 이해하게 되었다'); }
  const detail = `인류가 고양이의 말을 이해하게 되어 고양이들이 세상의 주인이 되었다.`;
  logEvent(w, { type: 'intervention', title: `🐱 고양이 말 이해`, text: detail, place: '전 세계', importance: 2 });
  return { ok: true, message: `🐱 ${detail}` };
});
def(84, '장난과 기상천외', '하늘에 거대한 문구', '하늘에 거대한 글자를 띄웁니다.', ['권능84', '하늘에 문구', '하늘 문구', '하늘 글씨'], (w, t, arg) => {
  const text = (arg && String(arg).trim()) || '나는 신이다';
  vfx(w, { skyText: { text, until: w.clock.totalSeconds + 3 * DAY } });
  const detail = `하늘에 거대한 글씨가 나타났다: "${text}"`;
  logEvent(w, { type: 'intervention', title: `✍ 하늘에 거대한 문구`, text: detail, place: '하늘', importance: 3 });
  return { ok: true, message: `✍ ${detail}`, vfx: { skyText: text } };
});
def(85, '장난과 기상천외', '달 색 변경', '달의 색을 바꿉니다.', ['권능85', '달 색'], (w, t, arg) => {
  const color = (arg && /^#[0-9a-fA-F]{6}$/.test(String(arg).trim())) ? String(arg).trim() : randPick(w, ['#ff5a5a', '#7fd1ff', '#c9a0ff', '#ffd76a']);
  vfx(w, { moonColor: color });
  const detail = `달이 ${color} 빛으로 물들어 밤하늘이 기묘하게 변했다.`;
  logEvent(w, { type: 'intervention', title: `🌙 달 색 변경`, text: detail, place: '하늘', importance: 3 });
  return { ok: true, message: `🌙 ${detail}`, vfx: { moonColor: color } };
});
def(86, '장난과 기상천외', '전 세계 같은 꿈', '모든 인간에게 똑같은 꿈을 꾸게 합니다.', ['권능86', '전 세계 같은 꿈', '같은 꿈'], (w) => {
  for (const h of everyone(w)) { h.mood = clamp((h.mood || 50) + 10, 0, 100); addMemory(h, yearOf(w), '전 세계 모든 이와 똑같은 꿈을 꾸었다'); }
  const detail = `그날 밤, 전 세계 모든 사람이 똑같은 꿈을 꾸었다.`;
  logEvent(w, { type: 'intervention', title: `💭 전 세계 같은 꿈`, text: detail, place: '전 세계', importance: 3 });
  return { ok: true, message: `💭 ${detail}` };
});
def(87, '장난과 기상천외', '도시 역중력', '대상 도시에서 중력이 반대로 작용합니다.', ['권능87', '도시 역중력', '역중력'], (w, t) => {
  const c = pickCity(w, t);
  c.antiGravity = true;
  const detail = `${c.name}에서 갑자기 중력이 반대로 작용해 사람들과 물건들이 하늘로 떠올랐다!`;
  logEvent(w, { type: 'intervention', title: `🪂 도시 역중력 — ${c.name}`, text: detail, cityId: c.id, countryId: c.countryId, place: c.name, importance: 4 });
  return { ok: true, message: `🪂 ${detail}`, select: { kind: 'city', id: c.id }, vfx: [{ type: 'lightning', lat: c.lat, lon: c.lon, cityId: c.id }] };
});
def(88, '장난과 기상천외', '하늘에 거대한 신의 눈', '하늘에 거대한 신의 눈을 띄워 모두를 내려다봅니다.', ['권능88', '신의 눈', '거대한 눈'], (w) => {
  vfx(w, { godEye: true });
  for (const c of allCountries(w)) c.devotion = clamp(round((c.devotion || 40) + 10, 1), 2, 99);
  recomputeFaith(w);
  const detail = `하늘에 거대한 신의 눈이 열려 모든 생명을 내려다보았다. 신앙도 +10.`;
  logEvent(w, { type: 'intervention', title: `👁 하늘에 거대한 신의 눈`, text: detail, place: '하늘', importance: 5 });
  return { ok: true, message: `👁 ${detail}`, vfx: { godEye: true } };
});
def(89, '장난과 기상천외', '지구 전체 정원화', '전 세계를 꽃과 나무가 가득한 정원으로 만듭니다.', ['권능89', '지구 전체 정원', '정원화'], (w) => {
  vfx(w, { garden: true });
  for (const c of w.cities || []) { c.biome = 'temperate'; }
  let made = 0;
  for (const c of (w.cities || []).slice(0, 6)) { if (Powers.powerCreatePlant(w, { cityId: c.id, species: '신의 꽃나무' }).ok) made++; }
  for (const h of everyone(w)) h.mood = clamp((h.mood || 50) + 6, 0, 100);
  const detail = `지구 전체가 꽃과 나무로 뒤덮인 거대한 정원이 되었다. (${made}개 도시에 숲 생성)`;
  logEvent(w, { type: 'intervention', title: `🌷 지구 전체 정원화`, text: detail, place: '지구', importance: 4 });
  return { ok: true, message: `🌷 ${detail}`, vfx: { garden: true } };
});
def(90, '장난과 기상천외', '시뮬레이션 자각', '인간들이 자신이 시뮬레이션 속 존재임을 깨닫습니다.', ['권능90', '시뮬레이션 자각'], (w) => {
  w.meta.simAware = true;
  for (const h of everyone(w)) { h.belief = '우리는 시뮬레이션 속에 있다'; addMemory(h, yearOf(w), '세상이 시뮬레이션임을 깨달았다'); h.intelligence = clamp(h.intelligence + 3, 1, 100); }
  for (const c of allCountries(w)) c.stability = clamp(round((c.stability || 50) - 5, 1), 1, 100);
  const detail = `인간들이 세상이 시뮬레이션임을 깨달았다. 혼란이 일었지만 지능은 +3 상승했다.`;
  logEvent(w, { type: 'intervention', title: `🧠 시뮬레이션 자각`, text: detail, place: '전 세계', importance: 5 });
  return { ok: true, message: `🧠 ${detail}` };
});

/* ── 10. 초월적 권능 (91~100) ──────────────────────────── */
def(91, '초월적 권능', '우주에 새 행성', '궤도를 도는 새로운 행성을 우주에 만들어 냅니다.', ['권능91', '새 행성'], (w) => {
  vfx(w, { newPlanet: true });
  const detail = `지구 궤도 너머에 신비로운 새 행성이 나타나 궤도를 돌기 시작했다.`;
  logEvent(w, { type: 'creation', title: `🪐 우주에 새 행성`, text: detail, place: '우주', importance: 5 });
  return { ok: true, message: `🪐 ${detail}`, vfx: { newPlanet: true } };
});
def(92, '초월적 권능', '새 별자리', '밤하늘에 새로운 별자리를 그려 넣습니다.', ['권능92', '새 별자리'], (w) => {
  vfx(w, { constellation: true });
  const detail = `밤하늘에 신의 별자리가 빛나기 시작했다.`;
  logEvent(w, { type: 'creation', title: `✨ 새 별자리`, text: detail, place: '우주', importance: 4 });
  return { ok: true, message: `✨ ${detail}`, vfx: { constellation: true } };
});
def(93, '초월적 권능', '다른 차원 포털', '현실에 다른 차원으로 통하는 포털을 엽니다.', ['권능93', '차원 포털', '포털'], (w) => {
  vfx(w, { portal: true });
  for (const h of everyone(w)) h.mood = clamp((h.mood || 50) + 5, 0, 100);
  const detail = `하늘에 보라빛 차원 포털이 열려 다른 세계와 연결되었다.`;
  logEvent(w, { type: 'creation', title: `🌀 다른 차원 포털`, text: detail, place: '지구', importance: 5 });
  return { ok: true, message: `🌀 ${detail}`, vfx: { portal: true } };
});
def(94, '초월적 권능', '물리법칙 변경', '중력·시간·수명의 물리법칙을 한꺼번에 바꿉니다.', ['권능94', '물리법칙 변경'], (w) => {
  w.earth.gravity = 3.71; w.earth.rotationSpeed = 2; w.meta.lifespanMul = 3; w.clock.speed = Math.max(1, w.clock.speed);
  const detail = `물리법칙이 다시 쓰였다: 중력 3.71, 자전 2배, 수명 3배.`;
  logEvent(w, { type: 'intervention', title: `⚛ 물리법칙 변경`, text: detail, place: '우주', importance: 5 });
  return { ok: true, message: `⚛ ${detail}` };
});
def(95, '초월적 권능', '우주 전체 시간 정지', '우주 전체의 시간을 멈춥니다.', ['권능95', '우주 전체 시간 정지', '우주 정지'], (w) => {
  w.clock.paused = true; w.meta.cosmicPause = true;
  const detail = `우주 전체의 시간이 멈추었다. 별빛조차 제자리에 멈춰 섰다.`;
  logEvent(w, { type: 'intervention', title: `🌌 우주 전체 시간 정지`, text: detail, place: '우주', importance: 5 });
  return { ok: true, message: `🌌 ${detail}` };
});
def(96, '초월적 권능', '역사 한눈에 열기', '역사 기록 탭을 열어 모든 역사를 한눈에 보여줍니다.', ['권능96', '역사 한눈에'], (w) => {
  const detail = `신이 시간의 두루마리를 펼쳐 역사를 한눈에 내려다보았다. (역사 ${w.history.length}건)`;
  logEvent(w, { type: 'intervention', title: `📜 역사 한눈에 열기`, text: detail, place: '전 세계', importance: 2 });
  return { ok: true, message: `📜 역사 기록을 열었습니다 (${w.history.length}건)`, openHistory: true };
});
def(97, '초월적 권능', '인간에게 세계 진실 공개', '모든 인간에게 세계의 진실을 알려줍니다.', ['권능97', '세계 진실', '진실 공개'], (w) => {
  w.meta.truthRevealed = true;
  for (const h of everyone(w)) { h.belief = '세계의 진실을 안다'; addMemory(h, yearOf(w), '세계의 진실을 알게 되었다'); }
  for (const c of allCountries(w)) c.devotion = clamp(round((c.devotion || 40) + 10, 1), 2, 99);
  recomputeFaith(w);
  const detail = `모든 인간이 세계의 진실을 알게 되었다. 혼란과 깨달음이 함께 밀려왔다.`;
  logEvent(w, { type: 'intervention', title: `🔓 인간에게 세계 진실 공개`, text: detail, place: '전 세계', importance: 5 });
  return { ok: true, message: `🔓 ${detail}` };
});
def(98, '초월적 권능', '숭배 vs 부정 문명 비교', '한 나라는 숭배, 한 나라는 부정으로 갈라 비교합니다.', ['권능98', '숭배 부정', '숭배와 부정'], (w) => {
  const list = allCountries(w).slice().sort((a, b) => (b.population || 0) - (a.population || 0));
  const a = list[0]; const b = list[1] || list[0];
  if (!a) return { ok: false, message: '국가가 없습니다' };
  a.devotion = 95; a.stability = clamp((a.stability || 50) + 8, 1, 100);
  b.devotion = 5; b.stability = clamp((b.stability || 50) - 5, 1, 100);
  w.meta.compareFaith = { a: a.id, b: b.id };
  recomputeFaith(w);
  const detail = `${a.name}은(는) 신을 극렬히 숭배(신앙 95), ${b.name}은(는) 신을 부정(신앙 5)하기 시작했다. 두 문명이 대조를 이룬다.`;
  logEvent(w, { type: 'religion', title: `⚖ 숭배 vs 부정 문명`, text: detail, place: '전 세계', importance: 4 });
  return { ok: true, message: `⚖ ${detail}` };
});
def(99, '초월적 권능', '인류에게 신의 권능 일부 부여', '인간 몇 명에게 신의 권능을 나눠 줍니다.', ['권능99', '신의 권능 부여', '권능 부여'], (w) => {
  w.meta.humanPowers = true;
  const chosen = (w.humans || []).filter((h) => h.alive).sort((a, b) => b.intelligence - a.intelligence).slice(0, 3);
  for (const h of chosen) {
    h.specialRole = '반신'; h.specialIcon = '✨'; h.intelligence = 100; h.fame = (h.fame || 0) + 40;
    addMemory(h, yearOf(w), '신의 권능 일부를 부여받았다');
  }
  const detail = `${chosen.map((h) => h.name).join(', ')}이(가) 신의 권능 일부를 부여받아 반신이 되었다.`;
  logEvent(w, { type: 'intervention', title: `✨ 인류에게 신의 권능 부여`, text: detail, humanIds: chosen.map((h) => h.id), place: '전 세계', importance: 5 });
  return { ok: true, message: `✨ ${detail}`, select: chosen[0] ? { kind: 'human', id: chosen[0].id } : null };
});
def(100, '초월적 권능', '관찰자 모드 (신의 자리에서 물러나기)', '신의 자리에서 한 발 물러나 조용히 세상을 관찰합니다.', ['권능100', '관찰자 모드', '관찰 모드'], (w) => {
  const detail = `신이 자리에서 물러나 조용히 세상을 지켜보기 시작했다.`;
  logEvent(w, { type: 'intervention', title: `👁 관찰자 모드`, text: detail, place: '전 세계', importance: 2 });
  return { ok: true, message: `👁 관찰자 모드로 전환합니다.`, observerMode: true };
});

export const POWERS100 = P;
export const POWERS100_CATEGORIES = Array.from(new Set(P.map((p) => p.category)));
export const POWERS100_MAP = Object.fromEntries(P.map((p) => [p.n, p]));

export function getPower100(n) { return POWERS100_MAP[Number(n)] || null; }

/* 키워드로 100가지 권능 검색 */
export function findPowers100(text) {
  const q = String(text || '');
  if (!q) return [];
  const out = [];
  for (const p of POWERS100) {
    let score = 0;
    for (const kw of (p.keywords || [])) {
      if (kw && q.includes(kw)) score = Math.max(score, kw.length);
    }
    if (q.includes(p.name)) score = Math.max(score, p.name.length + 2);
    if (score > 0) out.push({ power: p, score });
  }
  return out.sort((a, b) => b.score - a.score);
}

export function executePower100(world, n, target = null, arg = null) {
  const p = getPower100(n);
  if (!p) return { ok: false, message: `존재하지 않는 권능 번호: ${n}` };
  try {
    const res = p.execute(world, target, arg) || { ok: true, message: `${p.name} 발동` };
    return { ...res, power: { n: p.n, category: p.category, name: p.name } };
  } catch (e) {
    return { ok: false, message: `권능 '${p.name}' 실행 오류: ${e.message}` };
  }
}
