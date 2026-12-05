import { Icon } from '../components/Icons';

interface ErrorScreenProps {
  onRetry: () => void;
  onHome: () => void;
}

export function ErrorScreen({ onRetry, onHome }: ErrorScreenProps) {
  return (
    <section className="state-screen">
      <div className="state-icon" aria-hidden="true">
        <span className="state-emoji">😢</span>
      </div>
      <h1 className="state-title">Что-то пошло не так</h1>
      <p className="state-text" role="alert">
        Кажется, произошла ошибка. Попробуйте ещё раз
      </p>
      <div className="state-actions">
        <button className="btn btn--primary" type="button" onClick={onRetry}>
          <Icon name="repeat" size={18} />
          Попробовать снова
        </button>
        <button className="btn btn--text" type="button" onClick={onHome}>
          <Icon name="back" size={16} />
          На главную
        </button>
      </div>
    </section>
  );
}
