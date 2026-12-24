// Checkpoint saves in shelters (п.37: точки покоя в убежищах).
// localStorage — enough until the settings/menu block adds export/import.

import type { MapMode } from '../world/mapdata';

const KEY = 'ygames.save.v1';

export interface SaveData {
  seed: number;
  mode: MapMode;
  x: number;
  z: number;
  zone: number;
  ts: number;
}

export function writeSave(data: SaveData): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(data));
  } catch {
    // private mode / quota — checkpoints just won't persist
  }
}

export function readSave(): SaveData | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SaveData;
    if (typeof parsed.seed !== 'number' || typeof parsed.x !== 'number') return null;
    return parsed;
  } catch {
    return null;
  }
}

export function clearSave(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}
