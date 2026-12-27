/*
 * 지구본 터치/마우스 조작 (Pointer Events 기반)
 *  - 한 손가락/마우스 좌드래그: 지구 회전(궤도)
 *  - 두 손가락 핀치: 확대/축소
 *  - 두 손가락 이동 / 우클릭·Shift+드래그 / 휠: 팬(타깃 이동)·줌
 *  - 탭(짧게 누르기): 마커/좌표 선택
 *  - 길게 누르기(500ms): 상세 정보 열기 (onLongPress)
 *  - Safari 확대 제스처(gesturestart/change/end) 및 컨텍스트 메뉴 차단
 */

const LONG_PRESS_MS = 500;
const TAP_MOVE_PX = 8;

export class GlobeControls {
  constructor(domElement, earthScene, { onTap, onLongPress, onChange } = {}) {
    this.dom = domElement;
    this.es = earthScene;
    this.onTap = onTap || (() => {});
    this.onLongPress = onLongPress || (() => {});
    this.onChange = onChange || (() => {});
    this.enabled = true;
    this.pointers = new Map();
    this.mode = 'idle';
    this.start = null;
    this.moved = false;
    this.multiUsed = false;
    this.longFired = false;
    this.longTimer = null;
    this.lastDist = 0;
    this.lastMid = null;
    this.downTime = 0;
    this._bind();
  }

  enable(v) {
    this.enabled = !!v;
    if (!this.enabled) this._reset();
  }

  _reset() {
    this.pointers.clear();
    this.mode = 'idle';
    clearTimeout(this.longTimer);
    this.longTimer = null;
  }

  _bind() {
    const dom = this.dom;
    try { dom.style.touchAction = 'none'; } catch (e) { /* ignore */ }

    this._onDown = (e) => {
      if (!this.enabled) return;
      if (e.pointerType === 'mouse' && e.button !== 0 && e.button !== 2) return;
      try { dom.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.pointers.size === 1) {
        this.start = { x: e.clientX, y: e.clientY, t: performance.now() };
        this.downTime = performance.now();
        this.moved = false;
        this.multiUsed = false;
        this.longFired = false;
        const isPan = (e.pointerType === 'mouse' && (e.button === 2 || e.shiftKey));
        this.mode = isPan ? 'pan' : 'pending';
        clearTimeout(this.longTimer);
        this.longTimer = setTimeout(() => {
          if (this.pointers.size === 1 && !this.moved && !this.multiUsed && this.enabled) {
            this.longFired = true;
            const hit = this.es.pickAt(this.start.x, this.start.y);
            if (navigator.vibrate) { try { navigator.vibrate(12); } catch (err) { /* ignore */ } }
            this.onLongPress(hit, { x: this.start.x, y: this.start.y });
          }
        }, LONG_PRESS_MS);
      } else if (this.pointers.size === 2) {
        clearTimeout(this.longTimer);
        this.multiUsed = true;
        this.mode = 'multi';
        const pts = [...this.pointers.values()];
        this.lastDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y) || 1;
        this.lastMid = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
      }
      e.preventDefault();
    };

    this._onMove = (e) => {
      if (!this.enabled || !this.pointers.has(e.pointerId)) return;
      const prev = this.pointers.get(e.pointerId);
      const dx = e.clientX - prev.x;
      const dy = e.clientY - prev.y;
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

      if (this.pointers.size === 1) {
        const total = Math.hypot(e.clientX - this.start.x, e.clientY - this.start.y);
        if (!this.moved && total > TAP_MOVE_PX) {
          this.moved = true;
          if (this.mode === 'pending') this.mode = 'rotate';
          clearTimeout(this.longTimer);
        }
        if (this.mode === 'rotate' || this.mode === 'pending' || this.mode === 'pan') {
          if (this.moved) {
            if (this.mode === 'pan') this.es.panBy(dx, dy);
            else { this.mode = 'rotate'; this.es.orbitBy(dx, dy); }
            this.onChange();
          }
        } else if (this.mode === 'ignore') {
          /* 멀티터치 종료 후 남은 손가락은 무시 */
        }
      } else if (this.pointers.size === 2) {
        const pts = [...this.pointers.values()];
        const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y) || 1;
        const mid = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
        if (this.lastDist > 0) this.es.zoomBy(this.lastDist / dist);
        if (this.lastMid) this.es.panBy(mid.x - this.lastMid.x, mid.y - this.lastMid.y);
        this.lastDist = dist;
        this.lastMid = mid;
        this.moved = true;
        this.onChange();
      }
      e.preventDefault();
    };

    this._onUp = (e) => {
      if (!this.pointers.has(e.pointerId)) return;
      const wasSize = this.pointers.size;
      this.pointers.delete(e.pointerId);
      if (this.pointers.size === 0) {
        clearTimeout(this.longTimer);
        this.longTimer = null;
        const duration = performance.now() - this.downTime;
        if (!this.longFired && !this.moved && !this.multiUsed && duration < 650) {
          const hit = this.es.pickAt(e.clientX, e.clientY);
          this.onTap(hit, { x: e.clientX, y: e.clientY });
        }
        this.mode = 'idle';
        this.lastDist = 0;
        this.lastMid = null;
      } else if (wasSize === 2 && this.pointers.size === 1) {
        this.mode = 'ignore';
        this.moved = true;
      }
      try { dom.releasePointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    };

    this._onWheel = (e) => {
      if (!this.enabled) return;
      e.preventDefault();
      const factor = Math.exp(Math.max(-120, Math.min(120, e.deltaY)) * 0.0015);
      this.es.zoomBy(factor);
      this.onChange();
    };

    this._onContext = (e) => e.preventDefault();
    this._onGesture = (e) => e.preventDefault();

    dom.addEventListener('pointerdown', this._onDown, { passive: false });
    dom.addEventListener('pointermove', this._onMove, { passive: false });
    dom.addEventListener('pointerup', this._onUp);
    dom.addEventListener('pointercancel', this._onUp);
    dom.addEventListener('wheel', this._onWheel, { passive: false });
    dom.addEventListener('contextmenu', this._onContext);
    dom.addEventListener('gesturestart', this._onGesture, { passive: false });
    dom.addEventListener('gesturechange', this._onGesture, { passive: false });
    dom.addEventListener('gestureend', this._onGesture, { passive: false });
  }

  dispose() {
    const dom = this.dom;
    dom.removeEventListener('pointerdown', this._onDown);
    dom.removeEventListener('pointermove', this._onMove);
    dom.removeEventListener('pointerup', this._onUp);
    dom.removeEventListener('pointercancel', this._onUp);
    dom.removeEventListener('wheel', this._onWheel);
    dom.removeEventListener('contextmenu', this._onContext);
    dom.removeEventListener('gesturestart', this._onGesture);
    dom.removeEventListener('gesturechange', this._onGesture);
    dom.removeEventListener('gestureend', this._onGesture);
    clearTimeout(this.longTimer);
  }
}
