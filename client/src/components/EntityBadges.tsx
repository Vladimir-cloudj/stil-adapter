import type { EntityCheck } from '../types';
import { cx } from '../utils';

const LABELS: Record<EntityCheck['type'], string> = {
  name: 'Имя',
  number: 'Число',
  fact: 'Факт',
};

interface EntityBadgesProps {
  entities: EntityCheck[];
  /** Подсвечивать потерянные сущности (только в режиме «сохранить факты»). */
  highlightMissing: boolean;
}

export function EntityBadges({ entities, highlightMissing }: EntityBadgesProps) {
  if (entities.length === 0) return null;

  return (
    <ul className="badges" aria-label="Сущности текста">
      {entities.map((entity) => {
        const missing = highlightMissing && !entity.preserved;
        return (
          <li
            key={`${entity.type}:${entity.value}`}
            className={cx('badge', missing && 'badge--missing')}
            title={missing ? 'Не найдено в этом варианте — проверьте текст' : undefined}
          >
            {LABELS[entity.type]}: {entity.value}
          </li>
        );
      })}
    </ul>
  );
}
