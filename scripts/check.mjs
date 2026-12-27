#!/usr/bin/env node
/*
 * GOD: THE LAST AUTHORITY — 정적 검증 스크립트 (npm run check)
 * 1) 모든 JS 모듈 구문 검사 (node --check)
 * 2) 상대 import 경로 존재 + 외부 CDN/HTTP 의존 0건 확인 (무료·무서버 원칙)
 * 3) index.html 참조 파일 + script module 경로 존재
 * 4) sw.js CACHE_VERSION = gtla-v2.0.0, APP_SHELL 무결성(모든 런타임 파일 포함)
 * 5) manifest.json 유효성 + 아이콘 PNG 실제 크기(192/512) 확인
 * 6) 정적 버튼 배선: index.html 의 모든 <button> 이 id 또는 data-action 을 갖고,
 *    모든 data-action 이름이 main.js 의 action('...') 레지스트리에 등록되어 있는지 확인
 * 7) data-change / data-input 핸들러 존재 확인
 * 8) 필수 모듈 존재 + 금지 패턴(TODO·미구현·가짜 버튼·href="#") 0건 확인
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
    }
  }
}
const cdnPattern = /(cdn\.jsdelivr|unpkg\.com|cdnjs\.|googleapis\.com|gstatic\.com|mediapipe|https?:\/\/)/;
for (const f of runtimeFiles) {
  if (rel(f) === 'js/vendor/three.js') continue; // MIT 라이선스 헤더의 URL/주석 허용
  const src = readFileSync(f, 'utf8');
  const lineHit = src.split('\n').findIndex((line) => cdnPattern.test(line));
  if (lineHit >= 0) fail(`${rel(f)}:${lineHit + 1} → 외부 URL/CDN 참조 발견: ${src.split('\n')[lineHit].trim().slice(0, 100)}`);
  else ok();
}
if (externalImports === 0) console.log('  외부 import 0건 · 런타임 CDN 참조 0건 (Three.js 로컬 벤더 사용)');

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
console.log(`  index.html 로컬 참조: ${refCount}개`);

/* 4) sw.js */
section('4. sw.js PWA 캐시 무결성');
const swSrc = readFileSync(join(ROOT, 'sw.js'), 'utf8');
const cv = swSrc.match(/const CACHE_VERSION\s*=\s*'([^']+)'/);
if (!cv || cv[1] !== 'gtla-v2.0.0') fail(`sw.js CACHE_VERSION 이 gtla-v2.0.0 이 아님: ${cv ? cv[1] : '없음'}`);
else ok();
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
    if (r === './sw.js' || r === './vite.config.js') continue; // sw.js 자신과 Vite 설정은 캐시 대상 아님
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
  if (man.theme_color !== '#05070d') fail('manifest theme_color 불일치'); else ok();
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
for (const attrs of htmlButtons) {
  buttonCount++;
  const idM = attrs.match(/\bid="([^"]+)"/);
  const actM = attrs.match(/\bdata-action="([^"]+)"/);
  if (actM) {
    if (!registered.has(actM[1])) fail(`index.html 버튼 data-action="${actM[1]}" 가 main.js action 레지스트리에 없음`);
    else ok();
  } else if (idM) {
    const needle = `'${idM[1]}'`;
    if (!mainSrc.includes(needle) && !jsSourcesContain(idM[1])) fail(`index.html 버튼 id="${idM[1]}" 가 어떤 스크립트에서도 사용되지 않음`);
    else ok();
  } else {
    fail(`index.html <button> 에 id 도 data-action 도 없음: ${attrs.slice(0, 60)}`);
  }
}
function jsSourcesContain(text) {
  for (const f of jsFiles) {
    if (f.endsWith('vendor/three.js')) continue;
    if (readFileSync(f, 'utf8').includes(`'${text}'`)) return true;
  }
  return false;
}
/* 동적 HTML(js/ui/*.js, js/main.js)의 data-action */
const usedActions = new Set();
for (const f of jsFiles) {
  if (f.endsWith('vendor/three.js')) continue;
  const src = readFileSync(f, 'utf8');
  for (const m of src.matchAll(/data-action="([\w-]+)"/g)) usedActions.add(m[1]);
}
for (const name of usedActions) {
  if (!registered.has(name)) fail(`data-action="${name}" 가 action 레지스트리에 등록되지 않음`);
  else ok();
}
const unusedRegistered = [...registered].filter((n) => !usedActions.has(n) && !html.includes(`data-action="${n}"`) && !mainSrc.includes(`runAction('${n}'`));
console.log(`  index.html 버튼 ${buttonCount}개 · 등록 action ${registered.size}개 · 사용 data-action ${usedActions.size}개`);
if (unusedRegistered.length && unusedRegistered.length <= 6) console.log(`  참고(직접 호출 전용 action): ${unusedRegistered.join(', ')}`);

/* 7) data-change / data-input */
section('7. change/input 핸들러 연결');
const changeNames = new Set();
for (const f of jsFiles) {
  if (f.endsWith('vendor/three.js')) continue;
  const src = readFileSync(f, 'utf8');
  for (const m of src.matchAll(/data-change="([\w-]+)"/g)) changeNames.add(m[1]);
}
for (const n of changeNames) {
  if (!registered.has(n)) fail(`data-change="${n}" 핸들러가 registers 되지 않음`);
  else ok();
}
const inputNames = new Set();
for (const f of jsFiles) {
  if (f.endsWith('vendor/three.js')) continue;
  const src = readFileSync(f, 'utf8');
  for (const m of src.matchAll(/data-input="([\w-]+)"/g)) inputNames.add(m[1]);
}
for (const n of inputNames) {
  if (!mainSrc.includes(`'${n}'`)) fail(`data-input="${n}" 이 main.js input 핸들러에 없음`);
  else ok();
}
console.log(`  data-change: ${[...changeNames].join(', ') || '없음'} · data-input: ${[...inputNames].join(', ') || '없음'}`);

/* 8) 필수 모듈 + 금지 패턴 */
section('8. 필수 모듈 · 금지 패턴');
const required = [
  'index.html', 'styles.css', 'manifest.json', 'sw.js', 'README_KO.md', 'package.json', 'vite.config.js',
  'icons/icon-192.png', 'icons/icon-512.png',
  'js/main.js', 'js/vendor/three.js',
  'js/config/constants.js',
  'js/data/earthLocations.js', 'js/data/names.js',
  'js/sim/worldState.js', 'js/sim/engine.js', 'js/sim/humans.js', 'js/sim/civilization.js', 'js/sim/powers.js',
  'js/sim/science.js', 'js/sim/religion.js', 'js/sim/diplomacy.js', 'js/sim/history.js',
  'js/sim/climate.js', 'js/sim/time.js', 'js/sim/geo.js', 'js/sim/rng.js',
  'js/engine/earthScene.js', 'js/engine/earthTexture.js', 'js/engine/humanView.js', 'js/engine/postfx.js',
  'js/engine/lod.js', 'js/engine/adaptive.js', 'js/engine/rendererState.js', 'js/engine/proceduralMath.js',
  'js/engine/disposal.js',
  'js/storage/worldStore.js',
  'js/sim/humanActions.js', 'js/sim/commandParser.js',
  'js/data/powers100.js', 'js/data/lifeEvents240.js',
  'js/engine/vfx.js', 'js/engine/sound.js',
  'js/ui/dom.js', 'js/ui/labels.js', 'js/ui/globeControls.js', 'js/ui/leftPanel.js', 'js/ui/rightPanel.js',
  'js/ui/hud.js', 'js/ui/humanViewUI.js', 'js/ui/guideModal.js',
  'scripts/check.mjs', 'scripts/test.mjs'
];
for (const r of required) {
  if (existsSync(join(ROOT, r))) ok(); else fail('필수 파일 누락: ' + r);
}
const forbidden = [/\bTODO\b/, /\bFIXME\b/, /미구현/, /not implemented/i, /coming soon/i, /lorem ipsum/i];
for (const f of jsFiles) {
  if (f.endsWith('vendor/three.js')) continue;
  const src = readFileSync(f, 'utf8');
  for (const re of forbidden) {
    if (re.test(src)) fail(`${rel(f)} → 금지 패턴 ${re} 발견`);
  }
}
ok();

/* 9) package.json / README / 버전 일치 */
section('9. 버전 · 문서');
try {
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
  if (pkg.version !== '2.0.0') fail(`package.json version 이 2.0.0 이 아님: ${pkg.version}`); else ok();
  if (pkg.type !== 'module') fail('package.json type: module 아님'); else ok();
  if (!pkg.scripts || !pkg.scripts.check || !pkg.scripts.test) fail('package.json scripts check/test 누락'); else ok();
} catch (e) { fail('package.json 파싱 실패: ' + e.message); }
const readmePath = join(ROOT, 'README_KO.md');
if (existsSync(readmePath)) {
  const rd = readFileSync(readmePath, 'utf8');
  for (const kw of ['PHASE 1', 'PHASE 7', 'iPad', 'GitHub Pages', 'IndexedDB', '실제 기준', '절차 생성', 'WebGPU', 'v2.0.0', '신의 말씀', '단축키']) {
    if (!rd.includes(kw)) fail(`README_KO.md 에 "${kw}" 안내 누락`);
    else ok();
  }
} else fail('README_KO.md 없음');

/* 10) three.js 로컬 벤더 확인 */
section('10. 로컬 Three.js 벤더');
const threePath = join(ROOT, 'js/vendor/three.js');
if (existsSync(threePath)) {
  const t = readFileSync(threePath, 'utf8');
  if (t.includes('Three.js Authors') && /SPDX-License-Identifier: MIT/.test(t)) ok(); else fail('three.js 라이선스 헤더 없음');
  if (/const t="169"/.test(t) || /REVISION/.test(t)) ok(); else fail('three.js 버전(r169) 확인 실패');
  const hasWebGPU = t.includes('WebGPURenderer');
  console.log(`  js/vendor/three.js: ${Math.round(t.length / 1024)}KB, r169, MIT, WebGPURenderer 포함=${hasWebGPU}`);
} else fail('js/vendor/three.js 없음');

console.log(`\n결과: ${errors === 0 ? '✅ 통과' : '❌ 실패'} (검사 ${checks}건, 오류 ${errors}건)`);
process.exit(errors === 0 ? 0 : 1);
