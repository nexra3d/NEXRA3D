import { expect } from 'vitest';
import request from 'supertest';
import bcrypt from 'bcryptjs';
import app from '../app';
import { prisma } from '../src/lib/prisma';
import { verificationCodes } from './setup';

type Account = { name: string; email: string; password: string };

export async function registerCustomer(account: Account) {
  process.env.RESEND_API_KEY = 're_offline_test';
  const registration = await request(app).post('/api/auth/register').send(account).expect(200);
  expect(registration.body.requiresEmailVerification).toBe(true);
  expect(registration.body.token).toBeUndefined();
  const email = account.email.toLowerCase();
  const otp = verificationCodes.get(email);
  verificationCodes.delete(email);
  expect(otp).toMatch(/^\d{6}$/);
  return request(app).post('/api/auth/verify-email-otp').send({ email, otp }).expect(200);
}

export async function createAdmin(account: Account) {
  await prisma.user.create({ data: {
    ...account, password: await bcrypt.hash(account.password, 10), emailVerified: true, role: 'ADMIN'
  } });
  return request(app).post('/api/auth/login')
    .send({ email: account.email, password: account.password }).expect(200);
}
