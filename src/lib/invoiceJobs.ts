/**
 * Persistent DB-Backed Invoice Generation Outbox / Job Queue (NEXRA 3D)
 *
 * Guarantees reliable invoice generation after payment settlement across restarts & multiple instances:
 * - Atomic conditional lease claim via `updateMany` (safe across concurrent workers)
 * - Status lifecycle: PENDING -> PROCESSING -> COMPLETED | RETRY_PENDING | FAILED
 * - Recoverable expired leases (`leaseExpiresAt < now`)
 * - Exponential backoff retries (30s, 2m, 10m, 30m, 2h), default max 5 attempts
 * - Manual admin retry & reconciliation of PAID orders missing invoices
 * - NEVER throws out to reverse verified payment settlement
 * - Reuses existing invoice number/record on retry (never duplicates invoice numbers)
 */

import { prisma } from './prisma.js';
import {
  generateInvoiceForCustomOrder,
  generateInvoiceForOrder,
  recordInvoiceAuditLog
} from './invoices.js';

export type InvoiceJobType = 'ORDER_INVOICE' | 'CUSTOM_ORDER_INVOICE';
export type InvoiceJobStatus = 'PENDING' | 'PROCESSING' | 'COMPLETED' | 'RETRY_PENDING' | 'FAILED';

const LEASE_DURATION_MS = 2 * 60 * 1000; // 2 minutes
const BACKOFF_SCHEDULE_MS = [30_000, 120_000, 600_000, 1_800_000, 7_200_000];

function getNextRetryDate(attempts: number): Date {
  const idx = Math.max(0, Math.min(BACKOFF_SCHEDULE_MS.length - 1, attempts - 1));
  return new Date(Date.now() + BACKOFF_SCHEDULE_MS[idx]);
}

export async function enqueueInvoiceJob(params: {
  jobType: InvoiceJobType;
  orderId?: string | null;
  customOrderId?: string | null;
  trigger?: string;
  paymentReference?: string | null;
  publicOrigin?: string | null;
  maxAttempts?: number;
}): Promise<{ job: any; created: boolean }> {
  if (params.jobType === 'ORDER_INVOICE' && !params.orderId) {
    throw new Error('orderId is required for ORDER_INVOICE job.');
  }
  if (params.jobType === 'CUSTOM_ORDER_INVOICE' && !params.customOrderId) {
    throw new Error('customOrderId is required for CUSTOM_ORDER_INVOICE job.');
  }

  const whereUnique =
    params.jobType === 'ORDER_INVOICE'
      ? { orderId: params.orderId }
      : { customOrderId: params.customOrderId };

  const existing = await (prisma as any).invoiceGenerationJob.findUnique({ where: whereUnique }).catch(() => null);
  if (existing) {
    return { job: existing, created: false };
  }

  try {
    const job = await (prisma as any).invoiceGenerationJob.create({
      data: {
        jobType: params.jobType,
        orderId: params.jobType === 'ORDER_INVOICE' ? params.orderId : null,
        customOrderId: params.jobType === 'CUSTOM_ORDER_INVOICE' ? params.customOrderId : null,
        trigger: params.trigger || 'PAYMENT_VERIFIED',
        paymentReference: params.paymentReference || null,
        publicOrigin: params.publicOrigin || null,
        status: 'PENDING',
        attempts: 0,
        maxAttempts: Math.max(1, Math.min(10, Number(params.maxAttempts ?? 5))),
        nextAttemptAt: new Date()
      }
    });
    return { job, created: true };
  } catch (err: any) {
    if (err?.code === 'P2002') {
      const winner = await (prisma as any).invoiceGenerationJob.findUnique({ where: whereUnique });
      if (winner) return { job: winner, created: false };
    }
    throw err;
  }
}

export async function claimAndProcessInvoiceJob(
  jobId: string,
  workerId = `worker-${process.pid}`
): Promise<{ processed: boolean; status: string; invoiceId?: string | null; error?: string | null }> {
  const now = new Date();
  const leaseExpiresAt = new Date(now.getTime() + LEASE_DURATION_MS);

  const jobSnapshot = await (prisma as any).invoiceGenerationJob.findUnique({ where: { id: jobId } }).catch(() => null);
  if (!jobSnapshot) {
    return { processed: false, status: 'NOT_FOUND', error: 'Job not found.' };
  }
  if (jobSnapshot.status === 'COMPLETED') {
    return { processed: false, status: 'COMPLETED', invoiceId: jobSnapshot.invoiceId || null };
  }

  // Atomic conditional lease claim (safe across concurrent instances)
  const claimRes = await (prisma as any).invoiceGenerationJob.updateMany({
    where: {
      id: jobId,
      OR: [
        { status: { in: ['PENDING', 'RETRY_PENDING'] }, nextAttemptAt: { lte: now } },
        { status: 'PROCESSING', leaseExpiresAt: { lt: now } }
      ]
    },
    data: {
      status: 'PROCESSING',
      lockedBy: workerId,
      lockedAt: now,
      leaseExpiresAt,
      attempts: Number(jobSnapshot.attempts || 0) + 1
    }
  });

  if (!claimRes || Number(claimRes.count || 0) === 0) {
    return { processed: false, status: jobSnapshot.status };
  }

  const nextAttemptCount = Number(jobSnapshot.attempts || 0) + 1;

  try {
    const res =
      jobSnapshot.jobType === 'ORDER_INVOICE'
        ? await generateInvoiceForOrder(jobSnapshot.orderId, {
            trigger: (jobSnapshot.trigger as any) || 'PAYMENT_VERIFIED',
            paymentReference: jobSnapshot.paymentReference || undefined,
            publicOrigin: jobSnapshot.publicOrigin || undefined,
            sendNotifications: true,
            resumeNotifications: true
          })
        : await generateInvoiceForCustomOrder(jobSnapshot.customOrderId, {
            trigger: (jobSnapshot.trigger as any) || 'PAYMENT_VERIFIED',
            paymentReference: jobSnapshot.paymentReference || undefined,
            publicOrigin: jobSnapshot.publicOrigin || undefined,
            sendNotifications: true,
            resumeNotifications: true
          });

    const invoiceId = res.invoice?.id || null;
    await (prisma as any).invoiceGenerationJob.update({
      where: { id: jobId },
      data: {
        status: 'COMPLETED',
        invoiceId,
        completedAt: new Date(),
        lockedBy: null,
        leaseExpiresAt: null,
        lastError: res.skippedReason || null
      }
    });

    return { processed: true, status: 'COMPLETED', invoiceId };
  } catch (err: any) {
    const errMsg = String(err?.message || 'Invoice job execution failed').slice(0, 1000);
    const maxAttempts = Number(jobSnapshot.maxAttempts || 5);
    const exhausted = nextAttemptCount >= maxAttempts;

    await (prisma as any).invoiceGenerationJob
      .update({
        where: { id: jobId },
        data: {
          status: exhausted ? 'FAILED' : 'RETRY_PENDING',
          lastError: errMsg,
          lockedBy: null,
          leaseExpiresAt: null,
          nextAttemptAt: exhausted ? now : getNextRetryDate(nextAttemptCount)
        }
      })
      .catch(() => {});

    return { processed: true, status: exhausted ? 'FAILED' : 'RETRY_PENDING', error: errMsg };
  }
}

export async function enqueueAndAttemptInvoiceJob(params: {
  jobType: InvoiceJobType;
  orderId?: string | null;
  customOrderId?: string | null;
  trigger?: string;
  paymentReference?: string | null;
  publicOrigin?: string | null;
}) {
  try {
    const { job } = await enqueueInvoiceJob(params);
    // Run immediate best-effort attempt asynchronously without risking payment settlement reversal
    const outcome = await claimAndProcessInvoiceJob(job.id).catch((e: any) => ({
      processed: false,
      status: 'RETRY_PENDING',
      error: e?.message || 'Immediate attempt deferred'
    }));
    return { jobId: job.id, ...outcome };
  } catch (err: any) {
    console.warn('[INVOICE_JOB] Enqueue warning (payment remains settled):', err?.message || err);
    return { jobId: null, processed: false, status: 'DEFERRED', error: err?.message || 'Enqueue error' };
  }
}

export async function processDueInvoiceJobs(options: { limit?: number; workerId?: string } = {}) {
  const limit = Math.max(1, Math.min(50, Number(options.limit || 20)));
  const now = new Date();

  const dueJobs =
    (await (prisma as any).invoiceGenerationJob
      .findMany({
        where: {
          OR: [
            { status: { in: ['PENDING', 'RETRY_PENDING'] }, nextAttemptAt: { lte: now } },
            { status: 'PROCESSING', leaseExpiresAt: { lt: now } }
          ]
        },
        orderBy: { createdAt: 'asc' },
        take: limit
      })
      .catch(() => [])) || [];

  const results = [];
  for (const job of dueJobs) {
    const r = await claimAndProcessInvoiceJob(job.id, options.workerId);
    results.push({ jobId: job.id, ...r });
  }
  return { scanned: dueJobs.length, results };
}

export async function retryInvoiceJob(jobId: string, actorEmail?: string) {
  const job = await (prisma as any).invoiceGenerationJob.findUnique({ where: { id: jobId } });
  if (!job) throw new Error('Invoice job not found.');

  await (prisma as any).invoiceGenerationJob.update({
    where: { id: jobId },
    data: {
      status: 'PENDING',
      nextAttemptAt: new Date(),
      lockedBy: null,
      leaseExpiresAt: null,
      maxAttempts: Math.max(Number(job.maxAttempts || 5), Number(job.attempts || 0) + 1)
    }
  });

  await recordInvoiceAuditLog({
    entityType: 'INVOICE_JOB',
    entityId: jobId,
    action: 'MANUAL_RETRY',
    actorEmail: actorEmail || null
  });

  return claimAndProcessInvoiceJob(jobId, `manual-${actorEmail || 'admin'}`);
}

/**
 * Reconciles paid Orders & CustomOrders missing invoices, and recovers stale PROCESSING leases.
 */
export async function recoverStaleAndReconcilePaidOrders(options: { publicOrigin?: string; limit?: number } = {}) {
  const now = new Date();
  const limit = Math.max(1, Math.min(100, Number(options.limit || 50)));

  // 1. Recover expired leases
  const staleRes = await (prisma as any).invoiceGenerationJob
    .updateMany({
      where: { status: 'PROCESSING', leaseExpiresAt: { lt: now } },
      data: { status: 'RETRY_PENDING', lockedBy: null, leaseExpiresAt: null, nextAttemptAt: now }
    })
    .catch(() => ({ count: 0 }));

  // 2. Enqueue missing jobs for PAID storefront orders
  const paidOrders =
    (await prisma.order
      .findMany({
        where: { paymentStatus: 'PAID' },
        select: { id: true, razorpayPaymentId: true, razorpayOrderId: true },
        take: limit
      })
      .catch(() => [])) || [];

  let enqueuedOrders = 0;
  for (const o of paidOrders) {
    const inv = await (prisma as any).invoice.findUnique({ where: { orderId: o.id }, select: { id: true } }).catch(() => null);
    if (!inv) {
      const { created } = await enqueueInvoiceJob({
        jobType: 'ORDER_INVOICE',
        orderId: o.id,
        trigger: 'PAYMENT_VERIFIED',
        paymentReference: o.razorpayPaymentId || o.razorpayOrderId || null,
        publicOrigin: options.publicOrigin || null
      });
      if (created) enqueuedOrders++;
    }
  }

  // 3. Enqueue missing jobs for PAID custom orders
  const paidCustom =
    (await (prisma as any).customOrder
      .findMany({
        where: { paymentStatus: 'PAID' },
        select: { id: true, cashfreePaymentId: true, cashfreeOrderId: true, manualPaymentReference: true },
        take: limit
      })
      .catch(() => [])) || [];

  let enqueuedCustom = 0;
  for (const co of paidCustom) {
    const inv = await (prisma as any).invoice.findUnique({ where: { customOrderId: co.id }, select: { id: true } }).catch(() => null);
    if (!inv) {
      const { created } = await enqueueInvoiceJob({
        jobType: 'CUSTOM_ORDER_INVOICE',
        customOrderId: co.id,
        trigger: 'PAYMENT_VERIFIED',
        paymentReference: co.manualPaymentReference || co.cashfreePaymentId || co.cashfreeOrderId || null,
        publicOrigin: options.publicOrigin || null
      });
      if (created) enqueuedCustom++;
    }
  }

  return {
    recoveredStaleLeases: staleRes?.count ?? 0,
    enqueuedOrders,
    enqueuedCustom
  };
}
