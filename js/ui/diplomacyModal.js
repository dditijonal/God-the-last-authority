/*
 * 🏳 외교 모달 — 모든 왕국의 종족·인구·기술 시대·체제·금화·외교 관계를 한눈에 비교하고
 * 원탭으로 전쟁 / 평화 / 동맹 / 혁명을 실행합니다.
 */
import { SPECIES, WAR_THRESHOLD, ALLIANCE_THRESHOLD, ERA_NAMES } from '../config/constants.js';
import { getKingdomSummary } from '../sim/kingdoms.js';

function esc(s) {
  return String(s === undefined || s === null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export class DiplomacyModal {
  constructor(el) { this.el = el; }

  open(world) {
    this.render(world);
    this.el.classList.remove('hidden');
  }

  close() { this.el.classList.add('hidden'); }

  render(world) {
    const ks = world.kingdoms || [];
    if (!ks.length) {
      this.el.innerHTML = `<div class="modal-head"><h2>🏳 외교 <small>왕국이 없어요</small></h2><button class="modal-close" data-action="close-modal" aria-label="닫기">✕</button></div>` +
        `<div class="modal-body"><div class="chron-empty">아직 세워진 왕국이 없어요. 👑 문명 탭의 🧑 인간이나 ⚡ 절대권능의 🏙️ 왕국 건설로 나라를 세워 보세요.</div></div>`;
      return;
    }
    const cards = ks.map((k) => {
      const s = getKingdomSummary(world, k);
      const sp = SPECIES[s.species || 'human'] || SPECIES.human;
      const relRows = s.relations.map((r) => {
        const icon = r.status === 'war' ? '⚔️ 전쟁' : r.status === 'alliance' ? '🤝 동맹' : r.relation < -15 ? '😠 적대' : '🕊️ 평화';
        const cls = r.status === 'war' ? 'war' : r.status === 'alliance' ? 'ally' : '';
        return `<div class="dip-rel ${cls}">` +
          `<span class="dip-rel-name"><i class="kdot" style="background:${r.color}"></i>${esc(r.name)} <b>${icon}</b> <small>(${r.relation > 0 ? '+' : ''}${r.relation})</small></span>` +
          `<span class="dip-rel-btns">` +
          `<button class="dip-btn war" data-action="dip-act" data-act="war" data-a="${k.id}" data-b="${r.id}" title="전쟁 선포">⚔️</button>` +
          `<button class="dip-btn peace" data-action="dip-act" data-act="peace" data-a="${k.id}" data-b="${r.id}" title="평화 협정">🕊️</button>` +
          `<button class="dip-btn ally" data-action="dip-act" data-act="alliance" data-a="${k.id}" data-b="${r.id}" title="동맹">🤝</button>` +
          `</span></div>`;
      }).join('') || `<div class="dip-no-rel">다른 왕국이 없어 아직 외교 상대가 없어요.</div>`;
      return `<div class="dip-card" style="border-color:${s.color}66">` +
        `<div class="dip-head" style="background:${s.color}22">` +
        `<span class="dip-flag" style="background:${s.color}">${sp.emoji}</span>` +
        `<div class="dip-title"><b>${esc(s.name)}</b><small>${sp.emoji} ${esc(sp.name)} · ${esc(s.government)} · ${esc(s.era)} (Lv.${s.techLevel}/${ERA_NAMES.length})</small></div>` +
        `<span class="dip-gold">💰 ${s.gold}</span>` +
        `</div>` +
        `<div class="dip-stats">` +
        `<span>👥 ${s.pop}명</span><span>👑 ${esc(s.kingName)}</span><span>🗺️ ${s.territory}칸</span>` +
        `<span>🙏 ${s.faith}%</span><span>🍞 ${s.food}</span><span>🪵 ${s.wood}</span><span>⚔️ 병사 ${s.soldiers}</span>` +
        `</div>` +
        `<div class="dip-rels">${relRows}</div>` +
        `<div class="dip-actions">` +
        `<button class="act-btn" data-action="dip-rev" data-a="${k.id}" title="혁명: 체제 전환 + 새 지도자">✊ 혁명</button>` +
        `<button class="act-btn" data-action="dip-focus" data-a="${k.id}" title="수도로 이동">🎯 수도로</button>` +
        `<button class="act-btn" data-action="dip-tech" data-a="${k.id}" title="기적의 시대 업">🏛️ 시대 업</button>` +
        `</div>` +
        `</div>`;
    }).join('');

    this.el.innerHTML =
      `<div class="modal-head"><h2>🏳 외교 <small>왕국 ${ks.length}곳 · 관계를 한눈에 비교하고 원탭으로 명령</small></h2>` +
      `<button class="modal-close" data-action="close-modal" aria-label="닫기">✕</button></div>` +
      `<div class="modal-body"><div class="dip-grid">${cards}</div></div>`;
  }
}

void WAR_THRESHOLD; void ALLIANCE_THRESHOLD;
