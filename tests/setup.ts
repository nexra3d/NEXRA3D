import '@testing-library/jest-dom';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { afterAll } from 'vitest';

const TEST_INVOICE_DIR = path.join(os.tmpdir(), `nexra3d-test-invoices-${process.pid}`);
process.env.INVOICE_STORAGE_DIR = TEST_INVOICE_DIR;

afterAll(() => {
  try {
    fs.rmSync(TEST_INVOICE_DIR, { recursive: true, force: true });
  } catch {
    // non-fatal test cleanup
  }
});
