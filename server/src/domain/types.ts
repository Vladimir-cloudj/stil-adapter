/** Доменные типы, общие для API и LLM-адаптера. */

export type Preset = 'friends' | 'boss' | 'social' | 'diary';

export type Tone = 'friendly' | 'neutral' | 'strict';

export type LengthMode = 'shorter' | 'same' | 'longer';

/** «Сохранить факты, имена и цифры» или «Переформатировать под стиль». */
export type FactsMode = 'preserve' | 'reformat';

export type EntityType = 'name' | 'number' | 'fact';

/** Сущность, найденная в исходном тексте. */
export interface Entity {
  type: EntityType;
  value: string;
}

/** Сущность в конкретном варианте результата. */
export interface EntityCheck extends Entity {
  /** true, если сущность найдена в варианте (для режима «сохранить факты»). */
  preserved: boolean;
}

export interface GenerationInput {
  text: string;
  preset: Preset;
  tone: Tone;
  lengthMode: LengthMode;
  /** 0–100, где 0 — проще, 100 — формальнее. */
  formality: number;
  factsMode: FactsMode;
  entities: Entity[];
}

export interface TransformVariant {
  id: number;
  text: string;
  entities: EntityCheck[];
}

export interface LimitStatus {
  limit: number;
  used: number;
  remaining: number;
  /** ISO-время ближайшего сброса лимита. */
  resetAt: string;
}

export const PRESETS: Preset[] = ['friends', 'boss', 'social', 'diary'];
export const TONES: Tone[] = ['friendly', 'neutral', 'strict'];
export const LENGTH_MODES: LengthMode[] = ['shorter', 'same', 'longer'];
export const FACTS_MODES: FactsMode[] = ['preserve', 'reformat'];

export const MAX_WORDS = 60;
export const DAILY_LIMIT = 50;
