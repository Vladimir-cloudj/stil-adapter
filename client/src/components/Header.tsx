import type { LimitStatus, User } from '../types';
import type { Theme } from '../theme';

import { Icon } from './Icons';

interface HeaderProps {
  user: User;
  limit: LimitStatus | null;
  theme: Theme;
  onToggleTheme: () => void;
  onLogout: () => void;
  onBrand: () => void;
}

export function Header({ user, limit, theme, onToggleTheme, onLogout, onBrand }: HeaderProps) {
  return (
    <header className="header">
      <div className="container header__inner">
        <button type="button" className="brand" onClick={onBrand} title="На главную">
          Стиль-Адаптер
        </button>
        <span className="header__spacer" />
        {limit && (
          <span className="header__limit" title="Лимит преобразований на сегодня">
            <span className="header__limit-long" aria-hidden="true">
              Осталось {limit.remaining} из {limit.limit}
            </span>
            <span className="header__limit-short" aria-hidden="true">
              {limit.remaining}/{limit.limit}
            </span>
            <span className="sr-only">
              Осталось {limit.remaining} из {limit.limit} преобразований на сегодня
            </span>
          </span>
        )}
        <button
          type="button"
          className="icon-btn"
          onClick={onToggleTheme}
          aria-label={theme === 'dark' ? 'Включить светлую тему' : 'Включить тёмную тему'}
          title={theme === 'dark' ? 'Светлая тема' : 'Тёмная тема'}
        >
          <Icon name={theme === 'dark' ? 'sun' : 'moon'} size={22} />
        </button>
        <span className="header__user">{user.username}</span>
        <button type="button" className="icon-btn" onClick={onLogout} aria-label="Выйти" title="Выйти">
          <Icon name="logout" size={22} />
        </button>
      </div>
    </header>
  );
}
