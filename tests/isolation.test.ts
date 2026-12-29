import { expect, it, vi } from 'vitest';
import { PrismaClient } from '@prisma/client';
import { createClient } from '@supabase/supabase-js';
import axios from 'axios';
import { getDatabaseStatus } from '../src/lib/prisma';

it('uses memory only and refuses direct database and provider clients', async () => {
  expect(await getDatabaseStatus()).toMatchObject({
    configured: false, connected: false, mode: 'memory_fallback'
  });
  expect(() => new PrismaClient()).toThrow('Prisma forbidden');
  expect(() => createClient('https://offline.invalid', 'dummy')).toThrow('Supabase forbidden');
  await expect(fetch('https://offline.invalid')).rejects.toThrow('External fetch forbidden');
  await expect(axios.get('https://offline.invalid')).rejects.toThrow('Shipping HTTP forbidden');
});

it('rejects database settings injected after startup', async () => {
  vi.resetModules();
  vi.stubEnv('DIRECT_URL', 'postgresql://offline.invalid/test');
  try {
    await expect(import('../src/lib/prisma')).rejects.toThrow('Database URLs are forbidden');
  } finally {
    vi.unstubAllEnvs();
    vi.resetModules();
  }
});
