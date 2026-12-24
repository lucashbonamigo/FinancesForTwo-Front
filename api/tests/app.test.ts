import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { app } from '../src/app.js';

describe('public API endpoints', () => {
  it('returns service metadata', async () => {
    const response = await request(app).get('/').expect(200);
    expect(response.body.name).toBe('Finanças a Dois API');
    expect(response.body.documentation).toBe('/docs');
  });

  it('returns liveness without querying the database', async () => {
    const response = await request(app).get('/api/v1/health/live').expect(200);
    expect(response.body.status).toBe('ok');
  });

  it('protects finance endpoints', async () => {
    const response = await request(app).get('/api/v1/incomes').expect(401);
    expect(response.body.error.code).toBe('AUTHENTICATION_REQUIRED');
  });
});
