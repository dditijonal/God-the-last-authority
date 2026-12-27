/*
 * 주민 · 왕국 미니 카드 인스펙터
 * - 생물: 이름·나이·직업·왕국·재산·체력·성격·관계·인생 타임라인 + 원탭 개입 9버튼
 * - 왕국: 인구·영토·건물·기술·신앙·자원·외교 + 혁명/시대 업/수도로
 */
import { JOB_LABELS, ROLE_LABELS, KIND_LABELS, PERSONALITY_TRAITS, ERA_NAMES, SPECIES } from '../config/constants.js';
import { findCreature } from '../sim/creatures.js';
import { getKingdomSummary, findBuilding } from '../sim/kingdoms.js';

function esc(s) {
  return String(s === undefined || s === null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

const KIND_EMOJI = { human: '🧑', sheep: '🐑', wolf: '🐺', zombie: '🧟', dragon: '🐉', skeleton: '💀', demon: '😈', golem: '🗿', angel: '😇', kraken: '🐙', ufo: '🛸' };
const ROLE_EMOJI = { king: '👑', hero: '🦸', priest: '🙏', scholar: '🎓', soldier: '⚔️', guard: '🛡️', murderer: '🔪', citizen: '🧑', zombie: '🧟' };

export class Inspector {
  constructor(el) {
    this.el = el;
    this.visible = false;
    this.type = null;
    this.id = 0;
    this.lastRefresh = 0;
    this.deadShown = false;
    this.editing = false;       // 인라인 이름 편집 중
    this.editKind = null;       // 'creature' | 'kingdom'
  }

  hide() {
    this.visible = false;
    this.type = null;
    this.id = 0;
    this.el.classList.add('hidden');
    this.el.innerHTML = '';
  }

  showCreature(world, id, opts = {}) {
    const c = findCreature(world, id);
    if (!c) return false;
    if (!opts.quiet) this.editing = false;
    this.type = 'creature';
    this.id = id;
    this.visible = true;
    this.deadShown = false;
    this._renderCreature(world, c, opts);
    return true;
  }

  showKingdom(world, id, opts = {}) {
    if (!opts.quiet) this.editing = false;
    this.type = 'kingdom';
    this.id = id;
    this.visible = true;
    this._renderKingdom(world, id);
    return true;
  }

  refresh(world, now) {
    if (!this.visible) return;
    if (now - this.lastRefresh < 350) return;
    this.lastRefresh = now;
    if (this.type === 'creature') {
      const c = findCreature(world, this.id);
      if (!c) {
        if (!this.deadShown) {
          this.deadShown = true;
          this.el.innerHTML =
            `<div class="insp-head"><span class="insp-avatar">💀</span><div class="insp-title"><b>세상을 떠났습니다</b><small>이 존재는 더 이상 살아 있지 않아요.</small></div>` +
            `<button class="insp-close" data-action="insp-close" aria-label="닫기">✕</button></div>`;
        }
        return;
      }
      this._renderCreature(world, c, { quiet: true });
    } else if (this.type === 'kingdom') {
      if (!world.kingdoms.some((k) => k.id === this.id)) { this.hide(); return; }
      this._renderKingdom(world, this.id);
    }
  }

  _renderCreature(world, c, opts = {}) {
    const k = c.kingdomId && world._kingdomById ? world._kingdomById.get(c.kingdomId) : null;
    const emoji = c.kind === 'human' ? (ROLE_EMOJI[c.role] || '🧑') : (KIND_EMOJI[c.kind] || '❓');
    const kindLabel = c.kind === 'human' ? (ROLE_LABELS[c.role] || KIND_LABELS.human) : (KIND_LABELS[c.kind] || c.kind);
    const jobLabel = c.kind === 'human' ? (JOB_LABELS[c.job] || c.job) : kindLabel;
    const hpPct = Math.max(0, Math.min(100, Math.round((c.hp / Math.max(1, c.maxHp)) * 100)));
    const isHuman = c.kind === 'human';
    const isChild = c.job === 'child';
    const isMurderer = c.role === 'murderer';
    const isPossessed = world.player && world.player.active && world.player.creatureId === c.id;

    let html = '';
    html += `<div class="insp-head">`;
    html += `<span class="insp-avatar">${emoji}</span>`;
    if (this.editing && this.editKind === 'creature') {
      html += `<div class="insp-title"><input id="insp-rename-input" class="rename-input" type="text" maxlength="24" value="${esc(c.name)}" placeholder="새 이름 (최대 24자)" aria-label="새 이름" />` +
        `<span class="rename-row"><button class="act-btn primary" data-action="insp-rename-save">저장</button><button class="act-btn" data-action="insp-rename-cancel">취소</button></span></div>`;
    } else {
      html += `<div class="insp-title"><b>${esc(c.name)}</b><button class="insp-edit" data-action="insp-rename-open" title="이름 변경" aria-label="이름 변경">✏️</button><small>${esc(kindLabel)}${isHuman ? ` · ${esc(jobLabel)}` : ''}${isPossessed ? ' · 🎮 조종 중' : ''}</small></div>`;
    }
    html += `<button class="insp-close" data-action="insp-close" aria-label="닫기">✕</button>`;
    html += `</div>`;

    if (isHuman) {
      const sp = SPECIES[c.species] || SPECIES.human;
      html += `<div class="insp-badges">`;
      html += `<span class="chip">${sp.emoji} ${esc(sp.name)}</span>`;
      html += `<span class="chip">${c.gender === 'f' ? '♀ 여성' : '♂ 남성'}</span>`;
      html += `<span class="chip">🎂 ${Math.floor(c.age)}세</span>`;
      html += `<span class="chip gold">⭐ Lv.${c.level || 1} ${esc(c.title || '시민')}</span>`;
      if (c.customJob) html += `<span class="chip">🧑‍🚀 ${esc(c.customJob)}</span>`;
      if (c.specialRole) html += `<span class="chip gold">${esc(c.specialIcon || '🌟')} ${esc(c.specialRole)}</span>`;
      if ((c.scale || 1) > 1.05) html += `<span class="chip gold">🗿 거대화 ×${c.scale}</span>`;
      else if ((c.scale || 1) < 0.95) html += `<span class="chip">🐜 소인화 ×${c.scale}</span>`;
      if (c.immortal) html += `<span class="chip gold">♾ 불멸</span>`;
      if (c.blessed) html += `<span class="chip gold">✨ 축복</span>`;
      if (c.infected) html += `<span class="chip purple">🧟 감염!</span>`;
      if (c.sick) html += `<span class="chip green">☣️ 병환</span>`;
      if (c.frozen) html += `<span class="chip">⏸ 시간 정지</span>`;
      if (c.companionOf) html += `<span class="chip green">👥 동료</span>`;
      html += `</div>`;
    } else {
      html += `<div class="insp-badges"><span class="chip">${esc(kindLabel)}</span><span class="chip">❤️ ${Math.round(c.hp)} / ${Math.round(c.maxHp)}</span>${(c.scale || 1) !== 1 ? `<span class="chip gold">크기 ×${c.scale}</span>` : ''}${c.frozen ? '<span class="chip">⏸ 시간 정지</span>' : ''}</div>`;
    }

    // 왕국 · 재산 · 체력 · 기분
    html += `<div class="insp-stats">`;
    html += `<div class="stat-row"><span>🏳️ 왕국</span><b>${k ? `<i class="kdot" style="background:${k.color}"></i>${esc(k.name)}` : (isHuman ? '무소속' : '야생')}</b></div>`;
    if (isHuman) html += `<div class="stat-row"><span>💰 재산</span><b>${Math.round(c.wealth || 0)} G</b></div>`;
    html += `<div class="stat-row"><span>❤️ 체력</span><b>${Math.round(c.hp)} / ${Math.round(c.maxHp)}</b></div>`;
    html += `<div class="hpbar"><i style="width:${hpPct}%;background:${hpPct > 50 ? '#5ee27a' : hpPct > 25 ? '#ffd24a' : '#ff5a5a'}"></i></div>`;
    if (isHuman) html += `<div class="stat-row"><span>😊 기분</span><b>${Math.round(c.mood || 0)}%</b></div>`;
    if (isHuman) html += `<div class="stat-row"><span>⭐ 경험치</span><b>Lv.${c.level || 1} · ${Math.round(c.xp || 0)}/${100 + ((c.level || 1) - 1) * 70} · ${esc(c.title || '시민')}</b></div>`;
    html += `</div>`;

    if (isHuman && c.traits && c.traits.length) {
      html += `<div class="insp-section"><div class="sec-title">성격</div><div class="chips">`;
      for (const t of c.traits) html += `<span class="chip trait">${esc(t)}</span>`;
      html += `</div></div>`;
      if (c.attrs) {
        html += `<div class="insp-attrs">`;
        html += `<span title="근력">💪 ${c.attrs.strength}</span><span title="지능">🧠 ${c.attrs.intelligence}</span><span title="매력">🗣️ ${c.attrs.charisma}</span>`;
        html += `</div>`;
      }
    }

    if (isHuman) {
      // 관계
      const rels = [];
      if (c.spouseId) {
        const sp = findCreature(world, c.spouseId);
        rels.push(`💍 배우자: ${sp ? esc(sp.name) : '?'}`);
      }
      if (c.parentIds && c.parentIds.length) {
        const names = c.parentIds.map((id) => { const p = findCreature(world, id); return p ? esc(p.name) : null; }).filter(Boolean);
        if (names.length) rels.push(`👪 부모: ${names.join(', ')}`);
      }
      if (c.childIds && c.childIds.length) {
        const names = c.childIds.map((id) => { const ch = findCreature(world, id); return ch ? esc(ch.name) : null; }).filter(Boolean).slice(0, 4);
        if (names.length) rels.push(`👶 자녀: ${names.join(', ')}${c.childIds.length > 4 ? ` 외 ${c.childIds.length - 4}` : ''}`);
      }
      if (c.friendId) {
        const f = findCreature(world, c.friendId);
        if (f) rels.push(`🤝 친구: ${esc(f.name)}`);
      }
      if (rels.length) {
        html += `<div class="insp-section"><div class="sec-title">관계</div><div class="rel-list">`;
        for (const r of rels) html += `<div class="rel-item">${r}</div>`;
        html += `</div></div>`;
      }
    }

    // 인생 타임라인
    if (c.events && c.events.length) {
      html += `<div class="insp-section"><div class="sec-title">최근 사건</div><div class="timeline">`;
      const recent = c.events.slice(-5).reverse();
      for (const ev of recent) {
        html += `<div class="tl-item"><span class="tl-year">${ev.year}년차</span><span>${esc(ev.text)}</span></div>`;
      }
      html += `</div></div>`;
    }

    // 원탭 개입 버튼
    html += `<div class="insp-actions">`;
    html += `<button class="act-btn" data-action="insp-bless" title="체력·기분 회복, 축복">✨ 축복</button>`;
    html += `<button class="act-btn" data-action="insp-curse" title="저주 — 시민은 살인마로 변함">💀 저주</button>`;
    html += `<button class="act-btn" data-action="insp-king" ${!isHuman ? 'disabled' : ''} title="이 주민을 왕으로">👑 왕으로</button>`;
    html += `<button class="act-btn" data-action="insp-rich" title="5000G 부자로">💰 부자</button>`;
    html += `<button class="act-btn" data-action="insp-immortal" title="불멸 부여">♾ 불멸</button>`;
    html += `<button class="act-btn" data-action="insp-marry" ${!isHuman || isChild ? 'disabled' : ''} title="결혼하고 2세를 낳음 (특성 유전)">💍 결혼·출산</button>`;
    html += `<button class="act-btn" data-action="insp-murderer" ${!isHuman || isMurderer ? 'disabled' : ''} title="살인마로 변신">🔪 살인범화</button>`;
    html += `<button class="act-btn" data-action="insp-lightning" title="이 위치에 번개 강타">⚡ 번개</button>`;
    html += `<button class="act-btn" data-action="insp-convert" ${!isHuman ? 'disabled' : ''} title="가까운 다른 왕국(종족)으로 편입">🔄 이적</button>`;
    html += `<button class="act-btn primary" data-action="insp-possess" ${!isHuman || isMurderer ? 'disabled' : ''} title="이 주민의 몸에 빙의해 직접 조종">🎮 직접 조종</button>`;
    html += `</div>`;
    if (opts.quiet === true) {
      // 스크롤 위치 유지 (전체 교체 시 최상단으로 튀지 않게)
      const st = this.el.scrollTop;
      this.el.innerHTML = html;
      this.el.scrollTop = st;
    } else {
      this.el.innerHTML = html;
      this.el.scrollTop = 0;
    }
    this.el.classList.remove('hidden');
  }

  _renderKingdom(world, id) {
    const k = world._kingdomById ? world._kingdomById.get(id) : world.kingdoms.find((x) => x.id === id);
    const sum = getKingdomSummary(world, k);
    if (!sum) { this.hide(); return; }
    const st = k ? k : null;
    const spK = SPECIES[sum.species || 'human'] || SPECIES.human;
    let html = '';
    html += `<div class="insp-head">`;
    html += `<span class="insp-avatar" style="background:${sum.color}33;border-color:${sum.color}">🏰</span>`;
    if (this.editing && this.editKind === 'kingdom') {
      html += `<div class="insp-title"><input id="kinsp-rename-input" class="rename-input" type="text" maxlength="24" value="${esc(sum.name)}" placeholder="새 왕국 이름 (최대 24자)" aria-label="새 왕국 이름" />` +
        `<span class="rename-row"><button class="act-btn primary" data-action="kinsp-rename-save">저장</button><button class="act-btn" data-action="kinsp-rename-cancel">취소</button></span></div>`;
    } else {
      html += `<div class="insp-title"><b>${esc(sum.name)}</b><button class="insp-edit" data-action="kinsp-rename-open" title="왕국 이름 변경" aria-label="왕국 이름 변경">✏️</button><small>${spK.emoji} ${esc(spK.name)} · ${esc(sum.government)} · ${sum.foundedYear}년차 건국</small></div>`;
    }
    html += `<button class="insp-close" data-action="kinsp-close" aria-label="닫기">✕</button>`;
    html += `</div>`;

    html += `<div class="insp-stats">`;
    html += `<div class="stat-row"><span>👑 왕</span><b>${esc(sum.kingName)}</b></div>`;
    html += `<div class="stat-row"><span>👥 인구</span><b>${sum.pop} / ${sum.capacity} (병사 ${sum.soldiers})</b></div>`;
    html += `<div class="stat-row"><span>🗺️ 영토</span><b>${sum.territory}칸</b></div>`;
    html += `<div class="stat-row"><span>🏗️ 건물</span><b>🏛${sum.buildings.hall} 🏠${sum.buildings.house} 🌾${sum.buildings.farm} 🗼${sum.buildings.tower} 🧱${sum.buildings.wall}</b></div>`;
    html += `<div class="stat-row"><span>🏗️ 신규</span><b>⛏${sum.buildings.mine || 0} 🌬${sum.buildings.windmill || 0} ⛪${sum.buildings.cathedral || 0} 🔺${sum.buildings.wonder || 0} ⚓${sum.buildings.port || 0}</b></div>`;
    html += `<div class="stat-row"><span>🔬 기술</span><b>${esc(sum.era)} (Lv.${sum.techLevel}) ${sum.techProgress}/${sum.techNeed}</b></div>`;
    html += `<div class="insp-progress"><i style="width:${Math.min(100, Math.round((sum.techProgress / Math.max(1, sum.techNeed)) * 100))}%"></i></div>`;
    html += `<div class="stat-row"><span>🙏 신앙</span><b>${sum.faith}%</b></div>`;
    html += `<div class="stat-row"><span>🍞 식량</span><b>${sum.food}</b></div>`;
    html += `<div class="stat-row"><span>🪵 목재</span><b>${sum.wood}</b></div>`;
    html += `<div class="stat-row"><span>💰 금화</span><b>${sum.gold}</b></div>`;
    html += `</div>`;

    if (sum.relations.length) {
      html += `<div class="insp-section"><div class="sec-title">외교 관계</div><div class="rel-list">`;
      for (const r of sum.relations) {
        const icon = r.status === 'war' ? '⚔️ 전쟁' : r.status === 'alliance' ? '🤝 동맹' : '🕊️ 평화';
        const cls = r.status === 'war' ? 'war' : r.status === 'alliance' ? 'ally' : '';
        html += `<div class="rel-item ${cls}"><i class="kdot" style="background:${r.color}"></i>${esc(r.name)} <b>${icon}</b> <small>(${r.relation > 0 ? '+' : ''}${r.relation})</small></div>`;
      }
      html += `</div></div>`;
    }

    html += `<div class="insp-actions">`;
    html += `<button class="act-btn" data-action="kinsp-rev" title="혁명: 왕 교체 + 인구 폭발">✊ 혁명</button>`;
    html += `<button class="act-btn" data-action="kinsp-tech" title="기적의 시대 업">🏛️ 시대 업</button>`;
    html += `<button class="act-btn primary" data-action="kinsp-focus" title="수도로 카메라 이동">🎯 수도로</button>`;
    html += `</div>`;
    void st;
    void ERA_NAMES;
    void PERSONALITY_TRAITS;
    void findBuilding;
    const stScroll = this.el.scrollTop;
    this.el.innerHTML = html;
    this.el.scrollTop = stScroll;
    this.el.classList.remove('hidden');
  }
}
