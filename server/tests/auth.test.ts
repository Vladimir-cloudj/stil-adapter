import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import jwt from 'jsonwebtoken';
import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';

import { createUserDirectory } from '../src/auth/users';
import { buildTestApp, FakeLlm } from './helpers';

const tempDirs: string[] = [];

function makeTempUsersFile(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'style-adapter-users-'));
  tempDirs.push(dir);
  return path.join(dir, 'users.json');
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('POST /api/auth/register — доступ', () => {
  it('при закрытой регистрации отвечает 403 и не создаёт пользователя', async () => {
    const usersFile = makeTempUsersFile();
    const { app } = buildTestApp({
      llm: new FakeLlm((input) => [input.text, input.text]),
      usersFile,
      registrationEnabled: false,
    });

    const response = await request(app)
      .post('/api/auth/register')
      .send({ username: 'Closed', password: 'secret123' });

    expect(response.status).toBe(403);
    expect(response.body.error).toBe('registration_disabled');
    expect(fs.existsSync(usersFile)).toBe(false);
  });

  it('при включённом инвайт-коде требует его и проверяет совпадение', async () => {
    const usersFile = makeTempUsersFile();
    const { app } = buildTestApp({
      llm: new FakeLlm((input) => [input.text, input.text]),
      usersFile,
      registrationInviteCode: 'open-sesame',
    });

    const noInvite = await request(app)
      .post('/api/auth/register')
      .send({ username: 'Invited', password: 'secret123' });
    expect(noInvite.status).toBe(403);
    expect(noInvite.body.error).toBe('invite_required');

    const wrongInvite = await request(app)
      .post('/api/auth/register')
      .send({ username: 'Invited', password: 'secret123', inviteCode: 'wrong' });
    expect(wrongInvite.status).toBe(403);
    expect(wrongInvite.body.error).toBe('invalid_invite');

    const ok = await request(app)
      .post('/api/auth/register')
      .send({ username: 'Invited', password: 'secret123', inviteCode: 'open-sesame' });
    expect(ok.status).toBe(201);
    expect(ok.body.user.username).toBe('Invited');
  });

  it('health сообщает, открыта ли регистрация и нужен ли инвайт, не раскрывая код', async () => {
    const { app } = buildTestApp({
      llm: new FakeLlm((input) => [input.text, input.text]),
      registrationEnabled: true,
      registrationInviteCode: 'top-secret',
    });

    const health = await request(app).get('/api/health');
    expect(health.status).toBe(200);
    expect(health.body.registration).toEqual({ enabled: true, requiresInvite: true });
    expect(JSON.stringify(health.body)).not.toContain('top-secret');
  });
});

describe('POST /api/auth/register', () => {
  it('регистрирует пользователя, и затем он может войти', async () => {
    const usersFile = makeTempUsersFile();
    const { app } = buildTestApp({
      llm: new FakeLlm((input) => [input.text, input.text]),
      usersFile,
    });

    const register = await request(app)
      .post('/api/auth/register')
      .send({ username: 'NewUser', password: 'secret123' });

    expect(register.status).toBe(201);
    expect(register.body.user.username).toBe('NewUser');
    expect(register.body.token).toBeUndefined();

    const login = await request(app)
      .post('/api/auth/login')
      .send({ username: 'newuser', password: 'secret123' });

    expect(login.status).toBe(200);
    expect(login.body.user.username).toBe('NewUser');
    expect(login.body.token).toBeTypeOf('string');

    const payload = jwt.decode(login.body.token) as { iat: number; exp: number };
    expect(payload.exp - payload.iat).toBe(60 * 60);
  });

  it('не сохраняет открытый пароль в файл', async () => {
    const usersFile = makeTempUsersFile();
    const { app } = buildTestApp({
      llm: new FakeLlm((input) => [input.text, input.text]),
      usersFile,
    });

    await request(app)
      .post('/api/auth/register')
      .send({ username: 'NewUser', password: 'secret123' })
      .expect(201);

    const raw = fs.readFileSync(usersFile, 'utf8');
    expect(raw).toContain('NewUser');
    expect(raw).not.toContain('secret123');
    expect(raw).toContain('passwordHash');
  });

  it('отклоняет занятый логин без учёта регистра', async () => {
    const { app } = buildTestApp({ llm: new FakeLlm((input) => [input.text, input.text]) });

    const first = await request(app)
      .post('/api/auth/register')
      .send({ username: 'NewUser', password: 'secret123' });

    const second = await request(app)
      .post('/api/auth/register')
      .send({ username: 'newuser', password: 'other123' });

    expect(first.status).toBe(201);
    expect(second.status).toBe(409);
    expect(second.body.error).toBe('username_taken');
  });

  it('не даёт зарегистрировать логин тестового пользователя', async () => {
    const { app } = buildTestApp({ llm: new FakeLlm((input) => [input.text, input.text]) });

    const response = await request(app)
      .post('/api/auth/register')
      .send({ username: 'Max', password: 'secret123' });

    expect(response.status).toBe(409);
  });

  it('проверяет длину логина и пароля', async () => {
    const usersFile = makeTempUsersFile();
    const { app } = buildTestApp({
      llm: new FakeLlm((input) => [input.text, input.text]),
      usersFile,
    });

    // Отправляем запросы с задержкой, чтобы не превысить rate limit
    const shortName = await request(app)
      .post('/api/auth/register')
      .send({ username: 'ab', password: 'secret123' });
    
    await new Promise(resolve => setTimeout(resolve, 100));
    
    const shortPassword = await request(app)
      .post('/api/auth/register')
      .send({ username: 'NewUser', password: '123' });
    
    await new Promise(resolve => setTimeout(resolve, 100));
    
    const badName = await request(app)
      .post('/api/auth/register')
      .send({ username: 'bad name!', password: 'secret123' });

    expect(shortName.status).toBe(400);
    expect(shortPassword.status).toBe(400);
    expect(badName.status).toBe(400);
  });
});

describe('файловое хранилище пользователей', () => {
  it('загружает зарегистрированных пользователей после перезапуска', async () => {
    const usersFile = makeTempUsersFile();
    const first = createUserDirectory([], { rounds: 4, storagePath: usersFile });

    await first.register('Persisted', 'secret123');
    await first.register('Second', 'secret456');

    const second = createUserDirectory([], { rounds: 4, storagePath: usersFile });
    const verified = await second.verify('persisted', 'secret123');

    expect(verified?.username).toBe('Persisted');
    expect((await second.verify('second', 'secret456'))?.username).toBe('Second');
    expect(await second.verify('persisted', 'wrong-password')).toBeUndefined();
  });

  it('не перезаписывает файл конфигурационными пользователями', async () => {
    const usersFile = makeTempUsersFile();
    const users = createUserDirectory(
      [{ username: 'Max', password: 'Max12345' }],
      { rounds: 4, storagePath: usersFile },
    );

    await users.register('NewUser', 'secret123');

    const raw = fs.readFileSync(usersFile, 'utf8');
    expect(raw).toContain('NewUser');
    expect(raw).not.toContain('"Max"');
  });
});
