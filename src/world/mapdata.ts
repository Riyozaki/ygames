// Map state (п.43 + раунда 2): normal mode auto-reveals visited cells; hard
// mode only reveals what you explicitly "record" from the map screen using the
// map item. Each location's map is this per-world grid.

export type MapMode = 'auto' | 'manual';

export class MapData {
  readonly w: number;
  readonly h: number;
  readonly mode: MapMode;
  private readonly visited: Uint8Array;
  private readonly recorded: Uint8Array;

  constructor(w: number, h: number, mode: MapMode = 'auto') {
    this.w = w;
    this.h = h;
    this.mode = mode;
    this.visited = new Uint8Array(w * h);
    this.recorded = new Uint8Array(w * h);
  }

  private idx(x: number, y: number): number {
    return y * this.w + x;
  }

  /** auto mode: mark cells around the player as walked (runs every frame) */
  revealAround(cx: number, cy: number, radius = 2): void {
    if (this.mode !== 'auto') return;
    for (let y = cy - radius; y <= cy + radius; y++) {
      for (let x = cx - radius; x <= cx + radius; x++) {
        if (x < 0 || y < 0 || x >= this.w || y >= this.h) continue;
        if ((x - cx) * (x - cx) + (y - cy) * (y - cy) > radius * radius) continue;
        this.visited[this.idx(x, y)] = 1;
      }
    }
  }

  /** hard mode: "записать что вокруг" from the open map screen */
  record(cx: number, cy: number, radius = 4): number {
    let n = 0;
    for (let y = cy - radius; y <= cy + radius; y++) {
      for (let x = cx - radius; x <= cx + radius; x++) {
        if (x < 0 || y < 0 || x >= this.w || y >= this.h) continue;
        if ((x - cx) * (x - cx) + (y - cy) * (y - cy) > radius * radius) continue;
        const i = this.idx(x, y);
        if (!this.recorded[i]) {
          this.recorded[i] = 1;
          n++;
        }
      }
    }
    return n;
  }

  /** is this cell drawn on the map right now? */
  visible(x: number, y: number): boolean {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return false;
    const i = this.idx(x, y);
    return this.mode === 'auto' ? this.visited[i] === 1 : this.recorded[i] === 1;
  }

  isVisited(x: number, y: number): boolean {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return false;
    return this.visited[this.idx(x, y)] === 1;
  }

  /** zone is "known" once any of its cells was walked (shown by name on map) */
  knownZones(zoneOf: (x: number, y: number) => number): Set<number> {
    const out = new Set<number>();
    for (let y = 0; y < this.h; y++) {
      for (let x = 0; x < this.w; x++) {
        if (this.visited[this.idx(x, y)] && this.mode === 'auto') out.add(zoneOf(x, y));
        else if (this.recorded[this.idx(x, y)]) out.add(zoneOf(x, y));
      }
    }
    return out;
  }

  toJSON(): { visited: string; recorded: string } {
    return {
      visited: btoa(String.fromCharCode(...this.visited)),
      recorded: btoa(String.fromCharCode(...this.recorded)),
    };
  }

  static fromJSON(data: { visited: string; recorded: string }, w: number, h: number, mode: MapMode): MapData {
    const m = new MapData(w, h, mode);
    const decode = (s: string): Uint8Array => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
    m.visited.set(decode(data.visited));
    m.recorded.set(decode(data.recorded));
    return m;
  }
}
