import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  CreditCard,
  AlertCircle,
  Loader2,
  ShieldCheck,
  RefreshCw,
  ArrowLeft,
  ExternalLink,
  Download
} from 'lucide-react';

interface CustomOrderPayPageProps {
  orderId: string;
  onNavigateHome: () => void;
}

interface CustomPaySessionData {
  id: string;
  customerFirstName: string;
  customOrderName: string;
  description?: string | null;
  quantity?: number;
  unitPrice?: number;
  productSubtotal?: number;
  discountAmount?: number;
  deliveryCharges?: number;
  taxableAmount?: number;
  gstRate?: number;
  gstMode?: string;
  supplierState?: string;
  placeOfSupplyState?: string;
  cgstAmount?: number;
  sgstAmount?: number;
  igstAmount?: number;
  totalGstAmount?: number;
  finalPayableAmount?: number;
  amount: number;
  deliveryType: string;
  delhiveryEstimatedText?: string | null;
  paymentStatus: string;
  collection?: { received: number; request: number; balance: number;
    payments: Array<{ verifiedPaise: number; paidAt: string }> };
  expiresAt?: string | null;
  paidAt?: string | null;
  paymentLink?: string | null;
  isSimulated?: boolean;
  environment?: 'PRODUCTION' | 'SANDBOX';
  cashfreeOrderId?: string | null;
  paymentSessionId?: string | null;
  invoiceNumber?: string | null;
  guestInvoiceDownloadUrl?: string | null;
}

export const CustomOrderPayPage: React.FC<CustomOrderPayPageProps> = ({
  orderId,
  onNavigateHome
}) => {
  const [session, setSession] = useState<CustomPaySessionData | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isLaunching, setIsLaunching] = useState(false);
  const [isVerifying, setIsVerifying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const ensureCashfreeSdk = async (timeoutMs = 5000): Promise<boolean> => {
    if (typeof window === 'undefined') return false;
    if (typeof (window as any).Cashfree === 'function') return true;

    const existingScript = document.querySelector(
      'script[src*="sdk.cashfree.com/js/v3/cashfree.js"]'
    ) as HTMLScriptElement | null;

    return new Promise((resolve) => {
      let settled = false;
      const done = (ok: boolean) => {
        if (settled) return;
        settled = true;
        clearInterval(pollTimer);
        clearTimeout(timeoutTimer);
        resolve(ok);
      };

      const pollTimer = window.setInterval(() => {
        if (typeof (window as any).Cashfree === 'function') done(true);
      }, 40);

      const timeoutTimer = window.setTimeout(() => {
        done(typeof (window as any).Cashfree === 'function');
      }, timeoutMs);

      if (existingScript) {
        existingScript.addEventListener('load', () => done(typeof (window as any).Cashfree === 'function'), { once: true });
        existingScript.addEventListener('error', () => done(false), { once: true });
      } else {
        const script = document.createElement('script');
        script.src = 'https://sdk.cashfree.com/js/v3/cashfree.js';
        script.async = true;
        script.onload = () => done(typeof (window as any).Cashfree === 'function');
        script.onerror = () => done(false);
        document.head.appendChild(script);
      }
    });
  };

  const access = new URLSearchParams(window.location.search).get('access') || '';
  const loadSession = async () => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/custom-orders/${encodeURIComponent(orderId)}/checkout-session?_t=${Date.now()}`, {
        headers: { 'X-Checkout-Access': access }, cache: 'no-store'
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (!access && res.status === 404) {
          throw new Error('Using an older link? Sign in with the verified email on the order and reopen this link, or ask NEXRA 3D to resend the link for this same order. Do not place another order.');
        }
        throw new Error(data.error || 'Unable to load payment details.');
      }
      setSession(data);
    } catch (err: any) {
      setError(err.message || 'Unable to load payment details.');
    } finally {
      setIsLoading(false);
    }
  };

  const verifyPayment = async (silent = false) => {
    if (!silent) setIsVerifying(true);
    try {
      const res = await fetch(`/api/custom-orders/${encodeURIComponent(orderId)}/verify-payment`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Checkout-Access': access }
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && session?.collection) {
        await loadSession();
        if (!silent) setStatusMessage(data.isPaid ? 'Fully paid' : 'Verified payment history refreshed.');
        return;
      }
      if (res.ok && data.isPaid) {
        setSession((prev) =>
          prev
            ? {
                ...prev,
                paymentStatus: 'PAID',
                paidAt: data.paidAt || new Date().toISOString(),
                invoiceNumber: data.invoiceNumber || prev.invoiceNumber || null,
                guestInvoiceDownloadUrl: data.guestInvoiceDownloadUrl || prev.guestInvoiceDownloadUrl || null
              }
            : prev
        );
        setStatusMessage('Payment confirmed via Cashfree!');
      } else if (!silent) {
        setStatusMessage('Payment not credited yet. Complete payment in Cashfree or retry checking.');
      }
    } catch {
      if (!silent) setStatusMessage('Unable to verify payment status right now.');
    } finally {
      if (!silent) setIsVerifying(false);
    }
  };

  useEffect(() => {
    if (orderId) {
      loadSession();
    }
  }, [orderId]);

  const handlePayNow = async () => {
    if (!session) return;
    setError(null);
    setStatusMessage(null);

    if (session.paymentSessionId) {
      setIsLaunching(true);
      try {
        const sdkLoaded = await ensureCashfreeSdk();
        if (!sdkLoaded || typeof (window as any).Cashfree !== 'function') {
          throw new Error('Could not load Cashfree Checkout SDK. Please refresh and try again.');
        }

        const cashfree = (window as any).Cashfree({
          mode: session.environment === 'PRODUCTION' ? 'production' : 'sandbox'
        });
        const result = await cashfree.checkout({
          paymentSessionId: session.paymentSessionId,
          redirectTarget: '_modal'
        });

        if (result?.error) {
          setError(result.error.message || 'Payment window closed before completion.');
        } else {
          await verifyPayment(false);
        }
      } catch (err: any) {
        setError(err.message || 'Failed to launch Cashfree Checkout.');
      } finally {
        setIsLaunching(false);
      }
      return;
    }

    if (session.paymentLink && /^https?:\/\//i.test(session.paymentLink)) {
      window.location.href = session.paymentLink;
    } else if (session.paymentLink && /^upi:\/\//i.test(session.paymentLink)) {
      window.location.href = session.paymentLink;
    } else {
      setError('Cashfree payment session is unavailable for this order. Please contact NEXRA 3D support.');
    }
  };

  const isExpired =
    session?.paymentStatus === 'EXPIRED' ||
    Boolean(
      session?.paymentStatus === 'AWAITING_PAYMENT' &&
        session?.expiresAt &&
        new Date(session.expiresAt).getTime() <= Date.now()
    );

  return (
    <main className="min-h-[70vh] max-w-lg mx-auto px-4 py-12 flex flex-col justify-center">
      <div className="bg-white border border-slate-200 rounded-3xl shadow-xl overflow-hidden">
        <div className="bg-slate-900 text-white px-6 py-5 flex items-center justify-between">
          <div>
            <p className="text-[11px] uppercase tracking-wider text-indigo-300 font-bold">
              NEXRA 3D Custom Order Checkout
            </p>
            <h1 className="text-lg font-extrabold font-mono mt-0.5">{orderId}</h1>
          </div>
          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/20 border border-emerald-400/30 text-emerald-300 text-[11px] font-semibold">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Cashfree Secure</span>
          </div>
        </div>

        <div className="p-6 space-y-5">
          {isLoading ? (
            <div className="py-12 flex flex-col items-center justify-center text-slate-500 space-y-2">
              <Loader2 className="w-7 h-7 animate-spin text-indigo-600" />
              <span className="text-xs font-medium">Loading secure Cashfree payment session...</span>
            </div>
          ) : error && !session ? (
            <div className="bg-rose-50 border border-rose-200 text-rose-800 rounded-2xl p-4 flex items-start gap-2.5 text-xs">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <div>
                <p className="font-bold">Order Unavailable</p>
                <p className="mt-0.5">{error}</p>
              </div>
            </div>
          ) : session ? (
            <>
              <div className="text-center space-y-1">
                <p className="text-xs text-slate-500">
                  Prepared for <strong className="text-slate-800">{session.customerFirstName}</strong>
                </p>
                <div className="text-4xl font-black text-slate-900">
                  ₹{Number(session.finalPayableAmount ?? session.amount).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </div>
                <p className="text-xs text-slate-700 font-semibold">{session.customOrderName}</p>
                <p className="text-[11px] text-slate-500">
                  {session.deliveryType === 'HOME_DELIVERY' ? 'Home Delivery (Delhivery)' : 'Store Pickup (Pragati Nagar Studio)'}
                  {session.delhiveryEstimatedText ? ` • ${session.delhiveryEstimatedText}` : ''}
                </p>
                {session.collection && <div className="rounded-xl bg-indigo-50 p-3 text-sm space-y-1">
                  <p>Original order value shown above</p>
                  {session.collection.payments.map((p, i) => <p key={i}>
                    {new Date(p.paidAt).toLocaleDateString('en-IN')} · Received ₹{(p.verifiedPaise / 100).toFixed(2)}
                  </p>)}
                  <p>Total received ₹{(session.collection.received / 100).toFixed(2)}</p>
                  <p>Outstanding ₹{(session.collection.balance / 100).toFixed(2)}</p>
                  <strong>Current request ₹{(session.collection.request / 100).toFixed(2)}</strong>
                </div>}
                {session.expiresAt && (session.collection ? session.collection.request > 0 : session.paymentStatus === 'AWAITING_PAYMENT') && (
                  <p className="text-[11px] text-amber-700 font-semibold">
                    1-Hour QR Validity • Expires at {new Date(session.expiresAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}
                  </p>
                )}
              </div>

              {(Number(session.totalGstAmount || 0) > 0 || Number(session.deliveryCharges || 0) > 0 || Number(session.discountAmount || 0) > 0) && (
                <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3.5 text-xs space-y-1.5">
                  <div className="flex justify-between text-slate-600">
                    <span>Product Subtotal {session.quantity && session.quantity > 1 ? `(Qty ${session.quantity})` : ''}</span>
                    <span className="font-semibold text-slate-900">₹{Number(session.productSubtotal ?? session.amount).toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
                  </div>
                  {Number(session.discountAmount || 0) > 0 && (
                    <div className="flex justify-between text-emerald-700">
                      <span>Discount</span>
                      <span>-₹{Number(session.discountAmount).toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
                    </div>
                  )}
                  <div className="flex justify-between text-slate-600">
                    <span>Delivery Charges</span>
                    <span className="font-semibold text-slate-900">
                      {Number(session.deliveryCharges || 0) === 0 ? '₹0.00' : `₹${Number(session.deliveryCharges).toLocaleString('en-IN', { minimumFractionDigits: 2 })}`}
                    </span>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <span>Taxable Amount</span>
                    <span>₹{Number(session.taxableAmount ?? session.amount).toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
                  </div>
                  {Number(session.cgstAmount || 0) > 0 || Number(session.sgstAmount || 0) > 0 ? (
                    <>
                      <div className="flex justify-between text-slate-600">
                        <span>CGST</span>
                        <span>₹{Number(session.cgstAmount).toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
                      </div>
                      <div className="flex justify-between text-slate-600">
                        <span>SGST</span>
                        <span>₹{Number(session.sgstAmount).toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
                      </div>
                    </>
                  ) : Number(session.igstAmount || 0) > 0 ? (
                    <div className="flex justify-between text-slate-600">
                      <span>IGST</span>
                      <span>₹{Number(session.igstAmount).toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
                    </div>
                  ) : null}
                  <div className="flex justify-between font-bold text-slate-800 pt-1 border-t border-slate-200">
                    <span>Total GST ({session.gstRate ?? 0}% • {session.placeOfSupplyState || 'Telangana'})</span>
                    <span>₹{Number(session.totalGstAmount || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
                  </div>
                </div>
              )}

              {session.paymentStatus === 'PAID' ? (
                <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-5 text-center space-y-2.5">
                  <CheckCircle2 className="w-10 h-10 text-emerald-600 mx-auto" />
                  <h2 className="text-base font-extrabold text-emerald-900">Payment Received</h2>
                  <p className="text-xs text-emerald-700">
                    Thank you! Your custom 3D printing order has been confirmed.
                    {session.paidAt
                      ? ` Settled on ${new Date(session.paidAt).toLocaleDateString('en-IN')}.`
                      : ''}
                  </p>
                  {session.guestInvoiceDownloadUrl && (
                    <a
                      href={session.guestInvoiceDownloadUrl}
                      className="inline-flex items-center gap-1.5 mt-1 px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold transition-colors"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Download {session.invoiceNumber ? `Invoice (${session.invoiceNumber})` : 'Invoice PDF'}</span>
                    </a>
                  )}
                </div>
              ) : session.collection && !session.collection.request && session.paymentStatus !== 'CANCELLED' ? (
                <p className="text-center text-sm">No active payment request. Please contact NEXRA 3D for a new QR.</p>
              ) : session.paymentStatus === 'CANCELLED' || isExpired ? (
                <div className="bg-rose-50 border border-rose-200 rounded-2xl p-4 text-center space-y-1.5">
                  <Clock className="w-8 h-8 text-rose-500 mx-auto" />
                  <h2 className="text-sm font-bold text-rose-900">
                    {session.paymentStatus === 'CANCELLED' ? 'Payment Link Cancelled' : 'Payment Link Expired'}
                  </h2>
                  <p className="text-xs text-rose-700">
                    Please contact NEXRA 3D for an updated payment QR / link.
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {error && (
                    <div className="bg-rose-50 border border-rose-200 text-rose-800 rounded-xl p-3 text-xs flex items-start gap-2">
                      <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                      <span>{error}</span>
                    </div>
                  )}

                  {statusMessage && (
                    <div className="bg-indigo-50 border border-indigo-200 text-indigo-800 rounded-xl p-3 text-xs">
                      {statusMessage}
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={handlePayNow}
                    disabled={isLaunching}
                    className="w-full bg-indigo-600 hover:bg-indigo-700 text-white font-bold py-3.5 px-4 rounded-xl transition-colors flex items-center justify-center gap-2 cursor-pointer shadow-sm disabled:opacity-50 text-sm"
                  >
                    {isLaunching ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Opening Cashfree Checkout...</span>
                      </>
                    ) : (
                      <>
                        <CreditCard className="w-4 h-4" />
                        <span>Pay ₹{Number(session.collection ? session.collection.request / 100 : session.amount).toLocaleString('en-IN')} with Cashfree</span>
                        {!session.paymentSessionId && <ExternalLink className="w-4 h-4" />}
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => verifyPayment(false)}
                    disabled={isVerifying}
                    className="w-full bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold py-2.5 px-4 rounded-xl transition-colors flex items-center justify-center gap-1.5 cursor-pointer text-xs"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isVerifying ? 'animate-spin' : ''}`} />
                    <span>{isVerifying ? 'Checking Cashfree Status...' : 'Already Paid? Verify Payment'}</span>
                  </button>
                </div>
              )}
            </>
          ) : null}

          <div className="pt-3 border-t border-slate-100 flex justify-center">
            <button
              type="button"
              onClick={onNavigateHome}
              className="text-xs text-slate-500 hover:text-slate-900 font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back to NEXRA 3D Store</span>
            </button>
          </div>
        </div>
      </div>
    </main>
  );
};
