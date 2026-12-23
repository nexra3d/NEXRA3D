import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  FileText,
  Download,
  Mail,
  MessageSquare,
  Plus,
  RefreshCw,
  Search,
  CheckCircle2,
  AlertCircle,
  Settings,
  Table2,
  RotateCcw,
  Trash2,
  Pencil,
  ShieldCheck,
  FileSpreadsheet,
  X,
  Link2,
  ShieldOff,
  Ban,
  Activity,
  Copy,
  Eye,
  Printer,
  Hash
} from 'lucide-react';
import { INDIAN_STATES } from '../lib/pincode';

interface AdminInvoicesTabProps {
  getAuthHeaders: (extra?: Record<string, string>) => Record<string, string>;
}

type SubTab = 'invoices' | 'credit-notes' | 'hsn-sac' | 'settings' | 'reports' | 'jobs';

const DOC_TYPE_LABELS: Record<string, string> = {
  TAX_INVOICE: 'GST Tax Invoice',
  BILL_OF_SUPPLY: 'Bill of Supply',
  COMMERCIAL_INVOICE: 'Commercial Invoice',
  INVOICE_CUM_BILL_OF_SUPPLY: 'Invoice-cum-Bill of Supply'
};

export const AdminInvoicesTab: React.FC<AdminInvoicesTabProps> = ({ getAuthHeaders }) => {
  const [subTab, setSubTab] = useState<SubTab>('invoices');
  const [toast, setToast] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const showToast = (type: 'success' | 'error', text: string) => {
    setToast({ type, text });
    window.setTimeout(() => setToast((prev) => (prev?.text === text ? null : prev)), 5000);
  };

  // Invoices state
  const [invoices, setInvoices] = useState<any[]>([]);
  const [loadingInvoices, setLoadingInvoices] = useState(false);
  const [invSearch, setInvSearch] = useState('');
  const [invSupplyFilter, setInvSupplyFilter] = useState('ALL');
  const [invStatusFilter, setInvStatusFilter] = useState('ALL');
  const [invSourceFilter, setInvSourceFilter] = useState('ALL');
  const [manualGenOrderId, setManualGenOrderId] = useState('');
  const [manualGenType, setManualGenType] = useState<'ORDER' | 'CUSTOM_ORDER'>('ORDER');
  const [manualGenerating, setManualGenerating] = useState(false);
  const [guestLinkBanner, setGuestLinkBanner] = useState<{ invoiceNumber: string; url: string; expiresAt: string } | null>(null);
  const [voidModalInvoice, setVoidModalInvoice] = useState<any | null>(null);
  const [voidReason, setVoidReason] = useState('');
  const [voidSubmitting, setVoidSubmitting] = useState(false);

  // Invoice PDF Preview Modal state
  const previewIframeRef = useRef<HTMLIFrameElement | null>(null);
  const [previewModal, setPreviewModal] = useState<{
    invoice: any;
    blobUrl: string | null;
    loading: boolean;
    error: string | null;
  } | null>(null);

  // Credit Note Modal state
  const [creditModalInvoice, setCreditModalInvoice] = useState<any | null>(null);
  const [cnType, setCnType] = useState<'GST_CREDIT_NOTE' | 'COMMERCIAL_CREDIT_NOTE'>('GST_CREDIT_NOTE');
  const [cnReason, setCnReason] = useState('REFUND');
  const [cnReasonDetails, setCnReasonDetails] = useState('');
  const [cnRefundAmount, setCnRefundAmount] = useState('');
  const [cnRefundReference, setCnRefundReference] = useState('');
  const [cnItemQuantities, setCnItemQuantities] = useState<Record<string, string>>({});
  const [cnSubmitting, setCnSubmitting] = useState(false);

  // Credit Notes list state
  const [creditNotes, setCreditNotes] = useState<any[]>([]);
  const [loadingCn, setLoadingCn] = useState(false);

  // HSN/SAC state
  const [hsnItems, setHsnItems] = useState<any[]>([]);
  const [missingHsnReport, setMissingHsnReport] = useState<any | null>(null);
  const [loadingHsn, setLoadingHsn] = useState(false);
  const [hsnFormOpen, setHsnFormOpen] = useState(false);
  const [editingHsnId, setEditingHsnId] = useState<string | null>(null);
  const [hsnCode, setHsnCode] = useState('');
  const [hsnType, setHsnType] = useState<'HSN' | 'SAC'>('HSN');
  const [hsnDesc, setHsnDesc] = useState('');
  const [hsnRate, setHsnRate] = useState('');
  const [hsnCess, setHsnCess] = useState('0');
  const [hsnUnit, setHsnUnit] = useState('NOS');
  const [hsnSourceRef, setHsnSourceRef] = useState('');
  const [hsnEffectiveFrom, setHsnEffectiveFrom] = useState('');
  const [hsnEffectiveTo, setHsnEffectiveTo] = useState('');
  const [hsnApprovalStatus, setHsnApprovalStatus] = useState<'DRAFT' | 'APPROVED' | 'SUPERSEDED'>('APPROVED');
  const [hsnActive, setHsnActive] = useState(true);

  // Company GST Settings state
  const [settings, setSettings] = useState<any>({
    legalName: 'NEXRA 3D',
    tradeName: 'NEXRA 3D',
    registrationType: 'UNREGISTERED',
    gstin: '',
    pan: '',
    state: 'Telangana',
    stateCode: '36',
    addressLine1: '',
    addressLine2: '',
    city: 'Hyderabad',
    pincode: '500090',
    phone: '',
    email: '',
    website: 'https://nexra3d.in',
    bankName: '',
    bankAccountNumber: '',
    bankIfsc: '',
    bankBranch: '',
    upiId: '',
    invoicePrefix: 'N3D',
    creditNotePrefix: 'CN',
    invoiceStartSequence: 1,
    creditNoteStartSequence: 1,
    invoiceIssuanceTiming: 'ON_PAYMENT',
    defaultDeliverySacCode: '',
    shippingTaxTreatment: 'COMPOSITE_PRINCIPAL',
    defaultDeliveryGstRate: 0,
    defaultDeliveryPricingMode: 'INCLUSIVE',
    strictHsnEnforcement: false,
    aggregateAnnualTurnoverInr: '',
    eInvoiceApplicable: false,
    eInvoiceThresholdInr: 50000000,
    eWayBillThresholdInr: 50000,
    defaultGstMode: 'EXCLUSIVE',
    termsAndConditions: '',
    declarationText: '',
    authorizedSignatoryName: '',
    signatoryDesignation: '',
    defaultInvoiceNotes: 'Thanks for your business.',
    companyBannerTitle: '',
    signatoryCompanyLine: '',
    signatoryBrandLine: '',
    signatureImageUrl: ''
  });
  const [loadingSettings, setLoadingSettings] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [gstinVerifyResult, setGstinVerifyResult] = useState<{ valid: boolean; message: string } | null>(null);

  // Invoice sequence manager state
  const [seqOverview, setSeqOverview] = useState<any | null>(null);
  const [seqLoading, setSeqLoading] = useState(false);
  const [seqDocType, setSeqDocType] = useState<'INVOICE' | 'BILL_OF_SUPPLY' | 'COMMERCIAL_INVOICE' | 'CREDIT_NOTE'>('INVOICE');
  const [seqNextNumber, setSeqNextNumber] = useState('');
  const [seqPrefix, setSeqPrefix] = useState('');
  const [seqSaving, setSeqSaving] = useState(false);

  // Reports state
  const [reportView, setReportView] = useState<'sales-register' | 'hsn-summary' | 'b2b-b2c'>('sales-register');
  const [repFromDate, setRepFromDate] = useState('');
  const [repToDate, setRepToDate] = useState('');
  const [repFinancialYear, setRepFinancialYear] = useState('ALL');
  const [repSupplyType, setRepSupplyType] = useState('ALL');
  const [repSourceType, setRepSourceType] = useState('ALL');
  const [repDocumentType, setRepDocumentType] = useState('ALL');
  const [repIncludeVoid, setRepIncludeVoid] = useState(false);
  const [salesRegister, setSalesRegister] = useState<any | null>(null);
  const [hsnReport, setHsnReport] = useState<any | null>(null);
  const [splitReport, setSplitReport] = useState<any | null>(null);
  const [loadingReports, setLoadingReports] = useState(false);

  // Jobs & Audit state
  const [invoiceJobs, setInvoiceJobs] = useState<any[]>([]);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [loadingJobs, setLoadingJobs] = useState(false);
  const [jobActionBusy, setJobActionBusy] = useState(false);

  const downloadAuthenticatedFile = async (url: string, fallbackName: string) => {
    try {
      const res = await fetch(url, { headers: getAuthHeaders() });
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(errBody.error || `Download failed (${res.status})`);
      }
      const blob = await res.blob();
      const disp = res.headers.get('Content-Disposition') || '';
      const match = disp.match(/filename="?([^";]+)"?/i);
      const filename = match?.[1] || fallbackName;
      const objUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = objUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(objUrl), 2000);
      showToast('success', `Downloaded ${filename}`);
    } catch (e: any) {
      showToast('error', e?.message || 'Download failed');
    }
  };

  const toSafePdfFilename = (docNumber: string, fallback = 'invoice.pdf') => {
    const clean = String(docNumber || '').trim().replace(/[/\\:*?"<>|]+/g, '_').replace(/\s+/g, '_');
    return clean ? (clean.toLowerCase().endsWith('.pdf') ? clean : `${clean}.pdf`) : fallback;
  };

  const openInvoicePreview = async (inv: any) => {
    if (previewModal?.blobUrl) {
      URL.revokeObjectURL(previewModal.blobUrl);
    }
    setPreviewModal({ invoice: inv, blobUrl: null, loading: true, error: null });
    try {
      const res = await fetch(`/api/admin/invoices/${inv.id}/pdf?inline=1`, { headers: getAuthHeaders() });
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(errBody.error || `Preview failed (${res.status})`);
      }
      const blob = await res.blob();
      const blobUrl = URL.createObjectURL(blob);
      setPreviewModal({ invoice: inv, blobUrl, loading: false, error: null });
    } catch (e: any) {
      setPreviewModal({ invoice: inv, blobUrl: null, loading: false, error: e?.message || 'Failed to load PDF preview' });
    }
  };

  const closeInvoicePreview = () => {
    if (previewModal?.blobUrl) {
      URL.revokeObjectURL(previewModal.blobUrl);
    }
    setPreviewModal(null);
  };

  const handlePrintPreview = () => {
    const win = previewIframeRef.current?.contentWindow;
    if (win) {
      win.focus();
      win.print();
    } else if (previewModal?.blobUrl) {
      const a = document.createElement('a');
      a.href = previewModal.blobUrl;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.click();
    }
  };

  const fetchInvoices = useCallback(async () => {
    setLoadingInvoices(true);
    try {
      const q = new URLSearchParams();
      if (invSearch.trim()) q.set('search', invSearch.trim());
      if (invSupplyFilter !== 'ALL') q.set('supplyType', invSupplyFilter);
      if (invStatusFilter !== 'ALL') q.set('status', invStatusFilter);
      if (invSourceFilter !== 'ALL') q.set('sourceType', invSourceFilter);
      const res = await fetch(`/api/admin/invoices?${q.toString()}`, { headers: getAuthHeaders() });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load invoices');
      setInvoices(data.invoices || []);
    } catch (e: any) {
      showToast('error', e?.message || 'Failed to fetch invoices');
    } finally {
      setLoadingInvoices(false);
    }
  }, [invSearch, invSupplyFilter, invStatusFilter, invSourceFilter]);

  const fetchCreditNotes = useCallback(async () => {
    setLoadingCn(true);
    try {
      const res = await fetch('/api/admin/credit-notes', { headers: getAuthHeaders() });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load credit notes');
      setCreditNotes(data.creditNotes || []);
    } catch (e: any) {
      showToast('error', e?.message || 'Failed to load credit notes');
    } finally {
      setLoadingCn(false);
    }
  }, []);

  const fetchHsn = useCallback(async () => {
    setLoadingHsn(true);
    try {
      const [hsnRes, missingRes] = await Promise.all([
        fetch('/api/admin/hsn-sac', { headers: getAuthHeaders() }),
        fetch('/api/admin/gst-reports/missing-hsn', { headers: getAuthHeaders() })
      ]);
      const data = await hsnRes.json();
      if (!hsnRes.ok) throw new Error(data.error || 'Failed to load HSN/SAC master');
      setHsnItems(data.items || []);
      if (missingRes.ok) {
        setMissingHsnReport(await missingRes.json());
      }
    } catch (e: any) {
      showToast('error', e?.message || 'Failed to load HSN/SAC master');
    } finally {
      setLoadingHsn(false);
    }
  }, []);

  const fetchSettings = useCallback(async () => {
    setLoadingSettings(true);
    try {
      const res = await fetch('/api/admin/gst-settings', { headers: getAuthHeaders() });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load GST settings');
      if (data.settings) {
        setSettings((prev: any) => ({
          ...prev,
          ...Object.fromEntries(Object.entries(data.settings).map(([k, v]) => [k, v === null ? '' : v]))
        }));
      }
    } catch (e: any) {
      showToast('error', e?.message || 'Failed to load GST settings');
    } finally {
      setLoadingSettings(false);
    }
  }, []);

  const fetchSequences = useCallback(async () => {
    setSeqLoading(true);
    try {
      const res = await fetch('/api/admin/invoice-sequences', { headers: getAuthHeaders() });
      const data = await res.json();
      if (res.ok) {
        setSeqOverview(data);
        const current = data.sequences?.[seqDocType];
        if (current) {
          setSeqNextNumber(String(current.nextNumber ?? 1));
          setSeqPrefix(String(current.prefix ?? ''));
        }
      }
    } catch (e: any) {
      showToast('error', e?.message || 'Failed to load invoice sequences');
    } finally {
      setSeqLoading(false);
    }
  }, [seqDocType]);

  const handleSaveSequence = async () => {
    const parsed = Math.floor(Number(seqNextNumber));
    if (!Number.isFinite(parsed) || parsed < 1) {
      showToast('error', 'Next sequence number must be at least 1.');
      return;
    }
    setSeqSaving(true);
    try {
      const res = await fetch('/api/admin/invoice-sequences', {
        method: 'PUT',
        headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          docType: seqDocType,
          financialYear: seqOverview?.financialYear,
          nextSequenceNumber: parsed,
          prefix: seqPrefix.trim() || undefined
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to update sequence');
      showToast('success', `Next ${seqDocType} number set to ${data.previewNextNumber}.`);
      fetchSequences();
    } catch (err: any) {
      showToast('error', err?.message || 'Failed to update sequence');
    } finally {
      setSeqSaving(false);
    }
  };

  const handlePopulateReferenceDetails = () => {
    setSettings((prev: any) => ({
      ...prev,
      legalName: 'VL AEROSPACE PRIVATE LIMITED',
      tradeName: 'NEXRA 3D',
      registrationType: 'REGULAR',
      gstin: '36AAMCV9555G1ZO',
      state: 'Telangana',
      stateCode: '36',
      addressLine1: 'Flat No: 202, Floor No – 2, Plot No 271, Pragati Nagar Road, Pragati Nagar',
      city: 'Hyderabad',
      pincode: '500090',
      email: 'sales@vlaerospace.in',
      invoicePrefix: 'N3D',
      defaultInvoiceNotes: 'Thanks for your business.',
      companyBannerTitle: 'NEXRA 3D (A BRAND OF VL AEROSPACE PRIVATE LIMITED )',
      signatoryCompanyLine: 'For NEXRA 3D',
      signatoryBrandLine: '(A Brand of VL AEROSPACE PVT LTD)'
    }));
    setGstinVerifyResult(null);
    showToast('success', 'Populated reference invoice details into the form. Review and click Save to apply.');
  };

  const handleSignatureFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/jpg'].includes(file.type)) {
      showToast('error', 'Upload a PNG or JPG signature image.');
      return;
    }
    if (file.size > 512 * 1024) {
      showToast('error', 'Signature image must be under 512 KB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setSettings((prev: any) => ({ ...prev, signatureImageUrl: reader.result }));
      }
    };
    reader.readAsDataURL(file);
  };

  const fetchJobsAndAudit = useCallback(async () => {
    setLoadingJobs(true);
    try {
      const [jobsRes, auditRes] = await Promise.all([
        fetch('/api/admin/invoice-jobs', { headers: getAuthHeaders() }),
        fetch('/api/admin/invoice-audit-logs', { headers: getAuthHeaders() })
      ]);
      const [jd, ad] = await Promise.all([jobsRes.json(), auditRes.json()]);
      if (jobsRes.ok) setInvoiceJobs(jd.jobs || []);
      if (auditRes.ok) setAuditLogs(ad.logs || []);
    } catch (e: any) {
      showToast('error', e?.message || 'Failed to load invoice jobs & audit logs');
    } finally {
      setLoadingJobs(false);
    }
  }, []);

  const buildReportQuery = () => {
    const q = new URLSearchParams();
    if (repFromDate) q.set('fromDate', repFromDate);
    if (repToDate) q.set('toDate', repToDate);
    if (repFinancialYear !== 'ALL') q.set('financialYear', repFinancialYear);
    if (repSupplyType !== 'ALL') q.set('supplyType', repSupplyType);
    if (repSourceType !== 'ALL') q.set('sourceType', repSourceType);
    if (repDocumentType !== 'ALL') q.set('documentType', repDocumentType);
    if (repIncludeVoid) q.set('includeVoid', 'true');
    return q.toString();
  };

  const fetchReports = useCallback(async () => {
    setLoadingReports(true);
    try {
      const qs = buildReportQuery();
      const [srRes, hsnRes, spRes] = await Promise.all([
        fetch(`/api/admin/gst-reports/sales-register?${qs}`, { headers: getAuthHeaders() }),
        fetch(`/api/admin/gst-reports/hsn-summary?${qs}`, { headers: getAuthHeaders() }),
        fetch(`/api/admin/gst-reports/b2b-b2c?${qs}`, { headers: getAuthHeaders() })
      ]);
      const [sr, hs, sp] = await Promise.all([srRes.json(), hsnRes.json(), spRes.json()]);
      if (srRes.ok) setSalesRegister(sr);
      if (hsnRes.ok) setHsnReport(hs);
      if (spRes.ok) setSplitReport(sp);
    } catch (e: any) {
      showToast('error', e?.message || 'Failed to load GST reports');
    } finally {
      setLoadingReports(false);
    }
  }, [repFromDate, repToDate, repFinancialYear, repSupplyType, repSourceType, repDocumentType, repIncludeVoid]);

  useEffect(() => {
    if (subTab === 'invoices') fetchInvoices();
    else if (subTab === 'credit-notes') fetchCreditNotes();
    else if (subTab === 'hsn-sac') fetchHsn();
    else if (subTab === 'settings') { fetchSettings(); fetchSequences(); }
    else if (subTab === 'reports') fetchReports();
    else if (subTab === 'jobs') fetchJobsAndAudit();
  }, [subTab]);

  const handleManualGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    const id = manualGenOrderId.trim();
    if (!id) return;
    setManualGenerating(true);
    try {
      const url = manualGenType === 'CUSTOM_ORDER'
        ? `/api/admin/invoices/generate-for-custom-order/${encodeURIComponent(id)}`
        : `/api/admin/invoices/generate-for-order/${encodeURIComponent(id)}`;
      const res = await fetch(url, {
        method: 'POST',
        headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ sendNotifications: true })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Invoice generation failed');
      showToast('success', data.created ? `Issued invoice ${data.invoice?.invoiceNumber}` : `Invoice already exists: ${data.invoice?.invoiceNumber}`);
      setManualGenOrderId('');
      fetchInvoices();
    } catch (err: any) {
      showToast('error', err?.message || 'Failed to generate invoice');
    } finally {
      setManualGenerating(false);
    }
  };

  const handleResend = async (invoiceId: string, channel: 'email' | 'whatsapp') => {
    try {
      const res = await fetch(`/api/admin/invoices/${invoiceId}/resend-${channel}`, {
        method: 'POST',
        headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({})
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `Failed to resend ${channel}`);
      const status = data.result?.status || 'SENT';
      showToast(status === 'FAILED' ? 'error' : 'success', `Invoice ${channel}: ${status}${data.result?.error ? ` — ${data.result.error}` : ''}`);
      fetchInvoices();
    } catch (err: any) {
      showToast('error', err?.message || `Failed to resend ${channel}`);
    }
  };

  const handleGenerateGuestLink = async (inv: any) => {
    try {
      const res = await fetch(`/api/admin/invoices/${inv.id}/guest-link`, {
        method: 'POST',
        headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ ttlDays: 30, label: 'ADMIN_GENERATED' })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to create guest download link');
      setGuestLinkBanner({
        invoiceNumber: data.invoiceNumber || inv.invoiceNumber,
        url: data.downloadUrl,
        expiresAt: data.expiresAt
      });
      showToast('success', `Generated expiring guest link for ${inv.invoiceNumber}`);
    } catch (err: any) {
      showToast('error', err?.message || 'Failed to create guest link');
    }
  };

  const handleRevokeGuestTokens = async (inv: any) => {
    if (!window.confirm(`Revoke all active guest download links for ${inv.invoiceNumber}?`)) return;
    try {
      const res = await fetch(`/api/admin/invoices/${inv.id}/revoke-tokens`, {
        method: 'POST',
        headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ reason: 'Admin revoked guest links' })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to revoke guest links');
      showToast('success', `Revoked ${data.revokedCount ?? 0} link(s) for ${inv.invoiceNumber}`);
      if (guestLinkBanner?.invoiceNumber === inv.invoiceNumber) setGuestLinkBanner(null);
    } catch (err: any) {
      showToast('error', err?.message || 'Failed to revoke links');
    }
  };

  const handleVoidInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!voidModalInvoice || !voidReason.trim()) return;
    setVoidSubmitting(true);
    try {
      const res = await fetch(`/api/admin/invoices/${voidModalInvoice.id}/void`, {
        method: 'POST',
        headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ reason: voidReason.trim() })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to void invoice');
      showToast('success', `Voided invoice ${voidModalInvoice.invoiceNumber}. Number is permanently retired and guest links revoked.`);
      setVoidModalInvoice(null);
      setVoidReason('');
      fetchInvoices();
    } catch (err: any) {
      showToast('error', err?.message || 'Void invoice failed');
    } finally {
      setVoidSubmitting(false);
    }
  };

  const handleRetryJob = async (jobId: string) => {
    setJobActionBusy(true);
    try {
      const res = await fetch(`/api/admin/invoice-jobs/${jobId}/retry`, {
        method: 'POST',
        headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({})
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Retry failed');
      showToast('success', `Job retried (${data.status || 'OK'})`);
      fetchJobsAndAudit();
    } catch (err: any) {
      showToast('error', err?.message || 'Job retry failed');
    } finally {
      setJobActionBusy(false);
    }
  };

  const handleReconcileJobs = async () => {
    setJobActionBusy(true);
    try {
      const res = await fetch('/api/admin/invoice-jobs/reconcile', {
        method: 'POST',
        headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({})
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Reconciliation failed');
      showToast('success', `Reconciled: ${data.recoveredStaleLeases || 0} stale lease(s), ${data.enqueuedOrders || 0} order(s), ${data.enqueuedCustom || 0} custom order(s).`);
      fetchJobsAndAudit();
    } catch (err: any) {
      showToast('error', err?.message || 'Reconciliation failed');
    } finally {
      setJobActionBusy(false);
    }
  };

  const handleProcessDueJobs = async () => {
    setJobActionBusy(true);
    try {
      const res = await fetch('/api/admin/invoice-jobs/process', {
        method: 'POST',
        headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ limit: 20 })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Processing failed');
      const succeeded = Array.isArray(data.results) ? data.results.filter((r: any) => r.status === 'COMPLETED').length : 0;
      showToast('success', `Processed ${data.scanned ?? 0} due job(s) (${succeeded} succeeded).`);
      fetchJobsAndAudit();
    } catch (err: any) {
      showToast('error', err?.message || 'Processing failed');
    } finally {
      setJobActionBusy(false);
    }
  };

  const handleCreateCreditNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!creditModalInvoice) return;
    setCnSubmitting(true);
    try {
      const selectedItems = Object.entries(cnItemQuantities)
        .map(([invoiceItemId, qtyStr]) => ({ invoiceItemId, quantity: Number(qtyStr) }))
        .filter((entry) => Number.isFinite(entry.quantity) && entry.quantity > 0);
      const res = await fetch(`/api/admin/invoices/${creditModalInvoice.id}/credit-notes`, {
        method: 'POST',
        headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          creditNoteType: cnType,
          reason: cnReason,
          reasonDetails: cnReasonDetails.trim() || undefined,
          items: selectedItems.length > 0 ? selectedItems : undefined,
          refundAmount: selectedItems.length === 0 && cnRefundAmount.trim() !== '' ? Number(cnRefundAmount) : undefined,
          refundReference: cnRefundReference.trim() || undefined,
          sendEmail: true
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to issue credit note');
      showToast('success', `Credit Note ${data.creditNote?.creditNoteNumber} issued (${data.creditNote?.creditNoteType || cnType}).`);
      setCreditModalInvoice(null);
      setCnReasonDetails('');
      setCnRefundAmount('');
      setCnRefundReference('');
      setCnItemQuantities({});
      fetchInvoices();
      fetchCreditNotes();
    } catch (err: any) {
      showToast('error', err?.message || 'Credit note creation failed');
    } finally {
      setCnSubmitting(false);
    }
  };

  const handleSaveHsn = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const url = editingHsnId ? `/api/admin/hsn-sac/${editingHsnId}` : '/api/admin/hsn-sac';
      const method = editingHsnId ? 'PUT' : 'POST';
      const res = await fetch(url, {
        method,
        headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          code: hsnCode.trim(),
          codeType: hsnType,
          description: hsnDesc.trim(),
          gstRate: Number(hsnRate),
          cessRate: Number(hsnCess || 0),
          defaultUnit: hsnUnit.trim() || (hsnType === 'SAC' ? 'SER' : 'NOS'),
          sourceReference: hsnSourceRef.trim() || undefined,
          effectiveFrom: hsnEffectiveFrom || undefined,
          effectiveTo: hsnEffectiveTo || undefined,
          approvalStatus: hsnApprovalStatus,
          isActive: hsnActive
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to save HSN/SAC entry');
      showToast('success', editingHsnId ? 'HSN/SAC entry updated.' : 'HSN/SAC entry created.');
      setHsnFormOpen(false);
      setEditingHsnId(null);
      setHsnCode('');
      setHsnDesc('');
      setHsnRate('');
      setHsnCess('0');
      setHsnSourceRef('');
      setHsnEffectiveFrom('');
      setHsnEffectiveTo('');
      setHsnApprovalStatus('APPROVED');
      fetchHsn();
    } catch (err: any) {
      showToast('error', err?.message || 'Failed to save HSN/SAC code');
    }
  };

  const handleDeleteHsn = async (id: string) => {
    if (!window.confirm('Delete this HSN/SAC entry? Existing invoices keep their snapshot values.')) return;
    try {
      const res = await fetch(`/api/admin/hsn-sac/${id}`, {
        method: 'DELETE',
        headers: getAuthHeaders()
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to delete');
      showToast('success', 'HSN/SAC entry deleted.');
      fetchHsn();
    } catch (err: any) {
      showToast('error', err?.message || 'Failed to delete');
    }
  };

  const handleVerifyCompanyGstin = async () => {
    if (!String(settings.gstin || '').trim()) {
      setGstinVerifyResult({ valid: false, message: 'Enter a 15-character GSTIN to validate.' });
      return;
    }
    try {
      const res = await fetch('/api/gst/validate-gstin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ gstin: settings.gstin })
      });
      const data = await res.json();
      if (data.valid) {
        setGstinVerifyResult({ valid: true, message: `Valid GSTIN — ${data.stateName} (${data.stateCode}), PAN: ${data.pan}` });
        setSettings((p: any) => ({ ...p, state: data.stateName || p.state, stateCode: data.stateCode || p.stateCode, pan: data.pan || p.pan }));
      } else {
        setGstinVerifyResult({ valid: false, message: data.error || 'Invalid GSTIN' });
      }
    } catch (err: any) {
      setGstinVerifyResult({ valid: false, message: err?.message || 'Verification failed' });
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    try {
      const res = await fetch('/api/admin/gst-settings', {
        method: 'PUT',
        headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(settings)
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to save GST settings');
      showToast('success', 'Company GST & invoice settings saved.');
      setGstinVerifyResult(null);
      if (data.settings) {
        setSettings((prev: any) => ({
          ...prev,
          ...Object.fromEntries(Object.entries(data.settings).map(([k, v]) => [k, v === null ? '' : v]))
        }));
      }
    } catch (err: any) {
      showToast('error', err?.message || 'Failed to save GST settings');
    } finally {
      setSavingSettings(false);
    }
  };

  const fmtInr = (n: number | undefined | null) => `₹${Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  return (
    <div className="space-y-5">
      {/* Header & Toast */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-black text-slate-900 flex items-center gap-2">
            <FileText className="w-5 h-5 text-indigo-600" />
            GST Invoicing, HSN/SAC &amp; Compliance Reports
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Manage Tax Invoices, Credit Notes, HSN/SAC codes, B2B/B2C billing settings, and GSTR-ready CSV/Excel exports.
          </p>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {([
            ['invoices', 'Invoices', FileText],
            ['credit-notes', 'Credit Notes', RotateCcw],
            ['hsn-sac', 'HSN / SAC Master', Table2],
            ['settings', 'Company GST Settings', Settings],
            ['reports', 'GST Reports & Exports', FileSpreadsheet],
            ['jobs', 'Jobs & Audit', Activity]
          ] as Array<[SubTab, string, any]>).map(([key, label, Icon]) => (
            <button
              key={key}
              onClick={() => setSubTab(key)}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors ${
                subTab === key
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{label}</span>
            </button>
          ))}
        </div>
      </div>

      {toast && (
        <div
          className={`px-4 py-2.5 rounded-xl border text-xs font-bold flex items-center gap-2 ${
            toast.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-800'
          }`}
        >
          {toast.type === 'success' ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
          <span>{toast.text}</span>
        </div>
      )}

      {/* SUB-TAB 1: INVOICES */}
      {subTab === 'invoices' && (
        <div className="space-y-4">
          {/* Manual Generation Bar */}
          <form onSubmit={handleManualGenerate} className="bg-slate-50 border border-slate-200 rounded-2xl p-3 flex flex-wrap items-center gap-2">
            <span className="text-xs font-bold text-slate-700 mr-1">Manual Issue:</span>
            <select
              value={manualGenType}
              onChange={(e) => setManualGenType(e.target.value as 'ORDER' | 'CUSTOM_ORDER')}
              className="px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 bg-white"
            >
              <option value="ORDER">Storefront Order ID</option>
              <option value="CUSTOM_ORDER">Custom Order ID</option>
            </select>
            <input
              value={manualGenOrderId}
              onChange={(e) => setManualGenOrderId(e.target.value)}
              placeholder={manualGenType === 'ORDER' ? 'Paste Order ID...' : 'e.g. N3D-CO-0001-...'}
              className="flex-1 min-w-[180px] px-3 py-1.5 text-xs rounded-lg border border-slate-300 bg-white"
            />
            <button
              type="submit"
              disabled={manualGenerating || !manualGenOrderId.trim()}
              className="px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-bold cursor-pointer flex items-center gap-1.5"
            >
              <Plus className="w-3.5 h-3.5" />
              {manualGenerating ? 'Generating...' : 'Generate Invoice'}
            </button>
          </form>

          {/* Filters */}
          <div className="flex flex-wrap gap-2 items-center">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
              <input
                value={invSearch}
                onChange={(e) => setInvSearch(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && fetchInvoices()}
                placeholder="Search invoice no, customer, GSTIN, order ID..."
                className="w-full pl-8 pr-3 py-2 text-xs rounded-lg border border-slate-200 bg-white"
              />
            </div>
            <select value={invSupplyFilter} onChange={(e) => setInvSupplyFilter(e.target.value)} className="px-2.5 py-2 text-xs rounded-lg border border-slate-200 bg-white font-semibold">
              <option value="ALL">All Supply</option>
              <option value="B2B">B2B</option>
              <option value="B2C">B2C</option>
            </select>
            <select value={invSourceFilter} onChange={(e) => setInvSourceFilter(e.target.value)} className="px-2.5 py-2 text-xs rounded-lg border border-slate-200 bg-white font-semibold">
              <option value="ALL">All Sources</option>
              <option value="ORDER">Storefront</option>
              <option value="CUSTOM_ORDER">Custom QR</option>
            </select>
            <select value={invStatusFilter} onChange={(e) => setInvStatusFilter(e.target.value)} className="px-2.5 py-2 text-xs rounded-lg border border-slate-200 bg-white font-semibold">
              <option value="ALL">All Status</option>
              <option value="ISSUED">Issued</option>
              <option value="PARTIALLY_REFUNDED">Partially Refunded</option>
              <option value="CREDITED">Credited</option>
              <option value="VOID">Void</option>
            </select>
            <button onClick={fetchInvoices} className="px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold flex items-center gap-1 cursor-pointer">
              <RefreshCw className={`w-3.5 h-3.5 ${loadingInvoices ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>

          {guestLinkBanner && (
            <div className="bg-indigo-50 border border-indigo-200 rounded-xl p-3 text-xs flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0 flex-1">
                <div className="font-bold text-indigo-900">
                  Guest PDF Link for {guestLinkBanner.invoiceNumber} (expires {new Date(guestLinkBanner.expiresAt).toLocaleDateString('en-IN')})
                </div>
                <div className="font-mono text-[11px] text-indigo-700 truncate">{guestLinkBanner.url}</div>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(guestLinkBanner.url);
                    showToast('success', 'Guest download link copied to clipboard.');
                  }}
                  className="px-2.5 py-1.5 rounded-lg bg-indigo-600 text-white font-bold flex items-center gap-1 cursor-pointer"
                >
                  <Copy className="w-3 h-3" /> Copy
                </button>
                <button
                  type="button"
                  onClick={() => setGuestLinkBanner(null)}
                  className="p-1.5 rounded-lg hover:bg-indigo-100 text-indigo-700 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* Invoice Table */}
          <div className="bg-white border border-slate-200 rounded-2xl overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold">
                <tr>
                  <th className="p-3">Invoice No</th>
                  <th className="p-3">Date</th>
                  <th className="p-3">Customer / GSTIN</th>
                  <th className="p-3">Type</th>
                  <th className="p-3 text-right">Taxable</th>
                  <th className="p-3 text-right">GST</th>
                  <th className="p-3 text-right">Total</th>
                  <th className="p-3">Status</th>
                  <th className="p-3">Notifications</th>
                  <th className="p-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {invoices.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="p-8 text-center text-slate-400">
                      {loadingInvoices ? 'Loading invoices...' : 'No invoices issued yet. Invoices generate automatically after verified Cashfree payment (per timing setting).'}
                    </td>
                  </tr>
                ) : invoices.map((inv) => {
                  const cust = inv.customerSnapshot || {};
                  const creditedSum = (inv.creditNotes || []).reduce((s: number, c: any) => s + Number(c.totalAmount || 0), 0);
                  const remaining = Math.max(0, Number(inv.totalAmount || 0) - creditedSum);
                  const docLabel = DOC_TYPE_LABELS[inv.invoiceType] || inv.invoiceType;
                  return (
                    <tr key={inv.id} className="hover:bg-slate-50/70">
                      <td className="p-3">
                        <div className="font-bold text-slate-900">{inv.invoiceNumber}</div>
                        <div className="text-[10px] text-slate-500">
                          {inv.sourceType === 'CUSTOM_ORDER' ? 'Custom QR' : 'Storefront'} • {docLabel}
                        </div>
                        {inv.paymentVerificationSource === 'MANUAL_OFFLINE' ? (
                          <span className="inline-block mt-0.5 px-1.5 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-800 text-[9px] font-bold">
                            Manual Offline
                          </span>
                        ) : inv.paymentVerificationSource ? (
                          <span className="inline-block mt-0.5 px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-700 text-[9px] font-bold">
                            {inv.paymentVerificationSource === 'CASHFREE_VERIFIED' ? 'Cashfree' : inv.paymentVerificationSource}
                          </span>
                        ) : null}
                      </td>
                      <td className="p-3 text-slate-600 whitespace-nowrap">{new Date(inv.issueDate).toLocaleDateString('en-IN')}</td>
                      <td className="p-3">
                        <div className="font-semibold text-slate-800">{cust.legalName || cust.name || 'Customer'}</div>
                        <div className="text-[10px] text-slate-500">{cust.gstin ? `GSTIN: ${cust.gstin}` : inv.placeOfSupplyState}</div>
                      </td>
                      <td className="p-3">
                        <span className={`px-2 py-0.5 rounded font-bold text-[10px] ${inv.supplyType === 'B2B' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-slate-100 text-slate-700'}`}>
                          {inv.supplyType}
                        </span>
                      </td>
                      <td className="p-3 text-right font-mono">{fmtInr(inv.taxableAmount)}</td>
                      <td className="p-3 text-right font-mono">{fmtInr(inv.totalGstAmount)}</td>
                      <td className="p-3 text-right font-mono font-bold text-slate-900">{fmtInr(inv.totalAmount)}</td>
                      <td className="p-3">
                        <span className={`px-2 py-0.5 rounded font-bold text-[10px] ${
                          inv.status === 'VOID' ? 'bg-slate-200 text-slate-700 line-through' :
                          inv.status === 'CREDITED' ? 'bg-red-50 text-red-700' :
                          inv.status === 'PARTIALLY_REFUNDED' ? 'bg-amber-50 text-amber-700' :
                          'bg-indigo-50 text-indigo-700'
                        }`}>
                          {inv.status}
                        </span>
                      </td>
                      <td className="p-3 text-[10px] text-slate-600">
                        <div>Email: <strong className={inv.emailNotificationStatus === 'SENT' ? 'text-emerald-700' : ''}>{inv.emailNotificationStatus}</strong></div>
                        <div>WA/SMS: <strong className={inv.whatsappNotificationStatus === 'SENT' ? 'text-emerald-700' : ''}>{inv.whatsappNotificationStatus}</strong></div>
                      </td>
                      <td className="p-3">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            title="Preview Stored PDF"
                            onClick={() => openInvoicePreview(inv)}
                            className="p-1.5 rounded-lg border border-slate-200 hover:bg-indigo-50 text-slate-700 hover:text-indigo-700 cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                          <button
                            title="Download PDF"
                            onClick={() => downloadAuthenticatedFile(`/api/admin/invoices/${inv.id}/pdf`, toSafePdfFilename(inv.invoiceNumber))}
                            className="p-1.5 rounded-lg border border-slate-200 hover:bg-indigo-50 text-indigo-700 cursor-pointer"
                          >
                            <Download className="w-3.5 h-3.5" />
                          </button>
                          <button
                            title="Generate Expiring Guest Download Link"
                            onClick={() => handleGenerateGuestLink(inv)}
                            className="p-1.5 rounded-lg border border-slate-200 hover:bg-indigo-50 text-indigo-700 cursor-pointer"
                          >
                            <Link2 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            title="Revoke All Guest Links"
                            onClick={() => handleRevokeGuestTokens(inv)}
                            className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-600 cursor-pointer"
                          >
                            <ShieldOff className="w-3.5 h-3.5" />
                          </button>
                          <button
                            title="Resend Email with PDF"
                            onClick={() => handleResend(inv.id, 'email')}
                            className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-700 cursor-pointer"
                          >
                            <Mail className="w-3.5 h-3.5" />
                          </button>
                          <button
                            title="Resend WhatsApp/SMS"
                            onClick={() => handleResend(inv.id, 'whatsapp')}
                            className="p-1.5 rounded-lg border border-slate-200 hover:bg-emerald-50 text-emerald-700 cursor-pointer"
                          >
                            <MessageSquare className="w-3.5 h-3.5" />
                          </button>
                          {remaining > 0 && inv.status !== 'CREDITED' && inv.status !== 'VOID' && (
                            <button
                              title="Issue Credit Note"
                              onClick={() => {
                                setCreditModalInvoice({ ...inv, remainingBalance: remaining });
                                setCnType(inv.invoiceType === 'COMMERCIAL_INVOICE' || inv.invoiceType === 'BILL_OF_SUPPLY' ? 'COMMERCIAL_CREDIT_NOTE' : 'GST_CREDIT_NOTE');
                                setCnRefundAmount(remaining.toFixed(2));
                                setCnItemQuantities({});
                              }}
                              className="p-1.5 rounded-lg border border-amber-200 hover:bg-amber-50 text-amber-700 cursor-pointer"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {inv.status !== 'VOID' && inv.status !== 'CREDITED' && (
                            <button
                              title="Void Invoice (Retires number)"
                              onClick={() => { setVoidModalInvoice(inv); setVoidReason(''); }}
                              className="p-1.5 rounded-lg border border-red-200 hover:bg-red-50 text-red-700 cursor-pointer"
                            >
                              <Ban className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SUB-TAB 2: CREDIT NOTES */}
      {subTab === 'credit-notes' && (
        <div className="bg-white border border-slate-200 rounded-2xl overflow-x-auto">
          <div className="p-3 border-b border-slate-200 flex items-center justify-between">
            <span className="text-xs font-bold text-slate-700">Issued Credit Notes ({creditNotes.length})</span>
            <button onClick={fetchCreditNotes} className="px-2.5 py-1 rounded-lg border border-slate-200 text-xs font-bold flex items-center gap-1 cursor-pointer">
              <RefreshCw className={`w-3 h-3 ${loadingCn ? 'animate-spin' : ''}`} /> Refresh
            </button>
          </div>
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold">
              <tr>
                <th className="p-3">Credit Note No</th>
                <th className="p-3">Class / Tax</th>
                <th className="p-3">Original Invoice</th>
                <th className="p-3">Date</th>
                <th className="p-3">Reason</th>
                <th className="p-3 text-right">Taxable Rev.</th>
                <th className="p-3 text-right">GST Rev.</th>
                <th className="p-3 text-right">Total Credit</th>
                <th className="p-3 text-right">PDF</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {creditNotes.length === 0 ? (
                <tr><td colSpan={9} className="p-8 text-center text-slate-400">No credit notes issued yet.</td></tr>
              ) : creditNotes.map((cn) => (
                <tr key={cn.id} className="hover:bg-slate-50">
                  <td className="p-3 font-bold text-slate-900">{cn.creditNoteNumber}</td>
                  <td className="p-3">
                    <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                      cn.creditNoteType === 'COMMERCIAL_CREDIT_NOTE' || cn.reversesGst === false
                        ? 'bg-slate-100 text-slate-700'
                        : 'bg-indigo-50 text-indigo-700'
                    }`}>
                      {cn.creditNoteType === 'COMMERCIAL_CREDIT_NOTE' ? 'Commercial' : 'GST CN'}
                    </span>
                    <div className="text-[9px] text-slate-500 mt-0.5">
                      {cn.reversesGst === false ? 'No GST Reversal' : 'Reverses GST'}
                    </div>
                  </td>
                  <td className="p-3 text-indigo-700 font-semibold">{cn.originalInvoiceNumber || cn.invoiceId}</td>
                  <td className="p-3 text-slate-600">{new Date(cn.issueDate).toLocaleDateString('en-IN')}</td>
                  <td className="p-3">
                    <span className="font-semibold">{cn.reason}</span>
                    {cn.reasonDetails && <div className="text-[10px] text-slate-500">{cn.reasonDetails}</div>}
                  </td>
                  <td className="p-3 text-right font-mono">{fmtInr(cn.taxableAmount)}</td>
                  <td className="p-3 text-right font-mono">{fmtInr(cn.reversesGst === false ? 0 : cn.totalGstAmount)}</td>
                  <td className="p-3 text-right font-mono font-bold text-red-700">{fmtInr(cn.totalAmount)}</td>
                  <td className="p-3 text-right">
                    <button
                      onClick={() => downloadAuthenticatedFile(`/api/admin/credit-notes/${cn.id}/pdf`, toSafePdfFilename(cn.creditNoteNumber))}
                      className="p-1.5 rounded-lg border border-slate-200 hover:bg-indigo-50 text-indigo-700 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* SUB-TAB 3: HSN/SAC MASTER */}
      {subTab === 'hsn-sac' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-slate-600">
              Configure your verified HSN (4/6/8-digit goods) and SAC (4/6-digit 99xxxx services) codes with source reference and effective dates. No codes or rates are pre-populated automatically.
            </p>
            <button
              onClick={() => {
                setEditingHsnId(null);
                setHsnCode('');
                setHsnType('HSN');
                setHsnDesc('');
                setHsnRate('');
                setHsnCess('0');
                setHsnUnit('NOS');
                setHsnSourceRef('');
                setHsnEffectiveFrom('');
                setHsnEffectiveTo('');
                setHsnApprovalStatus('APPROVED');
                setHsnActive(true);
                setHsnFormOpen(true);
              }}
              className="px-3.5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> Add HSN / SAC Code
            </button>
          </div>

          {missingHsnReport && (missingHsnReport.missingCount > 0 || missingHsnReport.unapprovedOrExpiredCount > 0) && (
            <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-xs text-amber-900 space-y-1">
              <div className="font-bold">
                Product Classification Alert: {missingHsnReport.missingCount} missing HSN/SAC, {missingHsnReport.unapprovedOrExpiredCount} unlinked/unapproved/expired (of {missingHsnReport.totalProducts} products)
              </div>
              <div className="text-[11px] text-amber-800">
                {[...(missingHsnReport.missing || []), ...(missingHsnReport.unapprovedOrExpired || [])]
                  .slice(0, 6)
                  .map((p: any) => `${p.name} (${p.issue})`)
                  .join(' • ')}
              </div>
            </div>
          )}

          {hsnFormOpen && (
            <form onSubmit={handleSaveHsn} className="bg-slate-50 border border-slate-200 rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-6 gap-3">
              <div>
                <label className="block text-[10px] font-bold text-slate-600 mb-1">Type</label>
                <select value={hsnType} onChange={(e) => { const v = e.target.value as 'HSN' | 'SAC'; setHsnType(v); setHsnUnit(v === 'SAC' ? 'SER' : 'NOS'); }} className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 bg-white">
                  <option value="HSN">HSN (Goods)</option>
                  <option value="SAC">SAC (Services)</option>
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-600 mb-1">Code *</label>
                <input required value={hsnCode} onChange={(e) => setHsnCode(e.target.value)} placeholder={hsnType === 'SAC' ? '4 or 6-digit SAC (99...)' : '4, 6 or 8-digit HSN'} className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 bg-white" />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-[10px] font-bold text-slate-600 mb-1">Description *</label>
                <input required value={hsnDesc} onChange={(e) => setHsnDesc(e.target.value)} placeholder="Official tariff description" className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 bg-white" />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-600 mb-1">GST Rate (%) *</label>
                <input required type="number" step="0.01" min="0" max="100" value={hsnRate} onChange={(e) => setHsnRate(e.target.value)} placeholder="Enter rate" className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 bg-white" />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-600 mb-1">Unit (UQC)</label>
                <input value={hsnUnit} onChange={(e) => setHsnUnit(e.target.value)} placeholder="NOS / SER" className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 bg-white" />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-[10px] font-bold text-slate-600 mb-1">CBIC Notification / Source Ref</label>
                <input value={hsnSourceRef} onChange={(e) => setHsnSourceRef(e.target.value)} placeholder="e.g. CA advice / CBIC Notif No." className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 bg-white" />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-600 mb-1">Effective From</label>
                <input type="date" value={hsnEffectiveFrom} onChange={(e) => setHsnEffectiveFrom(e.target.value)} className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 bg-white" />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-600 mb-1">Effective To</label>
                <input type="date" value={hsnEffectiveTo} onChange={(e) => setHsnEffectiveTo(e.target.value)} className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 bg-white" />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-[10px] font-bold text-slate-600 mb-1">Approval Status</label>
                <select value={hsnApprovalStatus} onChange={(e) => setHsnApprovalStatus(e.target.value as 'DRAFT' | 'APPROVED' | 'SUPERSEDED')} className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 bg-white">
                  <option value="DRAFT">DRAFT (Pending Review)</option>
                  <option value="APPROVED">APPROVED (Verified)</option>
                  <option value="SUPERSEDED">SUPERSEDED (Historical)</option>
                </select>
              </div>
              <div className="sm:col-span-6 flex items-center justify-between pt-1">
                <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                  <input type="checkbox" checked={hsnActive} onChange={(e) => setHsnActive(e.target.checked)} />
                  Active (available in product &amp; custom order pickers)
                </label>
                <div className="flex gap-2">
                  <button type="button" onClick={() => setHsnFormOpen(false)} className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-bold cursor-pointer">Cancel</button>
                  <button type="submit" className="px-4 py-1.5 rounded-lg bg-indigo-600 text-white text-xs font-bold cursor-pointer">{editingHsnId ? 'Update' : 'Save'}</button>
                </div>
              </div>
            </form>
          )}

          <div className="bg-white border border-slate-200 rounded-2xl overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold">
                <tr>
                  <th className="p-3">Code</th>
                  <th className="p-3">Type</th>
                  <th className="p-3">Description</th>
                  <th className="p-3 text-right">GST Rate</th>
                  <th className="p-3">UQC</th>
                  <th className="p-3">Governance</th>
                  <th className="p-3">Status</th>
                  <th className="p-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {hsnItems.length === 0 ? (
                  <tr><td colSpan={8} className="p-8 text-center text-slate-400">{loadingHsn ? 'Loading...' : 'No HSN/SAC entries configured yet. Add your verified codes above.'}</td></tr>
                ) : hsnItems.map((it) => (
                  <tr key={it.id} className="hover:bg-slate-50">
                    <td className="p-3 font-mono font-bold text-slate-900">{it.code}</td>
                    <td className="p-3"><span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-bold text-[10px]">{it.codeType}</span></td>
                    <td className="p-3 text-slate-700">{it.description}</td>
                    <td className="p-3 text-right font-bold">{Number(it.gstRate).toFixed(2)}%</td>
                    <td className="p-3 text-slate-600">{it.defaultUnit}</td>
                    <td className="p-3 text-[10px] text-slate-600">
                      <span className={`px-1.5 py-0.5 rounded font-bold ${
                        it.approvalStatus === 'APPROVED' ? 'bg-emerald-50 text-emerald-700' :
                        it.approvalStatus === 'SUPERSEDED' ? 'bg-slate-200 text-slate-600' :
                        'bg-amber-50 text-amber-800'
                      }`}>
                        {it.approvalStatus || 'APPROVED'}
                      </span>
                      {it.sourceReference && <div className="mt-0.5 truncate max-w-[140px]" title={it.sourceReference}>{it.sourceReference}</div>}
                      {(it.effectiveFrom || it.effectiveTo) && (
                        <div className="text-[9px] text-slate-400">
                          {it.effectiveFrom ? String(it.effectiveFrom).slice(0, 10) : '—'} → {it.effectiveTo ? String(it.effectiveTo).slice(0, 10) : 'open'}
                        </div>
                      )}
                    </td>
                    <td className="p-3">
                      <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${it.isActive ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}>
                        {it.isActive ? 'Active' : 'Inactive'}
                      </span>
                    </td>
                    <td className="p-3 text-right">
                      <div className="flex justify-end gap-1">
                        <button
                          onClick={() => {
                            setEditingHsnId(it.id);
                            setHsnCode(it.code);
                            setHsnType(it.codeType);
                            setHsnDesc(it.description);
                            setHsnRate(String(it.gstRate));
                            setHsnCess(String(it.cessRate || 0));
                            setHsnUnit(it.defaultUnit || 'NOS');
                            setHsnSourceRef(it.sourceReference || '');
                            setHsnEffectiveFrom(it.effectiveFrom ? String(it.effectiveFrom).slice(0, 10) : '');
                            setHsnEffectiveTo(it.effectiveTo ? String(it.effectiveTo).slice(0, 10) : '');
                            setHsnApprovalStatus((it.approvalStatus as any) || 'APPROVED');
                            setHsnActive(Boolean(it.isActive));
                            setHsnFormOpen(true);
                          }}
                          className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5 text-slate-600" />
                        </button>
                        <button
                          onClick={() => handleDeleteHsn(it.id)}
                          className="p-1.5 rounded-lg border border-red-200 hover:bg-red-50 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5 text-red-600" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SUB-TAB 4: COMPANY GST SETTINGS */}
      {subTab === 'settings' && (
        <form onSubmit={handleSaveSettings} className="bg-white border border-slate-200 rounded-2xl p-5 space-y-5">
          {loadingSettings && <div className="text-xs text-slate-500">Loading company GST settings...</div>}

          <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-xs text-amber-900 flex flex-wrap items-center justify-between gap-3">
            <span className="flex-1 min-w-[240px]">
              Enter your actual GST registration details below. Unregistered suppliers issue a <strong>Commercial Invoice / Sales Receipt</strong> with zero GST (never a GST Bill of Supply). Format/checksum validation does <strong>not</strong> verify active GST portal status.
            </span>
            <button
              type="button"
              onClick={handlePopulateReferenceDetails}
              className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-bold shrink-0 cursor-pointer"
            >
              Populate Reference Invoice Details (N3D/001/2026-27)
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-[11px] font-bold text-slate-700 mb-1">Supplier Registration Type *</label>
              <select
                value={settings.registrationType || (settings.gstin ? 'REGULAR' : 'UNREGISTERED')}
                onChange={(e) => setSettings({ ...settings, registrationType: e.target.value })}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 bg-white"
              >
                <option value="UNREGISTERED">Unregistered (Commercial Invoice, 0% GST)</option>
                <option value="REGULAR">Regular GST Registered</option>
                <option value="COMPOSITION">Composition Scheme (Bill of Supply, 0% GST)</option>
                <option value="SEZ">SEZ Developer / Unit</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-700 mb-1">Legal Business Name *</label>
              <input required value={settings.legalName || ''} onChange={(e) => setSettings({ ...settings, legalName: e.target.value })} className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300" />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-700 mb-1">Trade Name</label>
              <input value={settings.tradeName || ''} onChange={(e) => setSettings({ ...settings, tradeName: e.target.value })} className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300" />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-700 mb-1">GSTIN (15 chars, checksum check only)</label>
              <div className="flex gap-1.5">
                <input value={settings.gstin || ''} onChange={(e) => { setSettings({ ...settings, gstin: e.target.value.toUpperCase() }); setGstinVerifyResult(null); }} placeholder="Leave blank until registered" maxLength={15} className="flex-1 px-3 py-2 text-xs font-mono rounded-lg border border-slate-300" />
                <button type="button" onClick={handleVerifyCompanyGstin} className="px-2.5 py-2 rounded-lg bg-slate-800 text-white text-xs font-bold flex items-center gap-1 cursor-pointer">
                  <ShieldCheck className="w-3.5 h-3.5" /> Check
                </button>
              </div>
              {gstinVerifyResult && (
                <p className={`text-[10px] mt-1 font-semibold ${gstinVerifyResult.valid ? 'text-emerald-700' : 'text-red-600'}`}>
                  {gstinVerifyResult.message} (format/checksum only — verify status on GST portal)
                </p>
              )}
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-700 mb-1">PAN</label>
              <input value={settings.pan || ''} onChange={(e) => setSettings({ ...settings, pan: e.target.value.toUpperCase() })} maxLength={10} className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-300" />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-700 mb-1">Supplier State *</label>
              <select value={settings.state || 'Telangana'} onChange={(e) => setSettings({ ...settings, state: e.target.value })} className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 bg-white">
                {INDIAN_STATES.map((st) => <option key={st} value={st}>{st}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-700 mb-1">State Code</label>
              <input value={settings.stateCode || ''} onChange={(e) => setSettings({ ...settings, stateCode: e.target.value })} placeholder="36" maxLength={2} className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-300" />
            </div>
            <div className="md:col-span-2">
              <label className="block text-[11px] font-bold text-slate-700 mb-1">Registered Address Line 1 *</label>
              <input required value={settings.addressLine1 || ''} onChange={(e) => setSettings({ ...settings, addressLine1: e.target.value })} className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300" />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-700 mb-1">Address Line 2</label>
              <input value={settings.addressLine2 || ''} onChange={(e) => setSettings({ ...settings, addressLine2: e.target.value })} className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300" />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-700 mb-1">City *</label>
              <input required value={settings.city || ''} onChange={(e) => setSettings({ ...settings, city: e.target.value })} className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300" />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-700 mb-1">PIN Code *</label>
              <input required value={settings.pincode || ''} onChange={(e) => setSettings({ ...settings, pincode: e.target.value })} className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300" />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-700 mb-1">Support Phone</label>
              <input value={settings.phone || ''} onChange={(e) => setSettings({ ...settings, phone: e.target.value })} className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300" />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-700 mb-1">Billing Email</label>
              <input type="email" value={settings.email || ''} onChange={(e) => setSettings({ ...settings, email: e.target.value })} className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300" />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-700 mb-1">Invoice Prefix</label>
              <input value={settings.invoicePrefix || 'N3D'} onChange={(e) => setSettings({ ...settings, invoicePrefix: e.target.value.toUpperCase() })} maxLength={8} className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-300" />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-700 mb-1">Credit Note Prefix</label>
              <input value={settings.creditNotePrefix || 'CN'} onChange={(e) => setSettings({ ...settings, creditNotePrefix: e.target.value.toUpperCase() })} maxLength={8} className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-300" />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-700 mb-1">Invoice Issuance Timing</label>
              <select value={settings.invoiceIssuanceTiming || 'ON_PAYMENT'} onChange={(e) => setSettings({ ...settings, invoiceIssuanceTiming: e.target.value })} className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 bg-white">
                <option value="ON_PAYMENT">On Verified Payment (Recommended)</option>
                <option value="ON_DISPATCH">On Order Dispatch (Shipment)</option>
                <option value="MANUAL_ADMIN">Manual Admin Issuance Only</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-700 mb-1">Default Pricing Mode</label>
              <select value={settings.defaultGstMode || 'EXCLUSIVE'} onChange={(e) => setSettings({ ...settings, defaultGstMode: e.target.value })} className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 bg-white">
                <option value="EXCLUSIVE">GST Exclusive</option>
                <option value="INCLUSIVE">GST Inclusive</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-700 mb-1">Default Delivery SAC Code</label>
              <input value={settings.defaultDeliverySacCode || ''} onChange={(e) => setSettings({ ...settings, defaultDeliverySacCode: e.target.value })} placeholder="Optional SAC code" className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-300" />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-700 mb-1">Shipping GST Treatment</label>
              <select value={settings.shippingTaxTreatment || 'COMPOSITE_PRINCIPAL'} onChange={(e) => setSettings({ ...settings, shippingTaxTreatment: e.target.value })} className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 bg-white">
                <option value="COMPOSITE_PRINCIPAL">Composite Supply (Principal Item Rate)</option>
                <option value="MIXED_HIGHEST">Mixed Supply (Highest Item Rate)</option>
                <option value="INDEPENDENT_SAC">Independent Service (Configured Delivery Rate)</option>
                <option value="EXEMPT">Exempt / Zero-Rated Delivery</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-700 mb-1">Delivery GST Rate (%) — Independent SAC</label>
              <input type="number" step="0.01" min="0" max="100" value={settings.defaultDeliveryGstRate ?? 0} onChange={(e) => setSettings({ ...settings, defaultDeliveryGstRate: Number(e.target.value || 0) })} className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300" />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-700 mb-1">Delivery Charge Pricing Mode</label>
              <select value={settings.defaultDeliveryPricingMode || 'INCLUSIVE'} onChange={(e) => setSettings({ ...settings, defaultDeliveryPricingMode: e.target.value })} className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 bg-white">
                <option value="INCLUSIVE">GST Inclusive</option>
                <option value="EXCLUSIVE">GST Exclusive</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-700 mb-1">Annual Turnover (INR, for HSN/e-Invoice rules)</label>
              <input type="number" min="0" value={settings.aggregateAnnualTurnoverInr ?? ''} onChange={(e) => setSettings({ ...settings, aggregateAnnualTurnoverInr: e.target.value === '' ? '' : Number(e.target.value) })} placeholder="e.g. 12000000" className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300" />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-700 mb-1">e-Invoice Threshold (INR)</label>
              <input type="number" min="0" value={settings.eInvoiceThresholdInr ?? 50000000} onChange={(e) => setSettings({ ...settings, eInvoiceThresholdInr: Number(e.target.value || 0) })} className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300" />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-700 mb-1">e-Way Bill Threshold (INR)</label>
              <input type="number" min="0" value={settings.eWayBillThresholdInr ?? 50000} onChange={(e) => setSettings({ ...settings, eWayBillThresholdInr: Number(e.target.value || 0) })} className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300" />
            </div>
            <div className="md:col-span-3 flex flex-wrap gap-6 pt-1">
              <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                <input type="checkbox" checked={Boolean(settings.strictHsnEnforcement)} onChange={(e) => setSettings({ ...settings, strictHsnEnforcement: e.target.checked })} />
                Strict HSN/SAC Enforcement (block GST Tax Invoice issuance if line item lacks HSN/SAC)
              </label>
              <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                <input type="checkbox" checked={Boolean(settings.eInvoiceApplicable)} onChange={(e) => setSettings({ ...settings, eInvoiceApplicable: e.target.checked })} />
                e-Invoicing Applicable (note: no fake IRN/QR is generated without an IRP/GSP integration)
              </label>
            </div>
          </div>

          <div className="border-t border-slate-200 pt-4 grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-[11px] font-bold text-slate-700 mb-1">Bank Name</label>
              <input value={settings.bankName || ''} onChange={(e) => setSettings({ ...settings, bankName: e.target.value })} className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300" />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-700 mb-1">Bank Account No.</label>
              <input value={settings.bankAccountNumber || ''} onChange={(e) => setSettings({ ...settings, bankAccountNumber: e.target.value })} className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-300" />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-700 mb-1">IFSC Code</label>
              <input value={settings.bankIfsc || ''} onChange={(e) => setSettings({ ...settings, bankIfsc: e.target.value.toUpperCase() })} className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-300" />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-700 mb-1">UPI ID</label>
              <input value={settings.upiId || ''} onChange={(e) => setSettings({ ...settings, upiId: e.target.value })} className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300" />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-700 mb-1">Authorized Signatory Name</label>
              <input value={settings.authorizedSignatoryName || ''} onChange={(e) => setSettings({ ...settings, authorizedSignatoryName: e.target.value })} className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300" />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-700 mb-1">Signatory Designation</label>
              <input value={settings.signatoryDesignation || ''} onChange={(e) => setSettings({ ...settings, signatoryDesignation: e.target.value })} placeholder="e.g. Proprietor / Director" className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300" />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-[11px] font-bold text-slate-700 mb-1">Declaration Text (PDF Footer)</label>
              <textarea rows={2} value={settings.declarationText || ''} onChange={(e) => setSettings({ ...settings, declarationText: e.target.value })} className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300" />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-700 mb-1">Terms &amp; Conditions (PDF Footer)</label>
              <textarea rows={2} value={settings.termsAndConditions || ''} onChange={(e) => setSettings({ ...settings, termsAndConditions: e.target.value })} className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300" />
            </div>
          </div>

          {/* Exact Reference Invoice Template Branding & Notes */}
          <div className="border-t border-slate-200 pt-4 space-y-4">
            <div className="text-xs font-black text-slate-800">Invoice PDF Template Details (N3D/001/2026-27 Layout)</div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="md:col-span-2">
                <label className="block text-[11px] font-bold text-slate-700 mb-1">Company Banner Title (Below Logo)</label>
                <input
                  value={settings.companyBannerTitle || ''}
                  onChange={(e) => setSettings({ ...settings, companyBannerTitle: e.target.value })}
                  placeholder="e.g. NEXRA 3D (A BRAND OF VL AEROSPACE PRIVATE LIMITED )"
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">Default Invoice Notes</label>
                <input
                  value={settings.defaultInvoiceNotes || ''}
                  onChange={(e) => setSettings({ ...settings, defaultInvoiceNotes: e.target.value })}
                  placeholder="Thanks for your business."
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">Signatory Line 1</label>
                <input
                  value={settings.signatoryCompanyLine || ''}
                  onChange={(e) => setSettings({ ...settings, signatoryCompanyLine: e.target.value })}
                  placeholder="For NEXRA 3D"
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">Signatory Line 2</label>
                <input
                  value={settings.signatoryBrandLine || ''}
                  onChange={(e) => setSettings({ ...settings, signatoryBrandLine: e.target.value })}
                  placeholder="(A Brand of VL AEROSPACE PVT LTD)"
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">Authorised Signatory Image (Optional PNG/JPG)</label>
                <div className="flex items-center gap-2">
                  <input
                    type="file"
                    accept="image/png,image/jpeg"
                    onChange={handleSignatureFileChange}
                    className="flex-1 text-[11px] text-slate-600 file:mr-2 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:bg-slate-100 file:text-xs file:font-bold file:text-slate-700 hover:file:bg-slate-200 cursor-pointer"
                  />
                  {settings.signatureImageUrl && (
                    <button
                      type="button"
                      onClick={() => setSettings({ ...settings, signatureImageUrl: '' })}
                      className="px-2.5 py-1.5 rounded-lg border border-red-200 text-red-700 text-[11px] font-bold hover:bg-red-50 cursor-pointer"
                    >
                      Clear
                    </button>
                  )}
                </div>
                {settings.signatureImageUrl && (
                  <img
                    src={settings.signatureImageUrl}
                    alt="Configured signature preview"
                    className="mt-2 h-10 object-contain border border-slate-200 rounded bg-white px-2 py-1"
                  />
                )}
              </div>
            </div>
          </div>

          <div className="flex justify-end">
            <button type="submit" disabled={savingSettings} className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-extrabold cursor-pointer">
              {savingSettings ? 'Saving...' : 'Save Company GST Settings'}
            </button>
          </div>

          {/* Current FY Invoice Sequence Manager */}
          <div className="border-t border-slate-200 pt-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-black text-slate-800">
                <Hash className="w-4 h-4 text-indigo-600" />
                Current FY Invoice Sequence Manager {seqOverview?.financialYear ? `(FY ${seqOverview.financialYear})` : ''}
              </div>
              <button
                type="button"
                onClick={fetchSequences}
                className="px-2.5 py-1 rounded-lg border border-slate-200 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
              >
                <RefreshCw className={`w-3 h-3 ${seqLoading ? 'animate-spin' : ''}`} /> Refresh
              </button>
            </div>
            <p className="text-[11px] text-slate-500">
              Format: <strong className="font-mono">PREFIX/001/YYYY-YY</strong> (CGST Rule 46(b) max 16 chars). Existing issued numbers are protected and cannot be reused or reset below the highest issued sequence.
            </p>
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3 bg-slate-50 border border-slate-200 rounded-xl p-3">
              <div>
                <label className="block text-[10px] font-bold text-slate-600 mb-1">Series</label>
                <select
                  value={seqDocType}
                  onChange={(e) => {
                    const nextType = e.target.value as 'INVOICE' | 'BILL_OF_SUPPLY' | 'COMMERCIAL_INVOICE' | 'CREDIT_NOTE';
                    setSeqDocType(nextType);
                    const info = seqOverview?.sequences?.[nextType];
                    setSeqNextNumber(String(info?.nextNumber ?? 1));
                    setSeqPrefix(String(info?.prefix ?? ''));
                  }}
                  className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 bg-white"
                >
                  <option value="INVOICE">Tax Invoice (INVOICE)</option>
                  <option value="BILL_OF_SUPPLY">Bill of Supply</option>
                  <option value="COMMERCIAL_INVOICE">Commercial Invoice</option>
                  <option value="CREDIT_NOTE">Credit Note</option>
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-600 mb-1">Prefix</label>
                <input
                  value={seqPrefix}
                  onChange={(e) => setSeqPrefix(e.target.value.toUpperCase())}
                  placeholder="N3D"
                  maxLength={6}
                  className="w-full px-2.5 py-1.5 text-xs font-mono rounded-lg border border-slate-300 bg-white"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-600 mb-1">
                  Next Sequence No (min {(seqOverview?.maxIssuedBySeries?.[seqDocType] || 0) + 1})
                </label>
                <input
                  type="number"
                  min={(seqOverview?.maxIssuedBySeries?.[seqDocType] || 0) + 1}
                  value={seqNextNumber}
                  onChange={(e) => setSeqNextNumber(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs font-mono rounded-lg border border-slate-300 bg-white"
                />
              </div>
              <div className="flex items-end">
                <button
                  type="button"
                  disabled={seqSaving}
                  onClick={handleSaveSequence}
                  className="w-full px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
                >
                  {seqSaving ? 'Updating...' : 'Set Next Sequence'}
                </button>
              </div>
            </div>
            {seqOverview && (
              <div className="text-[11px] text-slate-600 flex flex-wrap gap-4">
                <span>Last Issued: <strong className="font-mono">{seqOverview.sequences?.[seqDocType]?.lastNumber ?? 0}</strong></span>
                <span>Max Issued in DB: <strong className="font-mono">{seqOverview.maxIssuedBySeries?.[seqDocType] ?? 0}</strong></span>
                <span>
                  Preview Next:{' '}
                  <strong className="font-mono text-indigo-700">
                    {(seqPrefix || seqOverview.sequences?.[seqDocType]?.prefix || 'N3D')}/{String(Math.max(1, Number(seqNextNumber || 1))).padStart(3, '0')}/{seqOverview.financialYear}
                  </strong>
                </span>
              </div>
            )}
          </div>
        </form>
      )}

      {/* SUB-TAB 5: GST REPORTS & EXPORTS */}
      {subTab === 'reports' && (
        <div className="space-y-4">
          <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-[11px] text-amber-900">
            <strong>Compliance Notice:</strong>{' '}
            {salesRegister?.disclaimer || 'These exports are internal GST working registers and are not certified GSTN return JSON schemas or filed returns. Verify all figures with your CA before filing.'}
          </div>

          <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3 flex flex-wrap items-end gap-3">
            <div>
              <label className="block text-[10px] font-bold text-slate-600 mb-1">From Date</label>
              <input type="date" value={repFromDate} onChange={(e) => setRepFromDate(e.target.value)} className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 bg-white" />
            </div>
            <div>
              <label className="block text-[10px] font-bold text-slate-600 mb-1">To Date</label>
              <input type="date" value={repToDate} onChange={(e) => setRepToDate(e.target.value)} className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 bg-white" />
            </div>
            <div>
              <label className="block text-[10px] font-bold text-slate-600 mb-1">FY</label>
              <input value={repFinancialYear === 'ALL' ? '' : repFinancialYear} onChange={(e) => setRepFinancialYear(e.target.value.trim() || 'ALL')} placeholder="e.g. 2026-27" className="w-24 px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 bg-white font-mono" />
            </div>
            <div>
              <label className="block text-[10px] font-bold text-slate-600 mb-1">Supply Type</label>
              <select value={repSupplyType} onChange={(e) => setRepSupplyType(e.target.value)} className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 bg-white">
                <option value="ALL">All</option>
                <option value="B2B">B2B</option>
                <option value="B2C">B2C</option>
              </select>
            </div>
            <div>
              <label className="block text-[10px] font-bold text-slate-600 mb-1">Source</label>
              <select value={repSourceType} onChange={(e) => setRepSourceType(e.target.value)} className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 bg-white">
                <option value="ALL">All</option>
                <option value="ORDER">Storefront</option>
                <option value="CUSTOM_ORDER">Custom QR</option>
              </select>
            </div>
            <div>
              <label className="block text-[10px] font-bold text-slate-600 mb-1">Doc Type</label>
              <select value={repDocumentType} onChange={(e) => setRepDocumentType(e.target.value)} className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 bg-white">
                <option value="ALL">All Docs</option>
                <option value="TAX_INVOICE">Tax Invoice</option>
                <option value="BILL_OF_SUPPLY">Bill of Supply</option>
                <option value="COMMERCIAL_INVOICE">Commercial Invoice</option>
                <option value="INVOICE_CUM_BILL_OF_SUPPLY">Invoice-cum-BoS</option>
              </select>
            </div>
            <label className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-700 pb-1.5 cursor-pointer">
              <input type="checkbox" checked={repIncludeVoid} onChange={(e) => setRepIncludeVoid(e.target.checked)} />
              Include Void
            </label>
            <button onClick={fetchReports} className="px-3.5 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-bold cursor-pointer flex items-center gap-1">
              <RefreshCw className={`w-3.5 h-3.5 ${loadingReports ? 'animate-spin' : ''}`} /> Apply
            </button>

            <div className="ml-auto flex flex-wrap gap-1.5">
              <button
                onClick={() => downloadAuthenticatedFile(`/api/admin/gst-reports/export/csv?type=${reportView === 'hsn-summary' ? 'hsn-summary' : reportView === 'b2b-b2c' ? 'b2b' : 'sales-register'}&${buildReportQuery()}`, 'gst_report.csv')}
                className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-bold flex items-center gap-1 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" /> Export CSV
              </button>
              <button
                onClick={() => downloadAuthenticatedFile(`/api/admin/gst-reports/export/excel?${buildReportQuery()}`, 'nexra3d_gst_reports.xlsx')}
                className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" /> Export Excel (.xlsx)
              </button>
            </div>
          </div>

          <div className="flex gap-2">
            {([
              ['sales-register', 'Sales Register'],
              ['hsn-summary', 'HSN/SAC Summary'],
              ['b2b-b2c', 'B2B & B2C Split']
            ] as Array<['sales-register' | 'hsn-summary' | 'b2b-b2c', string]>).map(([k, lbl]) => (
              <button
                key={k}
                onClick={() => setReportView(k)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${reportView === k ? 'bg-indigo-100 text-indigo-800 border border-indigo-200' : 'bg-white border border-slate-200 text-slate-600'}`}
              >
                {lbl}
              </button>
            ))}
          </div>

          {reportView === 'sales-register' && salesRegister && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                <div className="bg-white border border-slate-200 rounded-xl p-3">
                  <div className="text-[10px] font-bold text-slate-500">Invoices / Credit Notes</div>
                  <div className="text-lg font-black text-slate-900">{salesRegister.invoiceCount} / {salesRegister.creditNoteCount}</div>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-3">
                  <div className="text-[10px] font-bold text-slate-500">Commercial CN (No GST Rev.)</div>
                  <div className="text-lg font-black text-slate-700">{salesRegister.commercialCreditNoteCount ?? 0}</div>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-3">
                  <div className="text-[10px] font-bold text-slate-500">Net Taxable Value</div>
                  <div className="text-lg font-black text-slate-900">{fmtInr(salesRegister.totals?.netTaxableAmount)}</div>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-3">
                  <div className="text-[10px] font-bold text-slate-500">Net GST Liability</div>
                  <div className="text-lg font-black text-indigo-700">{fmtInr(salesRegister.totals?.netTotalGstAmount)}</div>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-3">
                  <div className="text-[10px] font-bold text-slate-500">Net Total Value</div>
                  <div className="text-lg font-black text-emerald-700">{fmtInr(salesRegister.totals?.netTotalAmount)}</div>
                </div>
              </div>
              <div className="bg-white border border-slate-200 rounded-2xl overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold">
                    <tr>
                      <th className="p-3">Type</th>
                      <th className="p-3">Doc No</th>
                      <th className="p-3">Date</th>
                      <th className="p-3">Supply</th>
                      <th className="p-3">Customer / GSTIN</th>
                      <th className="p-3 text-right">Taxable</th>
                      <th className="p-3 text-right">CGST</th>
                      <th className="p-3 text-right">SGST</th>
                      <th className="p-3 text-right">IGST</th>
                      <th className="p-3 text-right">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {(salesRegister.rows || []).map((r: any, i: number) => (
                      <tr key={i}>
                        <td className="p-3 font-bold">
                          <div>{r.documentType}</div>
                          {r.reversesGst === false && <div className="text-[9px] text-slate-500 font-normal">Non-GST CN</div>}
                        </td>
                        <td className="p-3 font-mono">{r.documentNumber}</td>
                        <td className="p-3">{String(r.issueDate).slice(0, 10)}</td>
                        <td className="p-3">{r.supplyType}</td>
                        <td className="p-3">{r.customerName}{r.customerGstin ? ` (${r.customerGstin})` : ''}</td>
                        <td className="p-3 text-right font-mono">{fmtInr(r.taxableAmount)}</td>
                        <td className="p-3 text-right font-mono">{fmtInr(r.cgstAmount)}</td>
                        <td className="p-3 text-right font-mono">{fmtInr(r.sgstAmount)}</td>
                        <td className="p-3 text-right font-mono">{fmtInr(r.igstAmount)}</td>
                        <td className={`p-3 text-right font-mono font-bold ${r.totalAmount < 0 ? 'text-red-700' : ''}`}>{fmtInr(r.totalAmount)}</td>
                      </tr>
                    ))}
                    {(salesRegister.rows || []).length === 0 && (
                      <tr><td colSpan={10} className="p-8 text-center text-slate-400">No documents match the selected filters.</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {reportView === 'hsn-summary' && hsnReport && (
            <div className="bg-white border border-slate-200 rounded-2xl overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold">
                  <tr>
                    <th className="p-3">HSN / SAC</th>
                    <th className="p-3">UQC</th>
                    <th className="p-3">GST Rate</th>
                    <th className="p-3 text-right">Net Qty</th>
                    <th className="p-3 text-right">Taxable Value</th>
                    <th className="p-3 text-right">CGST</th>
                    <th className="p-3 text-right">SGST</th>
                    <th className="p-3 text-right">IGST</th>
                    <th className="p-3 text-right">Total GST</th>
                    <th className="p-3 text-right">Total Value</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(hsnReport.rows || []).map((r: any, i: number) => (
                    <tr key={i}>
                      <td className="p-3 font-mono font-bold">{r.hsnSacCode}</td>
                      <td className="p-3 text-slate-600">{r.uqc || 'NOS'}</td>
                      <td className="p-3">{Number(r.gstRate).toFixed(2)}%</td>
                      <td className="p-3 text-right">{r.totalQuantity}</td>
                      <td className="p-3 text-right font-mono">{fmtInr(r.taxableAmount)}</td>
                      <td className="p-3 text-right font-mono">{fmtInr(r.cgstAmount)}</td>
                      <td className="p-3 text-right font-mono">{fmtInr(r.sgstAmount)}</td>
                      <td className="p-3 text-right font-mono">{fmtInr(r.igstAmount)}</td>
                      <td className="p-3 text-right font-mono">{fmtInr(r.totalGstAmount)}</td>
                      <td className="p-3 text-right font-mono font-bold">{fmtInr(r.totalValue)}</td>
                    </tr>
                  ))}
                  {(hsnReport.rows || []).length === 0 && (
                    <tr><td colSpan={10} className="p-8 text-center text-slate-400">No HSN/SAC entries found in this period.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          )}

          {reportView === 'b2b-b2c' && splitReport && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {(['b2b', 'b2c'] as const).map((bucket) => {
                const data = splitReport[bucket];
                return (
                  <div key={bucket} className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <h4 className="font-black text-slate-900 uppercase">{bucket} Sales ({data?.count || 0})</h4>
                      <button
                        onClick={() => downloadAuthenticatedFile(`/api/admin/gst-reports/export/csv?type=${bucket}&${buildReportQuery()}`, `${bucket}_sales.csv`)}
                        className="text-xs font-bold text-indigo-600 hover:underline flex items-center gap-1 cursor-pointer"
                      >
                        <Download className="w-3 h-3" /> CSV
                      </button>
                    </div>
                    <div className="grid grid-cols-3 gap-2 text-xs">
                      <div className="bg-slate-50 rounded-lg p-2"><div className="text-[10px] text-slate-500">Taxable</div><div className="font-bold">{fmtInr(data?.taxableAmount)}</div></div>
                      <div className="bg-slate-50 rounded-lg p-2"><div className="text-[10px] text-slate-500">GST</div><div className="font-bold text-indigo-700">{fmtInr(data?.totalGstAmount)}</div></div>
                      <div className="bg-slate-50 rounded-lg p-2"><div className="text-[10px] text-slate-500">Total</div><div className="font-bold text-emerald-700">{fmtInr(data?.totalAmount)}</div></div>
                    </div>
                    <div className="max-h-64 overflow-y-auto divide-y divide-slate-100 text-xs">
                      {(data?.invoices || []).map((inv: any) => (
                        <div key={inv.invoiceNumber} className="py-2 flex items-center justify-between">
                          <div>
                            <div className="font-bold text-slate-800">{inv.invoiceNumber}</div>
                            <div className="text-[10px] text-slate-500">{inv.customerName}{inv.customerGstin ? ` • ${inv.customerGstin}` : ''}</div>
                          </div>
                          <div className="font-mono font-bold">{fmtInr(inv.totalAmount)}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* SUB-TAB 6: JOBS & AUDIT */}
      {subTab === 'jobs' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 border border-slate-200 rounded-2xl p-3">
            <div className="text-xs text-slate-600">
              Persistent invoice generation outbox with lease recovery, retries, and immutable audit trail.
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                disabled={jobActionBusy}
                onClick={handleProcessDueJobs}
                className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
              >
                Process Due
              </button>
              <button
                disabled={jobActionBusy}
                onClick={handleReconcileJobs}
                className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
              >
                Reconcile Missing
              </button>
              <button
                onClick={fetchJobsAndAudit}
                className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-bold flex items-center gap-1 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingJobs ? 'animate-spin' : ''}`} /> Refresh
              </button>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl overflow-x-auto">
            <div className="p-3 border-b border-slate-200 text-xs font-bold text-slate-700">
              Invoice Generation Jobs ({invoiceJobs.length})
            </div>
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold">
                <tr>
                  <th className="p-3">Source</th>
                  <th className="p-3">Order / Custom ID</th>
                  <th className="p-3">Status</th>
                  <th className="p-3">Attempts</th>
                  <th className="p-3">Next Retry / Updated</th>
                  <th className="p-3">Last Error</th>
                  <th className="p-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {invoiceJobs.length === 0 ? (
                  <tr><td colSpan={7} className="p-6 text-center text-slate-400">No invoice generation jobs recorded yet.</td></tr>
                ) : invoiceJobs.map((job) => (
                  <tr key={job.id} className="hover:bg-slate-50">
                    <td className="p-3 font-semibold">{job.sourceType}</td>
                    <td className="p-3 font-mono text-[11px]">{job.orderId || job.customOrderId || '—'}</td>
                    <td className="p-3">
                      <span className={`px-2 py-0.5 rounded font-bold text-[10px] ${
                        job.status === 'COMPLETED' ? 'bg-emerald-50 text-emerald-700' :
                        job.status === 'FAILED' ? 'bg-red-50 text-red-700' :
                        job.status === 'RETRY_PENDING' ? 'bg-amber-50 text-amber-800' :
                        'bg-indigo-50 text-indigo-700'
                      }`}>
                        {job.status}
                      </span>
                    </td>
                    <td className="p-3 font-mono">{job.attempts ?? 0} / {job.maxAttempts ?? 5}</td>
                    <td className="p-3 text-[11px] text-slate-600 whitespace-nowrap">
                      {job.nextRetryAt ? new Date(job.nextRetryAt).toLocaleString('en-IN') : new Date(job.updatedAt || job.createdAt).toLocaleString('en-IN')}
                    </td>
                    <td className="p-3 text-[11px] text-red-600 max-w-[240px] truncate" title={job.lastError || ''}>
                      {job.lastError || '—'}
                    </td>
                    <td className="p-3 text-right">
                      {(job.status === 'FAILED' || job.status === 'RETRY_PENDING' || job.status === 'PENDING') && (
                        <button
                          disabled={jobActionBusy}
                          onClick={() => handleRetryJob(job.id)}
                          className="px-2.5 py-1 rounded-lg border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-[11px] font-bold cursor-pointer"
                        >
                          Retry
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl overflow-x-auto">
            <div className="p-3 border-b border-slate-200 text-xs font-bold text-slate-700">
              Recent Invoice Audit Logs ({auditLogs.length})
            </div>
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold">
                <tr>
                  <th className="p-3">Time</th>
                  <th className="p-3">Action</th>
                  <th className="p-3">Entity</th>
                  <th className="p-3">Actor</th>
                  <th className="p-3">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {auditLogs.length === 0 ? (
                  <tr><td colSpan={5} className="p-6 text-center text-slate-400">No audit log entries yet.</td></tr>
                ) : auditLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50">
                    <td className="p-3 text-[11px] text-slate-500 whitespace-nowrap">{new Date(log.createdAt).toLocaleString('en-IN')}</td>
                    <td className="p-3 font-mono font-bold text-[11px] text-slate-800">{log.action}</td>
                    <td className="p-3 text-[11px] text-slate-600">{log.entityType}{log.entityId ? ` (${String(log.entityId).slice(0, 10)})` : ''}</td>
                    <td className="p-3 text-[11px] text-slate-700">{log.actorEmail || log.actorId || 'SYSTEM'}</td>
                    <td className="p-3 text-[10px] font-mono text-slate-500 max-w-[300px] truncate" title={typeof log.metadata === 'string' ? log.metadata : JSON.stringify(log.metadata || {})}>
                      {typeof log.metadata === 'string' ? log.metadata : JSON.stringify(log.metadata || {})}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* CREDIT NOTE MODAL */}
      {creditModalInvoice && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <form onSubmit={handleCreateCreditNote} className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-lg w-full p-5 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-black text-slate-900">Issue Credit Note</h3>
              <button type="button" onClick={() => setCreditModalInvoice(null)} className="p-1 rounded hover:bg-slate-100 cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            <div className="bg-slate-50 rounded-xl p-3 text-xs space-y-1">
              <div>Invoice: <strong>{creditModalInvoice.invoiceNumber}</strong> ({DOC_TYPE_LABELS[creditModalInvoice.invoiceType] || creditModalInvoice.invoiceType})</div>
              <div>Remaining Refundable Balance: <strong className="text-emerald-700">{fmtInr(creditModalInvoice.remainingBalance)}</strong></div>
              <div className="text-[10px] text-slate-500">Issuing a credit note does NOT trigger an automatic Cashfree refund.</div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">Credit Note Class *</label>
                <select value={cnType} onChange={(e) => setCnType(e.target.value as 'GST_CREDIT_NOTE' | 'COMMERCIAL_CREDIT_NOTE')} className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 bg-white">
                  <option value="GST_CREDIT_NOTE">GST Credit Note (Reverses GST)</option>
                  <option value="COMMERCIAL_CREDIT_NOTE">Commercial Credit Note (No GST Rev.)</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">Reason *</label>
                <select value={cnReason} onChange={(e) => setCnReason(e.target.value)} className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 bg-white">
                  <option value="REFUND">Refund</option>
                  <option value="CANCELLATION">Order Cancellation</option>
                  <option value="RETURN">Sales Return</option>
                  <option value="PRICE_ADJUSTMENT">Price / Tax Adjustment</option>
                </select>
              </div>
            </div>
            {Array.isArray(creditModalInvoice.items) && creditModalInvoice.items.length > 0 && (
              <div className="border border-slate-200 rounded-xl p-3 space-y-2">
                <div className="text-[11px] font-bold text-slate-700">Optional Item-Level Credit Quantities</div>
                <div className="text-[10px] text-slate-500">Leave blank to credit by lump-sum amount below.</div>
                <div className="space-y-1.5 max-h-40 overflow-y-auto">
                  {creditModalInvoice.items.map((item: any) => {
                    const avail = Math.max(0, Number(item.quantity || 0) - Number(item.creditedQuantity || 0));
                    return (
                      <div key={item.id} className="flex items-center justify-between gap-2 text-xs">
                        <div className="min-w-0 flex-1 truncate">
                          <span className="font-semibold">{item.description}</span>
                          <span className="text-[10px] text-slate-500"> (Avail: {avail}/{item.quantity})</span>
                        </div>
                        <input
                          type="number"
                          min="0"
                          max={avail}
                          step="1"
                          disabled={avail <= 0}
                          value={cnItemQuantities[item.id] ?? ''}
                          onChange={(e) => setCnItemQuantities((prev) => ({ ...prev, [item.id]: e.target.value }))}
                          placeholder="0"
                          className="w-16 px-2 py-1 text-xs rounded border border-slate-300 text-right font-mono disabled:bg-slate-100"
                        />
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
            <div>
              <label className="block text-[11px] font-bold text-slate-700 mb-1">Credit Amount (INR, used when no item qty selected)</label>
              <input
                required={Object.values(cnItemQuantities).every((v) => !Number(v))}
                type="number"
                step="0.01"
                min="0.01"
                max={creditModalInvoice.remainingBalance}
                value={cnRefundAmount}
                onChange={(e) => setCnRefundAmount(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-700 mb-1">Refund Reference (Cashfree / UTR)</label>
              <input value={cnRefundReference} onChange={(e) => setCnRefundReference(e.target.value)} placeholder="Optional refund reference" className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300" />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-700 mb-1">Notes / Reason Details</label>
              <textarea rows={2} value={cnReasonDetails} onChange={(e) => setCnReasonDetails(e.target.value)} className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300" />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setCreditModalInvoice(null)} className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-bold cursor-pointer">Cancel</button>
              <button type="submit" disabled={cnSubmitting} className="px-4 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-bold cursor-pointer">
                {cnSubmitting ? 'Issuing...' : 'Issue Credit Note & Email PDF'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* VOID INVOICE MODAL */}
      {voidModalInvoice && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <form onSubmit={handleVoidInvoice} className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-md w-full p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-black text-red-700">Void Invoice</h3>
              <button type="button" onClick={() => setVoidModalInvoice(null)} className="p-1 rounded hover:bg-slate-100 cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            <div className="bg-red-50 border border-red-200 rounded-xl p-3 text-xs text-red-900">
              Voiding <strong>{voidModalInvoice.invoiceNumber}</strong> permanently retires the document number (never reused), revokes all guest links, and writes an immutable audit log entry.
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-700 mb-1">Reason for Voiding *</label>
              <textarea required rows={3} value={voidReason} onChange={(e) => setVoidReason(e.target.value)} placeholder="State reason (minimum 5 characters)..." className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300" />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setVoidModalInvoice(null)} className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-bold cursor-pointer">Cancel</button>
              <button type="submit" disabled={voidSubmitting || voidReason.trim().length < 3} className="px-4 py-2 rounded-lg bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white text-xs font-bold cursor-pointer">
                {voidSubmitting ? 'Voiding...' : 'Confirm Void'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ACTUAL STORED PDF PREVIEW MODAL */}
      {previewModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-5xl h-[90vh] flex flex-col overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-sm font-black text-slate-900">
                  Invoice Preview — {previewModal.invoice.invoiceNumber}
                </div>
                <div className="text-[11px] text-slate-500">
                  Showing exact stored PDF bytes ({toSafePdfFilename(previewModal.invoice.invoiceNumber)})
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  disabled={!previewModal.blobUrl}
                  onClick={handlePrintPreview}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 disabled:opacity-50 text-xs font-bold flex items-center gap-1 cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" /> Print
                </button>
                <button
                  type="button"
                  onClick={() => downloadAuthenticatedFile(`/api/admin/invoices/${previewModal.invoice.id}/pdf`, toSafePdfFilename(previewModal.invoice.invoiceNumber))}
                  className="px-2.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" /> Download PDF
                </button>
                <button
                  type="button"
                  onClick={() => handleResend(previewModal.invoice.id, 'email')}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-bold flex items-center gap-1 cursor-pointer"
                >
                  <Mail className="w-3.5 h-3.5" /> Resend Email
                </button>
                <button
                  type="button"
                  onClick={() => handleResend(previewModal.invoice.id, 'whatsapp')}
                  className="px-2.5 py-1.5 rounded-lg border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-bold flex items-center gap-1 cursor-pointer"
                >
                  <MessageSquare className="w-3.5 h-3.5" /> Resend WA/SMS
                </button>
                <button
                  type="button"
                  onClick={closeInvoicePreview}
                  className="p-1.5 rounded-lg hover:bg-slate-200 text-slate-600 cursor-pointer"
                  aria-label="Close Preview"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="flex-1 bg-slate-200 flex items-center justify-center overflow-hidden">
              {previewModal.loading && (
                <div className="text-xs font-semibold text-slate-700 flex items-center gap-2">
                  <RefreshCw className="w-4 h-4 animate-spin" /> Loading stored invoice PDF...
                </div>
              )}
              {previewModal.error && (
                <div className="bg-red-50 border border-red-200 text-red-800 rounded-xl p-4 text-xs max-w-md text-center">
                  {previewModal.error}
                </div>
              )}
              {previewModal.blobUrl && !previewModal.loading && (
                <iframe
                  ref={previewIframeRef}
                  src={previewModal.blobUrl}
                  title={`Invoice PDF ${previewModal.invoice.invoiceNumber}`}
                  className="w-full h-full border-0 bg-white"
                />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
