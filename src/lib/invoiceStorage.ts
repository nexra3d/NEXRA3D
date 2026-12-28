/**
 * Private Invoice & Credit Note PDF Storage Adapter (NEXRA 3D)
 *
 * Priority:
 * 1. Private Supabase Storage bucket (`INVOICE_STORAGE_BUCKET`, default `private-invoices`)
 *    when `SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY` are configured.
 *    Uploads are retry-safe and immutable (no public URLs, short-lived signed URLs only).
 * 2. Confined local disk directory (`INVOICE_STORAGE_DIR`, default `.data_store/invoices`)
 *    for single-instance / dev / self-hosted deployments.
 * 3. PostgreSQL Base64 fallback (`pdfBase64`) when neither object storage nor disk is writable,
 *    or when `INVOICE_STORE_DB_PDF_FALLBACK=true`.
 *
 * Note: Callers should avoid storing large `pdfBase64` payloads in PostgreSQL when object storage
 * succeeds, and MUST NEVER return `pdfBase64` in list/report APIs.
 */

import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { getSupabaseAdmin } from './supabase.js';

export type PdfStorageProvider = 'SUPABASE_PRIVATE' | 'LOCAL_DISK' | 'DB_FALLBACK';

export interface StorePdfResult {
  provider: PdfStorageProvider;
  bucket: string | null;
  storagePath: string | null;
  sha256: string;
  sizeBytes: number;
  storeDbBase64: boolean;
}

export function getInvoiceStorageBucket(): string {
  return String(process.env.INVOICE_STORAGE_BUCKET || 'private-invoices').trim() || 'private-invoices';
}

export function getSafeLocalStorageBaseDir(): string {
  return path.resolve(process.env.INVOICE_STORAGE_DIR || '.data_store/invoices');
}

function sanitizeStorageKey(subdir: 'invoices' | 'credit-notes' | 'receipts', documentNumber: string): string {
  const safeBase = String(documentNumber || 'document').replace(/[^a-zA-Z0-9_-]/g, '_');
  return `${subdir}/${safeBase}.pdf`;
}

function isSupabaseServiceConfigured(): boolean {
  return Boolean(
    String(process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim() &&
      String(process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim()
  );
}

function shouldKeepDbBase64Fallback(): boolean {
  return String(process.env.INVOICE_STORE_DB_PDF_FALLBACK || '').trim().toLowerCase() === 'true';
}

function writeToLocalDisk(storageKey: string, buffer: Buffer): string | null {
  try {
    const baseDir = getSafeLocalStorageBaseDir();
    const resolved = path.resolve(baseDir, storageKey);
    if (!resolved.startsWith(baseDir + path.sep)) return null;
    fs.mkdirSync(path.dirname(resolved), { recursive: true });
    if (fs.existsSync(resolved)) {
      // Immutable write: verify existing checksum matches before skipping rewrite
      const existingHash = crypto.createHash('sha256').update(fs.readFileSync(resolved)).digest('hex');
      const incomingHash = crypto.createHash('sha256').update(buffer).digest('hex');
      if (existingHash === incomingHash) return storageKey;
    }
    fs.writeFileSync(resolved, buffer);
    return storageKey;
  } catch {
    return null;
  }
}

function readFromLocalDisk(storageKey: string): Buffer | null {
  try {
    const baseDir = getSafeLocalStorageBaseDir();
    const resolved = path.resolve(baseDir, storageKey);
    if (!resolved.startsWith(baseDir + path.sep)) return null;
    if (!fs.existsSync(resolved)) return null;
    return fs.readFileSync(resolved);
  } catch {
    return null;
  }
}

export async function storePrivateInvoicePdf(params: {
  subdir: 'invoices' | 'credit-notes' | 'receipts';
  documentNumber: string;
  buffer: Buffer;
  sha256?: string;
}): Promise<StorePdfResult> {
  const sha256 = params.sha256 || crypto.createHash('sha256').update(params.buffer).digest('hex');
  const sizeBytes = params.buffer.length;
  const storageKey = sanitizeStorageKey(params.subdir, params.documentNumber);
  const keepDbFallback = shouldKeepDbBase64Fallback();

  // 1. Try Private Supabase Storage bucket (with service role key only — never anon key)
  if (isSupabaseServiceConfigured()) {
    const bucket = getInvoiceStorageBucket();
    try {
      const sbAdmin = await getSupabaseAdmin();
      if (sbAdmin) {
        const { error } = await sbAdmin.storage.from(bucket).upload(storageKey, params.buffer, {
          contentType: 'application/pdf',
          cacheControl: '0',
          upsert: false
        });
        if (!error) {
          return {
            provider: 'SUPABASE_PRIVATE',
            bucket,
            storagePath: storageKey,
            sha256,
            sizeBytes,
            storeDbBase64: keepDbFallback
          };
        }
        // Retry-safe idempotency: if object already exists, treat as immutable success
        const msg = String(error.message || '').toLowerCase();
        if (msg.includes('already exists') || msg.includes('duplicate') || (error as any)?.statusCode === '409') {
          return {
            provider: 'SUPABASE_PRIVATE',
            bucket,
            storagePath: storageKey,
            sha256,
            sizeBytes,
            storeDbBase64: keepDbFallback
          };
        }
      }
    } catch {
      // Fall through cleanly to local disk / DB fallback
    }
  }

  // 2. Try confined local disk storage (dev/test/self-hosted only unless explicitly opted in for production)
  const allowLocalDiskInProd = String(process.env.INVOICE_ALLOW_LOCAL_DISK || '').trim().toLowerCase() === 'true';
  if (process.env.NODE_ENV !== 'production' || allowLocalDiskInProd) {
    const localPath = writeToLocalDisk(storageKey, params.buffer);
    if (localPath) {
      return {
        provider: 'LOCAL_DISK',
        bucket: null,
        storagePath: localPath,
        sha256,
        sizeBytes,
        // In single-instance dev/test, local disk works immediately; serverless read-only falls through to DB_FALLBACK
        storeDbBase64: keepDbFallback || process.env.INVOICE_DISK_ONLY !== 'true'
      };
    }
  }

  // 3. Fallback to PostgreSQL Base64 storage
  return {
    provider: 'DB_FALLBACK',
    bucket: null,
    storagePath: null,
    sha256,
    sizeBytes,
    storeDbBase64: true
  };
}

export async function loadPrivateInvoicePdf(record: {
  pdfStorageProvider?: string | null;
  pdfStorageBucket?: string | null;
  pdfStoragePath?: string | null;
  pdfBase64?: string | null;
}): Promise<Buffer | null> {
  // 1. Private Supabase Storage bucket
  if (
    record?.pdfStorageProvider === 'SUPABASE_PRIVATE' &&
    record?.pdfStoragePath &&
    isSupabaseServiceConfigured()
  ) {
    const bucket = record.pdfStorageBucket || getInvoiceStorageBucket();
    try {
      const sbAdmin = await getSupabaseAdmin();
      if (sbAdmin) {
        const { data, error } = await sbAdmin.storage.from(bucket).download(record.pdfStoragePath);
        if (!error && data) {
          const arr = await data.arrayBuffer();
          return Buffer.from(arr);
        }
      }
    } catch {
      // Continue to local/DB fallback
    }
  }

  // 2. Local confined disk path
  if (record?.pdfStoragePath) {
    const diskBuf = readFromLocalDisk(record.pdfStoragePath);
    if (diskBuf) return diskBuf;
  }

  // 3. DB Base64 fallback
  if (record?.pdfBase64 && typeof record.pdfBase64 === 'string') {
    return Buffer.from(record.pdfBase64, 'base64');
  }

  return null;
}

export async function createPrivateInvoiceSignedUrl(
  record: {
    pdfStorageProvider?: string | null;
    pdfStorageBucket?: string | null;
    pdfStoragePath?: string | null;
  },
  expiresInSeconds = 300
): Promise<string | null> {
  if (
    record?.pdfStorageProvider !== 'SUPABASE_PRIVATE' ||
    !record?.pdfStoragePath ||
    !isSupabaseServiceConfigured()
  ) {
    return null;
  }
  const bucket = record.pdfStorageBucket || getInvoiceStorageBucket();
  const safeTtl = Math.max(60, Math.min(3600, Math.floor(expiresInSeconds)));
  try {
    const sbAdmin = await getSupabaseAdmin();
    if (!sbAdmin) return null;
    const { data, error } = await sbAdmin.storage.from(bucket).createSignedUrl(record.pdfStoragePath, safeTtl);
    if (!error && data?.signedUrl) {
      return data.signedUrl;
    }
  } catch {
    return null;
  }
  return null;
}

export function verifyPdfSha256(buffer: Buffer, expectedSha256?: string | null): boolean {
  if (!expectedSha256) return true;
  const actual = crypto.createHash('sha256').update(buffer).digest('hex');
  return actual === expectedSha256;
}
