// Entity definitions — data-driven table (AGENTS: data-driven код).
// Composition varies by location (п.15/14): pools live in ThemeDef.entities;
// every kind has its own «правила обхода» (senses + speeds).

export type EntityKind = 'stalker' | 'lurker' | 'companion';

export interface EntityDef {
  kind: EntityKind;
  /** hostile → can catch the player */
  hostile: boolean;
  walkSpeed: number; // m/s
  chaseSpeed: number;
  /** hearing radius for a walking player (sprint is louder — see hearLoud) */
  hearWalk: number;
  /** hearing radius for a sprinting player */
  hearSprint: number;
  /** vision (0 = blind — lurker hunts by sound only) */
  seeRadius: number;
  /** half view-cone in radians */
  seeHalfAngle: number;
  /** give-up radius (hysteresis: > seeRadius) */
  loseRadius: number;
  /** seconds the last-known position stays hot */
  memory: number;
  /** seconds a direct stare alerts it (п.40 «не смотреть прямо») */
  stareAlert: number;
  /** wander radius around the anchor (cells) */
  wanderRadius: number;
  /** metres; catch when hostile closer than this */
  catchRadius: number;
  /** body radius for collision */
  radius: number;
  label: string;
}

export const ENTITY_DEFS: Record<EntityKind, EntityDef> = {
  // tall pale humanoid: hears well, slow deliberate chase — outwalk impossible,
  // sprint (stamina-limited) escapes; hides are real (never enters shelters)
  stalker: {
    kind: 'stalker',
    hostile: true,
    walkSpeed: 1.35,
    chaseSpeed: 3.35,
    hearWalk: 8,
    hearSprint: 15,
    seeRadius: 14,
    seeHalfAngle: 1.15, // ~66° half-cone
    loseRadius: 19,
    memory: 7,
    stareAlert: 1.5,
    wanderRadius: 6,
    catchRadius: 0.8,
    radius: 0.36,
    label: 'СТОРОЖ',
  },
  // crouched, fast, BLIND — «правила обхода»: стой неподвижно — не слышно
  lurker: {
    kind: 'lurker',
    hostile: true,
    walkSpeed: 1.9,
    chaseSpeed: 4.7,
    hearWalk: 9,
    hearSprint: 20,
    seeRadius: 0, // blind: sound only
    seeHalfAngle: 0,
    loseRadius: 24,
    memory: 9,
    stareAlert: 999, // cannot be stared at — it doesn't look
    wanderRadius: 8,
    catchRadius: 0.75,
    radius: 0.32,
    label: 'СЛУХАЧ',
  },
  // rare allied companion (п.16) — follows, never catches
  companion: {
    kind: 'companion',
    hostile: false,
    walkSpeed: 2.5,
    chaseSpeed: 2.5,
    hearWalk: 10,
    hearSprint: 18,
    seeRadius: 16,
    seeHalfAngle: 2.6,
    loseRadius: 30,
    memory: 12,
    stareAlert: 999,
    wanderRadius: 3,
    catchRadius: 0,
    radius: 0.34,
    label: 'СПУТНИК',
  },
};

/** theme → kinds that may spawn there ([] = «где-то нет», п.14) */
export const THEME_ENTITIES: Record<string, EntityKind[]> = {
  office: ['stalker'],
  underground: ['lurker'],
  industrial: ['stalker'],
  school: [], // пустая школа — страшнее пустоты
  archive: ['companion'], // редкая локация со спутником (п.16)
  void: [],
};
