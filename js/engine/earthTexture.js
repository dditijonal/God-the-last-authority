/*
 * 절차적 고해상도 지구 텍스처 생성
 *  - 대륙 윤곽: js/data/earthLocations.js 의 실제 위경도 기반 간이 폴리곤 (등장방형 투영)
 *  - 생물군계(빙하·툰드라·한대림·온대·지중해·사막·사바나·열대·산맥): 위도 + fBm 노이즈
 *  - 도시 야간 조명: 실제 주요 도시 위치 힌트 + 육지 마스크 기반 산포
 *  - 구름: fBm 알파 텍스처 (독립 회전 레이어)
 *  - 해상도: 화질 등급에 따라 2048×1024(고) / 1024×512(중·저) 자동 선택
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
      const v = Math.round(128 + (n - 0.5) * 240);
      const i = (y * w + x) * 4;
      d[i] = v; d[i + 1] = v; d[i + 2] = v; d[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

function drawOcean(W, H, maskCanvas, seed) {
  const canvas = makeCanvas(W, H);
  const ctx = canvas.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#123a5c');
  g.addColorStop(0.18, '#0e355c');
  g.addColorStop(0.5, '#0c3a70');
  g.addColorStop(0.82, '#0e355c');
  g.addColorStop(1, '#143a57');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);

  /* 해류 느낌의 저주파 노이즈 */
  const noise = makeNoiseCanvas(256, 128, seed + 3, 6, 4);
  ctx.globalAlpha = 0.32;
  ctx.globalCompositeOperation = 'overlay';
  ctx.drawImage(noise, 0, 0, W, H);
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;

  /* 해안선 얕은 바다(흰 마스크를 축소→확대해 블러 효과) */
  const small = makeCanvas(Math.max(32, Math.round(W / 40)), Math.max(16, Math.round(H / 40)));
  const sctx = small.getContext('2d');
  sctx.drawImage(maskCanvas, 0, 0, small.width, small.height);
  const shallow = makeCanvas(W, H);
  const shctx = shallow.getContext('2d');
  shctx.fillStyle = '#2b86c4';
  shctx.fillRect(0, 0, W, H);
  shctx.globalCompositeOperation = 'destination-in';
  shctx.drawImage(small, 0, 0, W, H);
  ctx.globalAlpha = 0.42;
  ctx.globalCompositeOperation = 'lighter';
  ctx.drawImage(shallow, 0, 0);
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
  return canvas;
}

function drawLandLayer(W, H, maskCanvas, seed) {
  /* 생물군계 색상 (저해상도에서 계산 후 확대) */
  const bw = Math.min(512, W);
  const bh = bw / 2;
  const biomeCanvas = makeCanvas(bw, bh);
  const bctx = biomeCanvas.getContext('2d');
  const img = bctx.createImageData(bw, bh);
  const d = img.data;
  for (let y = 0; y < bh; y++) {
    const lat = 90 - (y / bh) * 180;
    for (let x = 0; x < bw; x++) {
      const lon = (x / bw) * 360 - 180;
      const n = fbm2D((lon + 180) / 360 * 14, (lat + 90) / 180 * 8, seed + 11, 4);
      const n2 = valueNoise2D((lon + 180) * 0.9, (lat + 90) * 0.9, seed + 31);
      const mixN = Math.max(0, Math.min(1, n * 0.75 + n2 * 0.25));
      const rgb = biomeRgb(lat, mixN);
      const i = (y * bw + x) * 4;
      d[i] = rgb[0]; d[i + 1] = rgb[1]; d[i + 2] = rgb[2]; d[i + 3] = 255;
    }
  }
  bctx.putImageData(img, 0, 0);

  const canvas = makeCanvas(W, H);
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(biomeCanvas, 0, 0, W, H);

  /* 산맥·기복 음영 */
  const shade = makeNoiseCanvas(256, 128, seed + 23, 22, 4);
  ctx.globalAlpha = 0.5;
  ctx.globalCompositeOperation = 'overlay';
  ctx.drawImage(shade, 0, 0, W, H);
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;

  /* 육지 마스크 적용 */
  ctx.globalCompositeOperation = 'destination-in';
  ctx.drawImage(maskCanvas, 0, 0, W, H);
  ctx.globalCompositeOperation = 'source-over';
  return canvas;
}

function drawDayTexture(W, H, maskCanvas, seed) {
  const ocean = drawOcean(W, H, maskCanvas, seed);
  const land = drawLandLayer(W, H, maskCanvas, seed);
  const canvas = makeCanvas(W, H);
  const ctx = canvas.getContext('2d');
  ctx.drawImage(ocean, 0, 0);
  ctx.drawImage(land, 0, 0);
  return canvas;
}

function drawNightTexture(W, H, maskCanvas, seed) {
  const canvas = makeCanvas(W, H);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, W, H);

  /* 육지 판정용 저해상도 마스크 데이터 */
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

  /* 주요 도시 클러스터 */
  for (const [lat, lon, weight] of CITY_LIGHT_HINTS) {
    const [x, y] = lonLatToPx(lon, lat, W, H);
    const r = (5 + weight * 11) * scale;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(255, 226, 150, ${0.62 * weight})`);
    g.addColorStop(0.35, `rgba(255, 190, 90, ${0.26 * weight})`);
    g.addColorStop(1, 'rgba(255, 160, 60, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    /* 도시 주변 작은 불빛 산포 */
    const dots = Math.round(14 * weight + 5);
    for (let i = 0; i < dots; i++) {
      const ang = hash2D(i, lat * 7 | 0, seed + 5) * Math.PI * 2;
      const dist = hash2D(i, lon * 7 | 0, seed + 9) * 1.8; // 도(degree) 단위
      const nlat = lat + Math.sin(ang) * dist;
      const nlon = lon + Math.cos(ang) * dist * 1.4;
      if (nlat < -60 || nlat > 72 || !isLand(nlon, nlat)) continue;
      const [dx, dy] = lonLatToPx(nlon, nlat, W, H);
      const size = (0.8 + hash2D(i, 7, seed) * 1.4) * scale;
      ctx.fillStyle = `rgba(255, 208, 120, ${0.18 + hash2D(i, 3, seed) * 0.32})`;
      ctx.fillRect(dx, dy, size, size);
    }
  }

  /* 육지 전역의 희미한 불빛 (인구 분포 느낌) */
  const scatter = Math.round(1800 * scale);
  for (let i = 0; i < scatter; i++) {
    const lat = -55 + hash2D(i, 11, seed + 2) * 125;
    const lon = -180 + hash2D(i, 13, seed + 4) * 360;
    if (!isLand(lon, lat)) continue;
    const density = fbm2D((lon + 180) / 360 * 9, (lat + 90) / 180 * 5, seed + 21, 3);
    if (density < 0.56) continue;
    const [x, y] = lonLatToPx(lon, lat, W, H);
    const a = 0.05 + (density - 0.56) * 0.7;
    ctx.fillStyle = `rgba(255, 200, 110, ${Math.min(0.36, a)})`;
    ctx.fillRect(x, y, 1.3 * scale + 0.5, 1.3 * scale + 0.5);
  }
  ctx.globalCompositeOperation = 'source-over';
  return canvas;
}

/* 구름 알파 텍스처 (흰색 + 알파) */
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
      const a = cloudAlphaFromNoise(n * band + (1 - band) * 0.28);
      const i = (y * W + x) * 4;
      const c = 235 + Math.round(n * 20);
      d[i] = c; d[i + 1] = c + 4; d[i + 2] = 255; d[i + 3] = Math.round(a * 255);
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

export function buildEarthTextures({ textureSize = 1024, cloudSize = 512, seed = 20260101 } = {}) {
  const W = textureSize;
  const H = Math.round(textureSize / 2);
  const maskCanvas = drawLandMask(W, H);
  const dayCanvas = drawDayTexture(W, H, maskCanvas, seed);
  const nightCanvas = drawNightTexture(W, H, maskCanvas, seed);
  const cloudW = Math.min(512, cloudSize);
  const cloudCanvas = drawCloudTexture(cloudW, Math.round(cloudW / 2), seed + 1);
  return {
    dayCanvas, nightCanvas, cloudCanvas,
    textureSize: W, cloudWidth: cloudW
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
