import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom';
import { SetupScreen } from '../screens/SetupScreen';
import type { Settings } from '../types';

const baseSettings: Settings = {
  preset: null,
  tone: 'friendly',
  lengthMode: 'same',
  formality: 50,
  factsMode: 'preserve',
};

function renderSetup(overrides: Partial<Settings> = {}, onChange = vi.fn()) {
  render(
    <SetupScreen
      settings={{ ...baseSettings, ...overrides }}
      demoMode={false}
      onChange={onChange}
      onNext={vi.fn()}
    />,
  );
  return { onChange };
}

describe('SetupScreen', () => {
  it('показывает три пресета без удалённого «Дневника»', () => {
    renderSetup();

    expect(screen.getByRole('button', { name: 'Друзьям' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Начальству / официальный' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Соцсети' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Дневник' })).not.toBeInTheDocument();
  });

  it('передаёт выбранный пресет наверх', async () => {
    const user = userEvent.setup();
    const { onChange } = renderSetup();

    await user.click(screen.getByRole('button', { name: 'Соцсети' }));

    expect(onChange).toHaveBeenCalledWith({ preset: 'social' });
  });

  it('не даёт продолжить без выбранного пресета', () => {
    renderSetup({ preset: null });

    expect(screen.getByRole('button', { name: /далее/i })).toBeDisabled();
  });
});
