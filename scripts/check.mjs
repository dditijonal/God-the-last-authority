#!/usr/bin/env node
/*
 * GOD: THE LAST AUTHORITY v3.1.0 — 정적 검증 스크립트 (npm run check)
 * 1) 모든 JS 모듈 구문 검사 (node --check)
 * 2) 상대 import 경로 존재 + 외부 CDN/HTTP 의존 0건 확인 (무료·무서버 원칙)
 * 3) index.html 참조 파일 + script module 경로 존재
 * 4) sw.js CACHE_VERSION = gtla-v3.1.0, APP_SHELL 무결성(모든 런타임 파일 포함)
 * 5) manifest.json 유효성 + 아이콘 PNG 실제 크기(192/512) 확인
 * 6) 정적 버튼 배선: index.html 의 모든 <button> 이 id 또는 data-action 을 갖고,
 *    모든 data-action 이름이 main.js 의 action('...') 레지스트리에 등록되어 있는지 확인
 * 7) main.js byId(...) / getElementById(...) 로 찾는 id 가 index.html 에 존재하는지 확인
 * 8) 필수 모듈 존재 + 금지 패턴(TODO·FIXME·미구현·가짜 버튼) 0건 + Three.js 제거 확인
 * 9) package.json / README 품질 키워드 / 버전 일치
 */
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join, resolve, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
let errors = 0;
let checks = 0;
function ok() { checks++; }
function fail(msg) { errors++; console.error('  ✗ ' + msg); }
function section(title) { console.log('\n■ ' + title); }

function walk(dir, out = [], skipDirs = new Set(['node_modules', '.git', 'dist', 'scripts', 'icons'])) {
  for (const name of readdirSync(dir)) {
    if (skipDirs.has(name)) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out, skipDirs);
    else out.push(p);
  }
  return out;
}

const allFiles = walk(ROOT);
const jsFiles = allFiles.filter((f) => f.endsWith('.js'));
const runtimeFiles = allFiles.filter((f) => /\.(js|html|css|json)$/.test(f));
const rel = (p) => relative(ROOT, p).replace(/\\/g, '/');

/* 1) 구문 검사 */
section('1. JS 구문 검사 (node --check)');
for (const f of jsFiles) {
  try {
    execFileSync(process.execPath, ['--check', f], { stdio: 'pipe' });
    ok();
  } catch (e) {
    fail(`${rel(f)} — ${(e.stderr || '').toString().split('\n').slice(0, 4).join(' ')}`);
  }
}
for (const f of ['scripts/check.mjs', 'scripts/test.mjs']) {
  const p = join(ROOT, f);
  if (!existsSync(p)) { fail(`스크립트 누락: ${f}`); continue; }
  try { execFileSync(process.execPath, ['--check', p], { stdio: 'pipe' }); ok(); }
  catch (e) { fail(`${f} 구문 오류 — ${(e.stderr || '').toString().split('\n').slice(0, 3).join(' ')}`); }
}
console.log(`  검사한 JS 파일: ${jsFiles.length}개`);

/* 2) import 경로 + 외부 의존 검사 */
section('2. import 경로 · 외부 CDN/HTTP 의존 검사 (무료·무서버 원칙)');
const importRe = /(?:from|import)\s*\(?\s*['"]([^'"]+)['"]\s*\)?/g;
let externalImports = 0;
for (const f of jsFiles) {
  const src = readFileSync(f, 'utf8');
  let m;
  while ((m = importRe.exec(src))) {
    const spec = m[1];
    if (/^(https?:)?\/\//.test(spec)) { fail(`${rel(f)} → 외부 import 금지: ${spec}`); externalImports++; continue; }
    if (spec.startsWith('.')) {
      const target = resolve(dirname(f), spec);
      if (existsSync(target)) ok();
      else fail(`${rel(f)} → 없는 import 대상: ${spec}`);
    } else {
      fail(`${rel(f)} → 로컬 상대경로가 아닌 import: ${spec}`);
    }
  }
}
const cdnPattern = /(cdn\.jsdelivr|unpkg\.com|cdnjs\.|googleapis\.com|gstatic\.com|mediapipe|https?:\/\/)/;
for (const f of runtimeFiles) {
  const src = readFileSync(f, 'utf8');
  const lineHit = src.split('\n').findIndex((line) => cdnPattern.test(line));
  if (lineHit >= 0) fail(`${rel(f)}:${lineHit + 1} → 외부 URL/CDN 참조 발견: ${src.split('\n')[lineHit].trim().slice(0, 100)}`);
  else ok();
}
console.log('  외부 import 0건 · 런타임 CDN/HTTP 참조 0건 (100% 로컬 ES Module)');

/* 3) index.html 참조 */
section('3. index.html 참조 무결성');
const html = readFileSync(join(ROOT, 'index.html'), 'utf8');
const refRe = /(?:href|src)="([^"]+)"/g;
let rm;
let refCount = 0;
while ((rm = refRe.exec(html))) {
  const url = rm[1];
  if (/^https?:\/\//.test(url)) { fail(`index.html → 외부 참조 금지: ${url}`); continue; }
  const clean = url.replace(/^\.\//, '').split('?')[0];
  if (!existsSync(join(ROOT, clean))) fail(`index.html → 없는 참조: ${url}`);
  else { ok(); refCount++; }
}
if (!/type="module"[^>]+src="\.\/js\/main\.js"/.test(html)) fail('index.html 에서 <script type="module" src="./js/main.js"> 를 찾지 못함');
else ok();
if (/href="#"|javascript:/.test(html)) fail('index.html 에 href="#" 또는 javascript: 링크(가짜 버튼) 발견');
else ok();
if (!/<canvas id="game-canvas"/.test(html)) fail('index.html 에 2D 캔버스 #game-canvas 없음'); else ok();
if (!/id="chat-input"/.test(html)) fail('index.html 에 신의 말씀 입력창 #chat-input 없음'); else ok();
console.log(`  index.html 로컬 참조: ${refCount}개`);

/* 4) sw.js */
section('4. sw.js PWA 캐시 무결성');
const swSrc = readFileSync(join(ROOT, 'sw.js'), 'utf8');
const cv = swSrc.match(/const CACHE_VERSION\s*=\s*'([^']+)'/);
if (!cv || cv[1] !== 'gtla-v3.1.0') fail(`sw.js CACHE_VERSION 이 gtla-v3.1.0 이 아님: ${cv ? cv[1] : '없음'}`);
else ok();
const constSrc = readFileSync(join(ROOT, 'js/config/constants.js'), 'utf8');
const ccv = constSrc.match(/export const CACHE_VERSION\s*=\s*'([^']+)'/);
if (!ccv || ccv[1] !== 'gtla-v3.1.0') fail('constants.js CACHE_VERSION 불일치'); else ok();
const shellMatch = swSrc.match(/APP_SHELL\s*=\s*\[([\s\S]*?)\];/);
if (shellMatch) {
  const items = [...shellMatch[1].matchAll(/'([^']+)'/g)].map((x) => x[1]);
  for (const it of items) {
    if (it === './') continue;
    const target = join(ROOT, it.replace(/^\.\//, ''));
    if (!existsSync(target)) fail(`sw.js APP_SHELL → 없는 파일: ${it}`);
    else ok();
  }
  for (const f of jsFiles) {
    const r = './' + rel(f);
    if (r === './sw.js' || r === './vite.config.js') continue; // sw.js 자신·Vite 설정은 캐시 대상 아님
    if (!items.includes(r)) fail(`sw.js APP_SHELL 에 누락된 JS: ${r}`);
  }
  for (const extra of ['./index.html', './styles.css', './manifest.json', './icons/icon-192.png', './icons/icon-512.png']) {
    if (!items.includes(extra)) fail(`sw.js APP_SHELL 에 누락: ${extra}`);
  }
  console.log(`  APP_SHELL 항목: ${items.length}개`);
} else fail('sw.js 에서 APP_SHELL 을 찾지 못함');

/* 5) manifest + 아이콘 실제 크기 */
section('5. manifest.json / PWA 아이콘');
try {
  const man = JSON.parse(readFileSync(join(ROOT, 'manifest.json'), 'utf8'));
  ok();
  if (!man.start_url) fail('manifest start_url 없음'); else ok();
  if (man.theme_color !== '#0b1f33') fail(`manifest theme_color 불일치: ${man.theme_color}`); else ok();
  if (!/v3\.1\.0|WorldBox/.test(man.description || '')) fail('manifest description 에 v3.1.0 / WorldBox 표기 누락'); else ok();
  const expected = { './icons/icon-192.png': 192, './icons/icon-512.png': 512 };
  for (const ic of man.icons || []) {
    const p = join(ROOT, ic.src.replace(/^\.\//, ''));
    if (!existsSync(p)) { fail(`manifest icon 없음: ${ic.src}`); continue; }
    const buf = readFileSync(p);
    const isPng = buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
    const w = buf.readUInt32BE(16);
    const h = buf.readUInt32BE(20);
    if (!isPng) fail(`icon PNG 시그니처 아님: ${ic.src}`);
    if (expected[ic.src] && (w !== expected[ic.src] || h !== expected[ic.src])) fail(`icon 크기 불일치 ${ic.src}: ${w}x${h}`);
    else ok();
    console.log(`  ${ic.src}: ${w}x${h} PNG (${Math.round(buf.length / 1024)}KB)`);
  }
  if ((man.icons || []).length < 2) fail('manifest icons 2개 미만');
} catch (e) { fail('manifest.json 파싱 실패: ' + e.message); }

/* 6) 버튼 배선 검사 */
section('6. 정적 버튼 배선 (가짜 버튼 0개)');
const mainSrc = readFileSync(join(ROOT, 'js/main.js'), 'utf8');
const registered = new Set([...mainSrc.matchAll(/\baction\('([\w-]+)'/g)].map((x) => x[1]));
const htmlButtons = [...html.matchAll(/<button\b([^>]*)>/g)].map((m) => m[1]);
let buttonCount = 0;
function jsSourcesContain(text) {
  for (const f of jsFiles) {
    if (readFileSync(f, 'utf8').includes(`'${text}'`)) return true;
  }
  return false;
}
for (const attrs of htmlButtons) {
  buttonCount++;
  const idM = attrs.match(/\bid="([^"]+)"/);
  const actM = attrs.match(/\bdata-action="([^"]+)"/);
  if (actM) {
    if (!registered.has(actM[1])) fail(`index.html 버튼 data-action="${actM[1]}" 가 main.js action 레지스트리에 없음`);
    else ok();
  } else if (idM) {
    if (!jsSourcesContain(idM[1])) fail(`index.html 버튼 id="${idM[1]}" 가 어떤 스크립트에서도 사용되지 않음`);
    else ok();
  } else {
    fail(`index.html <button> 에 id 도 data-action 도 없음: ${attrs.slice(0, 60)}`);
  }
}
/* 동적 HTML(js/ui/*.js, js/main.js)의 data-action */
const usedActions = new Set();
for (const m of html.matchAll(/data-action="([\w-]+)"/g)) usedActions.add(m[1]);
for (const f of jsFiles) {
  const src = readFileSync(f, 'utf8');
  for (const m of src.matchAll(/data-action="([\w-]+)"/g)) usedActions.add(m[1]);
}
for (const name of usedActions) {
  if (!registered.has(name)) fail(`data-action="${name}" 가 action 레지스트리에 등록되지 않음`);
  else ok();
}
const unusedRegistered = [...registered].filter((n) => !usedActions.has(n));
console.log(`  index.html 버튼 ${buttonCount}개 · 등록 action ${registered.size}개 · 사용 data-action ${usedActions.size}개`);
if (unusedRegistered.length) console.log(`  참고(직접 호출 전용 action): ${unusedRegistered.join(', ')}`);

/* 7) DOM id 참조 일치 */
section('7. main.js / UI 의 id 참조 ↔ index.html 일치');
const htmlIds = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]));
const referencedIds = new Set();
const byIdRe = /byId\('([\w-]+)'\)/g;
let bm;
while ((bm = byIdRe.exec(mainSrc))) referencedIds.add(bm[1]);
const getElRe = /getElementById\('([\w-]+)'\)/g;
for (const f of jsFiles) {
  const src = readFileSync(f, 'utf8');
  let gm;
  while ((gm = getElRe.exec(src))) referencedIds.add(gm[1]);
}
for (const id of referencedIds) {
  if (!htmlIds.has(id)) fail(`스크립트가 찾는 id #${id} 가 index.html 에 없음`);
  else ok();
}
for (const mustId of ['game-canvas', 'chat-input', 'inspector', 'poss-action-bar', 'joystick', 'guide-modal', 'chronicle-modal', 'map-modal', 'codex-modal', 'diplomacy-modal', 'breaking-news', 'toast', 'dock', 'brush-row']) {
  if (!htmlIds.has(mustId)) fail(`필수 UI id 누락: #${mustId}`);
  else ok();
}
console.log(`  참조 id ${referencedIds.size}개 · index.html id ${htmlIds.size}개`);

/* 8) 필수 모듈 + 금지 패턴 */
section('8. 필수 모듈 · 금지 패턴 · Three.js 제거');
const required = [
  'index.html', 'styles.css', 'manifest.json', 'sw.js', 'README_KO.md', 'package.json', 'vite.config.js',
  'icons/icon-192.png', 'icons/icon-512.png',
  'js/main.js', 'js/config/constants.js', 'js/data/names.js', 'js/data/powers100.js', 'js/data/lifeEvents240.js',
  'js/sim/rng.js', 'js/sim/history.js', 'js/sim/events.js', 'js/sim/terrain.js', 'js/sim/creatures.js',
  'js/sim/kingdoms.js', 'js/sim/disasters.js', 'js/sim/playerMode.js', 'js/sim/brushes.js',
  'js/sim/commands.js', 'js/sim/storage.js', 'js/sim/world.js', 'js/sim/divine.js',
  'js/compat/v2core.js', 'js/compat/realm.js', 'js/compat/helpers.js', 'js/compat/powers.js', 'js/compat/run.js',
  'js/engine/camera.js', 'js/engine/audio.js', 'js/engine/input.js', 'js/engine/renderer.js',
  'js/ui/toolbar.js', 'js/ui/inspector.js', 'js/ui/chatBar.js', 'js/ui/guideModal.js', 'js/ui/hud.js',
  'js/ui/codexModal.js', 'js/ui/diplomacyModal.js',
  'scripts/check.mjs', 'scripts/test.mjs'
];
for (const r of required) {
  if (existsSync(join(ROOT, r))) ok(); else fail('필수 파일 누락: ' + r);
}
const forbidden = [/\bTODO\b/, /\bFIXME\b/, /미구현/, /not implemented/i, /coming soon/i, /lorem ipsum/i];
for (const f of jsFiles) {
  const src = readFileSync(f, 'utf8');
  for (const re of forbidden) {
    if (re.test(src)) fail(`${rel(f)} → 금지 패턴 ${re} 발견`);
  }
}
if (existsSync(join(ROOT, 'js/vendor'))) fail('구버전 js/vendor 폴더가 남아 있습니다 (Three.js 제거 대상)');
else ok();
if (/\bTHREE\b/.test(mainSrc)) fail('main.js 에 Three.js 잔재(THREE) 발견'); else ok();
let brushCount = 0;
const brushIdMatches = [...constSrc.matchAll(/\{\s*id:\s*'([\w-]+)',\s*cat:\s*'(terrain|life|disaster|civ|divine)'/g)];
brushCount = brushIdMatches.length;
if (brushCount < 60) fail(`브러시 정의 수가 부족함: ${brushCount}개 (60개 이상 필요)`);
else ok();
console.log(`  필수 모듈 ${required.length}개 확인 · 브러시 ${brushCount}종 · 금지 패턴 0건 · Three.js 제거 확인`);

/* 9) package.json / README / 버전 일치 */
section('9. 버전 · 문서');
try {
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
  if (pkg.version !== '3.1.0') fail(`package.json version 이 3.1.0 이 아님: ${pkg.version}`); else ok();
  if (pkg.type !== 'module') fail('package.json type: module 아님'); else ok();
  if (!pkg.scripts || !pkg.scripts.check || !pkg.scripts.test) fail('package.json scripts check/test 누락'); else ok();
} catch (e) { fail('package.json 파싱 실패: ' + e.message); }
const readmePath = join(ROOT, 'README_KO.md');
if (existsSync(readmePath)) {
  const rd = readFileSync(readmePath, 'utf8');
  const kws = ['v3.1.0', '월드박스', 'WorldBox Plus', 'iPad', 'GitHub Pages', 'IndexedDB', '신의 말씀', '단축키',
    '직접 조종', '좀비', '드래곤', '브러시', 'PWA', '토네이도', '핵폭탄', '주민', '연대기', '자동 저장',
    '엘프', '크라켄', '블랙홀', '권능 100', '사건 240', '세계 법칙', '거대화', '스냅샷', '이름'];
  for (const kw of kws) {
    if (!rd.includes(kw)) fail(`README_KO.md 에 "${kw}" 안내 누락`);
    else ok();
  }
  if (!/v2\.0\.0-3d/.test(rd)) fail('README_KO.md 에 v2.0.0-3d 태그 보존 안내 누락'); else ok();
} else fail('README_KO.md 없음');

console.log(`\n결과: ${errors === 0 ? '✅ 통과' : '❌ 실패'} (검사 ${checks}건, 오류 ${errors}건)`);
process.exit(errors === 0 ? 0 : 1);
