import { Resend } from 'resend';
import { cleanNormalizeEmail } from './validation.js';

function getCleanResendKey(): string {
  return String(process.env.RESEND_API_KEY || '').trim();
}

export function checkResendConfigured(): boolean {
  const key = getCleanResendKey();
  return Boolean(key && key !== 're_sample_resend_api_key' && key.startsWith('re_'));
}

export const isResendConfigured = checkResendConfigured();

let cachedKey = '';
let resendInstance: Resend | null = null;

function getResendClient(): Resend | null {
  if (!checkResendConfigured()) {
    return null;
  }
  const key = getCleanResendKey();
  if (!resendInstance || cachedKey !== key) {
    cachedKey = key;
    resendInstance = new Resend(key);
  }
  return resendInstance;
}

export interface SendEmailOptions {
  to: string | string[];
  subject: string;
  html: string;
  from?: string;
  text?: string;
  attachments?: Array<{
    filename: string;
    content: Buffer | string;
    contentType?: string;
  }>;
}

export async function sendEmail(options: SendEmailOptions) {
  if (process.env.NEXRA_LOCAL_STAGE === '1') return { success: false, simulated: true, error: 'Staging delivery suppressed.' };
  const cleanTo = Array.isArray(options.to)
    ? options.to.map((e) => cleanNormalizeEmail(e)).filter(Boolean)
    : cleanNormalizeEmail(options.to);

  const targetTo = Array.isArray(cleanTo) ? cleanTo.join(', ') : cleanTo;
  const client = getResendClient();
  const strictProd = process.env.NODE_ENV === 'production' && !process.env.VITEST;

  // Use Resend API if configured
  if (client) {
    // Candidates for "from" email in order of preference
    const fromCandidates: string[] = [];
    if (options.from) fromCandidates.push(options.from);
    if (process.env.RESEND_FROM_EMAIL) fromCandidates.push(process.env.RESEND_FROM_EMAIL);
    fromCandidates.push('NEXRA 3D <orders@nexra3d.in>');
    fromCandidates.push('orders@nexra3d.in');
    fromCandidates.push('NEXRA 3D <orders@orders.nexra3d.in>');
    if (!strictProd) {
      fromCandidates.push('NEXRA 3D <onboarding@resend.dev>');
    }

    // Deduplicate candidates
    const uniqueCandidates = Array.from(new Set(fromCandidates));

    let lastError: string | null = null;

    for (const fromCandidate of uniqueCandidates) {
      try {
        const data = await client.emails.send({
          from: fromCandidate,
          to: cleanTo,
          subject: options.subject,
          html: options.html,
          ...(options.text ? { text: options.text } : {}),
          ...(options.attachments && options.attachments.length > 0 ? { attachments: options.attachments } : {})
        });

        if (data.error) {
          const errMsg = data.error.message || JSON.stringify(data.error);
          console.warn(`[Resend Candidate Failure] Candidate "${fromCandidate}" failed for ${targetTo}: ${errMsg}`);
          lastError = errMsg;
          // If error is domain verification related, try next candidate
          if (
            errMsg.toLowerCase().includes('domain') ||
            errMsg.toLowerCase().includes('verify') ||
            errMsg.toLowerCase().includes('not verified') ||
            errMsg.toLowerCase().includes('not found')
          ) {
            continue;
          }
          // If testing email restriction
          if (errMsg.toLowerCase().includes('testing emails') || errMsg.toLowerCase().includes('validation_error')) {
            continue;
          }
        } else if (data.data?.id) {
          console.log(`[Resend Success] Email successfully dispatched to ${targetTo} via "${fromCandidate}". Message ID: ${data.data.id}`);
          return { success: true, id: data.data.id, fromUsed: fromCandidate, provider: 'Resend' };
        }
      } catch (error: any) {
        const catchErr = error?.message || String(error);
        console.error(`[Resend Exception] Attempt with "${fromCandidate}" failed: ${catchErr}`);
        lastError = catchErr;
      }
    }

    console.error(`[Resend Error] All sender candidates failed for ${targetTo}. Last error: ${lastError}`);
    return {
      success: false,
      error: lastError || 'Failed to dispatch email via Resend',
      provider: 'Resend'
    };
  }

  // Fallback log if no email credentials configured in environment variables
  console.warn(`[Email Simulated Mode] RESEND_API_KEY is not set in environment variables. Simulated dispatch to ${targetTo}: "${options.subject}"`);
  return {
    success: false,
    simulated: true,
    error: 'RESEND_API_KEY environment variable is missing on the server. Please add RESEND_API_KEY in app Settings.'
  };
}
