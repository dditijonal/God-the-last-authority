/*
 * 카메라 — 타일 좌표 중심(x, y) + zoom(px per tile)
 */
import { clamp } from '../sim/rng.js';

export class Camera {
  constructor() {
    this.x = 84;
    this.y = 52;
    this.zoom = 20;
    this.viewW = 1024;
    this.viewH = 768;
    this.minZoom = 5;
    this.maxZoom = 60;
  }

  setViewport(w, h) {
    this.viewW = w;
    this.viewH = h;
  }

  fitWorld(world, focusX, focusY) {
    const fitZoom = Math.min(this.viewW / world.width, this.viewH / world.height) * 0.92;
    this.minZoom = Math.max(3.5, fitZoom);
    this.maxZoom = Math.max(56, this.minZoom * 1.5);
    // 55×38 타일 정도가 화면에 꽉 차게 (캐릭터가 또렷하게 보이는 기본 배율)
    const target = Math.min(this.viewW / 54, this.viewH / 37);
    this.zoom = clamp(target, this.minZoom, this.maxZoom);
    this.x = focusX !== undefined ? focusX : world.width / 2;
    this.y = focusY !== undefined ? focusY : world.height / 2;
    this.clamp(world);
  }

  clamp(world) {
    if (!world) return;
    this.x = clamp(this.x, 0, world.width);
    this.y = clamp(this.y, 0, world.height);
  }

  screenToWorld(sx, sy) {
    return {
      x: this.x + (sx - this.viewW / 2) / this.zoom,
      y: this.y + (sy - this.viewH / 2) / this.zoom
    };
  }

  worldToScreen(wx, wy) {
    return {
      x: (wx - this.x) * this.zoom + this.viewW / 2,
      y: (wy - this.y) * this.zoom + this.viewH / 2
    };
  }

  panByPixels(dx, dy, world) {
    this.x -= dx / this.zoom;
    this.y -= dy / this.zoom;
    this.clamp(world);
  }

  panByTiles(dx, dy, world) {
    this.x += dx;
    this.y += dy;
    this.clamp(world);
  }

  zoomAt(sx, sy, factor, world) {
    const before = this.screenToWorld(sx, sy);
    this.zoom = clamp(this.zoom * factor, this.minZoom, this.maxZoom);
    const after = this.screenToWorld(sx, sy);
    this.x += before.x - after.x;
    this.y += before.y - after.y;
    this.clamp(world);
  }

  follow(tx, ty, dt, world) {
    const k = 1 - Math.exp(-Math.min(dt, 0.1) * 8);
    this.x += (tx - this.x) * k;
    this.y += (ty - this.y) * k;
    this.clamp(world);
  }

  jumpTo(x, y, world) {
    this.x = x;
    this.y = y;
    this.clamp(world);
  }

  getViewBounds(world) {
    const halfW = this.viewW / 2 / this.zoom;
    const halfH = this.viewH / 2 / this.zoom;
    return {
      x0: Math.max(0, Math.floor(this.x - halfW - 1)),
      y0: Math.max(0, Math.floor(this.y - halfH - 1)),
      x1: Math.min(world.width - 1, Math.ceil(this.x + halfW + 1)),
      y1: Math.min(world.height - 1, Math.ceil(this.y + halfH + 1))
    };
  }
}
