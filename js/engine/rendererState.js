/*
 * 렌더러 기능 탐지 (정직 표기 원칙)
 *  1) WebGPU: navigator.gpu + GPUAdapter 요청을 실제로 시도합니다.
 *  2) Three.js r169 메인 빌드에는 WebGPURenderer가 포함되어 있지 않으므로(로컬 벤더 검증됨),
 *     WebGPU가 감지되어도 실제 렌더링은 WebGL2 로 수행합니다. UI에는 "WebGL2" + WebGPU 감지 여부를 사실대로 표시합니다.
 *  3) WebGL2 미지원 시 WebGL1 감지를 시도하고, 정직하게 "WebGL(제한) — Three.js r169는 WebGL2 필요"로 안내합니다.
 * classifyRendererSupport 는 브라우저 없이 단위 테스트할 수 있는 순수 함수입니다.
 */

export function classifyRendererSupport({ hasGpu = false, gpuAdapter = false, webgl2 = false, webgl1 = false, adapterName = '' } = {}) {
  const webgpuDetected = !!(hasGpu && gpuAdapter);
  const active = webgl2 ? 'webgl2' : webgl1 ? 'webgl' : 'none';
  let label;
  if (active === 'webgl2') label = 'WebGL2';
  else if (active === 'webgl') label = 'WebGL (제한)';
  else label = 'WebGL 미지원';

  let note;
  if (webgpuDetected) {
    note = `WebGPU 감지됨${adapterName ? ' (' + adapterName + ')' : ''} — 현재 Three.js r169 빌드에는 WebGPURenderer가 포함되어 있지 않아 실제 렌더링은 WebGL2로 수행합니다.`;
  } else if (hasGpu) {
    note = 'navigator.gpu는 있으나 GPU 어댑터를 얻지 못했습니다 → WebGL2로 렌더링합니다.';
  } else {
    note = 'WebGPU 미지원 → WebGL2로 렌더링합니다.';
  }
  if (!webgl2 && webgl1) note += ' WebGL2가 없어 WebGL1만 감지되었습니다. (Three.js r169는 WebGL2가 필요합니다)';
  if (!webgl2) note += ' 3D 지구를 표시하려면 WebGL2를 지원하는 브라우저(iPadOS 15+ Safari 등)가 필요합니다.';

  return {
    active, label,
    webgpuApi: !!hasGpu,
    webgpuDetected,
    adapterName: adapterName || '',
    hasWebGL2: !!webgl2,
    hasWebGL: !!webgl1,
    canRender: !!webgl2,
    note
  };
}

function testContext(type) {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext(type, { failIfMajorPerformanceCaveat: false });
    if (!gl) return false;
    const lose = gl.getExtension && gl.getExtension('WEBGL_lose_context');
    if (lose) lose.loseContext();
    return true;
  } catch (e) {
    return false;
  }
}

export async function detectRendererCapabilities() {
  let hasGpu = false;
  let gpuAdapter = false;
  let adapterName = '';
  if (typeof navigator !== 'undefined' && navigator.gpu) {
    hasGpu = true;
    try {
      const adapter = await Promise.race([
        navigator.gpu.requestAdapter(),
        new Promise((resolve) => setTimeout(() => resolve(null), 1500))
      ]);
      if (adapter) {
        gpuAdapter = true;
        try {
          const info = adapter.info || (adapter.requestAdapterInfo ? await adapter.requestAdapterInfo() : null);
          if (info) adapterName = [info.vendor, info.architecture, info.device].filter(Boolean).join(' ').slice(0, 48);
        } catch (e) { /* 정보 없음은 정상 */ }
      }
    } catch (e) {
      gpuAdapter = false;
    }
  }
  const webgl2 = typeof document !== 'undefined' ? testContext('webgl2') : false;
  const webgl1 = typeof document !== 'undefined' ? testContext('webgl') : false;
  return classifyRendererSupport({ hasGpu, gpuAdapter, webgl2, webgl1, adapterName });
}
