import { Icon } from '../components/Icons';
import { presetLabel } from '../constants';
import type { Preset } from '../types';
import { countWords, cx } from '../utils';

interface InputScreenProps {
  preset: Preset;
  text: string;
  maxWords: number;
  onChange: (text: string) => void;
  onTransform: () => void;
  onBack: () => void;
}

export function InputScreen({ preset, text, maxWords, onChange, onTransform, onBack }: InputScreenProps) {
  const words = countWords(text);
  const tooLong = words > maxWords;
  const disabled = words === 0 || tooLong;

  const hint = words === 0 ? 'Введите хотя бы одно слово' : tooLong ? `Сократите до ${maxWords} слов` : '';

  return (
    <section className="screen">
      <header className="screen__head">
        <div className="screen__title-row">
          <h1 className="screen__title">Ваш текст</h1>
          <span className="preset-chip">{presetLabel(preset)}</span>
        </div>
        <p className="screen__subtitle">Короткое сообщение — от одного до {maxWords} слов.</p>
      </header>

      <div>
        <label className="sr-only" htmlFor="source-text">
          Текст сообщения
        </label>
        <textarea
          id="source-text"
          className="textarea"
          value={text}
          autoFocus
          placeholder="Вставьте или напишите сообщение (1–60 слов)…"
          onChange={(event) => onChange(event.target.value)}
        />
        <div className="counter-row">
          <span className={cx('hint', tooLong && 'hint--accent')}>{hint}</span>
          <span className={cx('counter', tooLong && 'counter--over')}>
            {words} / {maxWords}
          </span>
        </div>
      </div>

      <p className="notice">
        <strong>Приватность.</strong> Не вводите персональные и конфиденциальные данные. Текст
        передаётся внешнему AI-сервису для обработки и не сохраняется на нашем сервере.
      </p>

      <div className="actions">
        <button className="btn btn--primary btn--block" type="button" disabled={disabled} onClick={onTransform}>
          Преобразовать
        </button>
        <button className="btn btn--text" type="button" onClick={onBack}>
          <Icon name="back" size={16} />
          Назад к настройкам
        </button>
      </div>
    </section>
  );
}
