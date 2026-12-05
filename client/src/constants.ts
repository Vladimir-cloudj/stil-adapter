import type { IconName } from './components/Icons';
import type { LengthMode, Preset, Settings, Tone } from './types';

export const MAX_WORDS = 60;
export const DAILY_LIMIT = 50;

export const PRESET_OPTIONS: Array<{ id: Preset; label: string; icon: IconName }> = [
  { id: 'friends', label: 'Друзьям', icon: 'users' },
  { id: 'boss', label: 'Начальству / официальный', icon: 'briefcase' },
  { id: 'social', label: 'Соцсети', icon: 'heart' },
  { id: 'diary', label: 'Дневник', icon: 'book' },
];

export const TONE_OPTIONS: Array<{ id: Tone; label: string }> = [
  { id: 'friendly', label: 'Дружелюбный' },
  { id: 'neutral', label: 'Нейтральный' },
  { id: 'strict', label: 'Строгий' },
];

export const LENGTH_OPTIONS: Array<{ id: LengthMode; label: string }> = [
  { id: 'shorter', label: 'Короче' },
  { id: 'same', label: 'Как есть' },
  { id: 'longer', label: 'Подробнее' },
];

export const DEFAULT_SETTINGS: Settings = {
  preset: null,
  tone: 'friendly',
  lengthMode: 'same',
  formality: 50,
  factsMode: 'preserve',
};

export function presetLabel(preset: Preset | null): string {
  return PRESET_OPTIONS.find((option) => option.id === preset)?.label ?? 'Пресет не выбран';
}
