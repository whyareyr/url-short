'use strict';
// Requires live Postgres + Redis (docker compose up postgres redis) and applied migrations.
// Run with: npm run test:integration
const maybe = process.env.INTEGRATION === '1' ? describe : describe.skip;

maybe('API integration', () => {
  let app, request, prisma, redis;

  beforeAll(async () => {
    app = require('../../src/app');
    request = require('supertest');
    prisma = require('../../src/db/prisma');
    ({ redis } = require('../../src/cache/redis'));
    await redis.connect().catch(() => {});
  });

  afterAll(async () => {
    const { closeQueue } = require('../../src/jobs/clickQueue');
    await closeQueue().catch(() => {});
    await redis.quit().catch(() => {});
    await prisma.$disconnect();
  });

  let shortCode, adminToken;

  test('POST /api/v1/shorten creates a short URL', async () => {
    const res = await request(app)
      .post('/api/v1/shorten')
      .send({ url: 'https://example.com/integration-test' })
      .expect(201);
    expect(res.body.data.shortCode).toMatch(/^[0-9A-Za-z]{7}$/);
    shortCode = res.body.data.shortCode;
  });

  test('GET /:shortCode redirects with 302', async () => {
    const res = await request(app).get(`/${shortCode}`).expect(302);
    expect(res.headers.location).toBe('https://example.com/integration-test');
  });

  test('GET /:unknown returns 404', async () => {
    await request(app).get('/zzzz999').expect(404);
  });

  test('GET /api/v1/analytics/:shortCode returns stats', async () => {
    const res = await request(app).get(`/api/v1/analytics/${shortCode}`).expect(200);
    expect(res.body.data.analytics.totalClicks).toBeGreaterThanOrEqual(0);
  });

  test('idempotent POST replays the same response', async () => {
    const key = `it-${Date.now()}`;
    const first = await request(app)
      .post('/api/v1/shorten')
      .set('Idempotency-Key', key)
      .send({ url: 'https://example.com/idempotent' })
      .expect(201);
    const second = await request(app)
      .post('/api/v1/shorten')
      .set('Idempotency-Key', key)
      .send({ url: 'https://example.com/idempotent' })
      .expect(201);
    expect(second.body.data.shortCode).toBe(first.body.data.shortCode);
    expect(second.headers['idempotency-replayed']).toBe('true');
  });

  test('DELETE without token is rejected', async () => {
    await request(app).delete(`/api/v1/url/${shortCode}`).expect(401);
  });

  test('login returns an admin JWT', async () => {
    const res = await request(app)
      .post('/api/v1/auth/login')
      .send({ username: process.env.ADMIN_USER, password: process.env.ADMIN_PASSWORD })
      .expect(200);
    adminToken = res.body.data.token;
    expect(adminToken).toBeTruthy();
  });

  test('DELETE with token removes the URL', async () => {
    await request(app)
      .delete(`/api/v1/url/${shortCode}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(204);
    await request(app).get(`/${shortCode}`).expect(404);
  });

  test('GET /api/v1/health reports dependency status', async () => {
    const res = await request(app).get('/api/v1/health').expect(200);
    expect(res.body.checks.postgres.status).toBe('up');
  });
});
