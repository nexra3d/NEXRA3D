import './isolation';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, vi } from 'vitest';
import '@testing-library/jest-dom';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexra-test-'));
process.env.TEST_RUNTIME_DIR = dir;
process.env.INVOICE_STORAGE_DIR = path.join(dir, 'invoices');
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

vi.mock('axios', () => {
  const deny = async () => { throw new Error('Shipping HTTP forbidden in tests'); };
  return { default: { get: deny, post: deny, isAxiosError: () => false } };
});
vi.mock('cloudinary', () => ({ v2: { config: () => ({}), uploader: {} } }));
vi.mock('resend', () => ({
  Resend: class {
    emails = { send: async ({ to, html }: { to: string; html: string }) => {
      const otp = html.match(/>(\d{6})<\/span>/)?.[1];
      if (otp) verificationCodes.set(to, otp);
      return { data: { id: 'offline-message' }, error: null };
    } };
  }
}));
export const verificationCodes = new Map<string, string>();
vi.mock('nodemailer', () => ({ default: { createTransport() { throw new Error('SMTP forbidden'); } } }));
vi.mock('@supabase/supabase-js', () => ({ createClient() { throw new Error('Supabase forbidden'); } }));
vi.mock('@prisma/client', () => ({ PrismaClient: class { constructor() { throw new Error('Prisma forbidden'); } } }));
vi.mock('dotenv', () => ({ default: { config() { throw new Error('dotenv forbidden'); } } }));
