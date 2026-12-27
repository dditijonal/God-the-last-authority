/*
 * 경량 후처리 (블룸 + 비네트 + ACES 톤매핑) — Three.js 코어 클래스만 사용
 *  - 장면을 렌더 타깃(선형 색공간, 톤매핑 없음)에 렌더 → 밝은 영역 추출 → 가우시안 블러 →
 *    합성(블룸 + ACES 필름 톤매핑 + sRGB 인코딩 + 비네트) → 화면.
 *  - 화질 등급이 '저'이거나 사용자가 후처리를 끄면 메인 렌더러가 직접 렌더합니다.
 */
import * as THREE from '../vendor/three.js';
import { disposeRenderTarget, disposeMaterial } from './disposal.js';

const QUAD_VERT = /* glsl */`
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const BRIGHT_FRAG = /* glsl */`
uniform sampler2D tScene;
uniform float threshold;
varying vec2 vUv;
void main() {
  vec3 c = texture2D(tScene, vUv).rgb;
  float l = max(c.r, max(c.g, c.b));
  float k = max(0.0, l - threshold) / max(l, 0.0001);
  gl_FragColor = vec4(c * k, 1.0);
}
`;

const BLUR_FRAG = /* glsl */`
uniform sampler2D tInput;
uniform vec2 texel;
uniform vec2 direction;
varying vec2 vUv;
void main() {
  vec2 stepUv = texel * direction;
  vec3 sum = texture2D(tInput, vUv).rgb * 0.227027;
  sum += texture2D(tInput, vUv + stepUv * 1.384615).rgb * 0.316216;
  sum += texture2D(tInput, vUv - stepUv * 1.384615).rgb * 0.316216;
  sum += texture2D(tInput, vUv + stepUv * 3.230769).rgb * 0.070270;
  sum += texture2D(tInput, vUv - stepUv * 3.230769).rgb * 0.070270;
  gl_FragColor = vec4(sum, 1.0);
}
`;

const COMPOSITE_FRAG = /* glsl */`
uniform sampler2D tScene;
uniform sampler2D tBloom;
uniform float bloomStrength;
uniform float exposure;
uniform float vignette;
varying vec2 vUv;

vec3 acesFilm(vec3 x) {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
}
vec3 linearToSRGB(vec3 c) {
  vec3 lo = c * 12.92;
  vec3 hi = 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055;
  return mix(lo, hi, step(vec3(0.0031308), c));
}
void main() {
  vec3 base = texture2D(tScene, vUv).rgb;
  vec3 bloom = texture2D(tBloom, vUv).rgb;
  vec3 col = base + bloom * bloomStrength;
  col = acesFilm(col * exposure);
  col = linearToSRGB(col);
  float d = distance(vUv, vec2(0.5));
  col *= 1.0 - smoothstep(0.42, 0.95, d) * vignette;
  gl_FragColor = vec4(col, 1.0);
}
`;

export class PostFX {
  constructor(renderer, { bloomStrength = 0.38, threshold = 0.8, vignette = 0.34, exposure = 1.0 } = {}) {
    this.renderer = renderer;
    this.enabled = true;
    this.bloomStrength = bloomStrength;
    this.threshold = threshold;
    this.vignette = vignette;
    this.exposure = exposure;
    this.width = 1;
    this.height = 1;

    const gl2 = renderer.capabilities && renderer.capabilities.isWebGL2;
    let rtType = THREE.UnsignedByteType;
    try {
      const ext = renderer.extensions;
      if (gl2 && ext && (ext.has('EXT_color_buffer_half_float') || ext.has('EXT_color_buffer_float'))) {
        rtType = THREE.HalfFloatType;
      }
    } catch (e) { rtType = THREE.UnsignedByteType; }

    const rtOpts = {
      minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
      depthBuffer: true, stencilBuffer: false, type: rtType
    };
    this.sceneRT = new THREE.WebGLRenderTarget(1, 1, { ...rtOpts, depthBuffer: true });
    this.brightRT = new THREE.WebGLRenderTarget(1, 1, { ...rtOpts, depthBuffer: false });
    this.blurA = new THREE.WebGLRenderTarget(1, 1, { ...rtOpts, depthBuffer: false });
    this.blurB = new THREE.WebGLRenderTarget(1, 1, { ...rtOpts, depthBuffer: false });

    this.quadScene = new THREE.Scene();
    this.quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.quadGeometry = new THREE.PlaneGeometry(2, 2);

    this.brightMat = new THREE.ShaderMaterial({
      vertexShader: QUAD_VERT, fragmentShader: BRIGHT_FRAG, depthTest: false, depthWrite: false,
      uniforms: { tScene: { value: null }, threshold: { value: this.threshold } }
    });
    this.blurMat = new THREE.ShaderMaterial({
      vertexShader: QUAD_VERT, fragmentShader: BLUR_FRAG, depthTest: false, depthWrite: false,
      uniforms: { tInput: { value: null }, texel: { value: new THREE.Vector2(1, 1) }, direction: { value: new THREE.Vector2(1, 0) } }
    });
    this.compositeMat = new THREE.ShaderMaterial({
      vertexShader: QUAD_VERT, fragmentShader: COMPOSITE_FRAG, depthTest: false, depthWrite: false, toneMapped: false,
      uniforms: {
        tScene: { value: null }, tBloom: { value: null },
        bloomStrength: { value: this.bloomStrength }, exposure: { value: this.exposure }, vignette: { value: this.vignette }
      }
    });
    this.quadMesh = new THREE.Mesh(this.quadGeometry, this.brightMat);
    this.quadMesh.frustumCulled = false;
    this.quadScene.add(this.quadMesh);
  }

  setParams({ bloomStrength, vignette } = {}) {
    if (bloomStrength !== undefined) { this.bloomStrength = bloomStrength; this.compositeMat.uniforms.bloomStrength.value = bloomStrength; }
    if (vignette !== undefined) { this.vignette = vignette; this.compositeMat.uniforms.vignette.value = vignette; }
  }

  setSize(width, height) {
    const w = Math.max(2, Math.floor(width));
    const h = Math.max(2, Math.floor(height));
    if (w === this.width && h === this.height) return;
    this.width = w; this.height = h;
    this.sceneRT.setSize(w, h);
    const bw = Math.max(2, Math.floor(w / 4));
    const bh = Math.max(2, Math.floor(h / 4));
    this.brightRT.setSize(bw, bh);
    this.blurA.setSize(bw, bh);
    this.blurB.setSize(bw, bh);
  }

  _pass(material, target) {
    this.quadMesh.material = material;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.quadScene, this.quadCamera);
  }

  render(scene, camera) {
    const r = this.renderer;
    const prevAutoClear = r.autoClear;
    r.autoClear = true;
    /* 1) 장면 → sceneRT (선형) */
    r.setRenderTarget(this.sceneRT);
    r.clear();
    r.render(scene, camera);

    /* 2) 밝은 영역 추출 */
    this.brightMat.uniforms.tScene.value = this.sceneRT.texture;
    this.brightMat.uniforms.threshold.value = this.threshold;
    this._pass(this.brightMat, this.brightRT);

    /* 3) 가로/세로 블러 */
    const bw = this.brightRT.width, bh = this.brightRT.height;
    this.blurMat.uniforms.texel.value.set(1 / bw, 1 / bh);
    this.blurMat.uniforms.tInput.value = this.brightRT.texture;
    this.blurMat.uniforms.direction.value.set(1, 0);
    this._pass(this.blurMat, this.blurA);
    this.blurMat.uniforms.tInput.value = this.blurA.texture;
    this.blurMat.uniforms.direction.value.set(0, 1);
    this._pass(this.blurMat, this.blurB);

    /* 4) 합성 → 화면 */
    this.compositeMat.uniforms.tScene.value = this.sceneRT.texture;
    this.compositeMat.uniforms.tBloom.value = this.blurB.texture;
    this.quadMesh.material = this.compositeMat;
    r.setRenderTarget(null);
    r.render(this.quadScene, this.quadCamera);
    r.autoClear = prevAutoClear;
  }

  dispose() {
    disposeRenderTarget(this.sceneRT);
    disposeRenderTarget(this.brightRT);
    disposeRenderTarget(this.blurA);
    disposeRenderTarget(this.blurB);
    disposeMaterial(this.brightMat);
    disposeMaterial(this.blurMat);
    disposeMaterial(this.compositeMat);
    this.quadGeometry.dispose();
  }
}
