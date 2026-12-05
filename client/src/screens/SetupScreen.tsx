import type { CSSProperties } from 'react';

import { Icon } from '../components/Icons';
import { LENGTH_OPTIONS, PRESET_OPTIONS, TONE_OPTIONS } from '../constants';
import type { Settings } from '../types';
import { cx } from '../utils';

interface SetupScreenProps {
  settings: Settings;
  demoMode: boolean;
  onChange: (patch: Partial<Settings>) => void;
  onNext: () => void;
}

export function SetupScreen({ settings, demoMode, onChange, onNext }: SetupScreenProps) {
  const rangeStyle = { '--range-progress': `${settings.formality}%` } as CSSProperties;

  return (
    <section className="screen">
      <header className="screen__head">
        <h1 className="screen__title">Кому пишем?</h1>
        <p className="screen__subtitle">Выберите пресет и настройте тон — дальше останется вставить текст.</p>
      </header>

      <div>
        <h2 className="section__label" id="preset-label">
          Пресет
        </h2>
        <div className="presets" role="group" aria-labelledby="preset-label">
          {PRESET_OPTIONS.map((option) => (
            <button
              key={option.id}
              type="button"
              className="preset"
              aria-pressed={settings.preset === option.id}
              onClick={() => onChange({ preset: option.id })}
            >
              <span className="preset__icon">
                <Icon name={option.icon} size={24} />
              </span>
              <span>{option.label}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="card settings">
        <div className="setting">
          <h2 className="setting__label" id="tone-label">
            Тон
          </h2>
          <div className="chips" role="group" aria-labelledby="tone-label">
            {TONE_OPTIONS.map((option) => (
              <button
                key={option.id}
                type="button"
                className="chip"
                aria-pressed={settings.tone === option.id}
                onClick={() => onChange({ tone: option.id })}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>

        <div className="setting">
          <h2 className="setting__label" id="length-label">
            Длина
          </h2>
          <div className="chips" role="group" aria-labelledby="length-label">
            {LENGTH_OPTIONS.map((option) => (
              <button
                key={option.id}
                type="button"
                className="chip"
                aria-pressed={settings.lengthMode === option.id}
                onClick={() => onChange({ lengthMode: option.id })}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>

        <div className="setting">
          <h2 className="setting__label" id="formality-label">
            Формальность
          </h2>
          <div className="range">
            <span className="range__edge">Проще</span>
            <input
              className="range__input"
              type="range"
              min={0}
              max={100}
              step={1}
              value={settings.formality}
              style={rangeStyle}
              aria-labelledby="formality-label"
              onChange={(event) => onChange({ formality: Number(event.target.value) })}
            />
            <span className="range__edge">Формальнее</span>
          </div>
        </div>

        <div className="setting setting--row">
          <div>
            <h2 className="setting__label" id="facts-label">
              Режим
            </h2>
            <p className="setting__value" id="facts-value">
              {settings.factsMode === 'preserve'
                ? 'Сохранить факты, имена и цифры'
                : 'Переформатировать под стиль'}
            </p>
          </div>
          <button
            type="button"
            role="switch"
            className={cx('toggle')}
            aria-checked={settings.factsMode === 'preserve'}
            aria-labelledby="facts-label"
            aria-describedby="facts-value"
            onClick={() =>
              onChange({ factsMode: settings.factsMode === 'preserve' ? 'reformat' : 'preserve' })
            }
          >
            <span className="toggle__knob" />
          </button>
        </div>
      </div>

      {demoMode && (
        <p className="demo-note">
          Демо-режим: ответы формирует встроенный mock-провайдер. Для реальных ответов задайте в{' '}
          <code>server/.env</code>: <code>LLM_PROVIDER=gigachat</code> и{' '}
          <code>GIGACHAT_AUTH_KEY</code> (ключ из кабинета GigaChat Studio).
        </p>
      )}

      <div className="actions">
        {!settings.preset && <p className="hint">Выберите, кому пишем, чтобы продолжить</p>}
        <button className="btn btn--primary btn--block" type="button" disabled={!settings.preset} onClick={onNext}>
          Далее — ввести текст
          <Icon name="arrowRight" size={18} />
        </button>
      </div>
    </section>
  );
}
