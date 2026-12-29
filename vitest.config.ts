import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

// Discard inherited credentials before Vite builds import.meta.env or forks.
for (const key of Object.keys(process.env)) {
  if (/^(VITE_|DATABASE|DIRECT_URL|POSTGRES|PG|SUPABASE|CASHFREE|DELHIVERY|RESEND|WHATSAPP|CLOUDINARY|NIMBUSPOST|TWILIO|MSG91|SMTP|VERCEL|PRISMA|AWS_|INVOICE_|ADMIN_|JWT_|GEMINI|GOOGLE_|APP_URL|PUBLIC_|DOTENV_)/i.test(key)) {
    delete process.env[key];
  }
}
process.env.NODE_ENV = 'test';

export default defineConfig({
  envDir: false,
  plugins: [react()],
  test: {
    pool: 'forks',
    globals: true,
    environment: 'node',
    testTimeout: 30000,
    hookTimeout: 30000,
    setupFiles: ['./tests/setup.ts'],
    include: ['tests/**/*.test.ts', 'tests/**/*.test.tsx'],
  },
});
