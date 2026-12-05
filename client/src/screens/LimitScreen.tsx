import { Icon } from '../components/Icons';
import type { LimitStatus } from '../types';
import { formatReset } from '../utils';

interface LimitScreenProps {
  limit: LimitStatus | null;
  onBack: () => void;
}

export function LimitScreen({ limit, onBack }: LimitScreenProps) {
  const used = limit?.used ?? limit?.limit ?? 50;
  const total = limit?.limit ?? 50;
  const reset = limit ? formatReset(limit.resetAt) : 'завтра в 00:00';

  return (
    <section className="state-screen">
      <div className="state-icon" aria-hidden="true">
        <Icon name="hourglass" size={56} />
      </div>
      <h1 className="state-title">Лимит на сегодня исчерпан</h1>
      <p className="state-text">
        Вы использовали {used} из {total} преобразований. Лимит обновится {reset}.
      </p>
      <div className="state-actions">
        <button className="btn btn--primary" type="button" onClick={onBack}>
          Понятно
        </button>
      </div>
    </section>
  );
}
