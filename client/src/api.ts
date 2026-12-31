import type { LimitStatus, TransformRequest, TransformResponse, User } from './types';

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly payload?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

interface LoginResponse {
  token: string;
  user: User;
  limit: LimitStatus;
}

interface RegisterResponse {
  user: User;
}

interface MeResponse {
  user: User;
  limit: LimitStatus;
}

export interface HealthResponse {
  status: string;
  provider: string;
  mock: boolean;
  limits: { dailyLimit: number; maxWords: number };
  registration: { enabled: boolean; requiresInvite: boolean };
}

interface RequestOptions {
  method?: string;
  body?: unknown;
  token?: string | null;
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = {};
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  if (options.token) headers.Authorization = `Bearer ${options.token}`;

  // Таймаут 15 секунд
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);

  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      method: options.method ?? 'GET',
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      signal: controller.signal,
    });
    clearTimeout(timeout);
  } catch (error) {
    clearTimeout(timeout);
    if (error instanceof Error && error.name === 'AbortError') {
      throw new ApiError(408, 'timeout', 'Превышено время ожидания ответа. Попробуйте ещё раз.');
    }
    throw new ApiError(0, 'network', 'Не удалось связаться с сервером');
  }

  let data: unknown = null;
  try {
    data = await response.json();
  } catch {
    // Пустой или не-JSON ответ — обработаем ниже.
  }

  if (!response.ok) {
    const payload = (data ?? {}) as Record<string, unknown>;
    throw new ApiError(
      response.status,
      typeof payload.error === 'string' ? payload.error : 'unknown',
      typeof payload.message === 'string' ? payload.message : 'Ошибка запроса',
      payload,
    );
  }

  return data as T;
}

export const api = {
  register(username: string, password: string, inviteCode?: string) {
    return request<RegisterResponse>('/auth/register', {
      method: 'POST',
      body: { username, password, ...(inviteCode ? { inviteCode } : {}) },
    });
  },
  login(username: string, password: string) {
    return request<LoginResponse>('/auth/login', { method: 'POST', body: { username, password } });
  },
  guest() {
    return request<LoginResponse>('/auth/guest', { method: 'POST' });
  },
  me(token: string) {
    return request<MeResponse>('/auth/me', { token });
  },
  limit(token: string) {
    return request<{ limit: LimitStatus }>('/limit', { token });
  },
  transform(token: string, body: TransformRequest) {
    return request<TransformResponse>('/transform', { method: 'POST', body, token });
  },
  health() {
    return request<HealthResponse>('/health');
  },
};
