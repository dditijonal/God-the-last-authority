/*
 * 입력 컨트롤러 — 포인터(마우스/터치/펜) · 핀치 줌 · 휠 · 키보드
 * - 한 손가락: onDown → onMove* → onUp (탭은 moved=false && time<350ms)
 * - 두 손가락: onCancel → onPinch* → 남은 손가락은 재시작되지 않음
 * - 우클릭/중클릭 드래그: onRightDrag
 */
export class InputController {
  constructor(canvas) {
    this.canvas = canvas;
    this.handlers = {};
    this.pointers = new Map();
    this.pinch = null;
    this.rightDrag = null;
    this.keys = new Set();
    this.inPinch = false;
    this._bound = [];
    this._bind();
  }

  on(event, fn) {
    this.handlers[event] = fn;
    return this;
  }

  _emit(name, ...args) {
    const fn = this.handlers[name];
    if (fn) {
      try { fn(...args); } catch (e) { console.error('[input:' + name + ']', e); }
    }
  }

  _pos(e) {
    const r = this.canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  _add(target, type, fn, opts) {
    target.addEventListener(type, fn, opts);
    this._bound.push([target, type, fn, opts]);
  }

  _bind() {
    const c = this.canvas;
    this._add(c, 'pointerdown', (e) => this._onPointerDown(e), { passive: false });
    this._add(c, 'pointermove', (e) => this._onPointerMove(e), { passive: false });
    this._add(c, 'pointerup', (e) => this._onPointerUp(e), { passive: false });
    this._add(c, 'pointercancel', (e) => this._onPointerUp(e, true), { passive: false });
    this._add(c, 'wheel', (e) => {
      e.preventDefault();
      const p = this._pos(e);
      this._emit('wheel', e.deltaY, p, e);
    }, { passive: false });
    this._add(c, 'contextmenu', (e) => e.preventDefault());
    this._add(window, 'keydown', (e) => this._onKeyDown(e));
    this._add(window, 'keyup', (e) => this._onKeyUp(e));
    this._add(window, 'blur', () => {
      this.keys.clear();
      this.pointers.clear();
      this.pinch = null;
      this.inPinch = false;
      this._emit('cancel');
      this._emit('blur');
    });
  }

  destroy() {
    for (const [target, type, fn, opts] of this._bound) target.removeEventListener(type, fn, opts);
    this._bound = [];
  }

  _onPointerDown(e) {
    e.preventDefault();
    try { this.canvas.setPointerCapture(e.pointerId); } catch (_) { /* 지원 안 하면 무시 */ }
    const pos = this._pos(e);
    // 우클릭 · 중클릭 → 카메라 팬
    if (e.pointerType === 'mouse' && (e.button === 2 || e.button === 1)) {
      this.rightDrag = { id: e.pointerId, x: pos.x, y: pos.y };
      return;
    }
    if (e.pointerType === 'mouse' && e.button !== 0) return;

    const prevCount = this.pointers.size;
    this.pointers.set(e.pointerId, { x: pos.x, y: pos.y, lastX: pos.x, lastY: pos.y, startX: pos.x, startY: pos.y, startTime: performance.now(), moved: false, pointerType: e.pointerType });
    if (this.pointers.size === 1 && prevCount === 0) {
      this.inPinch = false;
      this._emit('down', pos, { pointerType: e.pointerType, pointerCount: 1 });
    } else if (this.pointers.size === 2) {
      this.inPinch = true;
      this._emit('cancel');
      const pts = [...this.pointers.values()];
      const d = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) || 1;
      this.pinch = { dist: d, midX: (pts[0].x + pts[1].x) / 2, midY: (pts[0].y + pts[1].y) / 2 };
    }
  }

  _onPointerMove(e) {
    const p = this.pointers.get(e.pointerId);
    if (this.rightDrag && this.rightDrag.id === e.pointerId) {
      const pos = this._pos(e);
      const dx = pos.x - this.rightDrag.x, dy = pos.y - this.rightDrag.y;
      this.rightDrag.x = pos.x; this.rightDrag.y = pos.y;
      this._emit('rightDrag', dx, dy);
      return;
    }
    if (!p) return;
    e.preventDefault();
    const pos = this._pos(e);
    const dx = pos.x - p.x, dy = pos.y - p.y;
    p.x = pos.x; p.y = pos.y;
    if (Math.hypot(pos.x - p.startX, pos.y - p.startY) > 6) p.moved = true;
    if (this.pointers.size === 2 && this.pinch) {
      const pts = [...this.pointers.values()];
      const d = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) || 1;
      const midX = (pts[0].x + pts[1].x) / 2, midY = (pts[0].y + pts[1].y) / 2;
      const scale = d / (this.pinch.dist || 1);
      const panX = midX - this.pinch.midX, panY = midY - this.pinch.midY;
      this.pinch.dist = d; this.pinch.midX = midX; this.pinch.midY = midY;
      if (Math.abs(scale - 1) > 0.0005 || Math.abs(panX) > 0.2 || Math.abs(panY) > 0.2) {
        this._emit('pinch', scale, { x: midX, y: midY }, { x: panX, y: panY });
      }
      return;
    }
    if (this.pointers.size === 1 && !this.inPinch) {
      this._emit('move', pos, { x: dx, y: dy }, p.moved);
    }
  }

  _onPointerUp(e, cancelled = false) {
    if (this.rightDrag && this.rightDrag.id === e.pointerId) {
      this.rightDrag = null;
      return;
    }
    const p = this.pointers.get(e.pointerId);
    if (!p) return;
    const pos = this._pos(e);
    const wasPinch = this.inPinch || this.pointers.size > 1;
    this.pointers.delete(e.pointerId);
    if (this.pointers.size === 1) {
      // 두 손가락 중 하나가 떨어짐 → 남은 손가락은 이어서 팬만 되게 재기준
      const rest = [...this.pointers.values()][0];
      rest.startX = rest.x; rest.startY = rest.y; rest.moved = true;
      this.pinch = null;
      this._emit('cancel');
      return;
    }
    if (this.pointers.size === 0) {
      this.pinch = null;
      const wasPinchNow = this.inPinch;
      this.inPinch = false;
      if (wasPinch || wasPinchNow) { this._emit('cancel'); return; }
      const elapsed = performance.now() - p.startTime;
      const moved = p.moved || Math.hypot(pos.x - p.startX, pos.y - p.startY) > 7;
      if (cancelled) { this._emit('cancel'); return; }
      this._emit('up', pos, { moved, elapsed, pointerType: p.pointerType });
    }
  }

  _isTypingTarget(e) {
    const t = e.target;
    if (!t) return false;
    const tag = t.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || t.isContentEditable;
  }

  _onKeyDown(e) {
    if (this._isTypingTarget(e)) return;
    const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if ([' ', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) e.preventDefault();
    if (!this.keys.has(key)) {
      this.keys.add(key);
      this._emit('keyDown', key, e);
    }
  }

  _onKeyUp(e) {
    if (this._isTypingTarget(e)) return;
    const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    this.keys.delete(key);
    this._emit('keyUp', key, e);
  }

  isKeyDown(key) {
    return this.keys.has(key);
  }
}
