import { describe, expect, it } from 'vitest';
import { passwordGate } from '../../src/lib/security/sitePassword';

const site = 'https://photocard.example.test';
const basic = (value: string) => 'Basic ' + btoa(String.fromCharCode(...new TextEncoder().encode(value)));
const ask = (path: string, authorization?: string) =>
  passwordGate(new Request(site + path, { headers: authorization ? { authorization } : {} }), 'তারা-news 2026');

describe('shared site password', () => {
  it('asks for the password, then lets the right one in with any user name', async () => {
    const blocked = (await ask('/'))!;
    expect(blocked.status).toBe(401);
    expect(blocked.headers.get('www-authenticate')).toContain('Basic realm="Star News Photocard"');
    expect(blocked.headers.get('cache-control')).toBe('no-store');
    expect(await ask('/', basic('editor:তারা-news 2026'))).toBeNull();
    expect(await ask('/api/article', basic(':তারা-news 2026'))).toBeNull();
  });

  it('rejects a wrong, empty or malformed password', async () => {
    expect((await ask('/', basic('editor:wrong')))?.status).toBe(401);
    expect((await ask('/', basic('editor:')))?.status).toBe(401);
    expect((await ask('/', basic('no-colon')))?.status).toBe(401);
    expect((await ask('/', 'Basic %%%'))?.status).toBe(401);
    expect((await ask('/', 'Bearer some-token'))?.status).toBe(401);
  });

  it('keeps provider callbacks open, because Facebook and Google redirect there', async () => {
    expect(await ask('/api/facebook/callback')).toBeNull();
    expect(await ask('/api/youtube/callback')).toBeNull();
    expect((await ask('/api/facebook/targets'))?.status).toBe(401);
  });

  it('stays open when no password is set', async () => {
    expect(await passwordGate(new Request(site + '/'), '')).toBeNull();
  });
});
