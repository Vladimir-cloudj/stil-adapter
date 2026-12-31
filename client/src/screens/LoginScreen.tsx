import { useState, type FormEvent } from 'react';

import { ApiError } from '../api';
import { Icon } from '../components/Icons';

interface LoginScreenProps {
  onLogin: (username: string, password: string) => Promise<void>;
  onRegister: () => void;
  onGuest: () => void | Promise<void>;
  registrationEnabled?: boolean;
  initialUsername?: string;
  notice?: string | null;
}

export function LoginScreen({
  onLogin,
  onRegister,
  onGuest,
  registrationEnabled = false,
  initialUsername = '',
  notice = null,
}: LoginScreenProps) {
  const [username, setUsername] = useState(initialUsername);
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (submitting) return;
    setError(null);
    setSubmitting(true);
    try {
      await onLogin(username.trim(), password);
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 401) {
        setError('Неверный логин или пароль');
      } else {
        setError(caught instanceof Error ? caught.message : 'Не удалось войти');
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="login">
      <div className="login__art" aria-hidden="true">
        <Icon name="mail" size={48} />
      </div>
      <h1 className="login__title">Стиль-Адаптер</h1>
      <p className="login__subtitle">Подстройте сообщение под собеседника</p>

      <form onSubmit={handleSubmit} noValidate>
        <div className="field">
          <label className="field__label" htmlFor="login-username">
            Логин
          </label>
          <input
            id="login-username"
            className="input"
            type="text"
            autoComplete="username"
            autoCapitalize="none"
            autoFocus
            value={username}
            onChange={(event) => setUsername(event.target.value)}
          />
        </div>

        <div className="field">
          <label className="field__label" htmlFor="login-password">
            Пароль
          </label>
          <input
            id="login-password"
            className="input"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
        </div>

        {notice && !error && (
          <p className="form-success" role="status">
            <Icon name="check" size={18} />
            {notice}
          </p>
        )}

        {error && (
          <p className="form-error" role="alert">
            <Icon name="alert" size={18} />
            {error}
          </p>
        )}

        <button className="btn btn--primary btn--block" type="submit" disabled={submitting || !username || !password}>
          {submitting ? 'Входим…' : 'Войти'}
        </button>
      </form>

      <div className="login__actions">
        <button
          type="button"
          className="btn btn--secondary btn--block"
          onClick={() => void onGuest()}
        >
          Попробовать без регистрации
        </button>

        {registrationEnabled && (
          <button type="button" className="btn btn--text btn--block" onClick={onRegister}>
            Зарегистрироваться
          </button>
        )}
      </div>

      <p className="hint login__hint">
        Тестовые пользователи: Max, Medium, Hard
        <br />
        Пароли для демо: Max12345, Medium12345, Hard12345
      </p>
    </section>
  );
}
