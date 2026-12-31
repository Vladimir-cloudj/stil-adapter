import { useCallback, useEffect, useState } from 'react';

import { ApiError, api } from './api';
import { Header } from './components/Header';
import { Icon } from './components/Icons';
import { Spinner } from './components/Spinner';
import { DEFAULT_SETTINGS } from './constants';
import { ErrorScreen } from './screens/ErrorScreen';
import { InputScreen } from './screens/InputScreen';
import { LimitScreen } from './screens/LimitScreen';
import { LoadingScreen } from './screens/LoadingScreen';
import { LoginScreen } from './screens/LoginScreen';
import { RegisterScreen } from './screens/RegisterScreen';
import { ResultScreen } from './screens/ResultScreen';
import { SetupScreen } from './screens/SetupScreen';
import { applyTheme, getInitialTheme, type Theme } from './theme';
import type { LimitStatus, Settings, TransformResponse, User } from './types';
import { clearStoredToken, getStoredToken, storeToken } from './utils';

type Screen = 'setup' | 'input' | 'loading' | 'result' | 'error' | 'limit';
type AuthView = 'login' | 'register';

export default function App() {
  const [theme, setTheme] = useState<Theme>(getInitialTheme);
  const [booting, setBooting] = useState(true);
  const [authView, setAuthView] = useState<AuthView>('login');
  const [loginPrefill, setLoginPrefill] = useState('');
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [limit, setLimit] = useState<LimitStatus | null>(null);
  const [screen, setScreen] = useState<Screen>('setup');
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [text, setText] = useState('');
  const [result, setResult] = useState<TransformResponse | null>(null);
  const [limitInfo, setLimitInfo] = useState<LimitStatus | null>(null);
  const [demoMode, setDemoMode] = useState(false);
  const [registration, setRegistration] = useState({
    enabled: false,
    requiresInvite: false,
  });
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  // Восстановление сессии по токену при старте.
  useEffect(() => {
    let cancelled = false;
    const stored = getStoredToken();
    if (!stored) {
      setBooting(false);
      return;
    }
    api
      .me(stored)
      .then((me) => {
        if (cancelled) return;
        setToken(stored);
        setUser(me.user);
        setLimit(me.limit);
      })
      .catch(() => {
        clearStoredToken();
      })
      .finally(() => {
        if (!cancelled) setBooting(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Признак демо-режима (mock-провайдер) и доступность регистрации.
  useEffect(() => {
    api
      .health()
      .then((health) => {
        setDemoMode(health.mock);
        setRegistration(health.registration);
      })
      .catch(() => setDemoMode(false));
  }, []);

  // Актуализируем счётчик лимита при возврате на экран настроек.
  useEffect(() => {
    if (!token || screen !== 'setup') return;
    api
      .limit(token)
      .then((response) => setLimit(response.limit))
      .catch(() => undefined);
  }, [token, screen]);

  function handleLogout() {
    clearStoredToken();
    setToken(null);
    setUser(null);
    setLimit(null);
    setResult(null);
    setLimitInfo(null);
    setText('');
    setSettings(DEFAULT_SETTINGS);
    setScreen('setup');
    setAuthView('login');
    setLoginPrefill('');
    setAuthNotice(null);
  }

  async function handleLogin(username: string, password: string) {
    const response = await api.login(username, password);
    storeToken(response.token);
    setToken(response.token);
    setUser(response.user);
    setLimit(response.limit);
    setScreen('setup');
    setAuthNotice(null);
    setLoginPrefill('');
  }

  async function handleRegister(username: string, password: string, inviteCode?: string) {
    await api.register(username, password, inviteCode);
    setLoginPrefill(username);
    setAuthNotice('Аккаунт создан. Теперь войдите с этим логином и паролем.');
    setAuthView('login');
  }

  async function handleGuest() {
    // Гостевая сессия: сервер выдаёт отдельный токен, лимит и mock-провайдер.
    try {
      const response = await api.guest();
      storeToken(response.token);
      setToken(response.token);
      setUser(response.user);
      setLimit(response.limit);
      setScreen('setup');
      setAuthNotice(null);
    } catch (caught) {
      setAuthNotice(
        caught instanceof Error
          ? caught.message
          : 'Не удалось запустить гостевой режим. Попробуйте ещё раз.',
      );
    }
  }

  const runTransform = useCallback(async () => {
    if (!token || !settings.preset || isSubmitting) return;
    setIsSubmitting(true);
    setScreen('loading');
    try {
      const response = await api.transform(token, {
        text,
        preset: settings.preset,
        tone: settings.tone,
        lengthMode: settings.lengthMode,
        formality: settings.formality,
        factsMode: settings.factsMode,
      });
      setResult(response);
      setLimit(response.limit);
      setScreen('result');
    } catch (error) {
      if (error instanceof ApiError) {
        if (error.status === 401) {
          handleLogout();
          return;
        }
        if (error.status === 429) {
          const payloadLimit = error.payload?.limit as LimitStatus | undefined;
          if (payloadLimit) {
            setLimit(payloadLimit);
            setLimitInfo(payloadLimit);
          }
          setScreen('limit');
          return;
        }
      }
      setScreen('error');
    } finally {
      setIsSubmitting(false);
    }
  }, [token, text, settings, isSubmitting]);

  function handleClearAll() {
    setText('');
    setResult(null);
    setSettings(DEFAULT_SETTINGS);
    setLimitInfo(null);
    setScreen('setup');
  }

  const toggleTheme = () => setTheme((current) => (current === 'dark' ? 'light' : 'dark'));

  if (booting) {
    return (
      <div className="app">
        <main className="main main--center">
          <div className="container">
            <Spinner label="Загружаем…" />
          </div>
        </main>
      </div>
    );
  }

  if (!user || !token) {
    return (
      <div className="app">
        <div className="container auth-topbar">
          <button
            type="button"
            className="icon-btn"
            onClick={toggleTheme}
            aria-label={theme === 'dark' ? 'Включить светлую тему' : 'Включить тёмную тему'}
          >
            <Icon name={theme === 'dark' ? 'sun' : 'moon'} size={22} />
          </button>
        </div>
        <main className="main">
          <div className="container">
            {authView === 'login' ? (
              <LoginScreen
                onLogin={handleLogin}
                onRegister={() => {
                  setAuthNotice(null);
                  setAuthView('register');
                }}
                onGuest={handleGuest}
                registrationEnabled={registration.enabled}
                initialUsername={loginPrefill}
                notice={authNotice}
              />
            ) : (
              <RegisterScreen
                onRegister={handleRegister}
                requiresInvite={registration.requiresInvite}
                onBackToLogin={() => {
                  setAuthNotice(null);
                  setAuthView('login');
                }}
              />
            )}
          </div>
        </main>
        <footer className="footer">
          Тексты не сохраняются на сервере · для обработки передаются внешнему AI-сервису
        </footer>
      </div>
    );
  }

  return (
    <div className="app">
      <Header
        user={user}
        limit={limit}
        theme={theme}
        onToggleTheme={toggleTheme}
        onLogout={handleLogout}
        onBrand={() => setScreen('setup')}
      />
      <main className="main">
        <div className="container">
          {screen === 'setup' && (
            <SetupScreen
              settings={settings}
              demoMode={demoMode}
              onChange={(patch) => setSettings((previous) => ({ ...previous, ...patch }))}
              onNext={() => setScreen('input')}
            />
          )}

          {screen === 'input' && settings.preset && (
            <InputScreen
              preset={settings.preset}
              text={text}
              maxWords={60}
              onChange={setText}
              onTransform={() => void runTransform()}
              onBack={() => setScreen('setup')}
            />
          )}

          {screen === 'loading' && <LoadingScreen />}

          {screen === 'result' && result && (
            <ResultScreen
              result={result}
              factsMode={settings.factsMode}
              onRegenerate={() => void runTransform()}
              onClearAll={handleClearAll}
              onEditText={() => setScreen('input')}
            />
          )}

          {screen === 'error' && (
            <ErrorScreen onRetry={() => void runTransform()} onHome={() => setScreen('setup')} />
          )}

          {screen === 'limit' && <LimitScreen limit={limitInfo ?? limit} onBack={() => setScreen('setup')} />}
        </div>
      </main>
      <footer className="footer">Стиль-Адаптер · тексты обрабатываются и не сохраняются</footer>
    </div>
  );
}
