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
  Download,
  FileText,
  Package,
  Receipt
} from 'lucide-react';

interface CustomOrderPayPageProps {
  orderId: string;
  onNavigateHome: () => void;
}

interface PublicPaymentEntry {
  id: string;
  purpose: string;
  requestedAmount: number;
  receivedAmount: number;
  refundAmount?: number;
  status: string;
  paymentMethod?: string | null;
  paymentProvider?: string;
  transactionReference?: string | null;
  receiptNumber?: string | null;
  receiptDownloadUrl?: string | null;
  verifiedAt?: string | null;
  expiresAt?: string | null;
  createdAt?: string | null;
}

interface CustomPaySummary {
  paymentCollectionType: 'FULL' | 'ADVANCE';
  advancePercentage?: number | null;
  totalOrderAmount: number;
  requestedAdvanceAmount?: number | null;
  advanceReceivedAmount: number;
  totalReceivedAmount: number;
  totalRefundedAmount: number;
  netReceivedAmount: number;
  outstandingBalance: number;
  fullyPaidAt?: string | null;
  manufacturingStatus: string;
  hasActivePaymentLink: boolean;
  activePaymentAttempt?: {
    id: string;
    purpose: string;
    requestedAmount: number;
    status: string;
    paymentLink?: string | null;
    qrImageUrl?: string | null;
    expiresAt?: string | null;
    isSimulated?: boolean;
  } | null;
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
  payableNowAmount?: number;
  paymentSummary?: CustomPaySummary;
  payments?: PublicPaymentEntry[];
  manufacturingStatus?: string;
  deliveryType: string;
  delhiveryEstimatedText?: string | null;
  paymentStatus: string;
  expiresAt?: string | null;
  paidAt?: string | null;
  fullyPaidAt?: string | null;
  paymentLink?: string | null;
  qrImageUrl?: string | null;
  isSimulated?: boolean;
  environment?: 'PRODUCTION' | 'SANDBOX';
  cashfreeOrderId?: string | null;
  paymentSessionId?: string | null;
  invoiceNumber?: string | null;
  guestInvoiceDownloadUrl?: string | null;
}

function fmtInr(n?: number | null): string {
  return `₹${Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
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

  const loadSession = async () => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/custom-orders/${encodeURIComponent(orderId)}/checkout-session?_t=${Date.now()}`, {
        cache: 'no-store'
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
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
        headers: { 'Content-Type': 'application/json' }
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && (data.isPaid || data.attemptPaid)) {
        setStatusMessage(
          data.isPaid
            ? 'Full payment confirmed via Cashfree!'
            : `Payment verified! Updated order status: ${String(data.paymentStatus || 'PARTIALLY_PAID').replace(/_/g, ' ')}.`
        );
        await loadSession();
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

    if (session.paymentLink && /^(https?:|upi:)/i.test(session.paymentLink)) {
      window.location.href = session.paymentLink;
    } else {
      setError('No active Cashfree payment link is available right now. Please contact NEXRA 3D support.');
    }
  };

  const summary = session?.paymentSummary;
  const totalOrderAmt = summary?.totalOrderAmount ?? Number(session?.finalPayableAmount ?? session?.amount ?? 0);
  const netReceived = summary?.netReceivedAmount ?? (session?.paymentStatus === 'PAID' ? totalOrderAmt : 0);
  const outstanding = summary?.outstandingBalance ?? Math.max(0, totalOrderAmt - netReceived);
  const activeAttempt = summary?.activePaymentAttempt || null;
  const payableNow = activeAttempt ? activeAttempt.requestedAmount : Number(session?.payableNowAmount ?? outstanding);
  const verifiedPayments = (session?.payments || []).filter((p) => p.status === 'SUCCESS');

  const isExpired =
    session?.paymentStatus === 'EXPIRED' ||
    Boolean(
      session?.paymentStatus === 'AWAITING_PAYMENT' &&
        !activeAttempt &&
        session?.expiresAt &&
        new Date(session.expiresAt).getTime() <= Date.now()
    );

  const isPartial = session?.paymentStatus === 'PARTIALLY_PAID' || (netReceived > 0 && outstanding > 0.005);
  const canPayNow =
    session?.paymentStatus !== 'PAID' &&
    session?.paymentStatus !== 'CANCELLED' &&
    outstanding > 0.005 &&
    Boolean(session?.paymentSessionId || activeAttempt?.paymentLink || session?.paymentLink);

  const activePurposeLabel = activeAttempt
    ? activeAttempt.purpose === 'ADVANCE'
      ? 'Advance Payment Payable'
      : activeAttempt.purpose === 'BALANCE'
      ? 'Remaining Balance Payable'
      : activeAttempt.purpose === 'INSTALLMENT'
      ? 'Installment Payable'
      : 'Amount Payable Now'
    : isPartial
    ? 'Remaining Balance Due'
    : 'Total Payable';

  return (
    <main className="min-h-[70vh] max-w-xl mx-auto px-4 py-10 flex flex-col justify-center">
      <div className="bg-white border border-slate-200 rounded-3xl shadow-xl overflow-hidden">
        <div className="bg-slate-900 text-white px-6 py-5 flex items-center justify-between">
          <div>
            <p className="text-[11px] uppercase tracking-wider text-indigo-300 font-bold">
              NEXRA 3D Custom Order Tracker &amp; Payment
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
              <span className="text-xs font-medium">Loading order &amp; payment details...</span>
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
                <p className="text-[11px] uppercase tracking-wider font-bold text-indigo-700">
                  {session.paymentStatus === 'PAID' ? 'Order Fully Paid' : activePurposeLabel}
                </p>
                <div className="text-4xl font-black text-slate-900">
                  {fmtInr(session.paymentStatus === 'PAID' ? totalOrderAmt : payableNow || outstanding)}
                </div>
                <p className="text-xs text-slate-700 font-semibold">{session.customOrderName}</p>
                <p className="text-[11px] text-slate-500 flex items-center justify-center gap-2 flex-wrap">
                  <span>
                    {session.deliveryType === 'HOME_DELIVERY' ? 'Home Delivery (Delhivery)' : 'Store Pickup (Pragati Nagar Studio)'}
                    {session.delhiveryEstimatedText ? ` • ${session.delhiveryEstimatedText}` : ''}
                  </span>
                </p>
                <div className="pt-1 flex items-center justify-center gap-2 flex-wrap">
                  <span
                    className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                      session.paymentStatus === 'PAID'
                        ? 'bg-emerald-100 text-emerald-800'
                        : session.paymentStatus === 'PARTIALLY_PAID'
                        ? 'bg-sky-100 text-sky-800'
                        : session.paymentStatus === 'CANCELLED'
                        ? 'bg-rose-100 text-rose-800'
                        : 'bg-amber-100 text-amber-800'
                    }`}
                  >
                    {String(session.paymentStatus || '').replace(/_/g, ' ')}
                  </span>
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-slate-100 text-slate-700">
                    <Package className="w-3 h-3" />
                    {String(session.manufacturingStatus || 'NOT_STARTED').replace(/_/g, ' ')}
                  </span>
                </div>
                {activeAttempt?.expiresAt && canPayNow && (
                  <p className="text-[11px] text-amber-700 font-semibold pt-1">
                    Active link expires at {new Date(activeAttempt.expiresAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}
                  </p>
                )}
              </div>

              {/* Financial Overview Box */}
              <div className="grid grid-cols-3 gap-2 text-center bg-slate-50 border border-slate-200 rounded-2xl p-3">
                <div>
                  <p className="text-[10px] uppercase tracking-wider text-slate-500 font-bold">Order Total</p>
                  <p className="text-sm font-black text-slate-900 mt-0.5">{fmtInr(totalOrderAmt)}</p>
                </div>
                <div>
                  <p className="text-[10px] uppercase tracking-wider text-emerald-700 font-bold">Paid to Date</p>
                  <p className="text-sm font-black text-emerald-700 mt-0.5">{fmtInr(netReceived)}</p>
                </div>
                <div>
                  <p className="text-[10px] uppercase tracking-wider text-amber-700 font-bold">Balance Due</p>
                  <p className="text-sm font-black text-amber-700 mt-0.5">{fmtInr(outstanding)}</p>
                </div>
              </div>

              {/* Tax Breakdown */}
              {(Number(session.totalGstAmount || 0) > 0 || Number(session.deliveryCharges || 0) > 0 || Number(session.discountAmount || 0) > 0) && (
                <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3.5 text-xs space-y-1.5">
                  <div className="flex justify-between text-slate-600">
                    <span>Product Subtotal {session.quantity && session.quantity > 1 ? `(Qty ${session.quantity})` : ''}</span>
                    <span className="font-semibold text-slate-900">{fmtInr(session.productSubtotal ?? totalOrderAmt)}</span>
                  </div>
                  {Number(session.discountAmount || 0) > 0 && (
                    <div className="flex justify-between text-emerald-700">
                      <span>Discount</span>
                      <span>-{fmtInr(session.discountAmount)}</span>
                    </div>
                  )}
                  <div className="flex justify-between text-slate-600">
                    <span>Delivery Charges</span>
                    <span className="font-semibold text-slate-900">{fmtInr(session.deliveryCharges || 0)}</span>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <span>Taxable Value</span>
                    <span>{fmtInr(session.taxableAmount ?? totalOrderAmt)}</span>
                  </div>
                  {Number(session.cgstAmount || 0) > 0 || Number(session.sgstAmount || 0) > 0 ? (
                    <>
                      <div className="flex justify-between text-slate-600"><span>CGST</span><span>{fmtInr(session.cgstAmount)}</span></div>
                      <div className="flex justify-between text-slate-600"><span>SGST</span><span>{fmtInr(session.sgstAmount)}</span></div>
                    </>
                  ) : Number(session.igstAmount || 0) > 0 ? (
                    <div className="flex justify-between text-slate-600"><span>IGST</span><span>{fmtInr(session.igstAmount)}</span></div>
                  ) : null}
                  <div className="flex justify-between font-bold text-slate-800 pt-1 border-t border-slate-200">
                    <span>Total GST ({session.gstRate ?? 0}% • {session.placeOfSupplyState || 'Telangana'})</span>
                    <span>{fmtInr(session.totalGstAmount || 0)}</span>
                  </div>
                </div>
              )}

              {/* Payment History & Receipts */}
              {verifiedPayments.length > 0 && (
                <div className="border border-slate-200 rounded-2xl overflow-hidden">
                  <div className="bg-slate-100 px-3.5 py-2 flex items-center gap-1.5 text-[11px] font-bold text-slate-700 uppercase tracking-wider">
                    <Receipt className="w-3.5 h-3.5 text-slate-500" />
                    <span>Payment History ({verifiedPayments.length})</span>
                  </div>
                  <div className="divide-y divide-slate-100 text-xs">
                    {verifiedPayments.map((p) => (
                      <div key={p.id} className="px-3.5 py-2.5 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="font-bold text-slate-900">
                            {p.purpose} • {fmtInr(p.receivedAmount)}
                          </p>
                          <p className="text-[11px] text-slate-500 truncate">
                            {p.verifiedAt ? new Date(p.verifiedAt).toLocaleDateString('en-IN') : '-'}
                            {p.paymentMethod ? ` • ${p.paymentMethod}` : ''}
                            {p.receiptNumber ? ` • ${p.receiptNumber}` : ''}
                          </p>
                        </div>
                        {p.receiptDownloadUrl && (
                          <a
                            href={p.receiptDownloadUrl}
                            className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-[11px] font-semibold"
                            title="Payment Acknowledgement (Not a Tax Invoice)"
                          >
                            <FileText className="w-3 h-3" />
                            <span>Receipt</span>
                          </a>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Action Section */}
              {session.paymentStatus === 'PAID' ? (
                <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-5 text-center space-y-2.5">
                  <CheckCircle2 className="w-10 h-10 text-emerald-600 mx-auto" />
                  <h2 className="text-base font-extrabold text-emerald-900">Order Fully Paid</h2>
                  <p className="text-xs text-emerald-700">
                    Thank you! All payments have been verified.
                    {session.fullyPaidAt || session.paidAt
                      ? ` Completed on ${new Date(session.fullyPaidAt || session.paidAt!).toLocaleDateString('en-IN')}.`
                      : ''}
                  </p>
                  {session.guestInvoiceDownloadUrl && (
                    <a
                      href={session.guestInvoiceDownloadUrl}
                      className="inline-flex items-center gap-1.5 mt-1 px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold transition-colors"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Download Final Invoice {session.invoiceNumber ? `(${session.invoiceNumber})` : 'PDF'}</span>
                    </a>
                  )}
                </div>
              ) : (
                <div className="space-y-3">
                  {isPartial && (
                    <div className="bg-sky-50 border border-sky-200 text-sky-900 rounded-2xl p-3.5 text-xs">
                      <p className="font-bold">Advance Received — Balance Pending</p>
                      <p className="mt-0.5 text-sky-800">
                        We have received <strong>{fmtInr(netReceived)}</strong>. Remaining balance: <strong>{fmtInr(outstanding)}</strong>.
                        {session.guestInvoiceDownloadUrl ? ' A statutory invoice has already been issued below.' : ' Your final tax invoice will be issued once the remaining balance is completed.'}
                      </p>
                      {session.guestInvoiceDownloadUrl && (
                        <a
                          href={session.guestInvoiceDownloadUrl}
                          className="inline-flex items-center gap-1.5 mt-2 px-3 py-1.5 rounded-lg bg-sky-700 text-white text-[11px] font-bold"
                        >
                          <Download className="w-3 h-3" />
                          <span>Download Invoice {session.invoiceNumber || ''}</span>
                        </a>
                      )}
                    </div>
                  )}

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

                  {canPayNow ? (
                    <>
                      {activeAttempt?.qrImageUrl && (
                        <div className="flex flex-col items-center p-4 bg-white border border-slate-200 rounded-2xl">
                          <img
                            src={activeAttempt.qrImageUrl}
                            alt="Cashfree Payment QR"
                            className="w-44 h-44 object-contain"
                          />
                          <p className="text-[11px] text-slate-500 mt-1">
                            Scan with any UPI app to pay {fmtInr(payableNow)}
                          </p>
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
                            <span>
                              {isPartial ? `Pay Remaining Balance (${fmtInr(payableNow)})` : `Pay ${fmtInr(payableNow)} with Cashfree`}
                            </span>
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
                    </>
                  ) : session.paymentStatus === 'CANCELLED' || isExpired ? (
                    <div className="bg-rose-50 border border-rose-200 rounded-2xl p-4 text-center space-y-1.5">
                      <Clock className="w-8 h-8 text-rose-500 mx-auto" />
                      <h2 className="text-sm font-bold text-rose-900">
                        {session.paymentStatus === 'CANCELLED' ? 'Order Cancelled' : 'Payment Link Expired'}
                      </h2>
                      <p className="text-xs text-rose-700">
                        Please contact NEXRA 3D to generate a fresh payment QR / link.
                      </p>
                    </div>
                  ) : (
                    <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 text-center text-xs text-amber-800">
                      No active balance payment link is currently open. NEXRA 3D will send you a fresh Cashfree payment link when your order is ready for balance payment.
                    </div>
                  )}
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
