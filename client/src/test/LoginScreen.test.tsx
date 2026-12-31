import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom';
import { LoginScreen } from '../screens/LoginScreen';

describe('LoginScreen', () => {
  it('рендерит форму логина', () => {
    const onLogin = vi.fn();
    const onRegister = vi.fn();
    const onGuest = vi.fn();

    render(
      <LoginScreen onLogin={onLogin} onRegister={onRegister} onGuest={onGuest} />,
    );

    expect(screen.getByLabelText('Логин')).toBeInTheDocument();
    expect(screen.getByLabelText('Пароль')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /войти/i })).toBeInTheDocument();
  });

  it('кнопка регистрации вызывает onRegister', async () => {
    const user = userEvent.setup();
    const onLogin = vi.fn();
    const onRegister = vi.fn();
    const onGuest = vi.fn();

    render(
      <LoginScreen
        onLogin={onLogin}
        onRegister={onRegister}
        onGuest={onGuest}
        registrationEnabled
      />,
    );

    await user.click(screen.getByRole('button', { name: /зарегистрироваться/i }));
    expect(onRegister).toHaveBeenCalledTimes(1);
  });

  it('скрывает кнопку регистрации, когда регистрация закрыта', () => {
    render(
      <LoginScreen
        onLogin={vi.fn()}
        onRegister={vi.fn()}
        onGuest={vi.fn()}
        registrationEnabled={false}
      />,
    );

    expect(screen.queryByRole('button', { name: /зарегистрироваться/i })).not.toBeInTheDocument();
  });

  it('кнопка гостевого режима вызывает onGuest', async () => {
    const user = userEvent.setup();
    const onLogin = vi.fn();
    const onRegister = vi.fn();
    const onGuest = vi.fn();

    render(
      <LoginScreen onLogin={onLogin} onRegister={onRegister} onGuest={onGuest} />,
    );

    await user.click(screen.getByRole('button', { name: /попробовать без регистрации/i }));
    expect(onGuest).toHaveBeenCalledTimes(1);
  });

  it('размещает гостевую и регистрационную кнопки в общем блоке действий', () => {
    render(
      <LoginScreen
        onLogin={vi.fn()}
        onRegister={vi.fn()}
        onGuest={vi.fn()}
        registrationEnabled
      />,
    );

    const actions = document.querySelector('.login__actions');
    expect(actions).not.toBeNull();
    expect(actions).toContainElement(screen.getByRole('button', { name: /попробовать без регистрации/i }));
    expect(actions).toContainElement(screen.getByRole('button', { name: /зарегистрироваться/i }));
  });

  it('отображает notice когда он передан', () => {
    const onLogin = vi.fn();
    const onRegister = vi.fn();
    const onGuest = vi.fn();
    const notice = 'Аккаунт создан';

    render(
      <LoginScreen
        onLogin={onLogin}
        onRegister={onRegister}
        onGuest={onGuest}
        notice={notice}
      />,
    );

    expect(screen.getByText(notice)).toBeInTheDocument();
  });
});