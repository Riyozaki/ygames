// Map screen (п.13 «карта как вещь», п.14 авто/ручной).
// Auto mode: the map draws itself as you walk. Manual (hard): the map only
// renders what was physically recorded via the «записать» action (клавиша R,
// пока карта открыта).

import type { MapData, MapMode } from '../world/mapdata';
import { THEMES } from '../gen/themes';
import type { Layout } from '../gen/layout';
import { zoneAt } from '../gen/grid';

const TILE = 14; // px per grid cell
const W = 900;
const H = 300;

export class MapScreen {
  readonly el: HTMLDivElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private visible = false;
  private layout: Layout | null = null;
  private map: MapData | null = null;
  private lastPlayer: { x: number; y: number } | null = null;

  constructor(private readonly mode: MapMode) {
    this.el = document.createElement('div');
    this.el.id = 'map-screen';
    this.el.hidden = true;

    const title = document.createElement('div');
    title.className = 'map-title';
    title.textContent = this.mode === 'auto' ? 'КАРТА' : 'КАРТА · РУЧНАЯ ЗАПИСЬ';

    this.canvas = document.createElement('canvas');
    this.canvas.width = W;
    this.canvas.height = H;

    const hint = document.createElement('div');
    hint.className = 'map-hint';
    hint.textContent =
      this.mode === 'auto' ? 'M — закрыть' : 'M — закрыть · R — записать область вокруг';

    this.el.append(title, this.canvas, hint);
    document.body.appendChild(this.el);

    const ctx = this.canvas.getContext('2d');
    if (!ctx) throw new Error('2d context unavailable');
    this.ctx = ctx;
  }

  bindLayout(layout: Layout): void {
    this.layout = layout;
  }

  bindMap(map: MapData): void {
    this.map = map;
  }

  toggle(): void {
    this.visible = !this.visible;
    this.el.hidden = !this.visible;
    if (this.visible) this.render();
  }

  get isOpen(): boolean {
    return this.visible;
  }

  refresh(): void {
    if (this.visible) this.render();
  }

  setPlayerCell(x: number, y: number): void {
    this.lastPlayer = { x, y };
    if (this.visible) this.render();
  }

  private render(): void {
    const layout = this.layout;
    const map = this.map;
    if (!layout || !map) return;
    const { grid, zones, spawn } = layout;
    const ctx = this.ctx;

    ctx.fillStyle = '#17140f';
    ctx.fillRect(0, 0, W, H);

    const offX = (W - grid.w * TILE) / 2;
    const offY = (H - grid.h * TILE) / 2;
    const zoneOf = (x: number, y: number): number => zoneAt(grid, x, y);

    // known zones: tinted plates with names (п.2 — палитра темы на карте)
    const known = map.knownZones(zoneOf);
    for (const z of zones) {
      if (!known.has(z.index)) continue;
      const t = THEMES[z.theme];
      const r = (t.wallTint >> 16) & 255;
      const g = (t.wallTint >> 8) & 255;
      const b = t.wallTint & 255;
      ctx.fillStyle = `rgba(${r},${g},${b},0.45)`;
      ctx.fillRect(
        offX + z.rect.x0 * TILE,
        offY + z.rect.y0 * TILE,
        (z.rect.x1 - z.rect.x0 + 1) * TILE,
        (z.rect.y1 - z.rect.y0 + 1) * TILE,
      );
      ctx.strokeStyle = 'rgba(220,205,170,0.35)';
      ctx.strokeRect(
        offX + z.rect.x0 * TILE,
        offY + z.rect.y0 * TILE,
        (z.rect.x1 - z.rect.x0 + 1) * TILE,
        (z.rect.y1 - z.rect.y0 + 1) * TILE,
      );
      ctx.fillStyle = '#cdb887';
      ctx.font = '10px monospace';
      ctx.fillText(
        t.name,
        offX + (z.rect.x0 + 1) * TILE,
        offY + (z.rect.y0 + 1) * TILE + 9,
      );
    }

    // cells: only what auto-revealed / manually recorded (п.14)
    for (let y = 0; y < grid.h; y++) {
      for (let x = 0; x < grid.w; x++) {
        if (!map.visible(x, y)) continue;
        const cx = offX + x * TILE;
        const cy = offY + y * TILE;
        const walked = map.isVisited(x, y);
        ctx.fillStyle = this.mode === 'auto' ? (walked ? '#cdb887' : '#3a3226') : '#9b8a63';
        ctx.fillRect(cx, cy, TILE - 1, TILE - 1);
      }
    }

    // shelters (warm) & exit (red) inside known zones
    for (const z of zones) {
      if (!known.has(z.index) || !z.shelter) continue;
      ctx.fillStyle = '#e8d9a8';
      ctx.fillRect(
        offX + z.shelter.center.x * TILE - 3,
        offY + z.shelter.center.y * TILE - 3,
        7,
        7,
      );
    }
    const exitZone = zones[zones.length - 1];
    if (known.has(exitZone.index)) {
      ctx.fillStyle = '#b33a3a';
      ctx.fillRect(offX + exitZone.exit.x * TILE - 3, offY + exitZone.exit.y * TILE - 3, 7, 7);
    }

    // player dot
    const cell = this.lastPlayer ?? { x: spawn.x, y: spawn.y };
    const px = offX + cell.x * TILE;
    const py = offY + cell.y * TILE;
    ctx.fillStyle = '#f5e9c8';
    ctx.beginPath();
    ctx.arc(px + TILE / 2, py + TILE / 2, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#17140f';
    ctx.stroke();

    // compass
    ctx.fillStyle = '#cdb887';
    ctx.font = '13px monospace';
    ctx.fillText('С', offX + grid.w * TILE + 8, offY + 14);
    ctx.fillText('Ю', offX + grid.w * TILE + 8, offY + grid.h * TILE);
    ctx.fillText('З', offX - 16, offY + grid.h * TILE / 2);
    ctx.fillText('В', offX + grid.w * TILE + 8, offY + grid.h * TILE / 2);
  }
}
