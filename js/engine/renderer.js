/*
 * Canvas 2D 렌더러 — 월드박스급 카툰/픽셀 일러스트 감성
 * - 오프스크린 지형 캔버스(타일당 16px) + 더티 타일 부분 갱신
 * - 오프스크린 영토 캔버스(타일당 8px) + 국경선
 * - 실시간 물결·해안 거품·흔들리는 나무·구름 그림자·낮/밤 조명·횃불
 * - 벡터 건물/생물/투사체/재난 VFX/파티클/날씨
 */
import { TILE, TILE_PX, TERRITORY_PX, isWaterTile, isWalkableTile, SPECIES, FLYING_KINDS } from '../config/constants.js';
import { clamp } from '../sim/rng.js';

const ROOF_COLORS = ['#d65a4a', '#3f7cff', '#2fa66a', '#e69a1f', '#8b5cf6', '#14a3b8'];
const SKIN_TONES = ['#f3cba7', '#e8b98e', '#d6a273', '#f7d7b8', '#c98f63'];
const HAIR_COLORS = ['#2a211a', '#3b2a1e', '#1b1b1b', '#5a3c24', '#7b5a35', '#b58a4a'];

function hexA(hex, a) {
  if (!hex) return `rgba(255,255,255,${a})`;
  const h = hex.replace('#', '');
  const r = parseInt(h.slice(0, 2), 16), g = parseInt(h.slice(2, 4), 16), b = parseInt(h.slice(4, 6), 16);
  return `rgba(${r},${g},${b},${a})`;
}

function prand(seed, k) {
  const x = Math.sin(seed * 12.9898 + k * 78.233) * 43758.5453;
  return x - Math.floor(x);
}

function shade(hex, amt) {
  // amt -1..1
  const h = (hex || '#888888').replace('#', '');
  let r = parseInt(h.slice(0, 2), 16), g = parseInt(h.slice(2, 4), 16), b = parseInt(h.slice(4, 6), 16);
  if (amt >= 0) {
    r = Math.round(r + (255 - r) * amt); g = Math.round(g + (255 - g) * amt); b = Math.round(b + (255 - b) * amt);
  } else {
    r = Math.round(r * (1 + amt)); g = Math.round(g * (1 + amt)); b = Math.round(b * (1 + amt));
  }
  return `rgb(${r},${g},${b})`;
}

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.dpr = 1;
    this.cssW = 1024;
    this.cssH = 768;
    this.terrainCanvas = document.createElement('canvas');
    this.tctx = this.terrainCanvas.getContext('2d');
    this.territoryCanvas = document.createElement('canvas');
    this.sctx = this.territoryCanvas.getContext('2d');
    this.terrainEpoch = -1;
    this.territoryEpoch = -1;
    this.worldRef = null;
    this.particles = [];
    this.lastTime = 0;
    this.cloudShadows = Array.from({ length: 10 }, (_, i) => ({
      x: (i * 53 + 19) % 230 - 25,
      y: (i * 41 + 13) % 150 - 20,
      r: 11 + (i % 4) * 6,
      speed: 0.5 + (i % 3) * 0.28,
      alpha: 0.09 + (i % 2) * 0.045
    }));
    this._emitAcc = 0;
  }

  resize(cssW, cssH) {
    this.cssW = Math.max(1, cssW);
    this.cssH = Math.max(1, cssH);
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(this.cssW * this.dpr);
    this.canvas.height = Math.round(this.cssH * this.dpr);
    this.canvas.style.width = `${this.cssW}px`;
    this.canvas.style.height = `${this.cssH}px`;
  }

  ensureCanvases(world) {
    const tw = world.width * TILE_PX, th = world.height * TILE_PX;
    if (this.terrainCanvas.width !== tw || this.terrainCanvas.height !== th) {
      this.terrainCanvas.width = tw;
      this.terrainCanvas.height = th;
      this.terrainEpoch = -1;
    }
    const ow = world.width * TERRITORY_PX, oh = world.height * TERRITORY_PX;
    if (this.territoryCanvas.width !== ow || this.territoryCanvas.height !== oh) {
      this.territoryCanvas.width = ow;
      this.territoryCanvas.height = oh;
      this.territoryEpoch = -1;
    }
  }

  /* ─────────────────────────────────────────────
     타일 아트 (16px)
     ───────────────────────────────────────────── */
  drawTileArt(x, y, world) {
    const g = this.tctx;
    const px = x * TILE_PX, py = y * TILE_PX;
    const pw = world.width;
    const i = y * pw + x;
    const t = world.tiles[i];
    const v = world.variant[i];
    let base = '#1b6c9c';
    switch (t) {
      case TILE.DEEP: base = ['#0d3762', '#0f3c69', '#0c335c'][v % 3]; break;
      case TILE.SHALLOW: base = ['#1a6a9b', '#1e73a6', '#18638f'][v % 3]; break;
      case TILE.SAND: base = ['#ecd79e', '#e5cd90', '#f1dca6'][v % 3]; break;
      case TILE.GRASS: base = ['#6db54f', '#66ae48', '#76bd58', '#63a946'][v % 4]; break;
      case TILE.FOREST: base = ['#4d9a43', '#489340', '#52a047'][v % 3]; break;
      case TILE.MOUNTAIN: base = ['#7e8791', '#767f89', '#87909a'][v % 3]; break;
      case TILE.SNOW: base = ['#edf5fc', '#e2edf7', '#f6faff'][v % 3]; break;
      case TILE.LAVA: base = ['#2b1b20', '#331f25', '#24171b'][v % 3]; break;
      case TILE.ICE: base = ['#a9def2', '#9ad5ea', '#b7e7f8'][v % 3]; break;
      case TILE.FARM: base = ['#a6733f', '#996736', '#ae7a47'][v % 3]; break;
    }
    g.fillStyle = base;
    g.fillRect(px, py, TILE_PX, TILE_PX);

    switch (t) {
      case TILE.DEEP: {
        g.fillStyle = 'rgba(180,220,255,0.07)';
        g.fillRect(px + (v % 9), py + 3 + (v % 7), 5, 1);
        g.fillStyle = 'rgba(0,10,30,0.14)';
        g.fillRect(px + ((v * 3) % 10), py + 9 + (v % 4), 4, 1);
        break;
      }
      case TILE.SHALLOW: {
        g.fillStyle = 'rgba(255,255,255,0.10)';
        g.fillRect(px + (v % 8), py + 4 + (v % 6), 6, 1);
        break;
      }
      case TILE.SAND: {
        g.fillStyle = 'rgba(150,110,55,0.22)';
        g.fillRect(px + 3 + (v % 8), py + 4 + ((v >> 2) % 7), 1, 1);
        g.fillRect(px + 10 - (v % 5), py + 11 - ((v >> 1) % 4), 1, 1);
        if (v % 9 === 0) { g.fillStyle = 'rgba(255,250,235,0.8)'; g.fillRect(px + 7, py + 8, 2, 1); }
        break;
      }
      case TILE.GRASS: {
        g.strokeStyle = 'rgba(48,110,42,0.5)';
        g.lineWidth = 1;
        g.beginPath();
        const bx = px + 4 + (v % 7), by = py + 5 + ((v >> 2) % 6);
        g.moveTo(bx, by); g.lineTo(bx - 1, by - 3);
        g.moveTo(bx + 4, by + 4); g.lineTo(bx + 5, by + 1);
        g.stroke();
        if (v % 11 === 0) {
          g.fillStyle = ['#ffe56b', '#ffffff', '#ff9bd2', '#ffb347'][v % 4];
          g.fillRect(px + 5 + (v % 6), py + 6 + ((v >> 3) % 5), 2, 2);
        }
        break;
      }
      case TILE.FOREST: {
        const trees = (v % 2 === 0)
          ? [{ dx: 6, dy: 5.5, r: 4.4, c: '#2f7f3c' }, { dx: 10.5, dy: 11, r: 3.7, c: '#3a9148' }]
          : [{ dx: 5, dy: 6.5, r: 4.0, c: '#33843e' }, { dx: 11, dy: 10.5, r: 3.9, c: '#2c7a39' }];
        g.fillStyle = 'rgba(20,50,20,0.25)';
        for (const tr of trees) {
          g.beginPath(); g.ellipse(px + tr.dx + 1, py + tr.dy + 2.6, tr.r, tr.r * 0.55, 0, 0, 6.3); g.fill();
        }
        g.fillStyle = '#5c3d22';
        for (const tr of trees) g.fillRect(px + tr.dx - 1, py + tr.dy + 1, 2, 3);
        for (const tr of trees) {
          g.fillStyle = tr.c;
          g.beginPath(); g.arc(px + tr.dx, py + tr.dy, tr.r, 0, 6.3); g.fill();
          g.fillStyle = 'rgba(130,205,115,0.55)';
          g.beginPath(); g.arc(px + tr.dx - 1.4, py + tr.dy - 1.4, tr.r * 0.48, 0, 6.3); g.fill();
        }
        break;
      }
      case TILE.MOUNTAIN: {
        g.fillStyle = '#9aa3ad';
        g.beginPath(); g.moveTo(px + 8, py + 2); g.lineTo(px + 15, py + 14.5); g.lineTo(px + 1, py + 14.5); g.closePath(); g.fill();
        g.fillStyle = 'rgba(58,66,76,0.55)';
        g.beginPath(); g.moveTo(px + 8, py + 2); g.lineTo(px + 15, py + 14.5); g.lineTo(px + 8, py + 14.5); g.closePath(); g.fill();
        if (v % 4 === 0) {
          g.fillStyle = 'rgba(255,255,255,0.88)';
          g.beginPath(); g.moveTo(px + 8, py + 2); g.lineTo(px + 10.5, py + 6.5); g.lineTo(px + 5.5, py + 6.5); g.closePath(); g.fill();
        }
        break;
      }
      case TILE.SNOW: {
        if (v % 5 === 0) { g.fillStyle = 'rgba(255,255,255,0.95)'; g.fillRect(px + 4 + (v % 7), py + 5 + (v % 6), 2, 2); }
        g.fillStyle = 'rgba(160,195,225,0.4)';
        g.fillRect(px + (v % 10), py + 12, 5, 1);
        break;
      }
      case TILE.LAVA: {
        g.strokeStyle = '#ff7a1a';
        g.lineWidth = 1.2;
        const ox = v % 3, oy = (v >> 2) % 3;
        g.beginPath();
        g.moveTo(px + 2 + ox, py + 4 + oy); g.lineTo(px + 7, py + 7 + oy); g.lineTo(px + 6 + ox, py + 13);
        g.moveTo(px + 9, py + 3); g.lineTo(px + 12 + ox, py + 8); g.lineTo(px + 14, py + 12 - oy);
        g.stroke();
        g.fillStyle = '#ffd24a';
        g.fillRect(px + 6 + ox, py + 7 + oy, 2, 2);
        break;
      }
      case TILE.ICE: {
        g.strokeStyle = 'rgba(255,255,255,0.78)';
        g.lineWidth = 1;
        g.beginPath();
        g.moveTo(px + 3 + (v % 4), py + 4); g.lineTo(px + 8, py + 8); g.lineTo(px + 6, py + 13 - (v % 3));
        g.moveTo(px + 8, py + 8); g.lineTo(px + 13, py + 6 + (v % 4));
        g.stroke();
        break;
      }
      case TILE.FARM: {
        g.fillStyle = 'rgba(90,55,25,0.35)';
        g.fillRect(px + 1, py + 3, 14, 1.5);
        g.fillRect(px + 1, py + 8, 14, 1.5);
        g.fillRect(px + 1, py + 13, 14, 1.5);
        const gr = world.growth[i];
        if (gr > 30) {
          g.fillStyle = gr > 170 ? '#e7c64a' : '#66c24f';
          for (let k = 0; k < 5; k++) {
            const gx = px + 2 + k * 3;
            const h = 1.5 + (gr / 255) * 4.5;
            g.fillRect(gx, py + 3 - h * 0.5, 1.4, h);
            g.fillRect(gx - 0.5, py + 8 - h * 0.5, 1.4, h);
            g.fillRect(gx, py + 13 - h * 0.5, 1.4, h);
          }
        }
        break;
      }
      default: break;
    }
    const sc = world.scorch[i];
    if (sc > 8) {
      const a = Math.min(0.75, (sc / 255) * 0.85);
      g.fillStyle = `rgba(30,22,16,${a})`;
      g.fillRect(px, py, TILE_PX, TILE_PX);
      g.strokeStyle = `rgba(10,8,6,${Math.min(0.6, a)})`;
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(px + 3 + (v % 5), py + 3); g.lineTo(px + 8, py + 8); g.lineTo(px + 5 + (v % 4), py + 13);
      g.stroke();
    }
  }

  rebuildTerrain(world) {
    for (let y = 0; y < world.height; y++) {
      for (let x = 0; x < world.width; x++) this.drawTileArt(x, y, world);
    }
    this.terrainEpoch = world.terrainEpoch;
  }

  drawTerritoryTile(x, y, world) {
    const g = this.sctx;
    const px = x * TERRITORY_PX, py = y * TERRITORY_PX;
    const i = y * world.width + x;
    const owner = world.owner[i];
    g.clearRect(px, py, TERRITORY_PX, TERRITORY_PX);
    if (!owner) return;
    const k = world._kingdomById ? world._kingdomById.get(owner) : null;
    if (!k) return;
    g.fillStyle = hexA(k.color, 0.5);
    g.fillRect(px, py, TERRITORY_PX, TERRITORY_PX);
    const same = (nx, ny) => (nx < 0 || ny < 0 || nx >= world.width || ny >= world.height) ? false : world.owner[ny * world.width + nx] === owner;
    g.fillStyle = hexA(k.dark || k.color, 0.95);
    if (!same(x, y - 1)) g.fillRect(px, py, TERRITORY_PX, 1.4);
    if (!same(x, y + 1)) g.fillRect(px, py + TERRITORY_PX - 1.4, TERRITORY_PX, 1.4);
    if (!same(x - 1, y)) g.fillRect(px, py, 1.4, TERRITORY_PX);
    if (!same(x + 1, y)) g.fillRect(px + TERRITORY_PX - 1.4, py, 1.4, TERRITORY_PX);
  }

  rebuildTerritory(world) {
    this.sctx.clearRect(0, 0, this.territoryCanvas.width, this.territoryCanvas.height);
    for (let y = 0; y < world.height; y++) {
      for (let x = 0; x < world.width; x++) this.drawTerritoryTile(x, y, world);
    }
    this.territoryEpoch = world.terrainEpoch;
  }

  flushDirty(world) {
    if (world.dirtyTiles && world.dirtyTiles.size) {
      for (const i of world.dirtyTiles) {
        const x = i % world.width;
        const y = (i - x) / world.width;
        if (x >= 0 && y >= 0 && x < world.width && y < world.height) this.drawTileArt(x, y, world);
      }
      world.dirtyTiles.clear();
    }
    if (world.dirtyTerritory && world.dirtyTerritory.size) {
      for (const i of world.dirtyTerritory) {
        const x = i % world.width;
        const y = (i - x) / world.width;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const nx = x + dx, ny = y + dy;
            if (nx >= 0 && ny >= 0 && nx < world.width && ny < world.height) this.drawTerritoryTile(nx, ny, world);
          }
        }
      }
      world.dirtyTerritory.clear();
    }
  }

  /* ─────────────────────────────────────────────
     파티클
     ───────────────────────────────────────────── */
  emitParticle(type, x, y, opts = {}) {
    if (this.particles.length >= 460) return;
    this.particles.push({
      type, x, y,
      vx: opts.vx || 0, vy: opts.vy || 0, grav: opts.grav || 0,
      life: opts.life || 0.8, maxLife: opts.life || 0.8,
      size: opts.size || 0.14, color: opts.color || '#ffcc66',
      rot: Math.random() * 6.28, vr: (Math.random() - 0.5) * 6
    });
  }

  updateParticles(dt) {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) { this.particles[i] = this.particles[this.particles.length - 1]; this.particles.pop(); continue; }
      p.x += p.vx * dt; p.y += p.vy * dt;
      p.vy += p.grav * dt;
      p.rot += p.vr * dt;
    }
  }

  /* ─────────────────────────────────────────────
     메인 렌더
     ───────────────────────────────────────────── */
  render(world, camera, timeSec, opts = {}) {
    const dt = Math.min(0.05, Math.max(0.001, timeSec - this.lastTime || 0.016));
    this.lastTime = timeSec;
    this.ensureCanvases(world);
    if (this.terrainEpoch !== world.terrainEpoch || this.worldRef !== world) {
      this.worldRef = world;
      this.rebuildTerrain(world);
      this.rebuildTerritory(world);
      this.particles.length = 0;
    } else {
      this.flushDirty(world);
      if (this.territoryEpoch !== world.terrainEpoch) this.rebuildTerritory(world);
    }

    const ctx = this.ctx;
    const cssW = this.cssW, cssH = this.cssH;
    const zoom = camera.zoom;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.imageSmoothingEnabled = true;

    // 셰이크 오프셋
    let ox = 0, oy = 0;
    if (world.shake > 0.05) {
      const sh = Math.min(18, world.shake * 1.5);
      ox = (Math.random() * 2 - 1) * sh;
      oy = (Math.random() * 2 - 1) * sh;
    }
    const sxOf = (wx) => (wx - camera.x) * zoom + cssW / 2 + ox;
    const syOf = (wy) => (wy - camera.y) * zoom + cssH / 2 + oy;

    // 배경 (맵 바깥 바다)
    ctx.fillStyle = '#0a2c4f';
    ctx.fillRect(0, 0, cssW, cssH);

    const mapX = sxOf(0), mapY = syOf(0);
    const mapW = world.width * zoom, mapH = world.height * zoom;

    // 지형
    ctx.drawImage(this.terrainCanvas, 0, 0, this.terrainCanvas.width, this.terrainCanvas.height, mapX, mapY, mapW, mapH);
    // 영토 오버레이 (부드러운 국경)
    ctx.globalAlpha = 0.62;
    ctx.drawImage(this.territoryCanvas, 0, 0, this.territoryCanvas.width, this.territoryCanvas.height, mapX, mapY, mapW, mapH);
    ctx.globalAlpha = 1;

    const bounds = camera.getViewBounds(world);
    const night = world.noNight ? 0 : this.computeNight(world.dayPhase);
    const view = { world, camera, zoom, ox, oy, time: timeSec, night, bounds, cssW, cssH, sxOf, syOf };

    // 실시간 타일 연출 (물결·거품·불·역병·숲 흔들림)
    this.drawLiveTiles(ctx, view);

    // 균열
    this.drawCracks(ctx, view);

    // 건물 (y 정렬)
    this.drawBuildings(ctx, view);

    // 범선
    this.drawBoats(ctx, view);

    // 투사체
    this.drawProjectiles(ctx, view);

    // 생물 (드래곤은 위에)
    this.drawCreatures(ctx, view, opts);

    // 파티클 발사 & 그리기
    this.emitAmbient(world, view, dt);
    this.updateParticles(dt);
    this.drawParticles(ctx, view);

    // 시각 효과 (재난/폭발/토네이도/폭죽 등)
    this.drawEffects(ctx, view);

    // 구름 그림자
    this.drawCloudShadows(ctx, view);

    // v2 권능 100 의 하늘 VFX (오로라·신의 눈·포털·달 색·하늘 문구 등)
    this.drawVfxOverlay(ctx, view, world);

    // 날씨 (화면 공간)
    this.drawWeatherOverlay(ctx, view);

    // 밤 색조 + 조명
    if (night > 0.02) {
      ctx.fillStyle = `rgba(8,16,46,${(night * 0.42).toFixed(3)})`;
      ctx.fillRect(0, 0, cssW, cssH);
      this.drawNightLights(ctx, view);
    }

    // 선택 링 / 브러시 커서
    this.drawOverlays(ctx, view, opts);
  }

  computeNight(dayPhase) {
    const s = Math.sin(dayPhase * Math.PI * 2);
    return clamp((0.18 - s) / 0.72, 0, 1);
  }

  drawLiveTiles(ctx, view) {
    const { world, zoom, time, bounds, sxOf, syOf } = view;
    const w = world.width, pw = world.width;
    const visCount = (bounds.x1 - bounds.x0 + 1) * (bounds.y1 - bounds.y0 + 1);
    const detailed = zoom >= 9 && visCount < 9000;
    const fl = world.flames, pl = world.plague;

    for (let y = bounds.y0; y <= bounds.y1; y++) {
      const sy = syOf(y);
      for (let x = bounds.x0; x <= bounds.x1; x++) {
        const i = y * pw + x;
        const t = world.tiles[i];
        const sx = sxOf(x);
        // 역병 안개
        const pv = pl[i];
        if (pv > 10) {
          const a = Math.min(0.34, (pv / 255) * 0.4) * (0.75 + 0.25 * Math.sin(time * 2 + x * 0.7 + y * 0.5));
          ctx.fillStyle = `rgba(130,200,74,${a.toFixed(3)})`;
          ctx.fillRect(sx, sy, zoom + 0.5, zoom + 0.5);
        }
        // 불꽃 (그라디언트 할당 없이 가볍게)
        const fv = fl[i];
        if (fv > 0) {
          const fl1 = Math.sin(time * 11 + x * 1.7 + y * 2.3) * 0.5 + 0.5;
          const cx = sx + zoom * 0.5, cy = sy + zoom * 0.55;
          const r = zoom * (0.3 + fl1 * 0.14);
          ctx.globalAlpha = 0.72;
          ctx.fillStyle = '#ff6a1f';
          ctx.beginPath(); ctx.arc(cx, cy, r, 0, 6.3); ctx.fill();
          ctx.globalAlpha = 0.9;
          ctx.fillStyle = '#ffd24a';
          ctx.beginPath(); ctx.arc(cx, cy - r * 0.12, r * 0.52, 0, 6.3); ctx.fill();
          ctx.globalAlpha = 1;
          continue;
        }
        if (!detailed) continue;
        // 바다 물결
        if (isWaterTile(t)) {
          const ph = time * 1.7 + x * 0.8 + y * 1.3;
          if ((x + y * 2) % 5 === 0) {
            const a = 0.08 + 0.07 * Math.sin(ph);
            if (a > 0.03) {
              ctx.fillStyle = `rgba(200,235,255,${a.toFixed(3)})`;
              const wx = sx + zoom * (0.2 + 0.5 * (0.5 + 0.5 * Math.sin(ph * 0.7)));
              ctx.fillRect(wx, sy + zoom * 0.5, zoom * 0.32, Math.max(1.2, zoom * 0.045));
            }
          }
          // 해안 거품
          const isLandN = (nx, ny) => nx >= 0 && ny >= 0 && nx < w && ny < world.height && !isWaterTile(world.tiles[ny * w + nx]);
          const near = (x > 0 && isLandN(x - 1, y)) || (x < w - 1 && isLandN(x + 1, y)) || (y > 0 && isLandN(x, y - 1)) || (y < world.height - 1 && isLandN(x, y + 1));
          if (near) {
            const a = 0.32 + 0.2 * Math.sin(time * 2.2 + x * 0.6 + y * 0.9);
            ctx.fillStyle = `rgba(255,255,255,${Math.max(0.08, a).toFixed(3)})`;
            const th = Math.max(1.5, zoom * 0.075);
            if (x > 0 && isLandN(x - 1, y)) ctx.fillRect(sx, sy + zoom * 0.1, th, zoom * 0.8);
            if (x < w - 1 && isLandN(x + 1, y)) ctx.fillRect(sx + zoom - th, sy + zoom * 0.1, th, zoom * 0.8);
            if (y > 0 && isLandN(x, y - 1)) ctx.fillRect(sx + zoom * 0.1, sy, zoom * 0.8, th);
            if (y < world.height - 1 && isLandN(x, y + 1)) ctx.fillRect(sx + zoom * 0.1, sy + zoom - th, zoom * 0.8, th);
          }
          continue;
        }
        // 육지 쪽 해안 거품 (모래/초원 가장자리)
        if (t === TILE.SAND || t === TILE.GRASS || t === TILE.SNOW) {
          const waterN = (nx, ny) => nx >= 0 && ny >= 0 && nx < w && ny < world.height && isWaterTile(world.tiles[ny * w + nx]);
          const coast = (x > 0 && waterN(x - 1, y)) || (x < w - 1 && waterN(x + 1, y)) || (y > 0 && waterN(x, y - 1)) || (y < world.height - 1 && waterN(x, y + 1));
          if (coast) {
            const a = 0.2 + 0.16 * Math.sin(time * 2.4 + x * 0.7 + y * 0.5);
            ctx.fillStyle = `rgba(255,255,255,${Math.max(0.05, a).toFixed(3)})`;
            const th = Math.max(1.2, zoom * 0.055);
            if (x > 0 && waterN(x - 1, y)) ctx.fillRect(sx, sy + zoom * 0.1, th, zoom * 0.8);
            if (x < w - 1 && waterN(x + 1, y)) ctx.fillRect(sx + zoom - th, sy + zoom * 0.1, th, zoom * 0.8);
            if (y > 0 && waterN(x, y - 1)) ctx.fillRect(sx + zoom * 0.1, sy, zoom * 0.8, th);
            if (y < world.height - 1 && waterN(x, y + 1)) ctx.fillRect(sx + zoom * 0.1, sy + zoom - th, zoom * 0.8, th);
          }
        }
        // 숲 나무 흔들림 (하이라이트 패치가 바람에 살랑)
        if (t === TILE.FOREST && zoom >= 13) {
          const sway = Math.sin(time * 1.6 + x * 0.7 + y * 0.45) * zoom * 0.055;
          ctx.fillStyle = `rgba(190,245,160,${(0.14 + 0.06 * Math.sin(time * 1.9 + x + y)).toFixed(3)})`;
          ctx.beginPath();
          ctx.ellipse(sx + zoom * 0.38 + sway, sy + zoom * 0.3, zoom * 0.16, zoom * 0.1, 0, 0, 6.3);
          ctx.fill();
        }
        // 용암 반짝임
        if (t === TILE.LAVA && zoom >= 10) {
          const pulse = 0.12 + 0.1 * Math.sin(time * 2.4 + (x + y) * 0.9);
          ctx.fillStyle = `rgba(255,140,30,${Math.max(0, pulse).toFixed(3)})`;
          ctx.fillRect(sx, sy, zoom, zoom);
        }
      }
    }
  }

  drawCracks(ctx, view) {
    const { world, zoom, sxOf, syOf } = view;
    if (!world.cracks || !world.cracks.length) return;
    ctx.save();
    ctx.lineCap = 'round';
    for (const c of world.cracks) {
      const a = clamp(c.life / (c.maxLife || 14), 0, 1);
      ctx.strokeStyle = `rgba(20,12,8,${(a * 0.85).toFixed(3)})`;
      ctx.lineWidth = Math.max(1.5, zoom * 0.11);
      ctx.beginPath();
      ctx.moveTo(sxOf(c.x1 + 0.5), syOf(c.y1 + 0.5));
      // 중간 흔들림
      const mx = (c.x1 + c.x2) / 2 + 0.35 * Math.sin(c.x1 * 12.9 + c.y2 * 7.1);
      const my = (c.y1 + c.y2) / 2 + 0.35 * Math.cos(c.x2 * 9.3 + c.y1 * 5.7);
      ctx.lineTo(sxOf(mx + 0.5), syOf(my + 0.5));
      ctx.lineTo(sxOf(c.x2 + 0.5), syOf(c.y2 + 0.5));
      ctx.stroke();
      ctx.strokeStyle = `rgba(255,140,40,${(a * 0.35).toFixed(3)})`;
      ctx.lineWidth = Math.max(0.8, zoom * 0.04);
      ctx.stroke();
    }
    ctx.restore();
  }

  /* ─────────────────────────────────────────────
     건물
     ───────────────────────────────────────────── */
  drawBuildings(ctx, view) {
    const { world, zoom, sxOf, syOf, time, night, bounds } = view;
    const list = [];
    for (const b of world.buildings) {
      if (b.destroyed) continue;
      if (b.x < bounds.x0 - 4 || b.x > bounds.x1 + 4 || b.y < bounds.y0 - 5 || b.y > bounds.y1 + 4) continue;
      list.push(b);
    }
    list.sort((a, b) => a.y - b.y);
    for (const b of list) this.drawBuilding(ctx, view, b);
  }

  drawBuilding(ctx, view, b) {
    const { world, zoom, sxOf, syOf, time, night } = view;
    const cx = sxOf(b.x), cy = syOf(b.y);
    const size = b.size;
    const u = zoom; // 1타일 픽셀
    const k = world._kingdomById ? world._kingdomById.get(b.kingdomId) : null;
    const kColor = k ? k.color : '#999999';
    const kDark = k ? k.dark || shade(k.color, -0.3) : '#555555';
    const roof = ROOF_COLORS[(b.roof + b.variant) % ROOF_COLORS.length];
    const s = size * u;

    // 그림자 (농장은 논밭 타일 자체가 지면이라 생략)
    if (b.type !== 'farm') {
      ctx.fillStyle = 'rgba(0,0,0,0.14)';
      ctx.beginPath();
      ctx.ellipse(cx + s * 0.04, cy + s * 0.26, s * 0.52, s * 0.24, 0, 0, 6.3);
      ctx.fill();
    }

    const progress = b.progress === undefined ? 1 : b.progress;
    if (progress < 1) {
      // 건설 현장: 비계 + 진행 바
      ctx.save();
      ctx.strokeStyle = '#8a623c';
      ctx.lineWidth = Math.max(1.2, u * 0.065);
      ctx.strokeRect(cx - s * 0.38, cy - s * 0.28, s * 0.76, s * 0.6);
      ctx.beginPath();
      ctx.moveTo(cx - s * 0.38, cy); ctx.lineTo(cx + s * 0.38, cy);
      ctx.moveTo(cx, cy - s * 0.28); ctx.lineTo(cx, cy + s * 0.32);
      ctx.stroke();
      ctx.fillStyle = hexA(kColor, 0.35 + progress * 0.4);
      ctx.fillRect(cx - s * 0.34, cy - s * 0.1 - progress * s * 0.25, s * 0.68, s * (0.2 + progress * 0.25));
      // 진행 바
      ctx.fillStyle = 'rgba(0,0,0,0.5)';
      ctx.fillRect(cx - s * 0.4, cy - s * 0.55, s * 0.8, Math.max(3, u * 0.09));
      ctx.fillStyle = '#7dff6b';
      ctx.fillRect(cx - s * 0.4, cy - s * 0.55, s * 0.8 * progress, Math.max(3, u * 0.09));
      ctx.restore();
      return;
    }

    switch (b.type) {
      case 'house': {
        const w = s * 0.78, h = s * 0.55;
        const x0 = cx - w / 2, y0 = cy - h * 0.25;
        // 벽
        ctx.fillStyle = '#f0e3c8';
        ctx.fillRect(x0, y0, w, h);
        ctx.strokeStyle = 'rgba(90,65,40,0.55)';
        ctx.lineWidth = Math.max(1, u * 0.03);
        ctx.strokeRect(x0, y0, w, h);
        // 지붕 (사각 피라미드)
        ctx.fillStyle = roof;
        ctx.beginPath();
        ctx.moveTo(cx - w * 0.62, y0 + u * 0.02);
        ctx.lineTo(cx, y0 - h * 0.62);
        ctx.lineTo(cx + w * 0.62, y0 + u * 0.02);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = 'rgba(0,0,0,0.16)';
        ctx.beginPath();
        ctx.moveTo(cx, y0 - h * 0.62);
        ctx.lineTo(cx + w * 0.62, y0 + u * 0.02);
        ctx.lineTo(cx, y0 + u * 0.02);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.22)';
        ctx.beginPath();
        ctx.moveTo(cx - w * 0.45, y0);
        ctx.lineTo(cx, y0 - h * 0.55);
        ctx.lineTo(cx - w * 0.05, y0 - h * 0.55);
        ctx.closePath();
        ctx.fill();
        // 굴뚝 + 연기
        ctx.fillStyle = '#8a6a52';
        ctx.fillRect(cx + w * 0.22, y0 - h * 0.72, w * 0.14, h * 0.35);
        // 문
        ctx.fillStyle = '#7a5230';
        ctx.fillRect(cx - w * 0.1, y0 + h * 0.42, w * 0.2, h * 0.58);
        // 창문
        const lit = night > 0.35;
        ctx.fillStyle = lit ? '#ffe08a' : '#9dc7e0';
        ctx.fillRect(x0 + w * 0.14, y0 + h * 0.3, w * 0.18, h * 0.26);
        ctx.fillRect(x0 + w * 0.68, y0 + h * 0.3, w * 0.18, h * 0.26);
        if (lit) {
          ctx.fillStyle = 'rgba(255,210,110,0.25)';
          ctx.beginPath(); ctx.arc(x0 + w * 0.23, y0 + h * 0.45, w * 0.22, 0, 6.3); ctx.fill();
        }
        break;
      }
      case 'hall': {
        const w = s * 0.82, h = s * 0.64;
        const x0 = cx - w / 2, y0 = cy - h * 0.22;
        // 석조 기단
        ctx.fillStyle = '#d8d2c4';
        ctx.fillRect(x0, y0 + h * 0.55, w, h * 0.45);
        // 본관 벽
        ctx.fillStyle = '#f2e7d0';
        ctx.fillRect(x0 + w * 0.08, y0 + h * 0.18, w * 0.84, h * 0.45);
        // 큰 지붕
        ctx.fillStyle = roof;
        ctx.beginPath();
        ctx.moveTo(cx - w * 0.56, y0 + h * 0.26);
        ctx.lineTo(cx, y0 - h * 0.42);
        ctx.lineTo(cx + w * 0.56, y0 + h * 0.26);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = 'rgba(0,0,0,0.16)';
        ctx.beginPath();
        ctx.moveTo(cx, y0 - h * 0.42);
        ctx.lineTo(cx + w * 0.56, y0 + h * 0.26);
        ctx.lineTo(cx, y0 + h * 0.26);
        ctx.closePath();
        ctx.fill();
        // 중앙 탑 + 깃발
        ctx.fillStyle = '#e8dfcb';
        ctx.fillRect(cx - w * 0.1, y0 - h * 0.55, w * 0.2, h * 0.55);
        ctx.fillStyle = roof;
        ctx.beginPath();
        ctx.moveTo(cx - w * 0.16, y0 - h * 0.55);
        ctx.lineTo(cx, y0 - h * 0.92);
        ctx.lineTo(cx + w * 0.16, y0 - h * 0.55);
        ctx.closePath();
        ctx.fill();
        // 깃발
        ctx.strokeStyle = '#5c4630';
        ctx.lineWidth = Math.max(1.2, u * 0.035);
        ctx.beginPath();
        ctx.moveTo(cx, y0 - h * 0.92);
        ctx.lineTo(cx, y0 - h * 1.32);
        ctx.stroke();
        const wave = Math.sin(time * 4 + b.variant) * u * 0.06;
        ctx.fillStyle = kColor;
        ctx.beginPath();
        ctx.moveTo(cx, y0 - h * 1.32);
        ctx.quadraticCurveTo(cx + w * 0.16, y0 - h * 1.3 + wave, cx + w * 0.26, y0 - h * 1.2 + wave);
        ctx.lineTo(cx + w * 0.26, y0 - h * 1.08 + wave);
        ctx.quadraticCurveTo(cx + w * 0.14, y0 - h * 1.12 + wave, cx, y0 - h * 1.06);
        ctx.closePath();
        ctx.fill();
        // 문 + 창문
        ctx.fillStyle = '#6d4b2c';
        ctx.beginPath();
        ctx.moveTo(cx - w * 0.1, y0 + h * 0.95);
        ctx.lineTo(cx - w * 0.1, y0 + h * 0.62);
        ctx.arc(cx, y0 + h * 0.62, w * 0.1, Math.PI, 0);
        ctx.lineTo(cx + w * 0.1, y0 + h * 0.95);
        ctx.closePath();
        ctx.fill();
        const lit = night > 0.35;
        ctx.fillStyle = lit ? '#ffe08a' : '#9dc7e0';
        for (const fx of [-0.26, 0.26]) {
          ctx.fillRect(cx + w * fx - w * 0.05, y0 + h * 0.38, w * 0.1, h * 0.16);
        }
        // 기둥
        ctx.fillStyle = '#c9bea8';
        for (const fx of [-0.36, 0.36]) ctx.fillRect(cx + w * fx - w * 0.025, y0 + h * 0.3, w * 0.05, h * 0.5);
        break;
      }
      case 'farm': {
        const w = s * 0.94;
        const x0 = cx - w / 2 + u * 0.08, y0 = cy - w / 2 + u * 0.1;
        ctx.fillStyle = 'rgba(120,82,44,0.25)';
        ctx.fillRect(x0, y0, w * 0.92, w * 0.88);
        // 울타리
        ctx.strokeStyle = '#8a6238';
        ctx.lineWidth = Math.max(1.2, u * 0.045);
        ctx.strokeRect(x0, y0, w * 0.92, w * 0.88);
        // 작물 줄
        let growth = 0, cnt = 0;
        for (let dy = 0; dy < size; dy++) {
          for (let dx = 0; dx < size; dx++) {
            const tx = Math.floor(b.x - size / 2) + dx + 0, ty = Math.floor(b.y - size / 2) + dy;
            if (tx >= 0 && ty >= 0 && tx < world.width && ty < world.height) {
              const ii = ty * world.width + tx;
              if (world.tiles[ii] === TILE.FARM) { growth += world.growth[ii]; cnt++; }
            }
          }
        }
        const gAvg = cnt ? growth / cnt : 80;
        const rowH = (w * 0.88) / 5;
        for (let r = 0; r < 4; r++) {
          const yy = y0 + rowH * (r + 0.7);
          ctx.fillStyle = gAvg > 150 ? '#e2c04a' : '#5fbb4b';
          const hgt = u * (0.08 + (gAvg / 255) * 0.16);
          for (let c = 0; c < 5; c++) {
            const xx = x0 + w * 0.12 + c * w * 0.17;
            ctx.fillRect(xx, yy - hgt, Math.max(1.5, u * 0.05), hgt + u * 0.05);
          }
        }
        // 허수아비
        ctx.strokeStyle = '#7a5a34';
        ctx.lineWidth = Math.max(1.2, u * 0.04);
        ctx.beginPath();
        ctx.moveTo(x0 + w * 0.86, y0 + w * 0.86);
        ctx.lineTo(x0 + w * 0.86, y0 + w * 0.35);
        ctx.moveTo(x0 + w * 0.76, y0 + w * 0.48);
        ctx.lineTo(x0 + w * 0.96, y0 + w * 0.48);
        ctx.stroke();
        ctx.fillStyle = '#e9c15a';
        ctx.beginPath(); ctx.arc(x0 + w * 0.86, y0 + w * 0.3, u * 0.09, 0, 6.3); ctx.fill();
        break;
      }
      case 'tower': {
        const tw = s * 0.62, th = s * 1.5;
        const x0 = cx - tw / 2, y0 = cy - th * 0.78;
        ctx.fillStyle = '#b8b2a6';
        ctx.fillRect(x0, y0, tw, th);
        ctx.fillStyle = 'rgba(0,0,0,0.18)';
        ctx.fillRect(x0 + tw * 0.62, y0, tw * 0.38, th);
        ctx.strokeStyle = 'rgba(70,65,58,0.6)';
        ctx.lineWidth = Math.max(1, u * 0.03);
        ctx.strokeRect(x0, y0, tw, th);
        // 성가퀴
        ctx.fillStyle = '#a8a296';
        for (let k2 = 0; k2 < 3; k2++) ctx.fillRect(x0 + tw * (0.05 + k2 * 0.36), y0 - u * 0.16, tw * 0.24, u * 0.2);
        // 총안
        ctx.fillStyle = '#3d3a34';
        ctx.fillRect(cx - tw * 0.06, y0 + th * 0.25, tw * 0.12, th * 0.18);
        // 깃발
        ctx.strokeStyle = '#5c4630';
        ctx.lineWidth = Math.max(1.2, u * 0.035);
        ctx.beginPath(); ctx.moveTo(cx, y0 - u * 0.16); ctx.lineTo(cx, y0 - u * 0.65); ctx.stroke();
        const wave = Math.sin(time * 4.5 + b.variant) * u * 0.05;
        ctx.fillStyle = kColor;
        ctx.beginPath();
        ctx.moveTo(cx, y0 - u * 0.65);
        ctx.quadraticCurveTo(cx + tw * 0.45, y0 - u * 0.62 + wave, cx + tw * 0.7, y0 - u * 0.52 + wave);
        ctx.lineTo(cx + tw * 0.7, y0 - u * 0.38 + wave);
        ctx.quadraticCurveTo(cx + tw * 0.35, y0 - u * 0.44 + wave, cx, y0 - u * 0.38);
        ctx.closePath();
        ctx.fill();
        // 화살 구멍 근처 발광
        break;
      }
      case 'wall': {
        const ww = s * 0.92, wh = s * 0.78;
        const x0 = cx - ww / 2, y0 = cy - wh * 0.55;
        ctx.fillStyle = '#a9a397';
        ctx.fillRect(x0, y0, ww, wh);
        ctx.fillStyle = 'rgba(0,0,0,0.18)';
        ctx.fillRect(x0, y0 + wh * 0.7, ww, wh * 0.3);
        ctx.strokeStyle = 'rgba(65,60,54,0.6)';
        ctx.lineWidth = Math.max(1, u * 0.035);
        ctx.strokeRect(x0, y0, ww, wh);
        ctx.beginPath();
        ctx.moveTo(x0, y0 + wh * 0.35); ctx.lineTo(x0 + ww, y0 + wh * 0.35);
        ctx.moveTo(x0, y0 + wh * 0.7); ctx.lineTo(x0 + ww, y0 + wh * 0.7);
        ctx.stroke();
        ctx.fillStyle = '#9a9488';
        for (let k2 = 0; k2 < 3; k2++) ctx.fillRect(x0 + ww * (0.04 + k2 * 0.36), y0 - u * 0.16, ww * 0.22, u * 0.18);
        break;
      }
      case 'mine': {
        // 광산: 바위 언덕 + 갱도 입구 + 레일/수레
        const w = s * 0.9, h = s * 0.7;
        ctx.fillStyle = '#8c8377';
        ctx.beginPath(); ctx.moveTo(cx - w * 0.5, cy + h * 0.28); ctx.lineTo(cx - w * 0.18, cy - h * 0.45); ctx.lineTo(cx + w * 0.22, cy - h * 0.35); ctx.lineTo(cx + w * 0.5, cy + h * 0.28); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#6f675d';
        ctx.beginPath(); ctx.moveTo(cx + w * 0.05, cy - h * 0.42); ctx.lineTo(cx + w * 0.22, cy - h * 0.35); ctx.lineTo(cx + w * 0.5, cy + h * 0.28); ctx.lineTo(cx + w * 0.1, cy + h * 0.28); ctx.closePath(); ctx.fill();
        // 갱도 입구
        ctx.fillStyle = '#2a211a';
        ctx.beginPath(); ctx.moveTo(cx - w * 0.2, cy + h * 0.28); ctx.lineTo(cx - w * 0.2, cy + h * 0.05); ctx.arc(cx - w * 0.04, cy + h * 0.05, w * 0.16, Math.PI, 0); ctx.lineTo(cx + w * 0.12, cy + h * 0.28); ctx.closePath(); ctx.fill();
        ctx.strokeStyle = '#a8763f'; ctx.lineWidth = Math.max(1.2, u * 0.045);
        ctx.beginPath(); ctx.moveTo(cx - w * 0.22, cy + h * 0.3); ctx.lineTo(cx - w * 0.22, cy + h * 0.02); ctx.lineTo(cx + w * 0.14, cy + h * 0.02); ctx.lineTo(cx + w * 0.14, cy + h * 0.3); ctx.stroke();
        // 금빛 반짝임
        ctx.fillStyle = '#ffd75e';
        ctx.beginPath(); ctx.arc(cx + w * 0.26, cy + h * 0.05, Math.max(1.2, u * 0.05), 0, 6.3); ctx.arc(cx - w * 0.3, cy + h * 0.12, Math.max(1, u * 0.04), 0, 6.3); ctx.fill();
        break;
      }
      case 'windmill': {
        // 풍차: 탑 + 회전하는 날개 4장 + 곡식 자루
        const tw = s * 0.36, th = s * 0.9;
        ctx.fillStyle = '#e8dcc0';
        ctx.beginPath(); ctx.moveTo(cx - tw * 0.62, cy + s * 0.3); ctx.lineTo(cx - tw * 0.42, cy - th * 0.35); ctx.lineTo(cx + tw * 0.42, cy - th * 0.35); ctx.lineTo(cx + tw * 0.62, cy + s * 0.3); ctx.closePath(); ctx.fill();
        ctx.fillStyle = roof;
        ctx.beginPath(); ctx.moveTo(cx - tw * 0.5, cy - th * 0.33); ctx.lineTo(cx, cy - th * 0.62); ctx.lineTo(cx + tw * 0.5, cy - th * 0.33); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#7a5230';
        ctx.fillRect(cx - tw * 0.14, cy - th * 0.05, tw * 0.28, th * 0.42);
        const rot = time * 2.2 + b.variant;
        const hub = { x: cx, y: cy - th * 0.42 };
        ctx.save(); ctx.translate(hub.x, hub.y); ctx.rotate(rot);
        for (let k = 0; k < 4; k++) {
          ctx.rotate(Math.PI / 2);
          ctx.fillStyle = '#c9a878'; ctx.fillRect(-u * 0.04, -u * 0.05, u * 0.08, u * 0.6);
          ctx.fillStyle = '#f5efdf'; ctx.fillRect(u * 0.04, -u * 0.05, u * 0.22, u * 0.56);
          ctx.strokeStyle = 'rgba(110,85,50,0.5)'; ctx.lineWidth = Math.max(1, u * 0.02); ctx.strokeRect(u * 0.04, -u * 0.05, u * 0.22, u * 0.56);
        }
        ctx.restore();
        ctx.fillStyle = '#6b4b2a';
        ctx.beginPath(); ctx.arc(hub.x, hub.y, Math.max(1.5, u * 0.07), 0, 6.3); ctx.fill();
        break;
      }
      case 'cathedral': {
        // 대성당: 높은 첨탑 2개 + 장미창 + 십자가
        const w = s * 0.84, h = s * 0.72;
        ctx.fillStyle = '#dcd6c8';
        ctx.fillRect(cx - w * 0.42, cy - h * 0.22, w * 0.84, h * 0.55);
        ctx.fillStyle = roof;
        ctx.beginPath(); ctx.moveTo(cx - w * 0.46, cy - h * 0.2); ctx.lineTo(cx, cy - h * 0.62); ctx.lineTo(cx + w * 0.46, cy - h * 0.2); ctx.closePath(); ctx.fill();
        for (const side of [-1, 1]) {
          ctx.fillStyle = '#e8e2d4';
          ctx.fillRect(cx + side * w * 0.34 - w * 0.07, cy - h * 0.62, w * 0.14, h * 0.95);
          ctx.fillStyle = roof;
          ctx.beginPath(); ctx.moveTo(cx + side * w * 0.41, cy - h * 0.6); ctx.lineTo(cx + side * w * 0.34, cy - h * 1.12); ctx.lineTo(cx + side * w * 0.27, cy - h * 0.6); ctx.closePath(); ctx.fill();
          ctx.strokeStyle = '#ffd75e'; ctx.lineWidth = Math.max(1.2, u * 0.035);
          ctx.beginPath(); ctx.moveTo(cx + side * w * 0.34, cy - h * 1.1); ctx.lineTo(cx + side * w * 0.34, cy - h * 1.3); ctx.moveTo(cx + side * w * 0.34 - w * 0.04, cy - h * 1.22); ctx.lineTo(cx + side * w * 0.34 + w * 0.04, cy - h * 1.22); ctx.stroke();
        }
        // 장미창 (밤에 빛남)
        const lit = night > 0.3;
        const rg = ctx.createRadialGradient(cx, cy - h * 0.05, 0, cx, cy - h * 0.05, w * 0.13);
        rg.addColorStop(0, lit ? '#fff2b0' : '#9fd2ff'); rg.addColorStop(0.7, lit ? '#ffb14a' : '#5c8fd6'); rg.addColorStop(1, 'rgba(0,0,0,0.15)');
        ctx.fillStyle = rg;
        ctx.beginPath(); ctx.arc(cx, cy - h * 0.05, w * 0.13, 0, 6.3); ctx.fill();
        ctx.strokeStyle = 'rgba(90,70,40,0.6)'; ctx.lineWidth = Math.max(1, u * 0.025);
        ctx.beginPath(); ctx.arc(cx, cy - h * 0.05, w * 0.13, 0, 6.3); ctx.moveTo(cx - w * 0.13, cy - h * 0.05); ctx.lineTo(cx + w * 0.13, cy - h * 0.05); ctx.stroke();
        ctx.fillStyle = '#6d4b2c';
        ctx.beginPath(); ctx.moveTo(cx - w * 0.09, cy + h * 0.33); ctx.lineTo(cx - w * 0.09, cy + h * 0.12); ctx.arc(cx, cy + h * 0.12, w * 0.09, Math.PI, 0); ctx.lineTo(cx + w * 0.09, cy + h * 0.33); ctx.closePath(); ctx.fill();
        break;
      }
      case 'wonder': {
        // 불가사의: 피라미드 + 황금 정상 + 발광
        const uu = s;
        const g = ctx.createLinearGradient(cx - uu * 0.5, cy, cx + uu * 0.5, cy - uu * 0.5);
        g.addColorStop(0, '#e8d39a'); g.addColorStop(1, '#c9a85c');
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.moveTo(cx - uu * 0.5, cy + uu * 0.3); ctx.lineTo(cx, cy - uu * 0.62); ctx.lineTo(cx + uu * 0.5, cy + uu * 0.3); ctx.closePath(); ctx.fill();
        ctx.fillStyle = 'rgba(90,66,24,0.28)';
        ctx.beginPath(); ctx.moveTo(cx, cy - uu * 0.62); ctx.lineTo(cx + uu * 0.5, cy + uu * 0.3); ctx.lineTo(cx + uu * 0.08, cy + uu * 0.3); ctx.closePath(); ctx.fill();
        // 층 단계
        ctx.strokeStyle = 'rgba(120,90,40,0.35)'; ctx.lineWidth = Math.max(1, u * 0.03);
        for (let k = 1; k <= 4; k++) {
          const yy = cy - uu * 0.62 + k * uu * 0.19;
          const half = k * uu * 0.1;
          ctx.beginPath(); ctx.moveTo(cx - half, yy); ctx.lineTo(cx + half, yy); ctx.stroke();
        }
        // 정상의 신성한 빛
        const pulse = 0.6 + 0.4 * Math.sin(time * 2.4 + b.variant);
        const gg = ctx.createRadialGradient(cx, cy - uu * 0.62, 0, cx, cy - uu * 0.62, uu * 0.42);
        gg.addColorStop(0, `rgba(255,245,180,${(0.75 * pulse).toFixed(3)})`); gg.addColorStop(1, 'rgba(255,225,120,0)');
        ctx.fillStyle = gg; ctx.beginPath(); ctx.arc(cx, cy - uu * 0.62, uu * 0.42, 0, 6.3); ctx.fill();
        break;
      }
      case 'port': {
        // 항구: 석조 부두 + 나무 선창 + 등대 + 매달린 닻
        const w = s * 0.9;
        ctx.fillStyle = '#b7a98c';
        ctx.fillRect(cx - w * 0.5, cy + s * 0.02, w, s * 0.32);
        ctx.strokeStyle = 'rgba(70,55,35,0.5)'; ctx.lineWidth = Math.max(1, u * 0.03);
        ctx.strokeRect(cx - w * 0.5, cy + s * 0.02, w, s * 0.32);
        for (let k = 0; k < 4; k++) ctx.fillRect(cx - w * 0.44 + k * w * 0.24, cy + s * 0.06, Math.max(1.5, u * 0.05), s * 0.24);
        // 선창 창고
        ctx.fillStyle = '#8a6238';
        ctx.fillRect(cx - w * 0.4, cy - s * 0.28, w * 0.5, s * 0.3);
        ctx.fillStyle = roof;
        ctx.beginPath(); ctx.moveTo(cx - w * 0.46, cy - s * 0.28); ctx.lineTo(cx - w * 0.15, cy - s * 0.5); ctx.lineTo(cx + w * 0.16, cy - s * 0.28); ctx.closePath(); ctx.fill();
        // 등대
        ctx.fillStyle = '#f2ece0';
        ctx.fillRect(cx + w * 0.28, cy - s * 0.75, w * 0.14, s * 0.75);
        ctx.fillStyle = '#e5484d';
        ctx.fillRect(cx + w * 0.28, cy - s * 0.55, w * 0.14, s * 0.12);
        ctx.fillRect(cx + w * 0.28, cy - s * 0.32, w * 0.14, s * 0.1);
        const lit = night > 0.25;
        ctx.fillStyle = lit ? '#fff2b0' : '#9fd2ff';
        ctx.beginPath(); ctx.arc(cx + w * 0.35, cy - s * 0.8, Math.max(1.8, u * 0.09), 0, 6.3); ctx.fill();
        if (lit) {
          const lg = ctx.createRadialGradient(cx + w * 0.35, cy - s * 0.8, 0, cx + w * 0.35, cy - s * 0.8, s * 1.1);
          lg.addColorStop(0, `rgba(255,230,150,${(0.4 * night).toFixed(3)})`); lg.addColorStop(1, 'rgba(255,220,120,0)');
          ctx.fillStyle = lg; ctx.beginPath(); ctx.arc(cx + w * 0.35, cy - s * 0.8, s * 1.1, 0, 6.3); ctx.fill();
        }
        break;
      }
      default: break;
    }

    // 손상 균열
    if (b.hp < b.maxHp * 0.55) {
      ctx.strokeStyle = 'rgba(40,30,22,0.65)';
      ctx.lineWidth = Math.max(1, u * 0.04);
      ctx.beginPath();
      ctx.moveTo(cx - s * 0.28, cy - s * 0.1);
      ctx.lineTo(cx - s * 0.1, cy + s * 0.08);
      ctx.lineTo(cx - s * 0.18, cy + s * 0.24);
      ctx.moveTo(cx + s * 0.2, cy - s * 0.2);
      ctx.lineTo(cx + s * 0.08, cy + s * 0.02);
      ctx.stroke();
    }
    // 불타는 건물
    if (b.burning > 0) {
      for (let k2 = 0; k2 < 3; k2++) {
        const fx = cx + (prand(b.id, k2) - 0.5) * s * 0.7;
        const fy = cy - s * (0.15 + prand(b.id + 7, k2) * 0.35);
        const fl = Math.sin(time * 12 + k2 * 2 + b.id) * 0.5 + 0.5;
        const r = u * (0.16 + fl * 0.1);
        ctx.fillStyle = k2 % 2 ? 'rgba(255,210,80,0.9)' : 'rgba(255,120,30,0.85)';
        ctx.beginPath(); ctx.arc(fx, fy - fl * u * 0.15, r, 0, 6.3); ctx.fill();
      }
    }
    // 체력 바 (피격된 경우)
    if (b.hp < b.maxHp * 0.98) {
      const bw = s * 0.7;
      ctx.fillStyle = 'rgba(0,0,0,0.5)';
      ctx.fillRect(cx - bw / 2, cy - s * (b.type === 'tower' ? 1.05 : 0.62), bw, Math.max(2.5, u * 0.07));
      const ratio = clamp(b.hp / b.maxHp, 0, 1);
      ctx.fillStyle = ratio > 0.5 ? '#7dff6b' : ratio > 0.25 ? '#ffd24a' : '#ff5a5a';
      ctx.fillRect(cx - bw / 2, cy - s * (b.type === 'tower' ? 1.05 : 0.62), bw * ratio, Math.max(2.5, u * 0.07));
    }
  }

  /* ─────────────────────────────────────────────
     투사체
     ───────────────────────────────────────────── */
  drawProjectiles(ctx, view) {
    const { world, zoom, sxOf, syOf, time } = view;
    for (const p of world.projectiles) {
      const sx = sxOf(p.x), sy = syOf(p.y);
      const ang = Math.atan2(p.vy, p.vx);
      ctx.save();
      ctx.translate(sx, sy);
      ctx.rotate(ang);
      if (p.type === 'bullet') {
        ctx.strokeStyle = '#ffe28a';
        ctx.lineWidth = Math.max(1.6, zoom * 0.07);
        ctx.beginPath(); ctx.moveTo(-zoom * 0.45, 0); ctx.lineTo(zoom * 0.18, 0); ctx.stroke();
        ctx.fillStyle = '#fff6cf';
        ctx.beginPath(); ctx.arc(zoom * 0.16, 0, Math.max(1.8, zoom * 0.065), 0, 6.3); ctx.fill();
      } else if (p.type === 'spear') {
        ctx.strokeStyle = '#ffd75e';
        ctx.lineWidth = Math.max(1.8, zoom * 0.08);
        ctx.beginPath(); ctx.moveTo(-zoom * 0.5, 0); ctx.lineTo(zoom * 0.25, 0); ctx.stroke();
        const grad = ctx.createRadialGradient(zoom * 0.2, 0, 0, zoom * 0.2, 0, zoom * 0.35);
        grad.addColorStop(0, 'rgba(255,240,160,0.9)');
        grad.addColorStop(1, 'rgba(255,215,90,0)');
        ctx.fillStyle = grad;
        ctx.beginPath(); ctx.arc(zoom * 0.2, 0, zoom * 0.35, 0, 6.3); ctx.fill();
      } else {
        // 화살
        ctx.strokeStyle = '#4b3520';
        ctx.lineWidth = Math.max(1.2, zoom * 0.045);
        ctx.beginPath(); ctx.moveTo(-zoom * 0.42, 0); ctx.lineTo(zoom * 0.28, 0); ctx.stroke();
        ctx.fillStyle = '#e6e6e6';
        ctx.beginPath();
        ctx.moveTo(zoom * 0.36, 0);
        ctx.lineTo(zoom * 0.18, -zoom * 0.07);
        ctx.lineTo(zoom * 0.18, zoom * 0.07);
        ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#d9d9d9';
        ctx.beginPath();
        ctx.moveTo(-zoom * 0.44, 0); ctx.lineTo(-zoom * 0.3, -zoom * 0.08); ctx.lineTo(-zoom * 0.3, zoom * 0.08);
        ctx.closePath(); ctx.fill();
      }
      ctx.restore();
      void time;
    }
  }

  /* ─────────────────────────────────────────────
     생물
     ───────────────────────────────────────────── */
  drawCreatures(ctx, view, opts) {
    const { world, bounds, sxOf, syOf } = view;
    const sel = opts && opts.selection;
    const possessedId = world.player && world.player.active ? world.player.creatureId : 0;
    const ground = [], flyers = [];
    for (const c of world.creatures) {
      if (c.dead) continue;
      if (c.x < bounds.x0 - 2 || c.x > bounds.x1 + 2 || c.y < bounds.y0 - 2 || c.y > bounds.y1 + 2) continue;
      if (c.kind === 'dragon' || c.kind === 'angel' || c.kind === 'ufo') flyers.push(c); else ground.push(c);
    }
    ground.sort((a, b) => a.y - b.y);
    for (const c of ground) this.drawCreature(ctx, view, c, sel, possessedId);
    for (const c of flyers) this.drawCreature(ctx, view, c, sel, possessedId);
  }

  drawCreature(ctx, view, c, sel, possessedId) {
    const { world, zoom, sxOf, syOf, time, night } = view;
    const px = sxOf(c.x), py = syOf(c.y);
    const isSel = sel && sel.type === 'creature' && sel.id === c.id;
    const isPoss = possessedId === c.id;
    const u = zoom;

    if (c.kind === 'sheep') { this.drawSheep(ctx, view, c, px, py); this.drawCreatureMarks(ctx, view, c, px, py, isSel, isPoss); return; }
    if (c.kind === 'wolf') { this.drawWolf(ctx, view, c, px, py); this.drawCreatureMarks(ctx, view, c, px, py, isSel, isPoss); return; }
    if (c.kind === 'dragon') { this.drawDragon(ctx, view, c, px, py); this.drawCreatureMarks(ctx, view, c, px, py, isSel, isPoss); return; }
    if (c.kind === 'zombie') { this.drawZombie(ctx, view, c, px, py); this.drawCreatureMarks(ctx, view, c, px, py, isSel, isPoss); return; }
    if (c.kind === 'skeleton') { this.drawSkeleton(ctx, view, c, px, py); this.drawCreatureMarks(ctx, view, c, px, py, isSel, isPoss); return; }
    if (c.kind === 'demon') { this.drawDemon(ctx, view, c, px, py); this.drawCreatureMarks(ctx, view, c, px, py, isSel, isPoss); return; }
    if (c.kind === 'golem') { this.drawGolem(ctx, view, c, px, py); this.drawCreatureMarks(ctx, view, c, px, py, isSel, isPoss); return; }
    if (c.kind === 'angel') { this.drawAngel(ctx, view, c, px, py); this.drawCreatureMarks(ctx, view, c, px, py, isSel, isPoss); return; }
    if (c.kind === 'kraken') { this.drawKraken(ctx, view, c, px, py); this.drawCreatureMarks(ctx, view, c, px, py, isSel, isPoss); return; }
    if (c.kind === 'ufo') { this.drawUfo(ctx, view, c, px, py); this.drawCreatureMarks(ctx, view, c, px, py, isSel, isPoss); return; }

    /* ── 인간 ── */
    const k = c.kingdomId && world._kingdomById ? world._kingdomById.get(c.kingdomId) : null;
    const kColor = k ? k.color : '#888888';
    let scale = 1;
    if (c.age < 16) scale = 0.58 + 0.42 * clamp(c.age / 16, 0, 1);
    scale *= (c.scale || 1);
    const s = u * scale;
    const walk = c.moving ? Math.sin(c.animPhase) : 0;
    const bob = c.moving ? Math.abs(Math.sin(c.animPhase)) * s * 0.035 : Math.sin(time * 1.5 + c.variant) * s * 0.008;

    // 그림자
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    ctx.beginPath();
    ctx.ellipse(px, py + s * 0.06, s * 0.26, s * 0.12, 0, 0, 6.3);
    ctx.fill();

    const role = c.role;
    const facingLeft = Math.cos(c.facing) < 0;

    // 망토 (왕·영웅)
    if (role === 'king') {
      ctx.fillStyle = '#6b2fa0';
      ctx.beginPath();
      ctx.moveTo(px - s * 0.2, py - s * 0.52 + bob);
      ctx.quadraticCurveTo(px - s * 0.34 + walk * s * 0.03, py - s * 0.2, px - s * 0.18, py - s * 0.02);
      ctx.lineTo(px + s * 0.18, py - s * 0.02);
      ctx.quadraticCurveTo(px + s * 0.34 - walk * s * 0.03, py - s * 0.2, px + s * 0.2, py - s * 0.52 + bob);
      ctx.closePath(); ctx.fill();
    } else if (role === 'hero') {
      const flap = Math.sin(time * 8 + c.variant) * s * 0.05;
      ctx.fillStyle = '#ffd75e';
      ctx.beginPath();
      ctx.moveTo(px - s * 0.18, py - s * 0.52 + bob);
      ctx.quadraticCurveTo(px - s * 0.42 + flap, py - s * 0.22, px - s * 0.24, py + s * 0.02);
      ctx.lineTo(px + s * 0.24, py + s * 0.02);
      ctx.quadraticCurveTo(px + s * 0.42 - flap, py - s * 0.22, px + s * 0.18, py - s * 0.52 + bob);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#fff1b0'; ctx.lineWidth = Math.max(1, s * 0.03); ctx.stroke();
    }

    // 다리 (걸음 스윙)
    ctx.strokeStyle = role === 'priest' ? '#d8d8e8' : '#3d4250';
    ctx.lineWidth = Math.max(1.4, s * 0.085);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(px - s * 0.09, py - s * 0.16 + bob);
    ctx.lineTo(px - s * 0.11 + walk * s * 0.11, py + s * 0.02);
    ctx.moveTo(px + s * 0.09, py - s * 0.16 + bob);
    ctx.lineTo(px + s * 0.11 - walk * s * 0.11, py + s * 0.02);
    ctx.stroke();

    // 몸통 (튜닉)
    let tunic = kColor;
    if (role === 'priest') tunic = '#f4f2ec';
    else if (role === 'scholar') tunic = '#3f6fd8';
    else if (role === 'murderer') tunic = '#2b2233';
    else if (role === 'soldier') tunic = shade(kColor, -0.15);
    else if (role === 'guard') tunic = '#4d5c7a';
    else if (role === 'hero') tunic = '#3c7fd8';
    else if (role === 'king') tunic = shade(kColor, 0.12);
    const bodyH = s * 0.36;
    ctx.fillStyle = tunic;
    // 둥근 사다리꼴 몸통
    ctx.beginPath();
    ctx.moveTo(px - s * 0.16, py - s * 0.18 + bob);
    ctx.lineTo(px - s * 0.13, py - s * 0.54 + bob);
    ctx.quadraticCurveTo(px, py - s * 0.62 + bob, px + s * 0.13, py - s * 0.54 + bob);
    ctx.lineTo(px + s * 0.16, py - s * 0.18 + bob);
    ctx.closePath();
    ctx.fill();
    // 벨트
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.fillRect(px - s * 0.155, py - s * 0.28 + bob, s * 0.31, Math.max(1, s * 0.045));

    // 팔
    ctx.strokeStyle = role === 'priest' ? '#f4f2ec' : tunic;
    ctx.lineWidth = Math.max(1.4, s * 0.075);
    ctx.beginPath();
    ctx.moveTo(px - s * 0.13, py - s * 0.48 + bob);
    ctx.lineTo(px - s * 0.22 - walk * s * 0.09, py - s * 0.3 + bob);
    ctx.moveTo(px + s * 0.13, py - s * 0.48 + bob);
    ctx.lineTo(px + s * 0.22 + walk * s * 0.09, py - s * 0.3 + bob);
    ctx.stroke();

    // 머리
    const headY = py - s * 0.68 + bob;
    const spSkin = SPECIES[c.species] && SPECIES[c.species].skin ? SPECIES[c.species].skin : SKIN_TONES;
    const skin = spSkin[c.variant % spSkin.length];
    ctx.fillStyle = role === 'zombie' ? '#86b06a' : skin;
    ctx.beginPath(); ctx.arc(px, headY, s * 0.165, 0, 6.3); ctx.fill();
    // 머리카락 (역할에 따라)
    if (role !== 'king' && role !== 'soldier' && role !== 'priest' && role !== 'guard') {
      ctx.fillStyle = HAIR_COLORS[(c.variant >> 2) % HAIR_COLORS.length];
      ctx.beginPath();
      ctx.arc(px, headY - s * 0.025, s * 0.17, Math.PI * 1.02, Math.PI * 1.98);
      ctx.fill();
      if (c.gender === 'f') {
        ctx.beginPath();
        ctx.ellipse(px - s * 0.12, headY + s * 0.08, s * 0.07, s * 0.14, 0.2, 0, 6.3);
        ctx.ellipse(px + s * 0.12, headY + s * 0.08, s * 0.07, s * 0.14, -0.2, 0, 6.3);
        ctx.fill();
      }
    }
    // 종족 특징
    if (c.species === 'elf') {
      ctx.fillStyle = skin;
      ctx.beginPath(); ctx.moveTo(px - s * 0.15, headY - s * 0.02); ctx.lineTo(px - s * 0.28, headY - s * 0.12); ctx.lineTo(px - s * 0.13, headY + s * 0.05); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.moveTo(px + s * 0.15, headY - s * 0.02); ctx.lineTo(px + s * 0.28, headY - s * 0.12); ctx.lineTo(px + s * 0.13, headY + s * 0.05); ctx.closePath(); ctx.fill();
    } else if (c.species === 'orc') {
      ctx.fillStyle = '#f2ead2';
      ctx.beginPath(); ctx.moveTo(px - s * 0.08, headY + s * 0.09); ctx.lineTo(px - s * 0.06, headY + s * 0.19); ctx.lineTo(px - s * 0.02, headY + s * 0.09); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.moveTo(px + s * 0.08, headY + s * 0.09); ctx.lineTo(px + s * 0.06, headY + s * 0.19); ctx.lineTo(px + s * 0.02, headY + s * 0.09); ctx.closePath(); ctx.fill();
    } else if (c.species === 'dwarf') {
      ctx.fillStyle = '#c9c9c9';
      ctx.beginPath(); ctx.ellipse(px, headY + s * 0.14, s * 0.13, s * 0.13, 0, 0, 6.3); ctx.fill();
    }
    // 눈
    const eyeOff = facingLeft ? -s * 0.045 : s * 0.045;
    ctx.fillStyle = role === 'murderer' ? '#ff3b3b' : '#2a2320';
    ctx.beginPath();
    ctx.arc(px + eyeOff - s * 0.045, headY + s * 0.015, Math.max(0.9, s * 0.028), 0, 6.3);
    ctx.arc(px + eyeOff + s * 0.045, headY + s * 0.015, Math.max(0.9, s * 0.028), 0, 6.3);
    ctx.fill();

    // 역할 액세서리
    if (role === 'king') {
      // 왕관
      ctx.fillStyle = '#ffd447';
      ctx.beginPath();
      ctx.moveTo(px - s * 0.16, headY - s * 0.12);
      ctx.lineTo(px - s * 0.17, headY - s * 0.27);
      ctx.lineTo(px - s * 0.08, headY - s * 0.19);
      ctx.lineTo(px, headY - s * 0.3);
      ctx.lineTo(px + s * 0.08, headY - s * 0.19);
      ctx.lineTo(px + s * 0.17, headY - s * 0.27);
      ctx.lineTo(px + s * 0.16, headY - s * 0.12);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#e5484d';
      ctx.beginPath(); ctx.arc(px, headY - s * 0.18, Math.max(1, s * 0.03), 0, 6.3); ctx.fill();
    } else if (role === 'soldier') {
      ctx.fillStyle = '#9aa4b2';
      ctx.beginPath(); ctx.arc(px, headY - s * 0.03, s * 0.175, Math.PI, 0); ctx.fill();
      ctx.fillStyle = '#7d8794';
      ctx.fillRect(px - s * 0.03, headY - s * 0.21, s * 0.06, s * 0.1);
      // 칼
      ctx.strokeStyle = '#d6dbe2';
      ctx.lineWidth = Math.max(1.4, s * 0.05);
      ctx.beginPath();
      ctx.moveTo(px + s * 0.27 + walk * s * 0.05, py - s * 0.34 + bob);
      ctx.lineTo(px + s * 0.36 + walk * s * 0.05, py - s * 0.66 + bob);
      ctx.stroke();
      ctx.strokeStyle = '#8a6238';
      ctx.lineWidth = Math.max(1.2, s * 0.04);
      ctx.beginPath();
      ctx.moveTo(px + s * 0.25 + walk * s * 0.05, py - s * 0.26 + bob);
      ctx.lineTo(px + s * 0.28 + walk * s * 0.05, py - s * 0.38 + bob);
      ctx.stroke();
    } else if (role === 'guard') {
      ctx.fillStyle = '#3f4c66';
      ctx.beginPath(); ctx.arc(px, headY - s * 0.04, s * 0.175, Math.PI, 0); ctx.fill();
      // 창
      ctx.strokeStyle = '#8a6238'; ctx.lineWidth = Math.max(1.3, s * 0.045);
      ctx.beginPath(); ctx.moveTo(px + s * 0.26, py - s * 0.12 + bob); ctx.lineTo(px + s * 0.28, py - s * 0.86 + bob); ctx.stroke();
      ctx.fillStyle = '#cfd6df';
      ctx.beginPath();
      ctx.moveTo(px + s * 0.28, py - s * 0.98 + bob);
      ctx.lineTo(px + s * 0.33, py - s * 0.82 + bob);
      ctx.lineTo(px + s * 0.23, py - s * 0.82 + bob);
      ctx.closePath(); ctx.fill();
    } else if (role === 'hero') {
      // 황금 후광
      const glow = ctx.createRadialGradient(px, headY, 0, px, headY, s * 0.55);
      glow.addColorStop(0, 'rgba(255,235,150,0.5)');
      glow.addColorStop(1, 'rgba(255,215,90,0)');
      ctx.fillStyle = glow;
      ctx.beginPath(); ctx.arc(px, headY, s * 0.55, 0, 6.3); ctx.fill();
      // 황금 머리띠
      ctx.strokeStyle = '#ffd75e'; ctx.lineWidth = Math.max(1.5, s * 0.045);
      ctx.beginPath(); ctx.arc(px, headY - s * 0.02, s * 0.17, Math.PI * 1.08, Math.PI * 1.92); ctx.stroke();
      // 황금 검
      ctx.strokeStyle = '#ffe27a'; ctx.lineWidth = Math.max(1.6, s * 0.055);
      ctx.beginPath();
      ctx.moveTo(px + s * 0.28 + walk * s * 0.04, py - s * 0.34 + bob);
      ctx.lineTo(px + s * 0.38 + walk * s * 0.04, py - s * 0.72 + bob);
      ctx.stroke();
    } else if (role === 'priest') {
      // 사제 두건 + 십자가 지팡이 + 후광
      ctx.fillStyle = '#f6f4ee';
      ctx.beginPath(); ctx.arc(px, headY - s * 0.04, s * 0.18, Math.PI * 0.95, Math.PI * 2.05); ctx.fill();
      ctx.strokeStyle = '#e8c64a'; ctx.lineWidth = Math.max(1.4, s * 0.04);
      ctx.beginPath(); ctx.ellipse(px, headY - s * 0.33, s * 0.13, s * 0.045, 0, 0, 6.3); ctx.stroke();
      ctx.strokeStyle = '#8a6238'; ctx.lineWidth = Math.max(1.3, s * 0.04);
      ctx.beginPath(); ctx.moveTo(px + s * 0.26, py - s * 0.08 + bob); ctx.lineTo(px + s * 0.27, py - s * 0.74 + bob); ctx.stroke();
      ctx.strokeStyle = '#ffd75e'; ctx.lineWidth = Math.max(1.3, s * 0.04);
      ctx.beginPath();
      ctx.moveTo(px + s * 0.27 - s * 0.07, py - s * 0.66 + bob); ctx.lineTo(px + s * 0.27 + s * 0.07, py - s * 0.66 + bob);
      ctx.moveTo(px + s * 0.27, py - s * 0.74 + bob); ctx.lineTo(px + s * 0.27, py - s * 0.56 + bob);
      ctx.stroke();
    } else if (role === 'scholar') {
      // 안경 + 책
      ctx.strokeStyle = '#d8e4ff'; ctx.lineWidth = Math.max(1, s * 0.025);
      ctx.beginPath();
      ctx.arc(px + eyeOff - s * 0.05, headY + s * 0.015, s * 0.042, 0, 6.3);
      ctx.moveTo(px + eyeOff + s * 0.095, headY + s * 0.015);
      ctx.arc(px + eyeOff + s * 0.05, headY + s * 0.015, s * 0.042, 0, 6.3);
      ctx.stroke();
      ctx.fillStyle = '#7a5230';
      ctx.fillRect(px - s * 0.26, py - s * 0.36 + bob, s * 0.14, s * 0.17);
      ctx.fillStyle = '#f2e7d0';
      ctx.fillRect(px - s * 0.245, py - s * 0.35 + bob, s * 0.11, s * 0.15);
    } else if (role === 'murderer') {
      // 어두운 두건 + 붉은 해골 표시
      ctx.fillStyle = '#1c1624';
      ctx.beginPath(); ctx.arc(px, headY - s * 0.03, s * 0.19, Math.PI * 0.9, Math.PI * 2.1); ctx.fill();
      // 붉은 해골
      const skY = headY - s * 0.5 + Math.sin(time * 3 + c.variant) * s * 0.03;
      const skR = s * 0.15;
      ctx.fillStyle = '#e5484d';
      ctx.beginPath(); ctx.arc(px, skY, skR, 0, 6.3); ctx.fill();
      ctx.fillRect(px - skR * 0.55, skY + skR * 0.5, skR * 1.1, skR * 0.55);
      ctx.fillStyle = '#2a0a0c';
      ctx.beginPath();
      ctx.arc(px - skR * 0.38, skY - skR * 0.05, skR * 0.24, 0, 6.3);
      ctx.arc(px + skR * 0.38, skY - skR * 0.05, skR * 0.24, 0, 6.3);
      ctx.fill();
      ctx.fillRect(px - skR * 0.28, skY + skR * 0.72, skR * 0.16, skR * 0.24);
      ctx.fillRect(px + skR * 0.12, skY + skR * 0.72, skR * 0.16, skR * 0.24);
      // 식칼
      ctx.strokeStyle = '#cfd6df'; ctx.lineWidth = Math.max(1.4, s * 0.05);
      ctx.beginPath();
      ctx.moveTo(px + s * 0.24 + walk * s * 0.04, py - s * 0.32 + bob);
      ctx.lineTo(px + s * 0.33 + walk * s * 0.04, py - s * 0.48 + bob);
      ctx.stroke();
    }

    // 상태 표시
    if (c.infected) {
      const a = 0.4 + 0.3 * Math.sin(time * 12 + c.variant);
      ctx.strokeStyle = `rgba(160,90,255,${a.toFixed(3)})`;
      ctx.lineWidth = Math.max(1.5, s * 0.05);
      ctx.beginPath(); ctx.arc(px, py - s * 0.3, s * 0.44, 0, 6.3); ctx.stroke();
    }
    if (c.sick) {
      ctx.fillStyle = 'rgba(120,180,80,0.28)';
      ctx.beginPath(); ctx.arc(px, py - s * 0.38, s * 0.4, 0, 6.3); ctx.fill();
    }
    if (c.burnTimer > 0) {
      for (let k2 = 0; k2 < 2; k2++) {
        const fl = Math.sin(time * 14 + k2 * 2 + c.variant) * 0.5 + 0.5;
        ctx.fillStyle = k2 ? 'rgba(255,220,90,0.9)' : 'rgba(255,120,30,0.9)';
        ctx.beginPath();
        ctx.arc(px + (k2 - 0.5) * s * 0.22, py - s * (0.62 + fl * 0.2), s * (0.11 + fl * 0.06), 0, 6.3);
        ctx.fill();
      }
    }
    if (c.immortal) {
      ctx.fillStyle = 'rgba(255,235,150,0.9)';
      for (let k2 = 0; k2 < 2; k2++) {
        const a = time * 2.5 + k2 * 3.1 + c.variant;
        const sx2 = px + Math.cos(a) * s * 0.4;
        const sy2 = py - s * 0.45 + Math.sin(a * 1.3) * s * 0.25;
        ctx.beginPath(); ctx.arc(sx2, sy2, Math.max(1, s * 0.045), 0, 6.3); ctx.fill();
      }
    }
    if (c.blessed && !c.immortal) {
      ctx.fillStyle = 'rgba(255,240,170,0.65)';
      ctx.beginPath(); ctx.arc(px, py - s * 0.9, Math.max(1.2, s * 0.05), 0, 6.3); ctx.fill();
    }
    this.drawCreatureMarks(ctx, view, c, px, py, isSel, isPoss);
  }

  drawCreatureMarks(ctx, view, c, px, py, isSel, isPoss) {
    const { zoom, time } = view;
    const u = zoom;
    const sc = c.scale || 1;
    const s = u * (c.kind === 'dragon' ? 1.6 : 1) * sc;
    // 체력 바
    if (c.hp < c.maxHp * 0.98) {
      const bw = u * 0.62 * Math.max(1, sc * 0.8);
      const by = py - u * (c.kind === 'dragon' ? 1.7 : c.kind === 'human' ? 0.98 : c.kind === 'golem' ? 1.3 : c.kind === 'kraken' ? 1.6 : 0.72) * sc;
      ctx.fillStyle = 'rgba(0,0,0,0.55)';
      ctx.fillRect(px - bw / 2, by, bw, Math.max(2.5, u * 0.08));
      const r = clamp(c.hp / c.maxHp, 0, 1);
      ctx.fillStyle = r > 0.5 ? '#7dff6b' : r > 0.25 ? '#ffd24a' : '#ff5a5a';
      ctx.fillRect(px - bw / 2, by, bw * r, Math.max(2.5, u * 0.08));
    }
    // 선택/빙의 링
    if (isSel || isPoss) {
      const rr = u * (c.kind === 'dragon' ? 1.2 : c.kind === 'kraken' ? 1.6 : c.kind === 'golem' ? 0.9 : 0.52) * Math.max(1, sc * 0.9);
      const pulse = 0.6 + 0.4 * Math.sin(time * 5);
      ctx.strokeStyle = isPoss ? `rgba(255,225,120,${(0.75 + 0.2 * pulse).toFixed(3)})` : `rgba(255,255,255,${(0.55 + 0.3 * pulse).toFixed(3)})`;
      ctx.lineWidth = Math.max(2, u * 0.07);
      ctx.setLineDash(isPoss ? [u * 0.22, u * 0.12] : []);
      ctx.beginPath();
      ctx.ellipse(px, py + u * 0.05, rr, rr * 0.5, 0, 0, 6.3);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    if (isPoss) {
      // 바라보는 방향 화살표
      ctx.save();
      ctx.translate(px, py - u * 0.3);
      ctx.rotate(c.facing);
      ctx.fillStyle = 'rgba(255,230,140,0.95)';
      ctx.beginPath();
      ctx.moveTo(u * 0.42, 0);
      ctx.lineTo(u * 0.2, -u * 0.13);
      ctx.lineTo(u * 0.2, u * 0.13);
      ctx.closePath(); ctx.fill();
      ctx.restore();
    }
    // 이름표
    if (c.kind === 'human') {
      const isSpecial = c.role !== 'citizen' || c.level > 1;
      const showName = isSel || isPoss || (isSpecial && zoom >= 17) || zoom >= 33;
      if (showName && c.name) {
        const fs = Math.max(9, Math.min(15, zoom * 0.42));
        ctx.font = `600 ${fs}px -apple-system, "Apple SD Gothic Neo", sans-serif`;
        ctx.textAlign = 'center';
        ctx.lineWidth = 3;
        ctx.strokeStyle = 'rgba(0,0,0,0.65)';
        const ny = py - u * (isSpecial ? 1.12 : 1.02) * sc;
        ctx.strokeText(c.name, px, ny);
        ctx.fillStyle = c.role === 'murderer' ? '#ff9a9a' : c.role === 'hero' ? '#ffe79a' : c.role === 'king' ? '#ffe79a' : '#ffffff';
        ctx.fillText(c.name, px, ny);
      }
    } else if ((c.kind === 'demon' || c.kind === 'golem' || c.kind === 'kraken' || c.kind === 'ufo' || c.kind === 'angel' || c.kind === 'skeleton') && (zoom >= 14 || isSel)) {
      const nm = `${c.kind === 'skeleton' ? '💀' : c.kind === 'demon' ? '😈' : c.kind === 'golem' ? '🗿' : c.kind === 'angel' ? '😇' : c.kind === 'kraken' ? '🐙' : '🛸'} ${c.name}`;
      const fs = Math.max(9, Math.min(14, zoom * 0.42));
      ctx.font = `600 ${fs}px -apple-system, "Apple SD Gothic Neo", sans-serif`;
      ctx.textAlign = 'center';
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(0,0,0,0.65)';
      const ny = py - u * (c.kind === 'kraken' ? 1.9 : c.kind === 'golem' ? 1.5 : c.kind === 'ufo' || c.kind === 'angel' ? 1.8 : 1.05) * sc;
      ctx.strokeText(nm, px, ny);
      ctx.fillStyle = c.kind === 'angel' ? '#fff3b0' : '#ffb0a0';
      ctx.fillText(nm, px, ny);
    } else if (c.kind === 'dragon' && zoom >= 12) {
      const fs = Math.max(10, Math.min(15, zoom * 0.46));
      ctx.font = `700 ${fs}px -apple-system, "Apple SD Gothic Neo", sans-serif`;
      ctx.textAlign = 'center';
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(0,0,0,0.65)';
      ctx.strokeText(`🐉 ${c.name}`, px, py - u * 1.85);
      ctx.fillStyle = '#ffb08a';
      ctx.fillText(`🐉 ${c.name}`, px, py - u * 1.85);
    }
    void s;
  }

  drawZombie(ctx, view, c, px, py) {
    const { zoom, time } = view;
    const u = zoom;
    const walk = c.moving ? Math.sin(c.animPhase) : 0;
    const bob = c.moving ? Math.abs(Math.sin(c.animPhase)) * u * 0.03 : Math.sin(time * 2 + c.variant) * u * 0.01;
    const dir = Math.cos(c.facing) >= 0 ? 1 : -1;
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    ctx.beginPath(); ctx.ellipse(px, py + u * 0.06, u * 0.26, u * 0.11, 0, 0, 6.3); ctx.fill();
    // 다리
    ctx.strokeStyle = '#3a3d35'; ctx.lineWidth = Math.max(1.4, u * 0.08); ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(px - u * 0.08, py - u * 0.14 + bob); ctx.lineTo(px - u * 0.1 + walk * u * 0.09, py + u * 0.02);
    ctx.moveTo(px + u * 0.08, py - u * 0.14 + bob); ctx.lineTo(px + u * 0.1 - walk * u * 0.09, py + u * 0.02);
    ctx.stroke();
    // 몸통 (찢어진 옷)
    ctx.fillStyle = '#4a5240';
    ctx.beginPath();
    ctx.moveTo(px - u * 0.15, py - u * 0.16 + bob);
    ctx.lineTo(px - u * 0.12, py - u * 0.5 + bob);
    ctx.lineTo(px + u * 0.12, py - u * 0.5 + bob);
    ctx.lineTo(px + u * 0.15, py - u * 0.16 + bob);
    ctx.closePath(); ctx.fill();
    // 앞으로 뻗은 팔
    ctx.strokeStyle = '#86b06a'; ctx.lineWidth = Math.max(1.4, u * 0.075);
    ctx.beginPath();
    ctx.moveTo(px + dir * u * 0.1, py - u * 0.44 + bob);
    ctx.lineTo(px + dir * u * 0.34, py - u * 0.42 + bob + Math.sin(time * 6 + c.variant) * u * 0.02);
    ctx.moveTo(px + dir * u * 0.06, py - u * 0.42 + bob);
    ctx.lineTo(px + dir * u * 0.28, py - u * 0.34 + bob);
    ctx.stroke();
    // 머리
    const hy = py - u * 0.62 + bob;
    ctx.fillStyle = '#8cba6c';
    ctx.beginPath(); ctx.arc(px + dir * u * 0.03, hy, u * 0.16, 0, 6.3); ctx.fill();
    ctx.fillStyle = '#2a3a22';
    ctx.beginPath(); ctx.arc(px + dir * u * 0.01, hy - u * 0.05, u * 0.15, Math.PI, 6.3); ctx.fill();
    // 붉은 눈
    ctx.fillStyle = '#ff3b3b';
    ctx.beginPath();
    ctx.arc(px + dir * u * 0.09, hy, Math.max(1, u * 0.03), 0, 6.3);
    ctx.arc(px + dir * u * 0.01, hy, Math.max(1, u * 0.03), 0, 6.3);
    ctx.fill();
    // 입
    ctx.strokeStyle = '#2a1a1a'; ctx.lineWidth = Math.max(1, u * 0.03);
    ctx.beginPath(); ctx.moveTo(px + dir * u * 0.02, hy + u * 0.09); ctx.lineTo(px + dir * u * 0.1, hy + u * 0.09); ctx.stroke();
  }

  /* ── 새 괴수 일러스트 ── */
  drawSkeleton(ctx, view, c, px, py) {
    const u = view.zoom * (c.scale || 1); const time = view.time;
    const walk = c.moving ? Math.sin(c.animPhase) : 0;
    const bob = c.moving ? Math.abs(Math.sin(c.animPhase)) * u * 0.03 : Math.sin(time * 2 + c.variant) * u * 0.01;
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    ctx.beginPath(); ctx.ellipse(px, py + u * 0.06, u * 0.26, u * 0.11, 0, 0, 6.3); ctx.fill();
    ctx.strokeStyle = '#d9d4c4'; ctx.lineWidth = Math.max(1.4, u * 0.075); ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(px - u * 0.07, py - u * 0.14 + bob); ctx.lineTo(px - u * 0.09 + walk * u * 0.09, py + u * 0.02);
    ctx.moveTo(px + u * 0.07, py - u * 0.14 + bob); ctx.lineTo(px + u * 0.09 - walk * u * 0.09, py + u * 0.02);
    ctx.stroke();
    // 갈비뼈 몸통
    ctx.strokeStyle = '#e6e1d2'; ctx.lineWidth = Math.max(1.3, u * 0.055);
    for (let i = 0; i < 3; i++) {
      ctx.beginPath(); ctx.moveTo(px - u * 0.11, py - u * (0.18 + i * 0.11) + bob); ctx.lineTo(px + u * 0.11, py - u * (0.18 + i * 0.11) + bob); ctx.stroke();
    }
    ctx.beginPath(); ctx.moveTo(px, py - u * 0.16 + bob); ctx.lineTo(px, py - u * 0.52 + bob); ctx.stroke();
    // 팔 + 낡은 검
    const dir = Math.cos(c.facing) >= 0 ? 1 : -1;
    ctx.strokeStyle = '#e6e1d2';
    ctx.beginPath(); ctx.moveTo(px - dir * u * 0.1, py - u * 0.48 + bob); ctx.lineTo(px - dir * u * 0.26, py - u * 0.28 + bob); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(px + dir * u * 0.1, py - u * 0.48 + bob); ctx.lineTo(px + dir * u * 0.3, py - u * 0.42 + bob); ctx.stroke();
    ctx.strokeStyle = '#9aa4b2'; ctx.lineWidth = Math.max(1.5, u * 0.06);
    ctx.beginPath(); ctx.moveTo(px + dir * u * 0.3, py - u * 0.42 + bob); ctx.lineTo(px + dir * u * 0.44, py - u * 0.78 + bob); ctx.stroke();
    // 해골 머리
    const hy = py - u * 0.64 + bob;
    ctx.fillStyle = '#f2eee0';
    ctx.beginPath(); ctx.arc(px + dir * u * 0.02, hy, u * 0.15, 0, 6.3); ctx.fill();
    ctx.fillRect(px + dir * u * 0.02 - u * 0.08, hy + u * 0.06, u * 0.16, u * 0.08);
    ctx.fillStyle = '#1d1d1d';
    ctx.beginPath();
    ctx.arc(px + dir * u * 0.02 - u * 0.055, hy - u * 0.01, Math.max(1, u * 0.032), 0, 6.3);
    ctx.arc(px + dir * u * 0.02 + u * 0.055, hy - u * 0.01, Math.max(1, u * 0.032), 0, 6.3);
    ctx.fill();
    ctx.fillStyle = '#7dff9c';
    ctx.beginPath(); ctx.arc(px + dir * u * 0.02 - u * 0.055, hy - u * 0.01, Math.max(0.6, u * 0.014), 0, 6.3); ctx.arc(px + dir * u * 0.02 + u * 0.055, hy - u * 0.01, Math.max(0.6, u * 0.014), 0, 6.3); ctx.fill();
  }

  drawDemon(ctx, view, c, px, py) {
    const u = view.zoom * (c.scale || 1); const time = view.time;
    const bob = Math.sin(time * 2.6 + c.variant) * u * 0.025;
    const dir = Math.cos(c.facing) >= 0 ? 1 : -1;
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.beginPath(); ctx.ellipse(px, py + u * 0.08, u * 0.42, u * 0.16, 0, 0, 6.3); ctx.fill();
    // 불꽃 오라
    const glow = ctx.createRadialGradient(px, py - u * 0.5, 0, px, py - u * 0.5, u * 0.9);
    glow.addColorStop(0, 'rgba(255,90,30,0.28)'); glow.addColorStop(1, 'rgba(255,60,10,0)');
    ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(px, py - u * 0.5, u * 0.9, 0, 6.3); ctx.fill();
    // 박쥐 날개
    const flap = Math.sin(time * 6 + c.variant) * u * 0.12;
    ctx.fillStyle = '#4a1420';
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(px + side * u * 0.15, py - u * 0.62 + bob);
      ctx.quadraticCurveTo(px + side * u * 0.85, py - u * (1.05 + flap * 0.5), px + side * u * 1.05, py - u * 0.55 + bob);
      ctx.quadraticCurveTo(px + side * u * 0.68, py - u * 0.65, px + side * u * 0.6, py - u * 0.35 + bob);
      ctx.quadraticCurveTo(px + side * u * 0.4, py - u * 0.55, px + side * u * 0.15, py - u * 0.4 + bob);
      ctx.closePath(); ctx.fill();
    }
    // 몸통
    ctx.fillStyle = '#b22a28';
    ctx.beginPath(); ctx.ellipse(px, py - u * 0.48 + bob, u * 0.26, u * 0.36, 0, 0, 6.3); ctx.fill();
    ctx.fillStyle = '#7a1717';
    ctx.beginPath(); ctx.ellipse(px, py - u * 0.32 + bob, u * 0.18, u * 0.2, 0, 0, 6.3); ctx.fill();
    // 다리
    ctx.strokeStyle = '#8d1f1f'; ctx.lineWidth = Math.max(1.6, u * 0.09); ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(px - u * 0.1, py - u * 0.18 + bob); ctx.lineTo(px - u * 0.13, py + u * 0.04);
    ctx.moveTo(px + u * 0.1, py - u * 0.18 + bob); ctx.lineTo(px + u * 0.13, py + u * 0.04);
    ctx.stroke();
    // 머리 + 뿔
    const hy = py - u * 0.95 + bob;
    ctx.fillStyle = '#c9302c';
    ctx.beginPath(); ctx.arc(px + dir * u * 0.04, hy, u * 0.2, 0, 6.3); ctx.fill();
    ctx.fillStyle = '#2a1a12';
    ctx.beginPath();
    ctx.moveTo(px + dir * u * 0.04 - u * 0.14, hy - u * 0.1); ctx.quadraticCurveTo(px + dir * u * 0.04 - u * 0.3, hy - u * 0.34, px + dir * u * 0.04 - u * 0.1, hy - u * 0.42); ctx.lineTo(px + dir * u * 0.04 - u * 0.04, hy - u * 0.14); ctx.closePath();
    ctx.moveTo(px + dir * u * 0.04 + u * 0.14, hy - u * 0.1); ctx.quadraticCurveTo(px + dir * u * 0.04 + u * 0.3, hy - u * 0.34, px + dir * u * 0.04 + u * 0.1, hy - u * 0.42); ctx.lineTo(px + dir * u * 0.04 + u * 0.04, hy - u * 0.14); ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#ffe36b';
    ctx.beginPath();
    ctx.arc(px + dir * u * 0.04 - u * 0.06, hy, Math.max(1, u * 0.035), 0, 6.3);
    ctx.arc(px + dir * u * 0.04 + u * 0.1, hy, Math.max(1, u * 0.035), 0, 6.3);
    ctx.fill();
  }

  drawGolem(ctx, view, c, px, py) {
    const u = view.zoom * (c.scale || 1); const time = view.time;
    const bob = Math.sin(time * 1.4 + c.variant) * u * 0.015;
    const dir = Math.cos(c.facing) >= 0 ? 1 : -1;
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.beginPath(); ctx.ellipse(px, py + u * 0.1, u * 0.62, u * 0.24, 0, 0, 6.3); ctx.fill();
    // 바위 다리
    ctx.fillStyle = '#6e6a63';
    ctx.fillRect(px - u * 0.34, py - u * 0.42 + bob, u * 0.24, u * 0.46);
    ctx.fillRect(px + u * 0.1, py - u * 0.42 + bob, u * 0.24, u * 0.46);
    // 거대 몸통
    ctx.fillStyle = '#8a857b';
    ctx.beginPath();
    ctx.moveTo(px - u * 0.5, py - u * 0.36 + bob); ctx.lineTo(px - u * 0.42, py - u * 1.02 + bob);
    ctx.lineTo(px + u * 0.42, py - u * 1.02 + bob); ctx.lineTo(px + u * 0.5, py - u * 0.36 + bob); ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(0,0,0,0.16)';
    ctx.beginPath(); ctx.moveTo(px + u * 0.1, py - u * 1.02 + bob); ctx.lineTo(px + u * 0.42, py - u * 1.02 + bob); ctx.lineTo(px + u * 0.5, py - u * 0.36 + bob); ctx.lineTo(px + u * 0.12, py - u * 0.36 + bob); ctx.closePath(); ctx.fill();
    // 주먹 팔
    ctx.fillStyle = '#7a756c';
    ctx.beginPath(); ctx.arc(px - dir * u * 0.55, py - u * 0.45 + bob, u * 0.22, 0, 6.3); ctx.fill();
    ctx.beginPath(); ctx.arc(px + dir * u * 0.55, py - u * 0.45 + bob, u * 0.22, 0, 6.3); ctx.fill();
    // 머리
    ctx.fillStyle = '#9b968c';
    ctx.fillRect(px - u * 0.2, py - u * 1.3 + bob, u * 0.4, u * 0.3);
    // 빛나는 눈
    const glowA = 0.65 + 0.35 * Math.sin(time * 4 + c.variant);
    ctx.fillStyle = `rgba(255,220,110,${glowA.toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(px + dir * u * 0.06 - u * 0.07, py - u * 1.16 + bob, Math.max(1.2, u * 0.045), 0, 6.3);
    ctx.arc(px + dir * u * 0.06 + u * 0.07, py - u * 1.16 + bob, Math.max(1.2, u * 0.045), 0, 6.3);
    ctx.fill();
    // 몸의 균열 발광
    ctx.strokeStyle = `rgba(255,190,80,${(0.45 * glowA).toFixed(3)})`;
    ctx.lineWidth = Math.max(1, u * 0.03);
    ctx.beginPath(); ctx.moveTo(px - u * 0.2, py - u * 0.9 + bob); ctx.lineTo(px - u * 0.02, py - u * 0.72 + bob); ctx.lineTo(px - u * 0.16, py - u * 0.55 + bob); ctx.stroke();
  }

  drawAngel(ctx, view, c, px, py) {
    const u = view.zoom * (c.scale || 1); const time = view.time;
    const hover = Math.sin(time * 2.2 + c.variant) * u * 0.12;
    const cy = py - u * 0.95 + hover;
    const flap = Math.sin(c.wingPhase || time * 5 + c.variant);
    const dir = Math.cos(c.facing) >= 0 ? 1 : -1;
    ctx.fillStyle = 'rgba(0,0,0,0.2)';
    ctx.beginPath(); ctx.ellipse(px, py + u * 0.06, u * 0.5, u * 0.2, 0, 0, 6.3); ctx.fill();
    // 후광
    const halo = ctx.createRadialGradient(px, cy - u * 0.3, 0, px, cy - u * 0.3, u * 1.1);
    halo.addColorStop(0, 'rgba(255,245,190,0.55)'); halo.addColorStop(1, 'rgba(255,235,150,0)');
    ctx.fillStyle = halo; ctx.beginPath(); ctx.arc(px, cy - u * 0.3, u * 1.1, 0, 6.3); ctx.fill();
    // 날개
    ctx.fillStyle = 'rgba(255,255,255,0.92)';
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(px + side * u * 0.1, cy);
      ctx.quadraticCurveTo(px + side * u * 0.75, cy - u * (0.65 + flap * 0.28), px + side * u * 0.98, cy - u * (0.15 + flap * 0.2));
      ctx.quadraticCurveTo(px + side * u * 0.55, cy + u * 0.05, px + side * u * 0.12, cy + u * 0.2);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(255,235,160,0.6)'; ctx.lineWidth = Math.max(1, u * 0.03); ctx.stroke();
    }
    // 로브
    ctx.fillStyle = '#fffdf5';
    ctx.beginPath();
    ctx.moveTo(px - u * 0.22, cy + u * 0.55); ctx.lineTo(px - u * 0.14, cy - u * 0.1);
    ctx.lineTo(px + u * 0.14, cy - u * 0.1); ctx.lineTo(px + u * 0.22, cy + u * 0.55); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#ffd75e';
    ctx.fillRect(px - u * 0.16, cy + u * 0.12, u * 0.32, Math.max(1.2, u * 0.05));
    // 머리
    ctx.fillStyle = '#f7d7b8';
    ctx.beginPath(); ctx.arc(px, cy - u * 0.24, u * 0.14, 0, 6.3); ctx.fill();
    ctx.strokeStyle = '#ffe27a'; ctx.lineWidth = Math.max(1.6, u * 0.05);
    ctx.beginPath(); ctx.ellipse(px, cy - u * 0.46, u * 0.16, u * 0.055, 0, 0, 6.3); ctx.stroke();
    ctx.fillStyle = '#5b7cff';
    ctx.beginPath(); ctx.arc(px + dir * u * 0.03, cy - u * 0.24, Math.max(1, u * 0.028), 0, 6.3); ctx.fill();
  }

  drawKraken(ctx, view, c, px, py) {
    const u = view.zoom * (c.scale || 1); const time = view.time;
    const ph = c.wingPhase || time * 2;
    // 물보라
    ctx.fillStyle = 'rgba(120,210,255,0.25)';
    ctx.beginPath(); ctx.ellipse(px, py + u * 0.2, u * 1.5, u * 0.6, 0, 0, 6.3); ctx.fill();
    // 촉수 6개
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2 + Math.sin(ph + k) * 0.25;
      const len = u * (1.0 + 0.28 * Math.sin(ph * 1.4 + k * 1.7));
      const mx = px + Math.cos(a) * u * 0.7, my = py + Math.sin(a) * u * 0.3 - u * 0.2;
      const ex = px + Math.cos(a) * len, ey = py + Math.sin(a) * len * 0.55 - u * 0.05;
      ctx.strokeStyle = k % 2 ? '#8a2a7a' : '#a03a8e';
      ctx.lineWidth = Math.max(3, u * 0.17); ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(px, py - u * 0.15);
      ctx.quadraticCurveTo(mx + Math.sin(ph * 2 + k) * u * 0.2, my - u * 0.5, ex, ey); ctx.stroke();
      ctx.fillStyle = '#d98ad0';
      ctx.beginPath(); ctx.arc(ex, ey, Math.max(1.5, u * 0.07), 0, 6.3); ctx.fill();
    }
    // 머리(외투)
    ctx.fillStyle = '#6e1f63';
    ctx.beginPath(); ctx.ellipse(px, py - u * 0.35, u * 0.56, u * 0.46, 0, 0, 6.3); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.beginPath(); ctx.ellipse(px - u * 0.15, py - u * 0.55, u * 0.24, u * 0.14, -0.4, 0, 6.3); ctx.fill();
    // 눈 2개
    const bob = Math.sin(time * 2 + c.variant) * u * 0.02;
    ctx.fillStyle = '#ffe36b';
    ctx.beginPath();
    ctx.ellipse(px - u * 0.2, py - u * 0.32 + bob, u * 0.12, u * 0.09, 0.2, 0, 6.3);
    ctx.ellipse(px + u * 0.2, py - u * 0.32 + bob, u * 0.12, u * 0.09, -0.2, 0, 6.3);
    ctx.fill();
    ctx.fillStyle = '#1a0a1a';
    ctx.beginPath();
    ctx.ellipse(px - u * 0.2, py - u * 0.32 + bob, u * 0.05, u * 0.07, 0, 0, 6.3);
    ctx.ellipse(px + u * 0.2, py - u * 0.32 + bob, u * 0.05, u * 0.07, 0, 0, 6.3);
    ctx.fill();
  }

  drawUfo(ctx, view, c, px, py) {
    const u = view.zoom * (c.scale || 1); const time = view.time;
    const hover = Math.sin(time * 2.5 + c.variant) * u * 0.14;
    const cy = py - u * 1.5 + hover;
    // 광선
    const beam = 0.25 + 0.15 * Math.sin(time * 6 + c.variant);
    const grad = ctx.createLinearGradient(px, cy, px, py + u * 0.2);
    grad.addColorStop(0, `rgba(120,255,180,${(beam * 0.7).toFixed(3)})`);
    grad.addColorStop(1, 'rgba(120,255,180,0)');
    ctx.fillStyle = grad;
    ctx.beginPath(); ctx.moveTo(px - u * 0.3, cy + u * 0.1); ctx.lineTo(px + u * 0.3, cy + u * 0.1);
    ctx.lineTo(px + u * 0.85, py + u * 0.2); ctx.lineTo(px - u * 0.85, py + u * 0.2); ctx.closePath(); ctx.fill();
    // 그림자
    ctx.fillStyle = 'rgba(0,0,0,0.2)';
    ctx.beginPath(); ctx.ellipse(px, py + u * 0.08, u * 0.6, u * 0.22, 0, 0, 6.3); ctx.fill();
    // 접시
    ctx.fillStyle = '#9aa7b8';
    ctx.beginPath(); ctx.ellipse(px, cy, u * 0.72, u * 0.24, 0, 0, 6.3); ctx.fill();
    ctx.fillStyle = '#6a7686';
    ctx.beginPath(); ctx.ellipse(px, cy + u * 0.06, u * 0.72, u * 0.16, 0, 0, 6.3); ctx.fill();
    // 돔
    ctx.fillStyle = `rgba(150,235,255,${(0.75 + 0.15 * Math.sin(time * 3)).toFixed(3)})`;
    ctx.beginPath(); ctx.arc(px, cy - u * 0.06, u * 0.34, Math.PI, 0); ctx.fill();
    // 불빛
    const cols = ['#ff5d73', '#ffd75e', '#6ee7ff', '#b48cff', '#7dff8a'];
    for (let k = 0; k < 5; k++) {
      const bx = px + (k - 2) * u * 0.26;
      const on = Math.sin(time * 7 + k * 1.3 + c.variant) > 0;
      ctx.fillStyle = on ? cols[k] : 'rgba(120,130,140,0.6)';
      ctx.beginPath(); ctx.arc(bx, cy + u * 0.12, Math.max(1.4, u * 0.06), 0, 6.3); ctx.fill();
    }
  }

  drawSheep(ctx, view, c, px, py) {
    const { zoom, time } = view;
    const u = zoom;
    const walk = c.moving ? Math.sin(c.animPhase) : 0;
    const bob = Math.sin(time * 2.2 + c.variant) * u * 0.012;
    ctx.fillStyle = 'rgba(0,0,0,0.2)';
    ctx.beginPath(); ctx.ellipse(px, py + u * 0.05, u * 0.26, u * 0.1, 0, 0, 6.3); ctx.fill();
    // 다리
    ctx.strokeStyle = '#4a4038'; ctx.lineWidth = Math.max(1.2, u * 0.055);
    ctx.beginPath();
    ctx.moveTo(px - u * 0.12, py - u * 0.12); ctx.lineTo(px - u * 0.13 + walk * u * 0.06, py + u * 0.02);
    ctx.moveTo(px + u * 0.12, py - u * 0.12); ctx.lineTo(px + u * 0.13 - walk * u * 0.06, py + u * 0.02);
    ctx.moveTo(px - u * 0.04, py - u * 0.1); ctx.lineTo(px - u * 0.04 - walk * u * 0.05, py + u * 0.02);
    ctx.moveTo(px + u * 0.05, py - u * 0.1); ctx.lineTo(px + u * 0.05 + walk * u * 0.05, py + u * 0.02);
    ctx.stroke();
    // 털 뭉치
    ctx.fillStyle = '#f7f4ea';
    ctx.beginPath();
    ctx.arc(px - u * 0.1, py - u * 0.24 + bob, u * 0.15, 0, 6.3);
    ctx.arc(px + u * 0.08, py - u * 0.26 + bob, u * 0.16, 0, 6.3);
    ctx.arc(px, py - u * 0.32 + bob, u * 0.16, 0, 6.3);
    ctx.arc(px - u * 0.02, py - u * 0.2 + bob, u * 0.17, 0, 6.3);
    ctx.fill();
    // 얼굴
    const dir = Math.cos(c.facing) >= 0 ? 1 : -1;
    ctx.fillStyle = '#3c332c';
    ctx.beginPath(); ctx.ellipse(px + dir * u * 0.2, py - u * 0.26 + bob, u * 0.09, u * 0.1, 0, 0, 6.3); ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.arc(px + dir * u * 0.22, py - u * 0.29 + bob, Math.max(0.8, u * 0.022), 0, 6.3); ctx.fill();
  }

  drawWolf(ctx, view, c, px, py) {
    const { zoom, time } = view;
    const u = zoom;
    const walk = c.moving ? Math.sin(c.animPhase) : 0;
    const dir = Math.cos(c.facing) >= 0 ? 1 : -1;
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    ctx.beginPath(); ctx.ellipse(px, py + u * 0.05, u * 0.28, u * 0.1, 0, 0, 6.3); ctx.fill();
    // 꼬리
    ctx.strokeStyle = '#6f7680'; ctx.lineWidth = Math.max(2, u * 0.1); ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(px - dir * u * 0.22, py - u * 0.28);
    ctx.quadraticCurveTo(px - dir * u * 0.38, py - u * 0.36 + Math.sin(time * 4 + c.variant) * u * 0.04, px - dir * u * 0.4, py - u * 0.5);
    ctx.stroke();
    // 다리
    ctx.lineWidth = Math.max(1.4, u * 0.065);
    ctx.beginPath();
    ctx.moveTo(px - u * 0.14, py - u * 0.16); ctx.lineTo(px - u * 0.16 + walk * u * 0.08, py + u * 0.02);
    ctx.moveTo(px + u * 0.14, py - u * 0.16); ctx.lineTo(px + u * 0.16 - walk * u * 0.08, py + u * 0.02);
    ctx.moveTo(px - u * 0.05, py - u * 0.14); ctx.lineTo(px - u * 0.05 - walk * u * 0.07, py + u * 0.02);
    ctx.moveTo(px + u * 0.07, py - u * 0.14); ctx.lineTo(px + u * 0.07 + walk * u * 0.07, py + u * 0.02);
    ctx.stroke();
    // 몸통
    ctx.fillStyle = '#7c828c';
    ctx.beginPath(); ctx.ellipse(px, py - u * 0.28, u * 0.24, u * 0.14, 0, 0, 6.3); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.14)';
    ctx.beginPath(); ctx.ellipse(px - dir * u * 0.02, py - u * 0.32, u * 0.16, u * 0.06, 0, 0, 6.3); ctx.fill();
    // 머리
    const hx = px + dir * u * 0.22, hy = py - u * 0.36;
    ctx.fillStyle = '#6f7680';
    ctx.beginPath(); ctx.ellipse(hx, hy, u * 0.12, u * 0.1, 0, 0, 6.3); ctx.fill();
    // 귀
    ctx.beginPath();
    ctx.moveTo(hx - u * 0.07, hy - u * 0.07); ctx.lineTo(hx - u * 0.1, hy - u * 0.2); ctx.lineTo(hx - u * 0.01, hy - u * 0.12);
    ctx.moveTo(hx + u * 0.07, hy - u * 0.07); ctx.lineTo(hx + u * 0.1, hy - u * 0.2); ctx.lineTo(hx + u * 0.01, hy - u * 0.12);
    ctx.fill();
    // 주둥이
    ctx.fillStyle = '#4b4f57';
    ctx.beginPath(); ctx.ellipse(hx + dir * u * 0.09, hy + u * 0.03, u * 0.055, u * 0.04, 0, 0, 6.3); ctx.fill();
    // 눈
    ctx.fillStyle = '#ffe36b';
    ctx.beginPath(); ctx.arc(hx + dir * u * 0.03, hy - u * 0.01, Math.max(1, u * 0.022), 0, 6.3); ctx.fill();
  }

  drawDragon(ctx, view, c, px, py) {
    const { zoom, time } = view;
    const u = zoom;
    const hover = Math.sin(time * 2.4 + c.variant) * u * 0.12;
    const flap = Math.sin(c.wingPhase || time * 6 + c.variant);
    const dir = Math.cos(c.facing) >= 0 ? 1 : -1;
    const cy = py - u * 0.9 + hover;

    // 바닥 그림자
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.beginPath(); ctx.ellipse(px, py + u * 0.05, u * 0.75, u * 0.3, 0, 0, 6.3); ctx.fill();

    // 날개 (뒤쪽)
    ctx.fillStyle = '#8a2e22';
    for (const side of [-1, 1]) {
      const wy = cy - u * 0.15;
      const tipY = wy - u * (0.55 + flap * 0.28);
      ctx.beginPath();
      ctx.moveTo(px + side * u * 0.15, wy);
      ctx.quadraticCurveTo(px + side * u * 0.85, tipY - u * 0.1, px + side * u * 1.15, tipY + u * 0.18);
      ctx.quadraticCurveTo(px + side * u * 0.75, wy + u * 0.25, px + side * u * 0.2, wy + u * 0.22);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,170,120,0.5)';
      ctx.lineWidth = Math.max(1, u * 0.035);
      ctx.beginPath();
      ctx.moveTo(px + side * u * 0.15, wy);
      ctx.lineTo(px + side * u * 1.1, tipY + u * 0.16);
      ctx.stroke();
    }
    // 꼬리
    ctx.strokeStyle = '#a63728'; ctx.lineWidth = Math.max(3, u * 0.2); ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(px - dir * u * 0.35, cy + u * 0.12);
    ctx.quadraticCurveTo(px - dir * u * 0.95, cy + u * 0.3 + Math.sin(time * 3 + c.variant) * u * 0.1, px - dir * u * 1.15, cy - u * 0.12);
    ctx.stroke();
    ctx.fillStyle = '#ffb347';
    ctx.beginPath();
    ctx.arc(px - dir * u * 1.18, cy - u * 0.14, u * 0.09, 0, 6.3);
    ctx.fill();

    // 몸통
    ctx.fillStyle = '#c9452e';
    ctx.beginPath(); ctx.ellipse(px, cy + u * 0.08, u * 0.46, u * 0.3, 0, 0, 6.3); ctx.fill();
    ctx.fillStyle = '#e6a04a';
    ctx.beginPath(); ctx.ellipse(px + dir * u * 0.05, cy + u * 0.2, u * 0.28, u * 0.14, 0, 0, 6.3); ctx.fill();
    // 목 + 머리
    ctx.fillStyle = '#c9452e';
    ctx.beginPath();
    ctx.ellipse(px + dir * u * 0.5, cy - u * 0.08, u * 0.24, u * 0.18, 0, 0, 6.3);
    ctx.fill();
    // 뿔
    ctx.fillStyle = '#f2e2c4';
    ctx.beginPath();
    ctx.moveTo(px + dir * u * 0.42, cy - u * 0.22);
    ctx.lineTo(px + dir * u * 0.36, cy - u * 0.46);
    ctx.lineTo(px + dir * u * 0.52, cy - u * 0.24);
    ctx.closePath(); ctx.fill();
    // 눈
    ctx.fillStyle = '#ffe36b';
    ctx.beginPath(); ctx.arc(px + dir * u * 0.58, cy - u * 0.12, Math.max(1.2, u * 0.045), 0, 6.3); ctx.fill();
    ctx.fillStyle = '#221008';
    ctx.beginPath(); ctx.arc(px + dir * u * 0.6, cy - u * 0.12, Math.max(0.7, u * 0.02), 0, 6.3); ctx.fill();
    // 입 불빛 (브레스 중)
    if (c.breathing) {
      const g = ctx.createRadialGradient(px + dir * u * 0.72, cy - u * 0.02, 0, px + dir * u * 0.72, cy - u * 0.02, u * 0.5);
      g.addColorStop(0, 'rgba(255,240,150,0.95)');
      g.addColorStop(0.5, 'rgba(255,140,30,0.7)');
      g.addColorStop(1, 'rgba(255,80,10,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(px + dir * u * 0.72, cy - u * 0.02, u * 0.5, 0, 6.3); ctx.fill();
    }
  }

  /* ─────────────────────────────────────────────
     파티클
     ───────────────────────────────────────────── */
  emitAmbient(world, view, dt) {
    const { bounds, zoom, time } = view;
    this._emitAcc += dt;
    const fl = world.flames;
    // 불타는 타일 이펙트
    for (let y = bounds.y0; y <= bounds.y1; y++) {
      for (let x = bounds.x0; x <= bounds.x1; x++) {
        const i = y * world.width + x;
        if (fl[i] > 0 && Math.random() < 0.08) {
          this.emitParticle('ember', x + 0.5 + (Math.random() - 0.5) * 0.7, y + 0.4,
            { vx: (Math.random() - 0.5) * 0.7, vy: -0.7 - Math.random() * 0.8, life: 0.6 + Math.random() * 0.6, size: 0.07 + Math.random() * 0.06, color: Math.random() < 0.5 ? '#ffb347' : '#ff6a1f' });
        }
        if (world.plague[i] > 40 && Math.random() < 0.008) {
          this.emitParticle('smoke', x + 0.5, y + 0.5, { vx: (Math.random() - 0.5) * 0.3, vy: -0.2, life: 1.2, size: 0.35 + Math.random() * 0.25, color: '130,200,74' });
        }
      }
    }
    // 건물 연기
    for (const b of world.buildings) {
      if (b.destroyed) continue;
      if (b.x < bounds.x0 - 2 || b.x > bounds.x1 + 2 || b.y < bounds.y0 - 2 || b.y > bounds.y1 + 2) continue;
      if (b.burning > 0 && Math.random() < 0.25) {
        this.emitParticle('smoke', b.x + (Math.random() - 0.5) * b.size * 0.5, b.y - 0.3,
          { vx: (Math.random() - 0.5) * 0.3, vy: -0.55 - Math.random() * 0.3, life: 1.1 + Math.random() * 0.5, size: 0.35 + Math.random() * 0.3, color: '70,70,75' });
      } else if (b.type === 'house' && b.progress >= 1 && Math.random() < 0.006) {
        this.emitParticle('smoke', b.x + 0.2, b.y - 0.45,
          { vx: 0.08 + Math.random() * 0.1, vy: -0.25 - Math.random() * 0.15, life: 1.6, size: 0.16, color: '220,225,235' });
      }
    }
    // 토네이도 파편
    for (const e of world.effects) {
      if (e.type === 'tornado' && Math.random() < 0.5) {
        const a = Math.random() * 6.28;
        this.emitParticle('debris', e.x + Math.cos(a) * 1.5, e.y + Math.sin(a) * 1.5 - Math.random() * 2,
          { vx: Math.cos(a + 1.5) * 1.6, vy: -0.8 + Math.random(), life: 0.8, size: 0.12 + Math.random() * 0.1, color: Math.random() < 0.4 ? '#8a6238' : '#6b7a4a' });
      }
    }
    void zoom; void time;
  }

  drawParticles(ctx, view) {
    const { zoom, sxOf, syOf } = view;
    for (const p of this.particles) {
      const a = clamp(p.life / p.maxLife, 0, 1);
      const sx = sxOf(p.x), sy = syOf(p.y);
      if (p.type === 'smoke') {
        const r = p.size * zoom * (1.5 - a * 0.5);
        ctx.fillStyle = `rgba(${p.color},${(a * 0.32).toFixed(3)})`;
        ctx.beginPath(); ctx.arc(sx, sy, r, 0, 6.3); ctx.fill();
        ctx.fillStyle = `rgba(${p.color},${(a * 0.18).toFixed(3)})`;
        ctx.beginPath(); ctx.arc(sx + r * 0.3, sy - r * 0.2, r * 0.75, 0, 6.3); ctx.fill();
      } else if (p.type === 'ember') {
        ctx.fillStyle = hexA(p.color, a);
        const sz = Math.max(1.2, p.size * zoom);
        ctx.fillRect(sx - sz / 2, sy - sz / 2, sz, sz);
      } else if (p.type === 'star') {
        ctx.fillStyle = hexA(p.color, a);
        const r = p.size * zoom;
        ctx.beginPath();
        ctx.moveTo(sx, sy - r * 1.6); ctx.lineTo(sx + r * 0.5, sy - r * 0.4); ctx.lineTo(sx + r * 1.6, sy);
        ctx.lineTo(sx + r * 0.5, sy + r * 0.4); ctx.lineTo(sx, sy + r * 1.6); ctx.lineTo(sx - r * 0.5, sy + r * 0.4);
        ctx.lineTo(sx - r * 1.6, sy); ctx.lineTo(sx - r * 0.5, sy - r * 0.4);
        ctx.closePath(); ctx.fill();
      } else if (p.type === 'debris') {
        ctx.save();
        ctx.translate(sx, sy); ctx.rotate(p.rot);
        ctx.fillStyle = hexA(p.color, a);
        const sz = p.size * zoom;
        ctx.fillRect(-sz / 2, -sz / 2, sz, sz * 0.6);
        ctx.restore();
      } else {
        ctx.fillStyle = hexA(p.color, a);
        ctx.beginPath(); ctx.arc(sx, sy, Math.max(1, p.size * zoom), 0, 6.3); ctx.fill();
      }
    }
  }

  /* ─────────────────────────────────────────────
     시각 효과
     ───────────────────────────────────────────── */
  drawEffects(ctx, view) {
    const { world } = view;
    for (const e of world.effects) {
      const p = clamp(e.t / (e.dur || 0.5), 0, 1);
      switch (e.type) {
        case 'ring': this.drawRing(ctx, view, e, p); break;
        case 'explosion': this.drawExplosion(ctx, view, e, p); break;
        case 'flash': this.drawFlash(ctx, view, e, p); break;
        case 'lightning': this.drawLightning(ctx, view, e, p); break;
        case 'meteor': this.drawMeteor(ctx, view, e, p); break;
        case 'nuke': this.drawNuke(ctx, view, e, p); break;
        case 'tornado': this.drawTornado(ctx, view, e, p); break;
        case 'breath': this.drawBreath(ctx, view, e, p); break;
        case 'rain': this.drawRainArea(ctx, view, e, p); break;
        case 'acid': this.drawAcidArea(ctx, view, e, p); break;
        case 'bless': this.drawBless(ctx, view, e, p); break;
        case 'fireworks': this.drawFireworks(ctx, view, e, p); break;
        case 'muzzle': this.drawMuzzle(ctx, view, e, p); break;
        case 'slash': this.drawSlash(ctx, view, e, p); break;
        case 'bite': this.drawBite(ctx, view, e, p); break;
        case 'hit': this.drawHit(ctx, view, e, p); break;
        case 'chips': this.drawChips(ctx, view, e, p); break;
        case 'hearts': this.drawHearts(ctx, view, e, p); break;
        case 'earthquake': this.drawEarthquakeFx(ctx, view, e, p); break;
        case 'blackhole': this.drawBlackhole(ctx, view, e, p); break;
        case 'tsar': this.drawTsar(ctx, view, e, p); break;
        case 'tsunami': this.drawTsunami(ctx, view, e, p); break;
        case 'volcano': this.drawVolcano(ctx, view, e, p); break;
        case 'goldrain': this.drawGoldRain(ctx, view, e, p); break;
        case 'godray': this.drawGodRay(ctx, view, e, p); break;
        case 'ufoBeam': this.drawUfoBeam(ctx, view, e, p); break;
        default: break;
      }
    }
  }

  drawRing(ctx, v, e, p) {
    const sx = v.sxOf(e.x), sy = v.syOf(e.y);
    const r = Math.max(2, (e.radius || 1) * v.zoom * (0.2 + 0.8 * p));
    ctx.strokeStyle = hexA(e.color || '#ffffff', (1 - p) * 0.8);
    ctx.lineWidth = Math.max(1.5, (1 - p) * v.zoom * 0.12);
    ctx.beginPath(); ctx.arc(sx, sy, r, 0, 6.3); ctx.stroke();
  }

  drawExplosion(ctx, v, e, p) {
    const sx = v.sxOf(e.x), sy = v.syOf(e.y);
    const maxR = (e.radius || 3) * v.zoom;
    const r = maxR * (0.35 + 0.65 * Math.sqrt(p));
    const grad = ctx.createRadialGradient(sx, sy, 0, sx, sy, r);
    grad.addColorStop(0, `rgba(255,250,220,${(1 - p).toFixed(3)})`);
    grad.addColorStop(0.35, `rgba(255,190,70,${(0.9 * (1 - p)).toFixed(3)})`);
    grad.addColorStop(0.7, `rgba(255,100,30,${(0.6 * (1 - p)).toFixed(3)})`);
    grad.addColorStop(1, 'rgba(255,60,10,0)');
    ctx.fillStyle = grad;
    ctx.beginPath(); ctx.arc(sx, sy, r, 0, 6.3); ctx.fill();
    ctx.strokeStyle = `rgba(255,240,200,${(0.7 * (1 - p)).toFixed(3)})`;
    ctx.lineWidth = Math.max(1.5, v.zoom * 0.1 * (1 - p));
    ctx.beginPath(); ctx.arc(sx, sy, r * 1.1, 0, 6.3); ctx.stroke();
    // 스파크
    for (let k = 0; k < 8; k++) {
      const a = prand(e.id || 1, k) * 6.28;
      const d = r * (0.6 + 0.5 * prand(e.id || 1, k + 20));
      ctx.fillStyle = `rgba(255,220,120,${(1 - p).toFixed(3)})`;
      ctx.beginPath(); ctx.arc(sx + Math.cos(a) * d, sy + Math.sin(a) * d, Math.max(1, v.zoom * 0.07), 0, 6.3); ctx.fill();
    }
  }

  drawFlash(ctx, v, e, p) {
    const sx = v.sxOf(e.x), sy = v.syOf(e.y);
    const white = e.white;
    if (white) {
      ctx.fillStyle = `rgba(255,255,245,${(0.55 * (1 - p)).toFixed(3)})`;
      ctx.fillRect(0, 0, v.cssW, v.cssH);
    }
    const r = (e.radius || 4) * v.zoom * (0.5 + p);
    const grad = ctx.createRadialGradient(sx, sy, 0, sx, sy, r);
    grad.addColorStop(0, `rgba(255,250,220,${(0.8 * (1 - p)).toFixed(3)})`);
    grad.addColorStop(1, 'rgba(255,250,220,0)');
    ctx.fillStyle = grad;
    ctx.beginPath(); ctx.arc(sx, sy, r, 0, 6.3); ctx.fill();
  }

  drawLightning(ctx, v, e, p) {
    const sx = v.sxOf(e.x), sy = v.syOf(e.y);
    const topY = sy - v.zoom * 10;
    const seed = e.seed || 7;
    const alpha = p < 0.15 ? 1 : 1 - (p - 0.15) / 0.85;
    const points = [{ x: sx, y: topY }];
    const segs = 8;
    for (let k = 1; k < segs; k++) {
      const t = k / segs;
      points.push({
        x: sx + (prand(seed, k) - 0.5) * v.zoom * 2.2 * (1 - t * 0.5),
        y: topY + (sy - topY) * t
      });
    }
    points.push({ x: sx, y: sy });
    const drawPath = (pts) => {
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
      ctx.stroke();
    };
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    // 글로우
    ctx.strokeStyle = `rgba(150,220,255,${(0.45 * alpha).toFixed(3)})`;
    ctx.lineWidth = Math.max(5, v.zoom * 0.5);
    drawPath(points);
    // 코어
    ctx.strokeStyle = `rgba(255,255,255,${alpha.toFixed(3)})`;
    ctx.lineWidth = Math.max(2, v.zoom * 0.16);
    drawPath(points);
    // 가지
    ctx.lineWidth = Math.max(1.2, v.zoom * 0.08);
    for (let b = 0; b < 2; b++) {
      const startIdx = 3 + b * 2;
      if (startIdx >= points.length - 1) continue;
      const sp = points[startIdx];
      ctx.strokeStyle = `rgba(220,245,255,${(0.8 * alpha).toFixed(3)})`;
      ctx.beginPath();
      ctx.moveTo(sp.x, sp.y);
      ctx.lineTo(sp.x + (prand(seed + b * 13, 1) - 0.5) * v.zoom * 2.4, sp.y + v.zoom * 1.6);
      ctx.lineTo(sp.x + (prand(seed + b * 13, 2) - 0.5) * v.zoom * 3.2, sp.y + v.zoom * 2.8);
      ctx.stroke();
    }
    // 지면 섬광
    const gr = ctx.createRadialGradient(sx, sy, 0, sx, sy, v.zoom * 2.2);
    gr.addColorStop(0, `rgba(210,240,255,${(0.7 * alpha).toFixed(3)})`);
    gr.addColorStop(1, 'rgba(210,240,255,0)');
    ctx.fillStyle = gr;
    ctx.beginPath(); ctx.arc(sx, sy, v.zoom * 2.2, 0, 6.3); ctx.fill();
  }

  drawMeteor(ctx, v, e, p) {
    const ease = p * p;
    const x0 = v.sxOf(e.x0), y0 = v.syOf(e.y0);
    const x1 = v.sxOf(e.x), y1 = v.syOf(e.y);
    const mx = x0 + (x1 - x0) * ease;
    const my = y0 + (y1 - y0) * ease;
    // 착탄 지점 예고 그림자
    const shadowR = v.zoom * (0.4 + ease * (e.radius || 4) * 0.9);
    ctx.fillStyle = `rgba(0,0,0,${(0.12 + 0.25 * ease).toFixed(3)})`;
    ctx.beginPath(); ctx.ellipse(x1, y1, shadowR, shadowR * 0.55, 0, 0, 6.3); ctx.fill();
    ctx.strokeStyle = `rgba(255,120,50,${(0.35 + 0.5 * ease).toFixed(3)})`;
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.ellipse(x1, y1, shadowR, shadowR * 0.55, 0, 0, 6.3); ctx.stroke();
    // 궤적
    const tx = x0 + (x1 - x0) * Math.max(0, ease - 0.12);
    const ty = y0 + (y1 - y0) * Math.max(0, ease - 0.12);
    const grad = ctx.createLinearGradient(tx, ty, mx, my);
    grad.addColorStop(0, 'rgba(255,120,30,0)');
    grad.addColorStop(0.7, 'rgba(255,170,60,0.75)');
    grad.addColorStop(1, 'rgba(255,245,200,0.95)');
    ctx.strokeStyle = grad;
    ctx.lineWidth = Math.max(2.5, v.zoom * 0.32 * (0.6 + ease * 0.6));
    ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(mx, my); ctx.stroke();
    // 화구
    const r = v.zoom * (0.45 + ease * 0.35);
    const g2 = ctx.createRadialGradient(mx, my, 0, mx, my, r * 2);
    g2.addColorStop(0, 'rgba(255,255,240,1)');
    g2.addColorStop(0.35, 'rgba(255,210,90,0.95)');
    g2.addColorStop(0.7, 'rgba(255,110,30,0.7)');
    g2.addColorStop(1, 'rgba(255,70,10,0)');
    ctx.fillStyle = g2;
    ctx.beginPath(); ctx.arc(mx, my, r * 2, 0, 6.3); ctx.fill();
  }

  drawNuke(ctx, v, e, p) {
    const sx = v.sxOf(e.x), sy = v.syOf(e.y);
    const R = (e.radius || 12) * v.zoom;
    const t = e.t;
    if (t < 0.32) {
      // 투하 중인 작은 낙하체
      const fp = t / 0.32;
      ctx.fillStyle = 'rgba(255,240,200,0.9)';
      ctx.beginPath(); ctx.arc(sx, sy - v.zoom * 6 * (1 - fp), v.zoom * 0.3 + fp * v.zoom * 0.4, 0, 6.3); ctx.fill();
      return;
    }
    const nt = t - 0.32;
    // 충격파 링
    const ringP = clamp(nt / 1.3, 0, 1);
    for (let k = 0; k < 2; k++) {
      const rp = clamp(ringP - k * 0.12, 0, 1);
      if (rp <= 0) continue;
      const rr = R * 1.55 * Math.sqrt(rp);
      ctx.strokeStyle = `rgba(255,245,205,${((1 - rp) * 0.85).toFixed(3)})`;
      ctx.lineWidth = Math.max(2, v.zoom * 0.35 * (1 - rp));
      ctx.beginPath(); ctx.arc(sx, sy, rr, 0, 6.3); ctx.stroke();
    }
    // 지면 화광
    const groundA = clamp(1 - nt / 2.2, 0, 1);
    const gg = ctx.createRadialGradient(sx, sy, 0, sx, sy, R * 1.3);
    gg.addColorStop(0, `rgba(255,240,180,${(0.85 * groundA).toFixed(3)})`);
    gg.addColorStop(0.4, `rgba(255,150,50,${(0.65 * groundA).toFixed(3)})`);
    gg.addColorStop(1, 'rgba(255,90,20,0)');
    ctx.fillStyle = gg;
    ctx.beginPath(); ctx.arc(sx, sy, R * 1.3, 0, 6.3); ctx.fill();
    // 버섯구름
    const rise = clamp(nt / 1.4, 0, 1);
    const fade = clamp(1 - (nt - 1.4) / 1.5, 0, 1);
    const capY = sy - R * 0.65 * rise - v.zoom * 0.5;
    const capR = R * (0.42 + 0.33 * rise);
    const alpha = fade;
    if (alpha > 0.01) {
      // 줄기
      const stemGrad = ctx.createLinearGradient(sx - R * 0.2, 0, sx + R * 0.2, 0);
      stemGrad.addColorStop(0, 'rgba(120,90,70,0)');
      stemGrad.addColorStop(0.5, `rgba(255,170,70,${(0.65 * alpha).toFixed(3)})`);
      stemGrad.addColorStop(1, 'rgba(120,90,70,0)');
      ctx.fillStyle = stemGrad;
      ctx.beginPath();
      ctx.moveTo(sx - R * 0.07, sy);
      ctx.quadraticCurveTo(sx - R * 0.16, sy - R * 0.3 * rise, sx - R * 0.2, capY);
      ctx.lineTo(sx + R * 0.2, capY);
      ctx.quadraticCurveTo(sx + R * 0.16, sy - R * 0.3 * rise, sx + R * 0.07, sy);
      ctx.closePath(); ctx.fill();
      // 구름 갓
      const blobs = [
        [0, 0, 1, '255,200,90'], [-0.55, 0.18, 0.6, '255,150,60'], [0.55, 0.18, 0.62, '255,150,60'],
        [-0.3, -0.32, 0.55, '255,230,150'], [0.3, -0.34, 0.58, '255,220,130'],
        [-0.82, 0.36, 0.42, '90,76,68'], [0.82, 0.36, 0.44, '90,76,68'], [0, 0.42, 0.5, '110,85,70']
      ];
      for (let k = 0; k < blobs.length; k++) {
        const [bx, by, bs, col] = blobs[k];
        const g = ctx.createRadialGradient(sx + bx * capR, capY + by * capR, 0, sx + bx * capR, capY + by * capR, capR * bs);
        g.addColorStop(0, `rgba(${col},${(0.88 * alpha).toFixed(3)})`);
        g.addColorStop(0.65, `rgba(${col},${(0.62 * alpha).toFixed(3)})`);
        g.addColorStop(1, `rgba(${col},0)`);
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.arc(sx + bx * capR, capY + by * capR, capR * bs, 0, 6.3); ctx.fill();
      }
    }
    void p;
  }

  drawTornado(ctx, v, e, p) {
    const sx = v.sxOf(e.x), sy = v.syOf(e.y);
    const zoom = v.zoom;
    const height = zoom * 7;
    const topW = zoom * 2.4, botW = zoom * 0.5;
    // 지면 먼지
    ctx.fillStyle = 'rgba(200,210,220,0.25)';
    ctx.beginPath(); ctx.ellipse(sx, sy, zoom * 2.2, zoom * 0.7, 0, 0, 6.3); ctx.fill();
    // 깔때기: 아래부터 위로 겹친 타원
    const layers = 16;
    for (let i = 0; i < layers; i++) {
      const t = i / (layers - 1);
      const y = sy - height * t;
      const w = botW + (topW - botW) * Math.pow(t, 1.4);
      const wiggle = Math.sin(e.phase + t * 5) * w * 0.22;
      const a = 0.55 - t * 0.18;
      ctx.fillStyle = `rgba(${70 + Math.round(t * 40)},${80 + Math.round(t * 42)},${95 + Math.round(t * 45)},${a.toFixed(3)})`;
      ctx.beginPath(); ctx.ellipse(sx + wiggle, y, w, w * 0.32, 0, 0, 6.3); ctx.fill();
      // 소용돌이 선
      ctx.strokeStyle = `rgba(230,238,248,${(0.22 - t * 0.1).toFixed(3)})`;
      ctx.lineWidth = Math.max(1, zoom * 0.06);
      ctx.beginPath();
      ctx.ellipse(sx + wiggle, y, w * 0.8, w * 0.24, 0, e.phase + i, e.phase + i + 2.2);
      ctx.stroke();
    }
    // 상단 먹구름
    ctx.fillStyle = 'rgba(62,72,88,0.78)';
    for (let k = 0; k < 4; k++) {
      ctx.beginPath();
      ctx.arc(sx + (k - 1.5) * topW * 0.45, sy - height - zoom * 0.3 + Math.sin(e.phase + k) * zoom * 0.12, topW * 0.62, 0, 6.3);
      ctx.fill();
    }
    // 떠도는 파편
    for (let k = 0; k < 7; k++) {
      const t = (prand(e.id || 3, k) + e.t * 1.8) % 1;
      const ang = e.phase + k * 1.7 + t * 7;
      const yy = sy - height * t;
      const ww = botW + (topW - botW) * Math.pow(t, 1.4);
      ctx.fillStyle = 'rgba(120,100,80,0.8)';
      ctx.fillRect(sx + Math.cos(ang) * ww + Math.sin(e.phase + t * 5) * ww * 0.2, yy, Math.max(2, zoom * 0.1), Math.max(2, zoom * 0.1));
    }
    void p;
  }

  drawBreath(ctx, v, e, p) {
    const sx = v.sxOf(e.x), sy = v.syOf(e.y) - v.zoom * 0.9;
    const len = v.zoom * 6.5;
    const alpha = 0.85 * (1 - p * 0.7);
    const ang = e.angle || 0;
    const half = 0.46;
    const flick = Math.sin(v.time * 24) * 0.05;
    const grad = ctx.createRadialGradient(sx, sy, 0, sx, sy, len);
    grad.addColorStop(0, `rgba(255,250,200,${alpha.toFixed(3)})`);
    grad.addColorStop(0.3, `rgba(255,190,60,${(alpha * 0.85).toFixed(3)})`);
    grad.addColorStop(0.7, `rgba(255,100,25,${(alpha * 0.55).toFixed(3)})`);
    grad.addColorStop(1, 'rgba(255,60,10,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.arc(sx, sy, len, ang - half + flick, ang + half - flick);
    ctx.closePath(); ctx.fill();
    // 불티
    for (let k = 0; k < 6; k++) {
      const tt = ((prand(e.id || 5, k) + v.time * 1.5) % 1);
      const a2 = ang + (prand(e.id || 5, k + 9) - 0.5) * half * 1.6;
      const d = len * tt;
      ctx.fillStyle = `rgba(255,235,150,${((1 - tt) * 0.9).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(sx + Math.cos(a2) * d, sy + Math.sin(a2) * d + Math.sin(tt * 6) * v.zoom * 0.1, Math.max(1.2, v.zoom * 0.08), 0, 6.3);
      ctx.fill();
    }
  }

  drawRainArea(ctx, v, e, p) {
    const sx = v.sxOf(e.x), sy = v.syOf(e.y);
    const R = (e.radius || 4.5) * v.zoom;
    const a = 0.5 * Math.sin(Math.PI * clamp(p, 0.02, 1));
    ctx.strokeStyle = `rgba(150,215,255,${(a * 0.35).toFixed(3)})`;
    ctx.lineWidth = Math.max(1.5, v.zoom * 0.06);
    ctx.beginPath(); ctx.arc(sx, sy, R, 0, 6.3); ctx.stroke();
    for (let k = 0; k < 26; k++) {
      const px0 = prand(e.id || 9, k) * 2 - 1;
      const py0 = prand(e.id || 9, k + 40) * 2 - 1;
      if (px0 * px0 + py0 * py0 > 1) continue;
      const tt = ((prand(e.id || 9, k + 80) + v.time * 2.2) % 1);
      const x = sx + px0 * R * 0.95;
      const y = sy + py0 * R * 0.6 - tt * R * 0.7 + R * 0.3;
      ctx.strokeStyle = `rgba(190,230,255,${(a * (1 - tt) * 0.9).toFixed(3)})`;
      ctx.lineWidth = Math.max(1.2, v.zoom * 0.045);
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - v.zoom * 0.12, y + v.zoom * 0.5); ctx.stroke();
    }
  }

  drawAcidArea(ctx, v, e, p) {
    const sx = v.sxOf(e.x), sy = v.syOf(e.y);
    const R = (e.radius || 4.5) * v.zoom;
    const a = 0.55 * Math.sin(Math.PI * clamp(p, 0.02, 1));
    for (let k = 0; k < 7; k++) {
      const ox = (prand(e.id || 11, k) - 0.5) * R * 1.3;
      const oy = (prand(e.id || 11, k + 20) - 0.5) * R * 0.9;
      const rr = R * (0.35 + 0.25 * prand(e.id || 11, k + 40));
      const g = ctx.createRadialGradient(sx + ox, sy + oy, 0, sx + ox, sy + oy, rr);
      g.addColorStop(0, `rgba(140,220,70,${(a * 0.6).toFixed(3)})`);
      g.addColorStop(1, 'rgba(90,180,50,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(sx + ox + Math.sin(v.time * 1.5 + k) * R * 0.08, sy + oy, rr, 0, 6.3); ctx.fill();
    }
    // 거품
    for (let k = 0; k < 10; k++) {
      const tt = ((prand(e.id || 13, k) + v.time * 0.5) % 1);
      const ang = prand(e.id || 13, k + 30) * 6.28;
      const d = Math.sqrt(prand(e.id || 13, k + 60)) * R * 0.85;
      ctx.strokeStyle = `rgba(200,255,150,${(a * (1 - tt)).toFixed(3)})`;
      ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.arc(sx + Math.cos(ang) * d, sy + Math.sin(ang) * d * 0.7, Math.max(1.5, v.zoom * 0.08 * (0.4 + tt)), 0, 6.3); ctx.stroke();
    }
  }

  drawBless(ctx, v, e, p) {
    const sx = v.sxOf(e.x), sy = v.syOf(e.y);
    const R = (e.radius || 4) * v.zoom;
    const a = Math.sin(Math.PI * clamp(p, 0.02, 1));
    const g = ctx.createRadialGradient(sx, sy, 0, sx, sy, R);
    g.addColorStop(0, `rgba(255,240,170,${(a * 0.4).toFixed(3)})`);
    g.addColorStop(1, 'rgba(255,215,90,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(sx, sy, R, 0, 6.3); ctx.fill();
    ctx.strokeStyle = `rgba(255,235,150,${(a * 0.65).toFixed(3)})`;
    ctx.lineWidth = Math.max(1.5, v.zoom * 0.07);
    ctx.beginPath(); ctx.arc(sx, sy, R * (0.4 + 0.6 * p), 0, 6.3); ctx.stroke();
    // 별가루
    const count = e.small ? 10 : 22;
    for (let k = 0; k < count; k++) {
      const ang = prand(e.id || 17, k) * 6.28;
      const d = Math.sqrt(prand(e.id || 17, k + 30)) * R * 0.9;
      const fall = ((prand(e.id || 17, k + 60) + p) % 1);
      const px0 = sx + Math.cos(ang) * d;
      const py0 = sy + Math.sin(ang) * d * 0.65 - R * 0.45 + fall * R * 0.9;
      const sa = (1 - fall) * a * 0.95;
      ctx.fillStyle = `rgba(255,240,160,${sa.toFixed(3)})`;
      const r = Math.max(1.2, v.zoom * 0.09);
      ctx.beginPath();
      ctx.moveTo(px0, py0 - r * 2); ctx.lineTo(px0 + r * 0.6, py0 - r * 0.6); ctx.lineTo(px0 + r * 2, py0);
      ctx.lineTo(px0 + r * 0.6, py0 + r * 0.6); ctx.lineTo(px0, py0 + r * 2); ctx.lineTo(px0 - r * 0.6, py0 + r * 0.6);
      ctx.lineTo(px0 - r * 2, py0); ctx.lineTo(px0 - r * 0.6, py0 - r * 0.6);
      ctx.closePath(); ctx.fill();
    }
  }

  drawFireworks(ctx, v, e, p) {
    const sx = v.sxOf(e.x), sy = v.syOf(e.y) - v.zoom * 2;
    const colors = ['#ff5d73', '#ffd75e', '#6ee7ff', '#b48cff', '#7dff8a', '#ff9f43'];
    for (let burst = 0; burst < 3; burst++) {
      const local = e.t - burst * 0.75;
      if (local < 0) continue;
      const bp = clamp(local / 1.05, 0, 1);
      const bx = sx + (prand(e.seed || 3, burst) - 0.5) * v.zoom * 7;
      const by = sy + (prand(e.seed || 3, burst + 10) - 0.5) * v.zoom * 3 - v.zoom * 1.5;
      const R = v.zoom * (3.2 + burst * 0.6) * (0.3 + 0.7 * (1 - Math.pow(1 - bp, 2)));
      const col = colors[(burst + (e.seed || 0)) % colors.length];
      const a = 1 - bp;
      ctx.strokeStyle = hexA(col, a * 0.9);
      ctx.lineWidth = Math.max(1.5, v.zoom * 0.07);
      for (let k = 0; k < 16; k++) {
        const ang = (k / 16) * 6.28 + prand(e.seed || 3, burst * 20 + k) * 0.3;
        const inner = R * 0.45;
        ctx.beginPath();
        ctx.moveTo(bx + Math.cos(ang) * inner, by + Math.sin(ang) * inner * 0.85 + bp * bp * v.zoom * 1.2);
        ctx.lineTo(bx + Math.cos(ang) * R, by + Math.sin(ang) * R * 0.85 + bp * bp * v.zoom * 1.2);
        ctx.stroke();
      }
      for (let k = 0; k < 8; k++) {
        const ang = (k / 8) * 6.28 + bp * 2;
        ctx.fillStyle = hexA(col, a);
        ctx.beginPath();
        ctx.arc(bx + Math.cos(ang) * R * 0.9, by + Math.sin(ang) * R * 0.8 + bp * bp * v.zoom * 1.2, Math.max(1.2, v.zoom * 0.09), 0, 6.3);
        ctx.fill();
      }
    }
  }

  drawMuzzle(ctx, v, e, p) {
    const sx = v.sxOf(e.x), sy = v.syOf(e.y);
    const r = v.zoom * (0.55 * (1 - p * 0.5));
    const g = ctx.createRadialGradient(sx, sy, 0, sx, sy, r);
    g.addColorStop(0, `rgba(255,252,220,${(1 - p).toFixed(3)})`);
    g.addColorStop(0.5, `rgba(255,200,70,${(0.8 * (1 - p)).toFixed(3)})`);
    g.addColorStop(1, 'rgba(255,150,30,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(sx, sy, r, 0, 6.3); ctx.fill();
  }

  drawSlash(ctx, v, e, p) {
    const sx = v.sxOf(e.x), sy = v.syOf(e.y);
    const r = v.zoom * 0.55;
    const a = e.angle || 0;
    ctx.strokeStyle = hexA(e.color || '#ffffff', 1 - p);
    ctx.lineWidth = Math.max(2, v.zoom * 0.1 * (1 - p * 0.5));
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(sx, sy, r, a - 0.7 + p * 0.5, a + 0.7 + p * 0.5);
    ctx.stroke();
  }

  drawBite(ctx, v, e, p) {
    const sx = v.sxOf(e.x), sy = v.syOf(e.y) - v.zoom * 0.3;
    const a = 1 - p;
    ctx.strokeStyle = `rgba(255,90,110,${a.toFixed(3)})`;
    ctx.lineWidth = Math.max(2, v.zoom * 0.08);
    for (const d of [-1, 1]) {
      ctx.beginPath();
      ctx.arc(sx + d * v.zoom * 0.22, sy, v.zoom * 0.22, 0, 6.3);
      ctx.stroke();
    }
  }

  drawHit(ctx, v, e, p) {
    const sx = v.sxOf(e.x), sy = v.syOf(e.y);
    const r = v.zoom * (0.15 + p * 0.45);
    ctx.fillStyle = hexA(e.color || '#ffffff', 1 - p);
    ctx.beginPath(); ctx.arc(sx, sy, r, 0, 6.3); ctx.fill();
  }

  drawChips(ctx, v, e, p) {
    const sx = v.sxOf(e.x), sy = v.syOf(e.y);
    for (let k = 0; k < 6; k++) {
      const ang = prand(e.id || 21, k) * 6.28;
      const d = p * v.zoom * (0.4 + prand(e.id || 21, k + 10) * 0.5);
      const x = sx + Math.cos(ang) * d;
      const y = sy + Math.sin(ang) * d - Math.sin(p * Math.PI) * v.zoom * 0.4;
      ctx.fillStyle = k % 2 ? `rgba(150,100,55,${(1 - p).toFixed(3)})` : `rgba(110,180,80,${(1 - p).toFixed(3)})`;
      const sz = Math.max(1.5, v.zoom * 0.09);
      ctx.fillRect(x, y, sz, sz);
    }
  }

  drawHearts(ctx, v, e, p) {
    const sx = v.sxOf(e.x), sy = v.syOf(e.y) - v.zoom * 0.5;
    ctx.font = `700 ${Math.max(12, v.zoom * 0.5)}px -apple-system, sans-serif`;
    ctx.textAlign = 'center';
    for (let k = 0; k < 3; k++) {
      const tt = clamp(p + k * 0.12, 0, 1);
      const a = 1 - tt;
      const x = sx + (k - 1) * v.zoom * 0.35;
      const y = sy - tt * v.zoom * 1.4 - k * v.zoom * 0.1;
      ctx.fillStyle = `rgba(255,120,150,${a.toFixed(3)})`;
      ctx.fillText('♥', x, y);
    }
  }

  drawEarthquakeFx(ctx, v, e, p) {
    const sx = v.sxOf(e.x), sy = v.syOf(e.y);
    const R = v.zoom * 12 * (0.4 + 0.6 * p);
    ctx.strokeStyle = `rgba(255,230,180,${((1 - p) * 0.25).toFixed(3)})`;
    ctx.lineWidth = Math.max(2, v.zoom * 0.2);
    ctx.beginPath(); ctx.ellipse(sx, sy, R, R * 0.6, 0, 0, 6.3); ctx.stroke();
    // 먼지 기둥
    for (let k = 0; k < 6; k++) {
      const ang = prand(e.id || 23, k) * 6.28;
      const d = R * 0.6;
      ctx.fillStyle = `rgba(180,160,130,${((1 - p) * 0.18).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(sx + Math.cos(ang) * d, sy + Math.sin(ang) * d * 0.6 - p * v.zoom * 1.2, v.zoom * (1.2 + k * 0.25), 0, 6.3);
      ctx.fill();
    }
  }

  /* ─────────────────────────────────────────────
     v3.1.0 새 효과 · 범선 · 하늘 VFX
     ───────────────────────────────────────────── */
  drawBoats(ctx, view) {
    const { world, zoom, sxOf, syOf, time } = view;
    const boats = world.boats || [];
    for (const b of boats) {
      const sx = sxOf(b.x), sy = syOf(b.y);
      const u = zoom;
      const k = world._kingdomById ? world._kingdomById.get(b.kingdomId) : null;
      const col = k ? k.color : '#b98a4a';
      ctx.save();
      ctx.translate(sx, sy);
      // 물결
      ctx.strokeStyle = 'rgba(230,245,255,0.5)';
      ctx.lineWidth = Math.max(1, u * 0.04);
      ctx.beginPath(); ctx.ellipse(0, u * 0.22, u * 0.6, u * 0.18, 0, 0, 6.3); ctx.stroke();
      ctx.rotate(b.angle);
      // 돛
      const wave = Math.sin(time * 3 + b.id) * u * 0.05;
      ctx.fillStyle = '#f7f1e0';
      ctx.beginPath(); ctx.moveTo(-u * 0.08, -u * 0.5); ctx.quadraticCurveTo(u * 0.25 + wave, -u * 0.35, u * 0.02, -u * 0.05); ctx.lineTo(-u * 0.08, -u * 0.05); ctx.closePath(); ctx.fill();
      ctx.fillStyle = col;
      ctx.beginPath(); ctx.moveTo(-u * 0.08, -u * 0.38); ctx.lineTo(u * 0.14 + wave * 0.6, -u * 0.28); ctx.lineTo(-u * 0.08, -u * 0.22); ctx.closePath(); ctx.fill();
      // 선체
      ctx.fillStyle = '#7a5230';
      ctx.beginPath(); ctx.moveTo(-u * 0.42, -u * 0.04); ctx.quadraticCurveTo(0, u * 0.26, u * 0.5, -u * 0.04); ctx.quadraticCurveTo(0, u * 0.1, -u * 0.42, -u * 0.04); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#a8763f';
      ctx.fillRect(-u * 0.4, -u * 0.08, u * 0.86, u * 0.08);
      ctx.restore();
      // 체력 바 (피격 시)
      if (b.hp < b.maxHp) {
        ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.fillRect(sx - u * 0.4, sy - u * 0.75, u * 0.8, Math.max(2.5, u * 0.07));
        ctx.fillStyle = '#7dff6b'; ctx.fillRect(sx - u * 0.4, sy - u * 0.75, u * 0.8 * clamp(b.hp / b.maxHp, 0, 1), Math.max(2.5, u * 0.07));
      }
    }
  }

  drawBlackhole(ctx, v, e, p) {
    const sx = v.sxOf(e.x), sy = v.syOf(e.y);
    const R = (e.radius * (1 - p * 0.35) + 1.2) * v.zoom;
    // 강착 원반 (회전 소용돌이)
    ctx.save();
    ctx.translate(sx, sy);
    for (let k = 0; k < 4; k++) {
      const rr = R * (1.35 - k * 0.22);
      ctx.strokeStyle = `rgba(${120 + k * 30},${80 + k * 20},255,${(0.5 - k * 0.08).toFixed(3)})`;
      ctx.lineWidth = Math.max(1.5, v.zoom * 0.12);
      ctx.setLineDash([rr * 0.5, rr * 0.35]);
      ctx.lineDashOffset = -v.time * 160 * (k % 2 ? -1 : 1);
      ctx.beginPath(); ctx.ellipse(0, 0, rr, rr * 0.62, v.time * 0.6, 0, 6.3); ctx.stroke();
    }
    ctx.setLineDash([]);
    // 사건의 지평선
    const core = ctx.createRadialGradient(0, 0, 0, 0, 0, R * 0.8);
    core.addColorStop(0, '#000000');
    core.addColorStop(0.72, '#05030c');
    core.addColorStop(0.9, 'rgba(150,90,255,0.85)');
    core.addColorStop(1, 'rgba(150,90,255,0)');
    ctx.fillStyle = core;
    ctx.beginPath(); ctx.arc(0, 0, R * 0.85, 0, 6.3); ctx.fill();
    ctx.restore();
  }

  drawTsar(ctx, v, e, p) {
    const sx = v.sxOf(e.x), sy = v.syOf(e.y);
    const R = (e.radius || 24) * v.zoom;
    if (e.t < 0.5) {
      const fp = e.t / 0.5;
      ctx.fillStyle = 'rgba(255,245,210,0.95)';
      ctx.beginPath(); ctx.arc(sx, sy - v.zoom * 9 * (1 - fp), v.zoom * 0.5 + fp * v.zoom * 0.7, 0, 6.3); ctx.fill();
      return;
    }
    const nt = e.t - 0.5;
    // 다중 충격파
    for (let k = 0; k < 4; k++) {
      const rp = clamp((nt - k * 0.18) / 1.8, 0, 1);
      if (rp <= 0) continue;
      const rr = R * 0.75 * Math.sqrt(rp) * (1 + k * 0.16);
      ctx.strokeStyle = `rgba(255,240,190,${((1 - rp) * 0.85).toFixed(3)})`;
      ctx.lineWidth = Math.max(2, v.zoom * 0.6 * (1 - rp));
      ctx.beginPath(); ctx.arc(sx, sy, rr, 0, 6.3); ctx.stroke();
    }
    // 지면 화광
    const gA = clamp(1 - nt / 2.8, 0, 1);
    const gg = ctx.createRadialGradient(sx, sy, 0, sx, sy, R * 0.75);
    gg.addColorStop(0, `rgba(255,250,200,${(0.95 * gA).toFixed(3)})`);
    gg.addColorStop(0.35, `rgba(255,170,60,${(0.8 * gA).toFixed(3)})`);
    gg.addColorStop(1, 'rgba(255,90,20,0)');
    ctx.fillStyle = gg; ctx.beginPath(); ctx.arc(sx, sy, R * 0.75, 0, 6.3); ctx.fill();
    // 초거대 버섯구름
    const rise = clamp(nt / 2.0, 0, 1);
    const fade = clamp(1 - (nt - 2.0) / 3.2, 0, 1);
    const capY = sy - R * 0.52 * rise - v.zoom;
    const capR = R * (0.5 + 0.42 * rise);
    const alpha = fade;
    if (alpha > 0.01) {
      const stem = ctx.createLinearGradient(sx - R * 0.2, 0, sx + R * 0.2, 0);
      stem.addColorStop(0, 'rgba(140,100,70,0)');
      stem.addColorStop(0.5, `rgba(255,190,90,${(0.7 * alpha).toFixed(3)})`);
      stem.addColorStop(1, 'rgba(140,100,70,0)');
      ctx.fillStyle = stem;
      ctx.beginPath(); ctx.moveTo(sx - R * 0.09, sy);
      ctx.quadraticCurveTo(sx - R * 0.2, sy - R * 0.25 * rise, sx - R * 0.24, capY);
      ctx.lineTo(sx + R * 0.24, capY);
      ctx.quadraticCurveTo(sx + R * 0.2, sy - R * 0.25 * rise, sx + R * 0.09, sy);
      ctx.closePath(); ctx.fill();
      const blobs = [[0, 0, 1, '255,220,110'], [-0.62, 0.18, 0.68, '255,160,60'], [0.62, 0.18, 0.7, '255,160,60'],
        [-0.34, -0.42, 0.62, '255,240,170'], [0.34, -0.46, 0.66, '255,230,150'], [0, -0.72, 0.5, '255,250,210'],
        [-0.95, 0.42, 0.45, '80,66,58'], [0.95, 0.42, 0.48, '80,66,58'], [0, 0.5, 0.6, '100,78,62']];
      for (const [bx, by, bs, col] of blobs) {
        const g = ctx.createRadialGradient(sx + bx * capR, capY + by * capR, 0, sx + bx * capR, capY + by * capR, capR * bs);
        g.addColorStop(0, `rgba(${col},${(0.9 * alpha).toFixed(3)})`);
        g.addColorStop(0.65, `rgba(${col},${(0.62 * alpha).toFixed(3)})`);
        g.addColorStop(1, `rgba(${col},0)`);
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(sx + bx * capR, capY + by * capR, capR * bs, 0, 6.3); ctx.fill();
      }
    }
  }

  drawTsunami(ctx, v, e, p) {
    const { zoom, sxOf, syOf, time } = v;
    const perpX = -e.dirY, perpY = e.dirX;
    // 파도 라인 (여러 겹)
    for (let layer = 0; layer < 3; layer++) {
      const off = -(layer * 1.2);
      const alpha = (0.85 - layer * 0.22) * (1 - p * 0.45);
      ctx.strokeStyle = layer === 0 ? `rgba(235,250,255,${alpha.toFixed(3)})` : `rgba(90,180,235,${alpha.toFixed(3)})`;
      ctx.lineWidth = Math.max(2, zoom * (1.1 - layer * 0.3));
      ctx.lineCap = 'round';
      ctx.beginPath();
      for (let k = -e.width / 2; k <= e.width / 2; k += 0.7) {
        const wav = Math.sin(k * 0.9 + time * 6 + layer) * 0.5;
        const bx = e.x + perpX * k + e.dirX * (off + wav * 0.4), by = e.y + perpY * k + e.dirY * (off + wav * 0.4);
        const sx = sxOf(bx), sy = syOf(by);
        if (k === -e.width / 2) ctx.moveTo(sx, sy); else ctx.lineTo(sx, sy);
      }
      ctx.stroke();
    }
    // 거품 포말
    for (let k = 0; k < 26; k++) {
      const kk = -e.width / 2 + (k / 25) * e.width;
      const bx = e.x + perpX * kk + e.dirX * 1.2, by = e.y + perpY * kk + e.dirY * 1.2;
      ctx.fillStyle = `rgba(255,255,255,${(0.5 * (1 - p * 0.5)).toFixed(3)})`;
      ctx.beginPath(); ctx.arc(sxOf(bx), syOf(by) - zoom * 0.2 * Math.abs(Math.sin(time * 5 + k)), Math.max(1.2, zoom * 0.12), 0, 6.3); ctx.fill();
    }
  }

  drawVolcano(ctx, v, e, p) {
    const sx = v.sxOf(e.x), sy = v.syOf(e.y);
    const u = v.zoom;
    // 화산 원뿔
    ctx.fillStyle = '#4a3a34';
    ctx.beginPath(); ctx.moveTo(sx - u * 3.2, sy + u * 0.8); ctx.lineTo(sx - u * 1.0, sy - u * 1.6); ctx.lineTo(sx + u * 1.0, sy - u * 1.6); ctx.lineTo(sx + u * 3.2, sy + u * 0.8); ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(255,120,30,0.75)';
    ctx.beginPath(); ctx.ellipse(sx, sy - u * 1.55, u * 1.0, u * 0.3, 0, 0, 6.3); ctx.fill();
    // 분출 불기둥
    const fade = 1 - p * 0.7;
    const col = ctx.createLinearGradient(sx, sy - u * 1.6, sx, sy - u * 7);
    col.addColorStop(0, `rgba(255,240,160,${(0.9 * fade).toFixed(3)})`);
    col.addColorStop(0.4, `rgba(255,120,30,${(0.75 * fade).toFixed(3)})`);
    col.addColorStop(1, 'rgba(120,60,40,0)');
    ctx.fillStyle = col;
    ctx.beginPath(); ctx.moveTo(sx - u * 0.8, sy - u * 1.6);
    ctx.quadraticCurveTo(sx - u * 1.8 * Math.sin(e.t * 3), sy - u * 4.4, sx + Math.sin(e.t * 4) * u * 0.8, sy - u * 7);
    ctx.quadraticCurveTo(sx + u * 1.8 * Math.sin(e.t * 3 + 1), sy - u * 4.4, sx + u * 0.8, sy - u * 1.6);
    ctx.closePath(); ctx.fill();
    // 화산재 구름
    for (let k = 0; k < 5; k++) {
      const a = 0.28 * fade;
      ctx.fillStyle = `rgba(70,60,58,${a.toFixed(3)})`;
      ctx.beginPath(); ctx.arc(sx + (k - 2) * u * 0.9, sy - u * (6.4 + Math.sin(e.t * 2 + k) * 0.4), u * (1.3 + (k % 2) * 0.5), 0, 6.3); ctx.fill();
    }
    // 불꽃 파편
    for (let k = 0; k < 8; k++) {
      const tt = (e.t * 0.9 + k * 0.13) % 1;
      const ang = -Math.PI / 2 + (prand(e.id || 41, k) - 0.5) * 1.5;
      const d = tt * u * 6;
      ctx.fillStyle = `rgba(255,${160 + (k % 3) * 30},60,${(1 - tt).toFixed(3)})`;
      ctx.beginPath(); ctx.arc(sx + Math.cos(ang) * d, sy - u * 1.6 + Math.sin(ang) * d + tt * tt * u * 3, Math.max(1.2, u * 0.12), 0, 6.3); ctx.fill();
    }
  }

  drawGoldRain(ctx, v, e, p) {
    const sx = v.sxOf(e.x), sy = v.syOf(e.y);
    const R = (e.radius || 8) * v.zoom;
    const a = Math.sin(Math.PI * clamp(p, 0.02, 1));
    // 황금 광채
    const g = ctx.createRadialGradient(sx, sy, 0, sx, sy, R);
    g.addColorStop(0, `rgba(255,225,110,${(0.32 * a).toFixed(3)})`);
    g.addColorStop(1, 'rgba(255,200,60,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(sx, sy, R, 0, 6.3); ctx.fill();
    // 떨어지는 금화
    for (let k = 0; k < 60; k++) {
      const ang = prand(e.id || 51, k) * 6.28;
      const d = Math.sqrt(prand(e.id || 51, k + 70)) * R * 0.9;
      const fall = ((prand(e.id || 51, k + 140) + p * 2.2) % 1);
      const px = sx + Math.cos(ang) * d;
      const py = sy + Math.sin(ang) * d * 0.62 - R * 0.7 + fall * R * 1.5;
      const r = Math.max(1.6, v.zoom * 0.13);
      ctx.fillStyle = `rgba(255,215,70,${((1 - fall * 0.6) * a).toFixed(3)})`;
      ctx.beginPath(); ctx.ellipse(px, py, r, r * (0.55 + 0.45 * Math.abs(Math.sin(k + p * 12))), 0, 0, 6.3); ctx.fill();
      ctx.strokeStyle = `rgba(180,120,10,${(0.7 * a).toFixed(3)})`; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.ellipse(px, py, r, r * 0.6, 0, 0, 6.3); ctx.stroke();
    }
    // 반짝임
    for (let k = 0; k < 10; k++) {
      const ang = prand(e.id || 53, k) * 6.28;
      const d = prand(e.id || 53, k + 9) * R * 0.8;
      const tw = 0.5 + 0.5 * Math.sin(v.time * 9 + k);
      ctx.fillStyle = `rgba(255,250,200,${(tw * a * 0.9).toFixed(3)})`;
      const x = sx + Math.cos(ang) * d, y = sy + Math.sin(ang) * d * 0.6 - v.zoom * 0.4;
      ctx.fillRect(x - 1, y - v.zoom * 0.14, 2, v.zoom * 0.28);
      ctx.fillRect(x - v.zoom * 0.14, y - 1, v.zoom * 0.28, 2);
    }
  }

  drawGodRay(ctx, v, e, p) {
    const sx = v.sxOf(e.x), sy = v.syOf(e.y);
    const u = v.zoom;
    const a = 1 - p;
    // 하늘에서 내려오는 빛기둥
    const grad = ctx.createLinearGradient(sx, sy - u * 14, sx, sy + u * 0.3);
    grad.addColorStop(0, `rgba(255,250,210,${(0.15 * a).toFixed(3)})`);
    grad.addColorStop(0.7, `rgba(255,245,180,${(0.75 * a).toFixed(3)})`);
    grad.addColorStop(1, `rgba(255,255,235,${(0.95 * a).toFixed(3)})`);
    ctx.fillStyle = grad;
    const wTop = u * 0.35, wBot = u * 1.5;
    ctx.beginPath(); ctx.moveTo(sx - wTop, sy - u * 14); ctx.lineTo(sx + wTop, sy - u * 14); ctx.lineTo(sx + wBot, sy + u * 0.3); ctx.lineTo(sx - wBot, sy + u * 0.3); ctx.closePath(); ctx.fill();
    // 지면 섬광
    const g2 = ctx.createRadialGradient(sx, sy, 0, sx, sy, u * 2.2);
    g2.addColorStop(0, `rgba(255,255,230,${(0.95 * a).toFixed(3)})`);
    g2.addColorStop(1, 'rgba(255,240,170,0)');
    ctx.fillStyle = g2; ctx.beginPath(); ctx.ellipse(sx, sy, u * 2.2, u * 1.2, 0, 0, 6.3); ctx.fill();
  }

  drawUfoBeam(ctx, v, e, p) {
    const x0 = v.sxOf(e.x), y0 = v.syOf(e.y) - v.zoom * 1.6;
    const x1 = v.sxOf(e.tx), y1 = v.syOf(e.ty);
    const a = Math.sin(Math.PI * clamp(p, 0.02, 1));
    const grad = ctx.createLinearGradient(x0, y0, x1, y1);
    grad.addColorStop(0, `rgba(150,255,190,${(0.85 * a).toFixed(3)})`);
    grad.addColorStop(1, `rgba(255,255,220,${(0.6 * a).toFixed(3)})`);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(x0 - v.zoom * 0.25, y0); ctx.lineTo(x0 + v.zoom * 0.25, y0);
    ctx.lineTo(x1 + v.zoom * 0.8, y1 + v.zoom * 0.2); ctx.lineTo(x1 - v.zoom * 0.8, y1 + v.zoom * 0.2); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = `rgba(255,255,255,${(0.9 * a).toFixed(3)})`; ctx.lineWidth = Math.max(1.5, v.zoom * 0.06);
    ctx.beginPath(); ctx.moveTo(x1 - v.zoom * 0.5, y1); ctx.lineTo(x1 + v.zoom * 0.5, y1); ctx.stroke();
  }

  drawVfxOverlay(ctx, v, world) {
    const vfx = world.v2state && world.v2state.meta && world.v2state.meta.vfx;
    if (!vfx) {
      // v3.1.0 자체 하늘 플래그 (법칙·황금시대 등) 없음
      return;
    }
    const w = v.cssW, h = v.cssH, time = v.time;
    // 🌌 오로라
    if (vfx.aurora) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (let band = 0; band < 5; band++) {
        const yBase = h * (0.08 + band * 0.05);
        const grad = ctx.createLinearGradient(0, yBase, 0, yBase + h * 0.3);
        const c1 = band % 2 ? '90,255,190' : '170,110,255';
        grad.addColorStop(0, `rgba(${c1},0)`);
        grad.addColorStop(0.4, `rgba(${c1},${(0.12 + 0.05 * Math.sin(time * 0.7 + band)).toFixed(3)})`);
        grad.addColorStop(1, `rgba(${c1},0)`);
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.moveTo(0, yBase);
        for (let x = 0; x <= w; x += 24) {
          ctx.lineTo(x, yBase + Math.sin(x * 0.012 + time * 0.8 + band * 1.3) * h * 0.05 + Math.sin(x * 0.03 + time * 0.5 + band) * h * 0.02);
        }
        ctx.lineTo(w, yBase + h * 0.3); ctx.lineTo(0, yBase + h * 0.3); ctx.closePath(); ctx.fill();
      }
      ctx.restore();
    }
    // 👁 신의 눈
    if (vfx.godEye) {
      const cx = w * 0.5, cy = h * 0.16;
      const open = 0.55 + 0.1 * Math.sin(time * 1.6);
      ctx.save();
      ctx.strokeStyle = 'rgba(255,240,190,0.8)'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.ellipse(cx, cy, w * 0.16, h * 0.05 * open, 0, 0, 6.3); ctx.stroke();
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, w * 0.08);
      g.addColorStop(0, 'rgba(255,250,200,0.95)'); g.addColorStop(0.5, 'rgba(255,200,90,0.75)'); g.addColorStop(1, 'rgba(255,170,60,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, w * 0.08, 0, 6.3); ctx.fill();
      ctx.fillStyle = 'rgba(40,20,10,0.9)'; ctx.beginPath(); ctx.arc(cx, cy, w * 0.02, 0, 6.3); ctx.fill();
      ctx.restore();
    }
    // 🌀 다른 차원 포털
    if (vfx.portal) {
      const cx = w * 0.5, cy = h * 0.3, R = Math.min(w, h) * 0.12;
      ctx.save();
      for (let k = 0; k < 4; k++) {
        ctx.strokeStyle = `rgba(${150 + k * 20},${90 + k * 10},255,${(0.65 - k * 0.12).toFixed(3)})`;
        ctx.lineWidth = 4 - k * 0.7;
        ctx.setLineDash([R * 0.5, R * 0.3]);
        ctx.lineDashOffset = time * 90 * (k % 2 ? -1 : 1);
        ctx.beginPath(); ctx.ellipse(cx, cy, R * (1 - k * 0.18), R * 0.6 * (1 - k * 0.18), 0, 0, 6.3); ctx.stroke();
      }
      ctx.setLineDash([]);
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, R * 0.7);
      g.addColorStop(0, 'rgba(220,180,255,0.7)'); g.addColorStop(1, 'rgba(120,60,255,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(cx, cy, R * 0.7, R * 0.42, 0, 0, 6.3); ctx.fill();
      ctx.restore();
    }
    // ✨ 새 별자리
    if (vfx.constellation) {
      const stars = [[0.1, 0.12], [0.18, 0.2], [0.26, 0.14], [0.35, 0.22], [0.46, 0.16], [0.55, 0.24], [0.68, 0.15], [0.78, 0.2], [0.88, 0.1]];
      ctx.save();
      ctx.fillStyle = 'rgba(255,250,220,0.9)';
      for (let k = 0; k < stars.length; k++) {
        const sx = w * stars[k][0], sy = h * stars[k][1];
        const tw = 0.6 + 0.4 * Math.sin(time * 3 + k);
        ctx.beginPath(); ctx.arc(sx, sy, 2 + tw * 1.5, 0, 6.3); ctx.fill();
        if (k > 0) {
          ctx.strokeStyle = `rgba(255,240,190,${(0.25 + 0.2 * tw).toFixed(3)})`; ctx.lineWidth = 1;
          ctx.beginPath(); ctx.moveTo(w * stars[k - 1][0], h * stars[k - 1][1]); ctx.lineTo(sx, sy); ctx.stroke();
        }
      }
      ctx.restore();
    }
    // 🪐 새 행성
    if (vfx.newPlanet) {
      const cx = w * 0.82 + Math.sin(time * 0.3) * 30, cy = h * 0.15;
      const g = ctx.createRadialGradient(cx - 10, cy - 10, 2, cx, cy, 34);
      g.addColorStop(0, 'rgba(200,240,255,0.95)'); g.addColorStop(0.6, 'rgba(110,170,255,0.8)'); g.addColorStop(1, 'rgba(60,90,200,0.5)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, 30, 0, 6.3); ctx.fill();
      ctx.strokeStyle = 'rgba(255,230,150,0.6)'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.ellipse(cx, cy, 48, 12, -0.35, 0, 6.3); ctx.stroke();
    }
    // ✍ 하늘에 거대한 문구
    const st = vfx.skyText;
    if (st && st.text) {
      const untilSec = v.totalSeconds;
      void untilSec;
      ctx.save();
      ctx.font = `800 ${Math.max(26, Math.round(w * 0.075))}px -apple-system, "Apple SD Gothic Neo", sans-serif`;
      ctx.textAlign = 'center';
      ctx.lineWidth = 6; ctx.strokeStyle = 'rgba(10,20,50,0.6)';
      ctx.strokeText(st.text, w / 2, h * 0.44);
      ctx.fillStyle = 'rgba(255,250,220,0.95)';
      ctx.fillText(st.text, w / 2, h * 0.44);
      ctx.restore();
    }
    // 🌷 정원화 — 화면에 꽃가루
    if (vfx.garden) {
      for (let k = 0; k < 20; k++) {
        const fx = (prand(71, k) * w + Math.sin(time * 0.6 + k) * 30) % w;
        const fy = (prand(73, k) * h + time * 22 * (0.4 + prand(75, k))) % h;
        ctx.fillStyle = `rgba(255,${150 + (k % 3) * 40},${200 - (k % 4) * 30},0.5)`;
        ctx.beginPath(); ctx.arc(fx, fy, 2.4, 0, 6.3); ctx.fill();
      }
    }
  }

  /* ─────────────────────────────────────────────
     구름 그림자 · 날씨 · 밤 조명 · 오버레이
     ───────────────────────────────────────────── */
  drawCloudShadows(ctx, v) {
    const { world, zoom, sxOf, syOf, time } = v;
    for (const c of this.cloudShadows) {
      const wx = ((c.x + time * c.speed * 2.2) % (world.width + 60)) - 30;
      const wy = c.y;
      const sx = sxOf(wx), sy = syOf(wy);
      const r = c.r * zoom;
      if (sx + r < 0 || sx - r > v.cssW || sy + r < 0 || sy - r > v.cssH) continue;
      const g = ctx.createRadialGradient(sx, sy, 0, sx, sy, r);
      g.addColorStop(0, `rgba(10,25,50,${c.alpha})`);
      g.addColorStop(0.7, `rgba(10,25,50,${(c.alpha * 0.5).toFixed(3)})`);
      g.addColorStop(1, 'rgba(10,25,50,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(sx, sy, r, 0, 6.3); ctx.fill();
    }
  }

  drawWeatherOverlay(ctx, v) {
    const wth = v.world.weather;
    if (!wth || wth.type === 'clear') return;
    const w = v.cssW, h = v.cssH, time = v.time;
    if (wth.type === 'rain' || wth.type === 'acid') {
      const isAcid = wth.type === 'acid';
      if (isAcid) {
        ctx.fillStyle = 'rgba(110,190,60,0.10)';
        ctx.fillRect(0, 0, w, h);
      }
      const count = 130;
      ctx.lineCap = 'round';
      for (let i = 0; i < count; i++) {
        const rx = ((i * 89.3) % 1) * w;
        const speed = 800 + (i % 7) * 90;
        const yy = ((i * 173.7 + time * speed) % (h + 60)) - 30;
        const len = 14 + (i % 5) * 4;
        ctx.strokeStyle = isAcid ? 'rgba(170,240,110,0.38)' : 'rgba(190,225,255,0.42)';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(rx + ((i * 37) % 40), yy);
        ctx.lineTo(rx - 4 + ((i * 37) % 40), yy + len);
        ctx.stroke();
      }
    } else if (wth.type === 'snow') {
      ctx.fillStyle = 'rgba(220,240,255,0.07)';
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 100; i++) {
        const rx = ((i * 73.1) % 1) * w + Math.sin(time * 0.8 + i) * 18;
        const speed = 90 + (i % 5) * 22;
        const yy = ((i * 191.3 + time * speed) % (h + 30)) - 15;
        const r = 1.6 + (i % 4) * 0.8;
        ctx.fillStyle = `rgba(255,255,255,${(0.55 + (i % 3) * 0.12).toFixed(2)})`;
        ctx.beginPath(); ctx.arc(rx, yy, r, 0, 6.3); ctx.fill();
      }
    }
  }

  drawNightLights(ctx, v) {
    const { world, zoom, sxOf, syOf, night, bounds } = v;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const b of world.buildings) {
      if (b.destroyed || b.progress < 1) continue;
      if (b.x < bounds.x0 - 3 || b.x > bounds.x1 + 3 || b.y < bounds.y0 - 3 || b.y > bounds.y1 + 3) continue;
      const sx = sxOf(b.x), sy = syOf(b.y - 0.15);
      const r = zoom * (b.type === 'hall' ? 3.2 : b.type === 'tower' || b.type === 'port' ? 2.4 : b.type === 'cathedral' || b.type === 'wonder' ? 3.4 : 1.9);
      const g = ctx.createRadialGradient(sx, sy, 0, sx, sy, r);
      g.addColorStop(0, `rgba(255,190,90,${(0.22 * night).toFixed(3)})`);
      g.addColorStop(1, 'rgba(255,160,60,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(sx, sy, r, 0, 6.3); ctx.fill();
    }
    // 빙의 중인 주민 횃불
    if (world.player && world.player.active) {
      const c = world.creatures.find((o) => o.id === world.player.creatureId);
      if (c) {
        const sx = sxOf(c.x), sy = syOf(c.y);
        const r = zoom * 4.5;
        const g = ctx.createRadialGradient(sx, sy, 0, sx, sy, r);
        g.addColorStop(0, `rgba(255,210,120,${(0.32 * night).toFixed(3)})`);
        g.addColorStop(1, 'rgba(255,180,80,0)');
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.arc(sx, sy, r, 0, 6.3); ctx.fill();
      }
    }
    // 용암 발광
    if (zoom >= 9) {
      for (let y = bounds.y0; y <= bounds.y1; y++) {
        for (let x = bounds.x0; x <= bounds.x1; x++) {
          if (world.tiles[y * world.width + x] !== TILE.LAVA) continue;
          if ((x + y) % 2 !== 0) continue;
          const sx = sxOf(x + 0.5), sy = syOf(y + 0.5);
          const r = zoom * 1.3;
          const g = ctx.createRadialGradient(sx, sy, 0, sx, sy, r);
          g.addColorStop(0, `rgba(255,120,30,${(0.25 * night).toFixed(3)})`);
          g.addColorStop(1, 'rgba(255,90,20,0)');
          ctx.fillStyle = g;
          ctx.beginPath(); ctx.arc(sx, sy, r, 0, 6.3); ctx.fill();
        }
      }
    }
    ctx.restore();
  }

  drawOverlays(ctx, v, opts) {
    const { zoom, sxOf, syOf, time } = v;
    // 브러시 커서
    const cur = opts && opts.brushCursor;
    if (cur && cur.visible) {
      const sx = sxOf(cur.x), sy = syOf(cur.y);
      const r = (cur.radius || 4) * zoom;
      ctx.save();
      ctx.beginPath(); ctx.arc(sx, sy, r, 0, 6.3);
      ctx.fillStyle = cur.picking ? 'rgba(255,230,140,0.14)' : 'rgba(255,255,255,0.08)';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = cur.picking ? 'rgba(255,230,140,0.9)' : `rgba(255,255,255,${(0.55 + 0.2 * Math.sin(time * 5)).toFixed(3)})`;
      ctx.setLineDash([Math.max(4, zoom * 0.3), Math.max(3, zoom * 0.2)]);
      ctx.stroke();
      ctx.setLineDash([]);
      if (cur.emoji) {
        ctx.font = `${Math.max(16, zoom * 0.75)}px sans-serif`;
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(cur.emoji, sx, sy - r - Math.max(10, zoom * 0.5));
      }
      ctx.restore();
    }
    // 선택된 왕국 수도 표시
    if (opts && opts.selection && opts.selection.type === 'kingdom') {
      const k = v.world._kingdomById ? v.world._kingdomById.get(opts.selection.id) : null;
      if (k) {
        const sx = sxOf(k.capitalX + 0.5), sy = syOf(k.capitalY + 0.5);
        const pulse = 0.6 + 0.4 * Math.sin(time * 4);
        ctx.strokeStyle = hexA(k.color, 0.6 + 0.35 * pulse);
        ctx.lineWidth = 3;
        ctx.setLineDash([8, 6]);
        ctx.beginPath(); ctx.arc(sx, sy, zoom * 3.2, 0, 6.3); ctx.stroke();
        ctx.setLineDash([]);
      }
    }
  }
}
