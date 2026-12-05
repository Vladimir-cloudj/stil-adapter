export type Preset = 'friends' | 'boss' | 'social' | 'diary';
export type Tone = 'friendly' | 'neutral' | 'strict';
export type LengthMode = 'shorter' | 'same' | 'longer';
export type FactsMode = 'preserve' | 'reformat';
export type EntityType = 'name' | 'number' | 'fact';

export interface User {
  username: string;
}

export interface LimitStatus {
  limit: number;
  used: number;
  remaining: number;
  resetAt: string;
}

export interface EntityCheck {
  type: EntityType;
  value: string;
  preserved: boolean;
}

export interface Variant {
  id: number;
  text: string;
  entities: EntityCheck[];
}

export interface Settings {
  preset: Preset | null;
  tone: Tone;
  lengthMode: LengthMode;
  formality: number;
  factsMode: FactsMode;
}

export interface TransformRequest {
  text: string;
  preset: Preset;
  tone: Tone;
  lengthMode: LengthMode;
  formality: number;
  factsMode: FactsMode;
}

export interface TransformResponse {
  variants: Variant[];
  limit: LimitStatus;
}
