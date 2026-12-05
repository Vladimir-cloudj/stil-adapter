import { useEffect, useState } from 'react';

import { EntityBadges } from '../components/EntityBadges';
import { Icon } from '../components/Icons';
import type { FactsMode, TransformResponse, Variant } from '../types';
import { copyText } from '../utils';

interface ResultScreenProps {
  result: TransformResponse;
  factsMode: FactsMode;
  onRegenerate: () => void;
  onClearAll: () => void;
  onEditText: () => void;
}

export function ResultScreen({ result, factsMode, onRegenerate, onClearAll, onEditText }: ResultScreenProps) {
  const [drafts, setDrafts] = useState<Record<number, string>>({});
  const [editingId, setEditingId] = useState<number | null>(null);
  const [draft, setDraft] = useState('');
  const [copiedId, setCopiedId] = useState<number | null>(null);
  const [copyErrorId, setCopyErrorId] = useState<number | null>(null);

  // Новый результат (в том числе после повторной генерации) сбрасывает правки.
  useEffect(() => {
    setDrafts({});
    setEditingId(null);
    setDraft('');
    setCopiedId(null);
    setCopyErrorId(null);
  }, [result]);

  const textOf = (variant: Variant) => drafts[variant.id] ?? variant.text;

  function startEdit(variant: Variant) {
    setEditingId(variant.id);
    setDraft(textOf(variant));
    setCopyErrorId(null);
  }

  function saveEdit(id: number) {
    if (!draft.trim()) return;
    setDrafts((previous) => ({ ...previous, [id]: draft.trim() }));
    setEditingId(null);
  }

  function cancelEdit(id: number) {
    setDrafts((previous) => {
      const next = { ...previous };
      delete next[id];
      return next;
    });
    setEditingId(null);
  }

  async function handleCopy(variant: Variant) {
    try {
      await copyText(textOf(variant));
      setCopiedId(variant.id);
      setCopyErrorId(null);
      window.setTimeout(() => {
        setCopiedId((current) => (current === variant.id ? null : current));
      }, 2000);
    } catch {
      setCopyErrorId(variant.id);
    }
  }

  const hasMissing =
    factsMode === 'preserve' &&
    result.variants.some((variant) => variant.entities.some((entity) => !entity.preserved));

  return (
    <section className="screen">
      <header className="screen__head">
        <h1 className="screen__title">Готово</h1>
        <p className="screen__subtitle">Выберите вариант — или отредактируйте его перед копированием.</p>
      </header>

      {hasMissing && (
        <p className="result-warning" role="status">
          <Icon name="alert" size={16} />
          Некоторые сущности не сохранились. Проверьте имена, числа и факты перед отправкой.
        </p>
      )}
      {factsMode === 'reformat' && (
        <p className="hint">Свободный режим: формулировки могут заметно отличаться от исходника.</p>
      )}

      <div className="result-grid">
        {result.variants.map((variant) => (
          <article className="card variant" key={variant.id}>
            <div className="variant__label">Вариант {variant.id}</div>

            {editingId === variant.id ? (
              <>
                <textarea
                  className="textarea textarea--result"
                  value={draft}
                  aria-label={`Редактирование варианта ${variant.id}`}
                  onChange={(event) => setDraft(event.target.value)}
                />
                <div className="variant__actions">
                  <button
                    className="btn btn--primary btn--small"
                    type="button"
                    disabled={!draft.trim()}
                    onClick={() => saveEdit(variant.id)}
                  >
                    Сохранить
                  </button>
                  <button className="btn btn--text" type="button" onClick={() => cancelEdit(variant.id)}>
                    Отмена
                  </button>
                </div>
              </>
            ) : (
              <>
                <p className="variant__text">{textOf(variant)}</p>
                <EntityBadges entities={variant.entities} highlightMissing={factsMode === 'preserve'} />
                <div className="variant__actions">
                  <button className="btn btn--primary btn--small" type="button" onClick={() => void handleCopy(variant)}>
                    <Icon name={copiedId === variant.id ? 'check' : 'copy'} size={16} />
                    {copiedId === variant.id ? 'Скопировано' : 'Копировать'}
                  </button>
                  <button className="btn btn--text" type="button" onClick={() => startEdit(variant)}>
                    <Icon name="edit" size={16} />
                    Редактировать
                  </button>
                </div>
                {copyErrorId === variant.id && (
                  <p className="hint hint--accent" role="alert">
                    Не удалось скопировать — выделите текст вручную.
                  </p>
                )}
              </>
            )}
          </article>
        ))}
      </div>

      <div className="result-actions">
        <button className="btn btn--text" type="button" onClick={onRegenerate}>
          <Icon name="repeat" size={18} />
          Повторить генерацию
        </button>
        <button className="btn btn--text btn--muted" type="button" onClick={onEditText}>
          <Icon name="back" size={16} />
          Изменить текст
        </button>
        <button className="btn btn--text btn--muted" type="button" onClick={onClearAll}>
          <Icon name="trash" size={16} />
          Очистить всё
        </button>
      </div>
    </section>
  );
}
