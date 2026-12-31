import { useState, type FormEvent } from 'react';

import { ApiError } from '../api';
import { Icon } from '../components/Icons';

interface RegisterScreenProps {
  onRegister: (username: string, password: string, inviteCode?: string) => Promise<void>;
  onBackToLogin: () => void;
  requiresInvite?: boolean;
}

export function RegisterScreen({
  onRegister,
  onBackToLogin,
  requiresInvite = false,
}: RegisterScreenProps) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [passwordConfirm, setPasswordConfirm] = useState('');
  const [inviteCode, setInviteCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (submitting) return;
    setError(null);

    const login = username.trim();
    if (login.length < 3) {
      setError('Логин должен быть не короче 3 символов');
      return;
    }
    if (!/^(?=.*[\p{L}\p{N}])[\p{L}\p{N}_.-]+$/u.test(login)) {
      setError('Логин может содержать буквы, цифры, точку, дефис и подчёркивание');
      return;
    }
    if (password.length < 6) {
      setError('Пароль должен быть не короче 6 символов');
      return;
    }
    if (password !== passwordConfirm) {
      setError('Пароли не совпадают');
      return;
    }
    if (requiresInvite && !inviteCode.trim()) {
      setError('Введите инвайт-код');
      return;
    }

    setSubmitting(true);
    try {
      await onRegister(login, password, inviteCode.trim() || undefined);
    } catch (caught) {
      if (caught instanceof ApiError) {
        setError(caught.message);
      } else {
        setError(caught instanceof Error ? caught.message : 'Не удалось зарегистрироваться');
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="login">
      <div className="login__art" aria-hidden="true">
        <Icon name="users" size={48} />
      </div>
      <h1 className="login__title">Регистрация</h1>
      <p className="login__subtitle">Создайте аккаунт, чтобы сохранять свой лимит запросов</p>

      <form onSubmit={handleSubmit} noValidate>
        <div className="field">
          <label className="field__label" htmlFor="register-username">
            Логин
          </label>
          <input
            id="register-username"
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
          <label className="field__label" htmlFor="register-password">
            Пароль
          </label>
          <input
            id="register-password"
            className="input"
            type="password"
            autoComplete="new-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
        </div>

        <div className="field">
          <label className="field__label" htmlFor="register-password-confirm">
            Повторите пароль
          </label>
          <input
            id="register-password-confirm"
            className="input"
            type="password"
            autoComplete="new-password"
            value={passwordConfirm}
            onChange={(event) => setPasswordConfirm(event.target.value)}
          />
        </div>

        {requiresInvite && (
          <div className="field">
            <label className="field__label" htmlFor="register-invite">
              Инвайт-код
            </label>
            <input
              id="register-invite"
              className="input"
              type="text"
              autoComplete="off"
              value={inviteCode}
              onChange={(event) => setInviteCode(event.target.value)}
            />
          </div>
        )}

        {error && (
          <p className="form-error" role="alert">
            <Icon name="alert" size={18} />
            {error}
          </p>
        )}

        <button
          className="btn btn--primary btn--block"
          type="submit"
          disabled={
            submitting ||
            !username.trim() ||
            !password ||
            !passwordConfirm ||
            (requiresInvite && !inviteCode.trim())
          }
        >
          {submitting ? 'Создаём…' : 'Зарегистрироваться'}
        </button>
      </form>

      <div className="login__actions">
        <button type="button" className="btn btn--text btn--block" onClick={onBackToLogin}>
          Уже есть аккаунт? Войти
        </button>
      </div>

      <p className="hint login__hint">
        Логин: 3–32 символа, без пробелов.
        <br />
        Пароль: минимум 6 символов.
      </p>
    </section>
  );
}
