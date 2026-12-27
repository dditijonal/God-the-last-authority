/*
 * 절차적 고해상도 지구 텍스처 생성 (v2.0.0 그래픽 대폭 강화)
 *  - 대륙 윤곽: js/data/earthLocations.js 의 실제 위경도 기반 간이 폴리곤 (등장방형 투영)
 *  - 생물군계(빙하·툰드라·한대림·온대·지중해·사막·사바나·열대·산맥): 위도 + fBm 노이즈 + 대비 강화
 *  - 산맥 기복: 방향성 노이즈 기울기로 hillshade(음영) 계산 → day/bump(고도) 텍스처에 반영
 *  - 바다 깊이 그라데이션: 심해 → 중간 바다 → 해안 얕은 바다(2단계 블러)
 *  - 야간 조명: 실제 주요 도시 황금빛 군집 + 도시 간 빛 줄기 + 온난한 백열 코어 + 전역 산포
 *  - 구름: 다층 fBm + 고주파 볼륨 디테일 알파 텍스처 (독립 회전 레이어)
 */
import * as THREE from '../vendor/three.js';
import { CONTINENT_OUTLINES, CITY_LIGHT_HINTS } from '../data/earthLocations.js';
import {
  fbm2D, valueNoise2D, biomeRgb, biomeKeyForLat, cloudAlphaFromNoise, hash2D
} from './proceduralMath.js';

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

function lonLatToPx(lon, lat, W, H) {
  return [((lon + 180) / 360) * W, ((90 - lat) / 180) * H];
}

/* 대륙 마스크 (투명 배경 + 흰색=육지) — 알파 채널로 육지를 구분 */
function drawLandMask(W, H) {
  const canvas = makeCanvas(W, H);
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = '#ffffff';
  for (const cont of CONTINENT_OUTLINES) {
    ctx.beginPath();
    cont.points.forEach(([lon, lat], i) => {
      const [x, y] = lonLatToPx(lon, lat, W, H);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.closePath();
    ctx.fill();
  }
  return canvas;
}

/* 저해상도 노이즈 그레이스케일 캔버스 (오버레이용) */
function makeNoiseCanvas(w, h, seed, scale = 8, octaves = 3) {
  const canvas = makeCanvas(w, h);
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(w, h);
  const d = img.data;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const n = fbm2D((x / w) * scale * 2, (y / h) * scale, seed, octaves);
      const v = Math.round(clampByte(128 + (n - 0.5) * 260));
      const i = (y * w + x) * 4;
      d[i] = v; d[i + 1] = v; d[i + 2] = v; d[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

function clampByte(v) { return v < 0 ? 0 : v > 255 ? 255 : v; }

/* ── 바다: 깊이 그라데이션 + 해안 얕은 바다 2단계 ─────────── */
function drawOcean(W, H, maskCanvas, seed) {
  const canvas = makeCanvas(W, H);
  const ctx = canvas.getContext('2d');
  /* 위도별 바다 깊이 색 (극지방은 짙은 남색, 열대는 청록빛) */
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0.0, '#0a2848');
  g.addColorStop(0.12, '#0c3158');
  g.addColorStop(0.32, '#0e457e');
  g.addColorStop(0.5, '#0f4d8c');
  g.addColorStop(0.68, '#0d4279');
  g.addColorStop(0.88, '#0b3158');
  g.addColorStop(1.0, '#0a2542');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);

  /* 해류·수심 변화의 저주파 노이즈 */
  const noise = makeNoiseCanvas(256, 128, seed + 3, 6, 4);
  ctx.globalAlpha = 0.38;
  ctx.globalCompositeOperation = 'overlay';
  ctx.drawImage(noise, 0, 0, W, H);
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;

  /* 해안선 근처 중간 수심(연한 청록) — 1차 블러 */
  const blurPass = (div, color, alpha) => {
    const small = makeCanvas(Math.max(32, Math.round(W / div)), Math.max(16, Math.round(H / div)));
    const sctx = small.getContext('2d');
    sctx.drawImage(maskCanvas, 0, 0, small.width, small.height);
    const layer = makeCanvas(W, H);
    const lctx = layer.getContext('2d');
    lctx.fillStyle = color;
    lctx.fillRect(0, 0, W, H);
    lctx.globalCompositeOperation = 'destination-in';
    lctx.drawImage(small, 0, 0, W, H);
    ctx.globalAlpha = alpha;
    ctx.globalCompositeOperation = 'lighter';
    ctx.drawImage(layer, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
  };
  blurPass(26, '#1d6ca8', 0.36);  /* 넓은 중간 수심 */
  blurPass(64, '#2f93cc', 0.42);  /* 해안 얕은 바다 */
  blurPass(140, '#55b9e6', 0.28); /* 해변 바로 앞 밝은 여울 */
  return canvas;
}

/* ── 육지: 생물군계 + 산맥 hillshade + 고도(범프) ─────────── */
function drawLandLayer(W, H, maskCanvas, seed) {
  const bw = Math.min(640, W);
  const bh = bw / 2;
  const biomeCanvas = makeCanvas(bw, bh);
  const bctx = biomeCanvas.getContext('2d');
  const img = bctx.createImageData(bw, bh);
  const d = img.data;

  const bumpCanvas = makeCanvas(bw, bh);
  const bumpCtx = bumpCanvas.getContext('2d');
  const bumpImg = bumpCtx.createImageData(bw, bh);
  const bd = bumpImg.data;

  const heightAt = (x, y) => {
    const lon = (x / bw) * 360 - 180;
    const lat = 90 - (y / bh) * 180;
    const base = fbm2D((lon + 180) / 360 * 10, (lat + 90) / 180 * 6, seed + 23, 4);
    const detail = fbm2D((lon + 180) / 360 * 34, (lat + 90) / 180 * 20, seed + 47, 3);
    return base * 0.72 + detail * 0.28;
  };

  for (let y = 0; y < bh; y++) {
    const lat = 90 - (y / bh) * 180;
    for (let x = 0; x < bw; x++) {
      const lon = (x / bw) * 360 - 180;
      const n = fbm2D((lon + 180) / 360 * 14, (lat + 90) / 180 * 8, seed + 11, 4);
      const n2 = valueNoise2D((lon + 180) * 0.9, (lat + 90) * 0.9, seed + 31);
      const mixN = Math.max(0, Math.min(1, n * 0.72 + n2 * 0.28));
      const rgb = biomeRgb(lat, mixN);
      /* 대비·채도 강화 */
      const sat = (c) => clampByte(((c - 110) * 1.22 + 112));
      let r = sat(rgb[0]); let g2 = sat(rgb[1]); let b = sat(rgb[2]);
      /* hillshade: 좌상단(태양) 방향 기울기로 산맥 음영 */
      const hC = heightAt(x, y);
      const hL = heightAt(Math.max(0, x - 1), y);
      const hU = heightAt(x, Math.max(0, y - 1));
      const slope = (hL - hC) * 1.1 + (hU - hC) * 1.1;
      const shade = 1 + Math.max(-0.32, Math.min(0.34, slope * 3.2));
      r = clampByte(r * shade); g2 = clampByte(g2 * shade); b = clampByte(b * shade);
      /* 고지대 설선(눈) 살짝 */
      if (hC > 0.72 && Math.abs(lat) > 28) {
        const snow = Math.min(1, (hC - 0.72) * 6);
        r = clampByte(r + (240 - r) * snow * 0.7);
        g2 = clampByte(g2 + (244 - g2) * snow * 0.7);
        b = clampByte(b + (250 - b) * snow * 0.7);
      }
      const i = (y * bw + x) * 4;
      d[i] = r; d[i + 1] = g2; d[i + 2] = b; d[i + 3] = 255;
      /* 범프(고도) 맵: 0~255 */
      const hv = clampByte(Math.round(40 + hC * 215));
      bd[i] = hv; bd[i + 1] = hv; bd[i + 2] = hv; bd[i + 3] = 255;
    }
  }
  bctx.putImageData(img, 0, 0);
  bumpCtx.putImageData(bumpImg, 0, 0);

  /* 바다 범프는 낮게: 전체를 어둡게 덮은 뒤 육지만 남김 */
  const bumpFull = makeCanvas(W, H);
  const bf = bumpFull.getContext('2d');
  bf.fillStyle = '#2a2a2a';
  bf.fillRect(0, 0, W, H);
  bf.globalAlpha = 1;
  bf.drawImage(bumpCanvas, 0, 0, W, H);
  /* 육지 마스크 적용 */
  bf.globalCompositeOperation = 'destination-in';
  bf.drawImage(maskCanvas, 0, 0, W, H);

  const canvas = makeCanvas(W, H);
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(biomeCanvas, 0, 0, W, H);

  /* 미세 지형 디테일 오버레이 */
  const fine = makeNoiseCanvas(384, 192, seed + 61, 30, 4);
  ctx.globalAlpha = 0.22;
  ctx.globalCompositeOperation = 'overlay';
  ctx.drawImage(fine, 0, 0, W, H);
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;

  /* 육지 마스크 적용 */
  ctx.globalCompositeOperation = 'destination-in';
  ctx.drawImage(maskCanvas, 0, 0, W, H);
  ctx.globalCompositeOperation = 'source-over';
  return { canvas, bump: bumpFull };
}

function drawDayTexture(W, H, maskCanvas, seed) {
  const ocean = drawOcean(W, H, maskCanvas, seed);
  const land = drawLandLayer(W, H, maskCanvas, seed);
  const canvas = makeCanvas(W, H);
  const ctx = canvas.getContext('2d');
  ctx.drawImage(ocean, 0, 0);
  ctx.drawImage(land.canvas, 0, 0);

  /* 대기 헤이즈: 해안선 부근 밝은 블루 글로우 (스크린) */
  const haze = makeCanvas(W, H);
  const hctx = haze.getContext('2d');
  hctx.fillStyle = '#7fc4ff';
  hctx.fillRect(0, 0, W, H);
  hctx.globalCompositeOperation = 'destination-in';
  const small = makeCanvas(Math.max(32, Math.round(W / 120)), Math.max(16, Math.round(H / 120)));
  small.getContext('2d').drawImage(maskCanvas, 0, 0, small.width, small.height);
  hctx.drawImage(small, 0, 0, W, H);
  ctx.globalAlpha = 0.16;
  ctx.globalCompositeOperation = 'screen';
  ctx.drawImage(haze, 0, 0);
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
  return { day: canvas, bump: land.bump };
}

/* ── 야간 조명: 황금빛 도시 군집 + 연결 빛줄기 + 백열 코어 ── */
function drawNightTexture(W, H, maskCanvas, seed) {
  const canvas = makeCanvas(W, H);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, W, H);

  const mw = 256, mh = 128;
  const maskSmall = makeCanvas(mw, mh);
  const msctx = maskSmall.getContext('2d');
  msctx.drawImage(maskCanvas, 0, 0, mw, mh);
  let maskData;
  try { maskData = msctx.getImageData(0, 0, mw, mh).data; } catch (e) { maskData = null; }
  const isLand = (lon, lat) => {
    if (!maskData) return true;
    const x = Math.max(0, Math.min(mw - 1, Math.floor(((lon + 180) / 360) * mw)));
    const y = Math.max(0, Math.min(mh - 1, Math.floor(((90 - lat) / 180) * mh)));
    return maskData[(y * mw + x) * 4] > 100;
  };

  ctx.globalCompositeOperation = 'lighter';
  const scale = W / 1024;

  /* 1) 도시 사이 연결 빛줄기 (가까운 도시 힌트끼리) */
  for (let i = 0; i < CITY_LIGHT_HINTS.length; i++) {
    const [lat, lon, wgt] = CITY_LIGHT_HINTS[i];
    for (let j = i + 1; j < CITY_LIGHT_HINTS.length; j++) {
      const [lat2, lon2, wgt2] = CITY_LIGHT_HINTS[j];
      const dLat = lat2 - lat; const dLon = lon2 - lon;
      if (Math.abs(dLat) > 9 || Math.abs(dLon) > 12) continue;
      if (wgt < 0.5 && wgt2 < 0.5) continue;
      const [x1, y1] = lonLatToPx(lon, lat, W, H);
      const [x2, y2] = lonLatToPx(lon2, lat2, W, H);
      const grad = ctx.createLinearGradient(x1, y1, x2, y2);
      grad.addColorStop(0, 'rgba(255, 200, 110, 0.20)');
      grad.addColorStop(0.5, 'rgba(255, 224, 150, 0.32)');
      grad.addColorStop(1, 'rgba(255, 200, 110, 0.20)');
      ctx.strokeStyle = grad;
      ctx.lineWidth = Math.max(1, 1.4 * scale);
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.quadraticCurveTo((x1 + x2) / 2 + Math.sin(i + j) * 6 * scale, (y1 + y2) / 2 + Math.cos(i * 3 + j) * 6 * scale, x2, y2);
      ctx.stroke();
    }
  }

  /* 2) 주요 도시 클러스터 */
  for (const [lat, lon, weight] of CITY_LIGHT_HINTS) {
    const [x, y] = lonLatToPx(lon, lat, W, H);
    const r = (7 + weight * 16) * scale;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(255, 244, 214, ${0.92 * weight})`);
    g.addColorStop(0.18, `rgba(255, 224, 150, ${0.72 * weight})`);
    g.addColorStop(0.42, `rgba(255, 186, 88, ${0.32 * weight})`);
    g.addColorStop(1, 'rgba(255, 150, 50, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    /* 도시 주변 작은 불빛 산포 */
    const dots = Math.round(22 * weight + 8);
    for (let i = 0; i < dots; i++) {
      const ang = hash2D(i, lat * 7 | 0, seed + 5) * Math.PI * 2;
      const dist = hash2D(i, lon * 7 | 0, seed + 9) * 2.2;
      const nlat = lat + Math.sin(ang) * dist;
      const nlon = lon + Math.cos(ang) * dist * 1.4;
      if (nlat < -60 || nlat > 72 || !isLand(nlon, nlat)) continue;
      const [dx, dy] = lonLatToPx(nlon, nlat, W, H);
      const size = (0.9 + hash2D(i, 7, seed) * 1.8) * scale;
      ctx.fillStyle = `rgba(255, 214, 130, ${0.26 + hash2D(i, 3, seed) * 0.45})`;
      ctx.fillRect(dx, dy, size, size);
      if (hash2D(i, 11, seed) > 0.72) {
        ctx.fillStyle = 'rgba(255, 246, 220, 0.75)';
        ctx.fillRect(dx + size * 0.25, dy + size * 0.25, Math.max(0.8, size * 0.4), Math.max(0.8, size * 0.4));
      }
    }
  }

  /* 3) 육지 전역의 희미한 불빛 (인구 분포 느낌) */
  const scatter = Math.round(2600 * scale);
  for (let i = 0; i < scatter; i++) {
    const lat = -55 + hash2D(i, 11, seed + 2) * 125;
    const lon = -180 + hash2D(i, 13, seed + 4) * 360;
    if (!isLand(lon, lat)) continue;
    const density = fbm2D((lon + 180) / 360 * 9, (lat + 90) / 180 * 5, seed + 21, 3);
    if (density < 0.54) continue;
    const [x, y] = lonLatToPx(lon, lat, W, H);
    const a = 0.06 + (density - 0.54) * 0.85;
    ctx.fillStyle = `rgba(255, 204, 116, ${Math.min(0.42, a)})`;
    ctx.fillRect(x, y, 1.3 * scale + 0.5, 1.3 * scale + 0.5);
  }
  ctx.globalCompositeOperation = 'source-over';
  return canvas;
}

/* 구름 알파 텍스처 (흰색 + 알파, 다층 fBm + 고주파 볼륨 디테일) */
function drawCloudTexture(W, H, seed) {
  const canvas = makeCanvas(W, H);
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(W, H);
  const d = img.data;
  for (let y = 0; y < H; y++) {
    const v = y / H;
    /* 극지방은 구름을 약간 줄이고 적도 수렴대는 늘림 */
    const band = 0.82 + 0.18 * Math.cos((v - 0.5) * Math.PI * 2);
    for (let x = 0; x < W; x++) {
      const u = x / W;
      const n = fbm2D(u * 10 + 3, v * 5 + 1, seed + 41, 5, 2.1, 0.52);
      const wisp = fbm2D(u * 26 + 9, v * 12 + 4, seed + 71, 4, 2.3, 0.55);
      const billow = n * 0.78 + wisp * 0.22;
      const a = cloudAlphaFromNoise(billow * band + (1 - band) * 0.28);
      const i = (y * W + x) * 4;
      /* 볼륨감 있는 밝기: 뭉게뭉게한 부분은 순백, 가장자리는 푸른 회색 */
      const c = 228 + Math.round(Math.min(1, billow * 1.3) * 27);
      d[i] = c; d[i + 1] = Math.min(255, c + 3); d[i + 2] = 255; d[i + 3] = Math.round(a * 255);
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

export function buildEarthTextures({ textureSize = 1024, cloudSize = 512, seed = 20260101 } = {}) {
  const W = textureSize;
  const H = Math.round(textureSize / 2);
  const maskCanvas = drawLandMask(W, H);
  const dayOut = drawDayTexture(W, H, maskCanvas, seed);
  const nightCanvas = drawNightTexture(W, H, maskCanvas, seed);
  const cloudW = Math.min(512, cloudSize);
  const cloudCanvas = drawCloudTexture(cloudW, Math.round(cloudW / 2), seed + 1);
  return {
    dayCanvas: dayOut.day,
    nightCanvas,
    cloudCanvas,
    bumpCanvas: dayOut.bump,
    textureSize: W,
    cloudWidth: cloudW
  };
}

export function makeEarthTexture(canvas, { srgb = true, repeat = true } = {}) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

export { biomeKeyForLat };
