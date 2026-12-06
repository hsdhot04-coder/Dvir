import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { createTenant, login, prisma, TEST_PASSWORD } from './factories.js';

const app = createApp();

describe('authentication', () => {
  it('issues tokens for valid credentials and never returns the password hash', async () => {
    const t = await createTenant('Auth Co');
    const res = await request(app)
      .post('/api/v1/access/login')
      .send({ email: t.driver.email, password: TEST_PASSWORD });

    expect(res.status).toBe(200);
    expect(res.body.data.accessToken).toBeTruthy();
    expect(res.body.data.refreshToken).toBeTruthy();
    expect(res.body.data.user.roles).toContain('DRIVER');
    expect(JSON.stringify(res.body)).not.toContain('passwordHash');
    expect(JSON.stringify(res.body)).not.toContain('$2a$');
  });

  it('stores passwords only as bcrypt hashes', async () => {
    const t = await createTenant('Hash Co');
    const user = await prisma.user.findUniqueOrThrow({ where: { id: t.driver.id } });
    expect(user.passwordHash).not.toContain(TEST_PASSWORD);
    expect(user.passwordHash).toMatch(/^\$2[aby]\$/);
  });

  it('rejects a wrong password with a generic message', async () => {
    const t = await createTenant('Wrong Pw Co');
    const res = await request(app)
      .post('/api/v1/access/login')
      .send({ email: t.driver.email, password: 'NotThePassword1' });
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('INVALID_CREDENTIALS');
    // The same message for unknown emails, so accounts cannot be enumerated.
    const unknown = await request(app)
      .post('/api/v1/access/login')
      .send({ email: 'nobody@example.test', password: 'NotThePassword1' });
    expect(unknown.body.error.message).toBe(res.body.error.message);
  });

  it('locks an account after repeated failures', async () => {
    const t = await createTenant('Lockout Co');
    for (let i = 0; i < 5; i += 1) {
      await request(app)
        .post('/api/v1/access/login')
        .send({ email: t.driver.email, password: 'WrongPassword1' });
    }
    const res = await request(app)
      .post('/api/v1/access/login')
      .send({ email: t.driver.email, password: TEST_PASSWORD });
    expect(res.status).toBe(423);
    expect(res.body.error.code).toBe('ACCOUNT_LOCKED');
  });

  it('rotates the refresh token and refuses the used one', async () => {
    const t = await createTenant('Rotate Co');
    const first = await request(app)
      .post('/api/v1/access/login')
      .send({ email: t.driver.email, password: TEST_PASSWORD });
    const original = first.body.data.refreshToken;

    const refreshed = await request(app).post('/api/v1/access/refresh').send({ refreshToken: original });
    expect(refreshed.status).toBe(200);
    expect(refreshed.body.data.refreshToken).not.toBe(original);

    const replay = await request(app).post('/api/v1/access/refresh').send({ refreshToken: original });
    expect(replay.status).toBe(401);
  });

  it('resets a password by token and revokes existing sessions', async () => {
    const t = await createTenant('Reset Co');
    const session = await request(app)
      .post('/api/v1/access/login')
      .send({ email: t.driver.email, password: TEST_PASSWORD });
    const oldRefresh = session.body.data.refreshToken;

    const forgot = await request(app)
      .post('/api/v1/access/forgot-password')
      .send({ email: t.driver.email });
    expect(forgot.status).toBe(200);
    const resetToken = forgot.body.data.resetToken;

    const reset = await request(app)
      .post('/api/v1/access/reset-password')
      .send({ token: resetToken, password: 'BrandNewPassword1' });
    expect(reset.status).toBe(200);

    // Old sessions are dead, the new password works, the old one does not.
    expect((await request(app).post('/api/v1/access/refresh').send({ refreshToken: oldRefresh })).status).toBe(401);
    expect((await request(app).post('/api/v1/access/login').send({ email: t.driver.email, password: 'BrandNewPassword1' })).status).toBe(200);
    expect((await request(app).post('/api/v1/access/login').send({ email: t.driver.email, password: TEST_PASSWORD })).status).toBe(401);
  });

  it('does not reveal whether an email exists on password reset', async () => {
    const res = await request(app)
      .post('/api/v1/access/forgot-password')
      .send({ email: 'no-such-user@example.test' });
    expect(res.status).toBe(200);
    expect(res.body.data.message).toMatch(/if that email is registered/i);
  });

  it('rejects a weak password on reset', async () => {
    const t = await createTenant('Weak Pw Co');
    const forgot = await request(app)
      .post('/api/v1/access/forgot-password')
      .send({ email: t.driver.email });
    const res = await request(app)
      .post('/api/v1/access/reset-password')
      .send({ token: forgot.body.data.resetToken, password: 'short' });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('blocks a deactivated user immediately, even with a valid token', async () => {
    const t = await createTenant('Deactivate Co');
    const driverToken = await login(app, t.driver.email);
    const managerToken = await login(app, t.manager.email);

    expect((await request(app).get('/api/v1/access/me').set('authorization', `Bearer ${driverToken}`)).status).toBe(200);

    await request(app)
      .post(`/api/v1/admin/users/${t.driver.id}/deactivate`)
      .set('authorization', `Bearer ${managerToken}`);

    const after = await request(app)
      .get('/api/v1/access/me')
      .set('authorization', `Bearer ${driverToken}`);
    expect(after.status).toBe(403);
    expect(after.body.error.code).toBe('ACCOUNT_INACTIVE');
  });

  it('rejects a forged or tampered token', async () => {
    const res = await request(app)
      .get('/api/v1/access/me')
      .set('authorization', 'Bearer not.a.real.token');
    expect(res.status).toBe(401);
  });
});
