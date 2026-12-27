/*
 * GPU 메모리 정리 헬퍼 (geometry / material / texture dispose)
 */
export function disposeMaterial(material) {
  if (!material) return;
  const mats = Array.isArray(material) ? material : [material];
  for (const m of mats) {
    if (!m) continue;
    for (const key of Object.keys(m)) {
      const val = m[key];
      if (val && val.isTexture) {
        try { val.dispose(); } catch (e) { /* ignore */ }
      }
    }
    if (m.uniforms) {
      for (const k of Object.keys(m.uniforms)) {
        const v = m.uniforms[k] && m.uniforms[k].value;
        if (v && v.isTexture) { try { v.dispose(); } catch (e) { /* ignore */ } }
      }
    }
    try { m.dispose(); } catch (e) { /* ignore */ }
  }
}

export function disposeObject(object3d) {
  if (!object3d) return;
  object3d.traverse((obj) => {
    if (obj.geometry) {
      try { obj.geometry.dispose(); } catch (e) { /* ignore */ }
    }
    if (obj.material) disposeMaterial(obj.material);
  });
  if (object3d.parent) object3d.parent.remove(object3d);
}

export function clearGroup(group, { disposeGeometry = true } = {}) {
  if (!group) return;
  for (let i = group.children.length - 1; i >= 0; i--) {
    const child = group.children[i];
    group.remove(child);
    child.traverse((obj) => {
      if (disposeGeometry && obj.geometry) { try { obj.geometry.dispose(); } catch (e) { /* ignore */ } }
      if (obj.material) {
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) {
          /* 공유 머티리얼은 dispose 플래그가 있을 때만 정리 */
          if (m && m.userData && m.userData.shared) continue;
          disposeMaterial(m);
        }
      }
    });
  }
}

export function disposeRenderTarget(rt) {
  if (rt && rt.dispose) { try { rt.dispose(); } catch (e) { /* ignore */ } }
}
