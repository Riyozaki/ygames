// Data-driven theme table — one entry per branch. Adding a theme = adding a
// row (RESEARCH §2.6). Textures are shared and tinted per theme.

export type TextureKind = 'wallpaper' | 'concrete';
export type FloorKind = 'carpet' | 'concrete';

export interface ThemeDef {
  id: string;
  name: string; // shown on map / signs
  wallTexture: TextureKind;
  floorTexture: FloorKind;
  wallTint: number;
  floorTint: number;
  ceilTint: number;
  fogColor: number;
  fogDensity: number;
  lightColor: number;
  lightIntensity: number;
  emissive: number;
  /** base hour on this branch's clocks (п.6: time runs differently per branch) */
  clockBase: number;
  /** prop pool for scatter (details — user feedback from Block 1) */
  props: string[];
  /** prop density 0..1 */
  density: number;
  /** Block 3: ambience per location (п.25 гул ламп, п.31 зоны тишины) */
  audio: { hum: number; droneHz: number; quiet: boolean };
}

export const THEMES: ThemeDef[] = [
  {
    id: 'office',
    name: 'ОФИС',
    wallTexture: 'wallpaper',
    floorTexture: 'carpet',
    wallTint: 0xffffff,
    floorTint: 0xffffff,
    ceilTint: 0xffffff,
    fogColor: 0x8f8674,
    fogDensity: 0.03,
    lightColor: 0xffe7c2,
    lightIntensity: 9,
    emissive: 0xfff1d4,
    clockBase: 14,
    props: ['desk', 'chair', 'cabinet', 'partition', 'trash', 'paper', 'mug', 'books'],
    density: 0.16,
    audio: { hum: 0.9, droneHz: 55, quiet: false },
  },
  {
    id: 'underground',
    name: 'ПОДЗЕМКА',
    wallTexture: 'concrete',
    floorTexture: 'concrete',
    wallTint: 0x9aa3a8,
    floorTint: 0xa9b1b5,
    ceilTint: 0xb7bab8,
    fogColor: 0x6a7075,
    fogDensity: 0.042,
    lightColor: 0xdfe8f2,
    lightIntensity: 8,
    emissive: 0xe9f2ff,
    clockBase: 3,
    props: ['barrel', 'crate', 'pipe', 'paper', 'trash'],
    density: 0.14,
    audio: { hum: 0.5, droneHz: 41, quiet: false },
  },
  {
    id: 'industrial',
    name: 'ИНДУСТРИЯ',
    wallTexture: 'concrete',
    floorTexture: 'concrete',
    wallTint: 0xa89f92,
    floorTint: 0xaba69f,
    ceilTint: 0xb0aca4,
    fogColor: 0x817a6d,
    fogDensity: 0.038,
    lightColor: 0xffd9a8,
    lightIntensity: 8.5,
    emissive: 0xffe6c0,
    clockBase: 21,
    props: ['crate', 'barrel', 'pipe', 'cabinet', 'paper'],
    density: 0.18,
    audio: { hum: 0.75, droneHz: 49, quiet: false },
  },
  {
    id: 'school',
    name: 'ШКОЛА',
    wallTexture: 'wallpaper',
    floorTexture: 'carpet',
    wallTint: 0xf2e6c8,
    floorTint: 0xd6c8b2,
    ceilTint: 0xf4efe2,
    fogColor: 0x9d947f,
    fogDensity: 0.032,
    lightColor: 0xfff2d0,
    lightIntensity: 8.5,
    emissive: 0xfff6dd,
    clockBase: 9,
    props: ['locker', 'desk', 'chair', 'trash', 'paper', 'books', 'mug'],
    density: 0.17,
    audio: { hum: 0.6, droneHz: 58, quiet: false },
  },
  {
    id: 'archive',
    name: 'АРХИВ',
    wallTexture: 'wallpaper',
    floorTexture: 'carpet',
    wallTint: 0xd9c8ae,
    floorTint: 0xc7b69e,
    ceilTint: 0xcfc4b2,
    fogColor: 0x847a66,
    fogDensity: 0.04,
    lightColor: 0xffe9c8,
    lightIntensity: 7,
    emissive: 0xffefd2,
    clockBase: 17,
    props: ['cabinet', 'desk', 'paper', 'crate', 'books', 'mug'],
    density: 0.2,
    audio: { hum: 0.08, droneHz: 46, quiet: true },
  },
  {
    id: 'void',
    name: 'ПУСТОТА',
    wallTexture: 'concrete',
    floorTexture: 'concrete',
    wallTint: 0x55565c,
    floorTint: 0x4a4b52,
    ceilTint: 0x3f4046,
    fogColor: 0x2a2b31,
    fogDensity: 0.055,
    lightColor: 0xcdd6e4,
    lightIntensity: 5.5,
    emissive: 0xdfe7f5,
    clockBase: 0,
    props: ['crate', 'paper'],
    density: 0.07,
    audio: { hum: 0.03, droneHz: 36, quiet: true },
  },
];

export function themeById(id: string): ThemeDef {
  const t = THEMES.find((t) => t.id === id);
  if (!t) throw new Error(`unknown theme: ${id}`);
  return t;
}
