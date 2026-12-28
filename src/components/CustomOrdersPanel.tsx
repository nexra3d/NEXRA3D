import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  QrCode,
  Plus,
  Search,
  RefreshCw,
  Copy,
  Check,
  ExternalLink,
  Download,
  AlertCircle,
  CheckCircle2,
  Clock,
  X,
  Phone,
  Mail,
  Truck,
  Building,
  Ban,
  ShieldCheck,
  Receipt,
  Trash2,
  Sparkles,
  Upload,
  Image as ImageIcon,
  Eye,
  EyeOff,
  Star,
  Pencil,
  User,
  Package,
  MapPin,
  Calculator,
  Send,
  MessageSquare,
  RotateCcw,
  FileText,
  History,
  Wallet,
  Scale
} from 'lucide-react';
import {
  CustomOrder,
  CustomOrderDeliveryType,
  CustomOrderPaymentStatus,
  CustomOrderPaymentCollectionType,
  CustomOrderAdvanceType,
  CustomOrderPaymentPurpose,
  CustomOrderManufacturingStatus,
  CustomOrderPaymentRecord,
  AdminCustomOrderReview
} from '../types';
import { OptimizedImage } from './OptimizedImage';
import { NexraLogo } from './NexraLogo';
import {
  calculateGstBreakdown,
  GstPricingMode,
  SUPPORTED_GST_RATES
} from '../lib/gst';
import { INDIAN_STATES, lookupPincode } from '../lib/pincode';

interface CustomOrdersPanelProps {
  getAuthHeaders: (extra?: Record<string, string>) => Record<string, string>;
  getAuthHeadersForFormData?: (extra?: Record<string, string>) => Record<string, string>;
  onOrderPaid?: () => void;
  onOrdersChange?: () => void;
  initialCreateOpen?: boolean;
}

interface SavedCustomCustomer {
  customerName: string;
  phone: string;
  email?: string;
  deliveryType?: CustomOrderDeliveryType;
  deliveryAddressLine1?: string;
  deliveryAddressLine2?: string;
  deliveryLandmark?: string;
  deliveryCity?: string;
  deliveryState?: string;
  deliveryPincode?: string;
  lastUsed?: number;
}

interface ShippingQuoteState {
  success: boolean;
  serviceable: boolean;
  originPincode: string;
  destinationPincode: string;
  city?: string;
  state?: string;
  actualWeightKg: number;
  volumetricWeightKg: number;
  chargeableWeightKg: number;
  volumetricDivisor: number;
  volumetricDivisorSource?: string;
  deliveryCharges: number;
  baseFreightCharge?: number;
  carrierGstAmount?: number;
  chargesIncludeGst?: boolean;
  deliveryChargesPricingMode?: 'INCLUSIVE' | 'EXCLUSIVE';
  estimatedDays: number;
  estimatedDeliveryText?: string;
  selectedServiceType: 'SURFACE' | 'EXPRESS';
  options?: Array<{
    id: string;
    name: string;
    charge: number;
    deliveryChargesPricingMode?: 'INCLUSIVE' | 'EXCLUSIVE';
    etaText?: string;
    estimatedDays: number;
  }>;
  error?: string;
}

function formatInr(value: number | string | null | undefined): string {
  const num = Number(value || 0);
  if (!Number.isFinite(num)) return '₹0.00';
  return `₹${num.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function getNotifBadgeClass(status?: string | null): string {
  const s = String(status || 'PENDING').toUpperCase();
  if (s === 'DELIVERED') return 'bg-emerald-50 text-emerald-700 border-emerald-200';
  if (s === 'SENT') return 'bg-sky-50 text-sky-700 border-sky-200';
  if (s === 'FAILED') return 'bg-rose-50 text-rose-700 border-rose-200';
  return 'bg-slate-100 text-slate-600 border-slate-200';
}

export const CustomOrdersPanel: React.FC<CustomOrdersPanelProps> = ({
  getAuthHeaders,
  getAuthHeadersForFormData,
  onOrderPaid,
  onOrdersChange,
  initialCreateOpen = false
}) => {
  const [activeTab, setActiveTab] = useState<'ORDERS' | 'REVIEWS'>('ORDERS');
  const [customOrders, setCustomOrders] = useState<CustomOrder[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | CustomOrderPaymentStatus>('ALL');
  const [isDeletingId, setIsDeletingId] = useState<string | null>(null);
  const [isRegeneratingId, setIsRegeneratingId] = useState<string | null>(null);
  const [resendingState, setResendingState] = useState<{ id: string; channel: 'email' | 'sms' } | null>(null);

  // Advance / Partial Payment & Ledger Modals
  const [paymentCollectionType, setPaymentCollectionType] = useState<CustomOrderPaymentCollectionType>('FULL');
  const [advanceType, setAdvanceType] = useState<CustomOrderAdvanceType>('PERCENTAGE');
  const [advancePercentage, setAdvancePercentage] = useState<string>('50');
  const [fixedAdvanceAmount, setFixedAdvanceAmount] = useState<string>('');
  const [ledgerModal, setLedgerModal] = useState<{
    order: CustomOrder;
    payments: CustomOrderPaymentRecord[];
    invoice: CustomOrder['invoice'];
    loading: boolean;
    error: string | null;
  } | null>(null);
  const [requestPayModal, setRequestPayModal] = useState<{
    order: CustomOrder;
    purpose: CustomOrderPaymentPurpose;
    amount: string;
    notifyCustomer: boolean;
    submitting: boolean;
    error: string | null;
  } | null>(null);
  const [refundModal, setRefundModal] = useState<{
    orderId: string;
    payment: CustomOrderPaymentRecord;
    refundAmount: string;
    refundReference: string;
    refundReason: string;
    submitting: boolean;
    error: string | null;
  } | null>(null);
  const [amendModal, setAmendModal] = useState<{
    order: CustomOrder;
    newTotal: string;
    reason: string;
    submitting: boolean;
    error: string | null;
  } | null>(null);
  const [updatingMfgId, setUpdatingMfgId] = useState<string | null>(null);

  // Confirm Dialog state (replaces window.confirm / window.alert)
  const [manualPayModal, setManualPayModal] = useState<{
    orderId: string;
    totalOrderValue: number;
    outstandingBalance: number;
    purpose: CustomOrderPaymentPurpose;
    paymentMethod: string;
    paymentReference: string;
    amountReceived: string;
    paymentDate: string;
    reason: string;
    evidenceReference: string;
    submitting: boolean;
    error: string | null;
  } | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<{
    title: string;
    message: string;
    confirmLabel: string;
    tone: 'danger' | 'success' | 'warning';
    onConfirm: () => Promise<void>;
  } | null>(null);

  // Review Moderation State
  const [reviewsList, setReviewsList] = useState<AdminCustomOrderReview[]>([]);
  const [isLoadingReviews, setIsLoadingReviews] = useState(false);
  const [reviewsFilter, setReviewsFilter] = useState<'ALL' | 'PENDING' | 'APPROVED' | 'HIDDEN'>('ALL');
  const [reviewActionLoadingId, setReviewActionLoadingId] = useState<string | null>(null);

  // Create Modal & Enhanced Form State
  const [showCreateModal, setShowCreateModal] = useState(initialCreateOpen);
  const [customerName, setCustomerName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [productName, setProductName] = useState('');
  const [description, setDescription] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [unitPrice, setUnitPrice] = useState('');
  const [discountAmount, setDiscountAmount] = useState('0');
  const [gstRate, setGstRate] = useState<number>(18);
  const [gstMode, setGstMode] = useState<GstPricingMode>('EXCLUSIVE');
  const [hsnSacCode, setHsnSacCode] = useState('');
  const [customerBillingType, setCustomerBillingType] = useState<'B2C' | 'B2B'>('B2C');
  const [customerLegalName, setCustomerLegalName] = useState('');
  const [customerGstin, setCustomerGstin] = useState('');
  const [supplierState, setSupplierState] = useState<string>('Telangana');
  const [deliveryType, setDeliveryType] = useState<CustomOrderDeliveryType>('STORE_PICKUP');

  // Home Delivery Address
  const [recipientName, setRecipientName] = useState('');
  const [recipientPhone, setRecipientPhone] = useState('');
  const [deliveryAddressLine1, setDeliveryAddressLine1] = useState('');
  const [deliveryAddressLine2, setDeliveryAddressLine2] = useState('');
  const [deliveryLandmark, setDeliveryLandmark] = useState('');
  const [deliveryCity, setDeliveryCity] = useState('');
  const [deliveryState, setDeliveryState] = useState('Telangana');
  const [deliveryPincode, setDeliveryPincode] = useState('');

  // Home Delivery Package Dimensions & Delhivery Quote
  const [packageLengthCm, setPackageLengthCm] = useState('15');
  const [packageWidthCm, setPackageWidthCm] = useState('15');
  const [packageHeightCm, setPackageHeightCm] = useState('10');
  const [actualWeightKg, setActualWeightKg] = useState('0.5');
  const [delhiveryServiceType, setDelhiveryServiceType] = useState<'SURFACE' | 'EXPRESS'>('SURFACE');
  const [shippingQuote, setShippingQuote] = useState<ShippingQuoteState | null>(null);
  const [shippingLoading, setShippingLoading] = useState(false);
  const [shippingError, setShippingError] = useState<string | null>(null);
  const [pincodeLookupStatus, setPincodeLookupStatus] = useState<string | null>(null);

  const [notes, setNotes] = useState('');
  const [createImageUrl, setCreateImageUrl] = useState('');
  const [createIsPublic, setCreateIsPublic] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Order Preview Confirmation Modal State
  const [isBuildingPreview, setIsBuildingPreview] = useState(false);
  const [showPreviewModal, setShowPreviewModal] = useState(false);
  const [previewPayload, setPreviewPayload] = useState<any | null>(null);
  const [previewApprovalHash, setPreviewApprovalHash] = useState<string | null>(null);
  const [previewIdempotencyKey, setPreviewIdempotencyKey] = useState<string | null>(null);

  // Stored Customer Profiles for Auto-Fill
  const [savedCustomers, setSavedCustomers] = useState<SavedCustomCustomer[]>([]);
  const [selectedSavedCustomer, setSelectedSavedCustomer] = useState<string>('');

  // Detail & Showcase Modals
  const [detailModalOrder, setDetailModalOrder] = useState<CustomOrder | null>(null);
  const [showcaseModalOrder, setShowcaseModalOrder] = useState<CustomOrder | null>(null);
  const [showcaseName, setShowcaseName] = useState('');
  const [showcaseImageUrl, setShowcaseImageUrl] = useState('');
  const [showcaseIsPublic, setShowcaseIsPublic] = useState(false);
  const [editCustomerName, setEditCustomerName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editAmount, setEditAmount] = useState('');
  const [editDeliveryType, setEditDeliveryType] = useState<CustomOrderDeliveryType>('STORE_PICKUP');
  const [editPaymentStatus, setEditPaymentStatus] = useState<CustomOrderPaymentStatus>('PAID');
  const [editNotes, setEditNotes] = useState('');
  const [editModalTab, setEditModalTab] = useState<'showcase' | 'details'>('showcase');
  const [isSavingShowcase, setIsSavingShowcase] = useState(false);
  const [isUploadingImage, setIsUploadingImage] = useState(false);
  const [uploadFeedback, setUploadFeedback] = useState<string | null>(null);

  // Active QR View Modal State
  const [activeQrOrder, setActiveQrOrder] = useState<CustomOrder | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [isVerifying, setIsVerifying] = useState(false);
  const [actionFeedback, setActionFeedback] = useState<string | null>(null);
  const [notificationWarning, setNotificationWarning] = useState<string | null>(null);
  const [fetchError, setFetchError] = useState<string | null>(null);

  const pollIntervalRef = useRef<NodeJS.Timeout | null>(null);
  const shippingDebounceRef = useRef<NodeJS.Timeout | null>(null);
  const recentlySavedRef = useRef<Map<string, { order: CustomOrder; timestamp: number }>>(new Map());

  // Invalidate order preview whenever any financial/delivery input edits happen
  const invalidatePreview = () => {
    if (previewPayload || previewApprovalHash || previewIdempotencyKey) {
      setPreviewPayload(null);
      setPreviewApprovalHash(null);
      setPreviewIdempotencyKey(null);
      setShowPreviewModal(false);
    }
  };

  // Load initial global GST settings
  useEffect(() => {
    fetch('/api/gst-settings')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.defaultPricingMode === 'INCLUSIVE' || data?.defaultPricingMode === 'EXCLUSIVE') {
          setGstMode(data.defaultPricingMode);
        }
        if (data?.supplierState) {
          setSupplierState(data.supplierState);
        }
      })
      .catch(() => {});
  }, []);

  // Fetch Custom Orders & saved customers directory
  const fetchCustomOrders = async () => {
    setIsLoading(true);
    setFetchError(null);
    try {
      const res = await fetch(`/api/admin/custom-orders?_t=${Date.now()}`, {
        headers: {
          ...getAuthHeaders(),
          'Cache-Control': 'no-cache, no-store, must-revalidate',
          Pragma: 'no-cache'
        },
        cache: 'no-store',
        credentials: 'include'
      });
      if (res.ok) {
        const data = await res.json();
        const items: CustomOrder[] = Array.isArray(data)
          ? data
          : data?.customOrders || data?.orders || data?.data || [];
        if (Array.isArray(items)) {
          setCustomOrders(() => {
            const now = Date.now();
            return items.map((fetchedOrder: CustomOrder) => {
              const saved = recentlySavedRef.current.get(fetchedOrder.id);
              if (saved && now - saved.timestamp < 30000) {
                return { ...fetchedOrder, ...saved.order };
              }
              return fetchedOrder;
            });
          });
        }
      } else {
        const errJson = await res.json().catch(() => ({}));
        setFetchError(errJson.error || `Server responded with status ${res.status}`);
      }
    } catch (err: any) {
      setFetchError(err.message || 'Error connecting to database');
    } finally {
      setIsLoading(false);
    }
  };

  const fetchSavedCustomerDirectory = async () => {
    try {
      const res = await fetch('/api/admin/custom-orders/customers', {
        headers: getAuthHeaders(),
        credentials: 'include'
      });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data?.customers)) {
          setSavedCustomers((prev) => {
            const map = new Map<string, SavedCustomCustomer>();
            for (const c of prev) map.set(c.phone, c);
            for (const c of data.customers) {
              if (c.phone) map.set(c.phone, { ...map.get(c.phone), ...c });
            }
            return Array.from(map.values());
          });
        }
      }
    } catch {
      // non-blocking
    }
  };

  const fetchReviews = async () => {
    setIsLoadingReviews(true);
    try {
      const res = await fetch('/api/admin/custom-orders/reviews', {
        headers: getAuthHeaders(),
        credentials: 'include'
      });
      if (res.ok) {
        const data = await res.json();
        const items = Array.isArray(data) ? data : data?.reviews || data?.data || [];
        if (Array.isArray(items)) {
          setReviewsList(items);
        }
      }
    } catch {
      // ignore
    } finally {
      setIsLoadingReviews(false);
    }
  };

  useEffect(() => {
    fetchCustomOrders();
    fetchSavedCustomerDirectory();
    fetchReviews();
  }, []);

  // Poll active QR modal every 4 seconds when AWAITING_PAYMENT
  useEffect(() => {
    if (activeQrOrder && activeQrOrder.paymentStatus === 'AWAITING_PAYMENT' && !showcaseModalOrder && !isSavingShowcase) {
      pollIntervalRef.current = setInterval(async () => {
        try {
          const res = await fetch(`/api/admin/custom-orders/${activeQrOrder.id}?_t=${Date.now()}`, {
            headers: {
              ...getAuthHeaders(),
              'Cache-Control': 'no-cache, no-store',
              Pragma: 'no-cache'
            },
            cache: 'no-store',
            credentials: 'include'
          });
          if (res.ok) {
            const updated = await res.json();
            if (updated && updated.paymentStatus !== activeQrOrder.paymentStatus) {
              setActiveQrOrder(updated);
              setCustomOrders((prev) => prev.map((o) => (o.id === updated.id ? updated : o)));
              if (updated.paymentStatus === 'PAID' && onOrderPaid) onOrderPaid();
            }
          }
        } catch {
          // ignore
        }
      }, 4000);
    } else if (pollIntervalRef.current) {
      clearInterval(pollIntervalRef.current);
      pollIntervalRef.current = null;
    }

    return () => {
      if (pollIntervalRef.current) {
        clearInterval(pollIntervalRef.current);
        pollIntervalRef.current = null;
      }
    };
  }, [activeQrOrder, showcaseModalOrder, isSavingShowcase]);

  // Sync saved customers from orders & localStorage
  useEffect(() => {
    try {
      const stored = localStorage.getItem('nexra_admin_saved_custom_customers');
      let parsed = stored ? JSON.parse(stored) : [];
      if (!Array.isArray(parsed)) parsed = [];

      const mergedMap = new Map<string, SavedCustomCustomer>();
      for (const ord of customOrders) {
        const cleanP = String(ord.phone || '').trim().replace(/\D/g, '').slice(-10);
        if (cleanP.length === 10 && !mergedMap.has(cleanP)) {
          mergedMap.set(cleanP, {
            customerName: ord.customerName,
            phone: cleanP,
            email: ord.email || undefined,
            deliveryType: ord.deliveryType || 'STORE_PICKUP',
            deliveryAddressLine1: ord.deliveryAddressLine1 || undefined,
            deliveryAddressLine2: ord.deliveryAddressLine2 || undefined,
            deliveryLandmark: ord.deliveryLandmark || undefined,
            deliveryCity: ord.deliveryCity || undefined,
            deliveryState: ord.deliveryState || undefined,
            deliveryPincode: ord.deliveryPincode || undefined
          });
        }
      }
      for (const c of parsed) {
        if (c?.phone) {
          mergedMap.set(c.phone, { ...mergedMap.get(c.phone), ...c });
        }
      }
      const list = Array.from(mergedMap.values()).sort((a, b) => (b.lastUsed || 0) - (a.lastUsed || 0));
      setSavedCustomers(list);
    } catch {
      // ignore
    }
  }, [customOrders]);

  // Background refresh every 20s
  useEffect(() => {
    if (activeTab !== 'ORDERS') return;
    const interval = setInterval(() => {
      if (!isSubmitting && !isSavingShowcase && !showcaseModalOrder && !showCreateModal) {
        fetchCustomOrders();
      }
    }, 20000);
    return () => clearInterval(interval);
  }, [activeTab, isSubmitting, isSavingShowcase, showcaseModalOrder, showCreateModal]);

  // Live volumetric estimate preview for Home Delivery display (non-authoritative UI preview, verified by backend API)
  const localWeightPreview = useMemo(() => {
    const l = Number(packageLengthCm);
    const w = Number(packageWidthCm);
    const h = Number(packageHeightCm);
    const act = Number(actualWeightKg);
    const divisor = shippingQuote?.volumetricDivisor || 5000;
    const validDims = Number.isFinite(l) && l > 0 && Number.isFinite(w) && w > 0 && Number.isFinite(h) && h > 0;
    const vol = validDims ? Math.round(((l * w * h) / divisor) * 1000) / 1000 : 0;
    const cleanAct = Number.isFinite(act) && act > 0 ? Math.round(act * 1000) / 1000 : 0;
    const chg = Math.max(cleanAct, vol);
    return {
      actualWeightKg: shippingQuote?.actualWeightKg ?? cleanAct,
      volumetricWeightKg: shippingQuote?.volumetricWeightKg ?? vol,
      chargeableWeightKg: shippingQuote?.chargeableWeightKg ?? chg,
      divisor
    };
  }, [packageLengthCm, packageWidthCm, packageHeightCm, actualWeightKg, shippingQuote]);

  // Live Delhivery shipping calculation call
  const handleCalculateShipping = async (silentOnIncomplete = false) => {
    if (deliveryType !== 'HOME_DELIVERY') return;

    const cleanPin = deliveryPincode.trim().replace(/\D/g, '');
    const l = Number(packageLengthCm);
    const w = Number(packageWidthCm);
    const h = Number(packageHeightCm);
    const wt = Number(actualWeightKg);

    if (cleanPin.length !== 6) {
      if (!silentOnIncomplete) setShippingError('Enter a valid 6-digit destination PIN code to calculate Delhivery charges.');
      setShippingQuote(null);
      return;
    }
    if (!Number.isFinite(l) || l <= 0 || !Number.isFinite(w) || w <= 0 || !Number.isFinite(h) || h <= 0 || !Number.isFinite(wt) || wt <= 0) {
      if (!silentOnIncomplete) setShippingError('Box Length, Width, Height (cm) and Actual Weight (kg) must all be > 0.');
      setShippingQuote(null);
      return;
    }

    setShippingLoading(true);
    setShippingError(null);
    invalidatePreview();

    try {
      const qtyNum = Math.max(1, Math.floor(Number(quantity) || 1));
      const priceNum = Number(unitPrice) || 0;
      const discNum = Math.max(0, Number(discountAmount) || 0);

      const res = await fetch('/api/admin/custom-orders/calculate-shipping', {
        method: 'POST',
        headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
        credentials: 'include',
        body: JSON.stringify({
          destinationPincode: cleanPin,
          lengthCm: l,
          widthCm: w,
          heightCm: h,
          actualWeightKg: wt,
          orderValue: Math.max(0, qtyNum * priceNum - discNum),
          preferredService: delhiveryServiceType
        })
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success || !data?.serviceable) {
        setShippingQuote(data?.actualWeightKg ? data : null);
        setShippingError(data?.error || 'Delhivery shipping estimation failed or PIN code is not serviceable.');
        return;
      }

      setShippingQuote(data);
      setShippingError(null);
      if (data.city && !deliveryCity) setDeliveryCity(data.city);
    } catch (err: any) {
      setShippingQuote(null);
      setShippingError(err?.message || 'Unable to connect to Delhivery shipping calculator.');
    } finally {
      setShippingLoading(false);
    }
  };

  // PIN code lookup for City & State autofill when 6 digits entered
  useEffect(() => {
    if (!showCreateModal || deliveryType !== 'HOME_DELIVERY') return;
    const cleanPin = deliveryPincode.trim().replace(/\D/g, '');
    if (cleanPin.length !== 6) {
      setPincodeLookupStatus(null);
      return;
    }

    let cancelled = false;
    lookupPincode(cleanPin)
      .then((info) => {
        if (cancelled || !info) return;
        if (info.city) setDeliveryCity(info.city);
        if (info.state) setDeliveryState(info.state);
        setPincodeLookupStatus(`PIN verified: ${info.city || ''}${info.state ? `, ${info.state}` : ''}`);
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [showCreateModal, deliveryType, deliveryPincode]);

  // Debounced auto-refresh of Delhivery shipping estimate when PIN / L / W / H / Weight / Service changes
  useEffect(() => {
    if (!showCreateModal || deliveryType !== 'HOME_DELIVERY') return;

    if (shippingDebounceRef.current) clearTimeout(shippingDebounceRef.current);

    const cleanPin = deliveryPincode.trim().replace(/\D/g, '');
    const l = Number(packageLengthCm);
    const w = Number(packageWidthCm);
    const h = Number(packageHeightCm);
    const wt = Number(actualWeightKg);

    if (cleanPin.length === 6 && l > 0 && w > 0 && h > 0 && wt > 0) {
      shippingDebounceRef.current = setTimeout(() => {
        handleCalculateShipping(true);
      }, 550);
    } else {
      setShippingQuote(null);
      setShippingError(null);
    }

    return () => {
      if (shippingDebounceRef.current) clearTimeout(shippingDebounceRef.current);
    };
  }, [
    showCreateModal,
    deliveryType,
    deliveryPincode,
    packageLengthCm,
    packageWidthCm,
    packageHeightCm,
    actualWeightKg,
    delhiveryServiceType
  ]);

  // Live GST Breakdown calculation using shared centralized engine
  const liveGst = useMemo(() => {
    const qtyNum = Math.max(1, Math.floor(Number(quantity) || 1));
    const unitNum = Math.max(0, Number(unitPrice) || 0);
    const discNum = Math.max(0, Number(discountAmount) || 0);
    const delivCharges = deliveryType === 'HOME_DELIVERY' && shippingQuote?.success ? shippingQuote.deliveryCharges : 0;
    const delivPricingMode = deliveryType === 'HOME_DELIVERY' && shippingQuote?.deliveryChargesPricingMode
      ? shippingQuote.deliveryChargesPricingMode
      : 'INCLUSIVE';

    return calculateGstBreakdown({
      items: [
        {
          id: 'preview-item',
          name: productName || description || 'Custom Order',
          quantity: qtyNum,
          unitPrice: unitNum,
          gstRate,
          pricingMode: gstMode
        }
      ],
      discountAmount: discNum,
      deliveryMethod: deliveryType === 'STORE_PICKUP' ? 'STORE_PICKUP' : 'HOME_DELIVERY',
      deliveryCharges: delivCharges,
      deliveryChargesPricingMode: delivPricingMode,
      supplierState,
      destinationState: deliveryType === 'STORE_PICKUP' ? supplierState : deliveryState,
      defaultPricingMode: gstMode
    });
  }, [quantity, unitPrice, discountAmount, gstRate, gstMode, deliveryType, shippingQuote, supplierState, deliveryState, productName, description]);

  // Live integer-paise advance / balance breakdown mirroring server logic
  const liveAdvanceBreakdown = useMemo(() => {
    const totalPaise = Math.max(0, Math.round(Number(liveGst.finalPayableAmount || 0) * 100));
    if (paymentCollectionType !== 'ADVANCE' || totalPaise <= 0) {
      return {
        isAdvance: false,
        initialPayablePaise: totalPaise,
        remainingBalancePaise: 0,
        effectivePercent: 100,
        error: null as string | null
      };
    }
    if (advanceType === 'PERCENTAGE') {
      const pct = Number(advancePercentage);
      if (!Number.isFinite(pct) || pct <= 0 || pct >= 100) {
        return {
          isAdvance: true,
          initialPayablePaise: 0,
          remainingBalancePaise: totalPaise,
          effectivePercent: 0,
          error: 'Advance percentage must be greater than 0% and less than 100%.'
        };
      }
      const advPaise = Math.round((totalPaise * pct) / 100);
      if (advPaise <= 0 || advPaise >= totalPaise) {
        return {
          isAdvance: true,
          initialPayablePaise: 0,
          remainingBalancePaise: totalPaise,
          effectivePercent: 0,
          error: 'Advance amount must be between ₹0.01 and less than total order value.'
        };
      }
      return {
        isAdvance: true,
        initialPayablePaise: advPaise,
        remainingBalancePaise: totalPaise - advPaise,
        effectivePercent: pct,
        error: null
      };
    }
    const fixedAmt = Number(fixedAdvanceAmount);
    const fixedPaise = Math.round((Number.isFinite(fixedAmt) ? fixedAmt : 0) * 100);
    if (fixedPaise <= 0 || fixedPaise >= totalPaise) {
      return {
        isAdvance: true,
        initialPayablePaise: 0,
        remainingBalancePaise: totalPaise,
        effectivePercent: 0,
        error: `Fixed advance must be between ₹0.01 and ₹${((totalPaise - 1) / 100).toFixed(2)}.`
      };
    }
    return {
      isAdvance: true,
      initialPayablePaise: fixedPaise,
      remainingBalancePaise: totalPaise - fixedPaise,
      effectivePercent: Number(((fixedPaise / totalPaise) * 100).toFixed(2)),
      error: null
    };
  }, [liveGst.finalPayableAmount, paymentCollectionType, advanceType, advancePercentage, fixedAdvanceAmount]);

  const saveCustomerDetails = (customer: SavedCustomCustomer) => {
    try {
      const cleanP = customer.phone.replace(/\D/g, '').slice(0, 10);
      if (cleanP.length !== 10) return;

      const newEntry: SavedCustomCustomer = {
        ...customer,
        phone: cleanP,
        lastUsed: Date.now()
      };

      setSavedCustomers((prev) => {
        const updated = [newEntry, ...prev.filter((c) => c.phone !== cleanP)];
        try {
          localStorage.setItem('nexra_admin_saved_custom_customers', JSON.stringify(updated.slice(0, 100)));
        } catch {
          // ignore
        }
        return updated;
      });
    } catch {
      // ignore
    }
  };

  const applySavedCustomerProfile = (matched: SavedCustomCustomer) => {
    setCustomerName(matched.customerName || '');
    setPhone(matched.phone || '');
    setEmail(matched.email || '');
    setRecipientName(matched.customerName || '');
    setRecipientPhone(matched.phone || '');
    if (matched.deliveryAddressLine1) setDeliveryAddressLine1(matched.deliveryAddressLine1);
    if (matched.deliveryAddressLine2) setDeliveryAddressLine2(matched.deliveryAddressLine2);
    if (matched.deliveryLandmark) setDeliveryLandmark(matched.deliveryLandmark);
    if (matched.deliveryCity) setDeliveryCity(matched.deliveryCity);
    if (matched.deliveryState) setDeliveryState(matched.deliveryState);
    if (matched.deliveryPincode) setDeliveryPincode(matched.deliveryPincode);
    invalidatePreview();
  };

  const handleSelectSavedCustomer = (phoneOrName: string) => {
    setSelectedSavedCustomer(phoneOrName);
    if (!phoneOrName) return;

    const matched = savedCustomers.find(
      (c) => c.phone === phoneOrName || c.customerName.toLowerCase() === phoneOrName.toLowerCase()
    );
    if (matched) {
      applySavedCustomerProfile(matched);
      setFormError(null);
      setActionFeedback(`Auto-filled saved details for ${matched.customerName}!`);
      setTimeout(() => setActionFeedback(null), 3000);
    }
  };

  const resetCreateForm = () => {
    setCustomerName('');
    setPhone('');
    setEmail('');
    setProductName('');
    setDescription('');
    setQuantity('1');
    setUnitPrice('');
    setDiscountAmount('0');
    setGstRate(18);
    setDeliveryType('STORE_PICKUP');
    setRecipientName('');
    setRecipientPhone('');
    setDeliveryAddressLine1('');
    setDeliveryAddressLine2('');
    setDeliveryLandmark('');
    setDeliveryCity('');
    setDeliveryState(supplierState || 'Telangana');
    setDeliveryPincode('');
    setPackageLengthCm('15');
    setPackageWidthCm('15');
    setPackageHeightCm('10');
    setActualWeightKg('0.5');
    setDelhiveryServiceType('SURFACE');
    setShippingQuote(null);
    setShippingError(null);
    setPincodeLookupStatus(null);
    setNotes('');
    setCreateImageUrl('');
    setCreateIsPublic(false);
    setSelectedSavedCustomer('');
    setFormError(null);
    setPreviewPayload(null);
    setPreviewApprovalHash(null);
    setShowPreviewModal(false);
  };

  const handleGenerateNewQrForCustomer = (order: CustomOrder) => {
    const cleanP = String(order.phone || '').replace(/\D/g, '').slice(-10);
    setCustomerName(order.customerName || '');
    setPhone(cleanP);
    setEmail(order.email || '');
    setRecipientName(order.customerName || '');
    setRecipientPhone(cleanP);
    setDeliveryType(order.deliveryType || 'STORE_PICKUP');
    setProductName(order.customOrderName || '');
    setDescription(order.description || '');
    setQuantity(String(order.quantity || 1));
    setUnitPrice(order.unitPrice ? String(order.unitPrice) : '');
    setDiscountAmount(order.discountAmount ? String(order.discountAmount) : '0');
    if (order.gstRate !== undefined && order.gstRate !== null) setGstRate(Number(order.gstRate));
    if (order.gstMode === 'INCLUSIVE' || order.gstMode === 'EXCLUSIVE') setGstMode(order.gstMode);
    setDeliveryAddressLine1(order.deliveryAddressLine1 || '');
    setDeliveryAddressLine2(order.deliveryAddressLine2 || '');
    setDeliveryLandmark(order.deliveryLandmark || '');
    setDeliveryCity(order.deliveryCity || '');
    setDeliveryState(order.deliveryState || supplierState || 'Telangana');
    setDeliveryPincode(order.deliveryPincode || '');
    if (order.packageLengthCm) setPackageLengthCm(String(order.packageLengthCm));
    if (order.packageWidthCm) setPackageWidthCm(String(order.packageWidthCm));
    if (order.packageHeightCm) setPackageHeightCm(String(order.packageHeightCm));
    if (order.actualWeightKg) setActualWeightKg(String(order.actualWeightKg));
    setNotes(order.notes || '');
    setSelectedSavedCustomer(cleanP);
    setPreviewPayload(null);
    setPreviewApprovalHash(null);
    setShowPreviewModal(false);
    setActiveQrOrder(null);
    setShowCreateModal(true);
    setFormError(null);
    setActionFeedback(`Customer details auto-filled from ${order.id}! Review, preview order & generate 1-hour QR.`);
    setTimeout(() => setActionFeedback(null), 4500);
  };

  // Step 1: Preview Order (validates & fetches signed server GST + live Delhivery quote)
  const handlePreviewOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!customerName.trim() || customerName.trim().length < 2) {
      setFormError('Customer Name is required (minimum 2 characters).');
      return;
    }

    const cleanPhone = phone.trim().replace(/\D/g, '');
    if (!/^[6-9]\d{9}$/.test(cleanPhone)) {
      setFormError('Valid 10-digit Indian mobile number is required.');
      return;
    }

    if (email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setFormError('Please enter a valid customer email address.');
      return;
    }

    if (!productName.trim()) {
      setFormError('Product Name is required.');
      return;
    }

    const qtyNum = Math.max(1, Math.floor(Number(quantity) || 0));
    const priceNum = Number(unitPrice);
    if (qtyNum < 1 || !Number.isFinite(priceNum) || priceNum <= 0) {
      setFormError('Quantity (>= 1) and Unit Price (> ₹0) are required.');
      return;
    }

    if (deliveryType === 'HOME_DELIVERY') {
      if (!deliveryAddressLine1.trim() || !deliveryCity.trim() || !deliveryState.trim()) {
        setFormError('Complete Delivery Address (Address Line 1, City, State) is required for Home Delivery.');
        return;
      }
      if (!/^[1-9]\d{5}$/.test(deliveryPincode.trim())) {
        setFormError('Valid 6-digit destination PIN code is required for Home Delivery.');
        return;
      }
      if (shippingLoading) {
        setFormError('Calculating live Delhivery shipping charges... please wait a moment.');
        return;
      }
      if (shippingError || !shippingQuote?.success || !shippingQuote?.serviceable) {
        setFormError(
          shippingError ||
            'Delhivery serviceability & delivery charge calculation is required before previewing Home Delivery orders.'
        );
        return;
      }
    }

    setIsBuildingPreview(true);
    try {
      const res = await fetch('/api/admin/custom-orders/preview', {
        method: 'POST',
        headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
        credentials: 'include',
        body: JSON.stringify({
          customerName: customerName.trim(),
          phone: cleanPhone,
          email: email.trim() || undefined,
          customOrderName: productName.trim(),
          description: description.trim() || undefined,
          quantity: qtyNum,
          unitPrice: priceNum,
          discountAmount: Math.max(0, Number(discountAmount) || 0),
          gstRate,
          gstMode,
          hsnSacCode: hsnSacCode.trim() || undefined,
          customerBillingType,
          customerLegalName: customerBillingType === 'B2B' ? customerLegalName.trim() || undefined : undefined,
          customerGstin: customerBillingType === 'B2B' ? customerGstin.trim().toUpperCase() || undefined : undefined,
          deliveryType,
          deliveryAddressLine1: deliveryType === 'HOME_DELIVERY' ? deliveryAddressLine1.trim() : undefined,
          deliveryAddressLine2: deliveryType === 'HOME_DELIVERY' ? deliveryAddressLine2.trim() || undefined : undefined,
          deliveryLandmark: deliveryType === 'HOME_DELIVERY' ? deliveryLandmark.trim() || undefined : undefined,
          deliveryCity: deliveryType === 'HOME_DELIVERY' ? deliveryCity.trim() : undefined,
          deliveryState: deliveryType === 'HOME_DELIVERY' ? deliveryState.trim() : undefined,
          deliveryPincode: deliveryType === 'HOME_DELIVERY' ? deliveryPincode.trim() : undefined,
          packageLengthCm: deliveryType === 'HOME_DELIVERY' ? Number(packageLengthCm) : undefined,
          packageWidthCm: deliveryType === 'HOME_DELIVERY' ? Number(packageWidthCm) : undefined,
          packageHeightCm: deliveryType === 'HOME_DELIVERY' ? Number(packageHeightCm) : undefined,
          actualWeightKg: deliveryType === 'HOME_DELIVERY' ? Number(actualWeightKg) : undefined,
          delhiveryServiceType: deliveryType === 'HOME_DELIVERY' ? delhiveryServiceType : undefined,
          paymentCollectionType,
          advanceType: paymentCollectionType === 'ADVANCE' ? advanceType : undefined,
          advancePercentage:
            paymentCollectionType === 'ADVANCE' && advanceType === 'PERCENTAGE'
              ? Number(advancePercentage)
              : undefined,
          fixedAdvanceAmount:
            paymentCollectionType === 'ADVANCE' && advanceType === 'FIXED'
              ? Number(fixedAdvanceAmount)
              : undefined
        })
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.approvedPayloadHash) {
        throw new Error(data?.error || 'Order preview validation failed.');
      }

      setPreviewPayload(data.preview);
      setPreviewApprovalHash(data.approvedPayloadHash);
      setPreviewIdempotencyKey(
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `co-idem-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
      );
      setShowPreviewModal(true);
    } catch (err: any) {
      setFormError(err?.message || 'Unable to prepare order preview.');
    } finally {
      setIsBuildingPreview(false);
    }
  };

  // Step 2: Confirm Preview & Generate 1-Hour Cashfree QR + Send Customer Notifications
  const handleConfirmAndGenerateQr = async () => {
    if (!previewPayload || !previewApprovalHash) {
      setFormError('Please preview the order before confirming.');
      setShowPreviewModal(false);
      return;
    }

    setIsSubmitting(true);
    setFormError(null);
    setNotificationWarning(null);

    const cleanPhone = phone.trim().replace(/\D/g, '');
    try {
      const res = await fetch('/api/admin/custom-orders', {
        method: 'POST',
        headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
        credentials: 'include',
        body: JSON.stringify({
          workflow: 'ENHANCED',
          previewConfirmed: true,
          previewApprovalHash,
          previewExpiresAt: previewPayload.previewExpiresAt,
          idempotencyKey: previewIdempotencyKey || previewApprovalHash,
          customerName: customerName.trim(),
          phone: cleanPhone,
          email: email.trim() || undefined,
          customOrderName: productName.trim(),
          description: description.trim() || undefined,
          quantity: previewPayload.quantity,
          unitPrice: previewPayload.unitPrice,
          discountAmount: previewPayload.discountAmount,
          gstRate: previewPayload.gstRate,
          gstMode: previewPayload.gstMode,
          hsnSacCode: hsnSacCode.trim() || undefined,
          customerBillingType,
          customerLegalName: customerBillingType === 'B2B' ? customerLegalName.trim() || undefined : undefined,
          customerGstin: customerBillingType === 'B2B' ? customerGstin.trim().toUpperCase() || undefined : undefined,
          deliveryType,
          deliveryAddressLine1: deliveryType === 'HOME_DELIVERY' ? deliveryAddressLine1.trim() : undefined,
          deliveryAddressLine2: deliveryType === 'HOME_DELIVERY' ? deliveryAddressLine2.trim() || undefined : undefined,
          deliveryLandmark: deliveryType === 'HOME_DELIVERY' ? deliveryLandmark.trim() || undefined : undefined,
          deliveryCity: deliveryType === 'HOME_DELIVERY' ? deliveryCity.trim() : undefined,
          deliveryState: deliveryType === 'HOME_DELIVERY' ? deliveryState.trim() : undefined,
          deliveryPincode: deliveryType === 'HOME_DELIVERY' ? deliveryPincode.trim() : undefined,
          packageLengthCm: deliveryType === 'HOME_DELIVERY' ? Number(packageLengthCm) : undefined,
          packageWidthCm: deliveryType === 'HOME_DELIVERY' ? Number(packageWidthCm) : undefined,
          packageHeightCm: deliveryType === 'HOME_DELIVERY' ? Number(packageHeightCm) : undefined,
          actualWeightKg: deliveryType === 'HOME_DELIVERY' ? Number(actualWeightKg) : undefined,
          delhiveryServiceType: deliveryType === 'HOME_DELIVERY' ? delhiveryServiceType : undefined,
          paymentCollectionType,
          advanceType: paymentCollectionType === 'ADVANCE' ? advanceType : undefined,
          advancePercentage:
            paymentCollectionType === 'ADVANCE' && advanceType === 'PERCENTAGE'
              ? Number(advancePercentage)
              : undefined,
          fixedAdvanceAmount:
            paymentCollectionType === 'ADVANCE' && advanceType === 'FIXED'
              ? Number(fixedAdvanceAmount)
              : undefined,
          notes: notes.trim() || undefined,
          imageUrl: createImageUrl.trim() || undefined,
          isPublic: createIsPublic,
          validityMinutes: 60
        })
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || 'Failed to generate Cashfree QR order.');
      }

      if (data.customOrder) {
        saveCustomerDetails({
          customerName: customerName.trim(),
          phone: cleanPhone,
          email: email.trim() || undefined,
          deliveryType,
          deliveryAddressLine1: deliveryType === 'HOME_DELIVERY' ? deliveryAddressLine1.trim() : undefined,
          deliveryAddressLine2: deliveryType === 'HOME_DELIVERY' ? deliveryAddressLine2.trim() : undefined,
          deliveryLandmark: deliveryType === 'HOME_DELIVERY' ? deliveryLandmark.trim() : undefined,
          deliveryCity: deliveryType === 'HOME_DELIVERY' ? deliveryCity.trim() : undefined,
          deliveryState: deliveryType === 'HOME_DELIVERY' ? deliveryState.trim() : undefined,
          deliveryPincode: deliveryType === 'HOME_DELIVERY' ? deliveryPincode.trim() : undefined
        });

        setCustomOrders((prev) => [data.customOrder, ...prev.filter((o) => o.id !== data.customOrder.id)]);
        resetCreateForm();
        setShowCreateModal(false);
        setActiveQrOrder(data.customOrder);

        // Check if Email or SMS/WhatsApp failed — show clear warning while retaining order & QR
        const notifFailures: string[] = [];
        if (data.notifications?.email && !data.notifications.email.success) {
          notifFailures.push(`Email: ${data.notifications.email.error || 'failed'}`);
        }
        if (data.notifications?.sms && !data.notifications.sms.success) {
          notifFailures.push(`SMS/WhatsApp: ${data.notifications.sms.error || 'failed'}`);
        }
        if (notifFailures.length > 0) {
          setNotificationWarning(
            `Order ${data.customOrder.id} and Cashfree QR were saved, but notification delivery had issues — ${notifFailures.join(' | ')}. You can retry sending from the order actions.`
          );
        }

        setActionFeedback(
          data.customOrder.isSimulated
            ? `Custom order ${data.customOrder.id} created with 1-hour test preview QR.`
            : `Custom order ${data.customOrder.id} & 1-hour Cashfree QR generated!`
        );
        setTimeout(() => setActionFeedback(null), 5000);
        if (onOrdersChange) onOrdersChange();
      }
    } catch (err: any) {
      setFormError(err?.message || 'Error creating custom order.');
      setShowPreviewModal(false);
    } finally {
      setIsSubmitting(false);
    }
  };

  // Regenerate Expired QR Code on SAME CustomOrder record
  const handleRegenerateExpiredQr = async (order: CustomOrder) => {
    setIsRegeneratingId(order.id);
    try {
      const res = await fetch(`/api/admin/custom-orders/${encodeURIComponent(order.id)}/regenerate-qr`, {
        method: 'POST',
        headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
        credentials: 'include',
        body: JSON.stringify({ notifyCustomer: true })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setActionFeedback(data?.error || 'Could not regenerate expired QR code.');
        return;
      }

      if (data.customOrder) {
        recentlySavedRef.current.set(data.customOrder.id, { order: data.customOrder, timestamp: Date.now() });
        setCustomOrders((prev) => prev.map((o) => (o.id === data.customOrder.id ? data.customOrder : o)));
        if (activeQrOrder?.id === data.customOrder.id) setActiveQrOrder(data.customOrder);
        if (detailModalOrder?.id === data.customOrder.id) setDetailModalOrder(data.customOrder);
        setActionFeedback(data.message || 'New 1-hour Cashfree QR generated on same order.');
        if (onOrdersChange) onOrdersChange();
      }
    } catch (err: any) {
      setActionFeedback('Failed to regenerate QR: ' + (err?.message || 'Network error'));
    } finally {
      setIsRegeneratingId(null);
    }
  };

  // Resend Email or SMS/WhatsApp ONLY (without touching Cashfree)
  const handleResendNotification = async (orderId: string, channel: 'email' | 'sms') => {
    setResendingState({ id: orderId, channel });
    try {
      const endpoint =
        channel === 'email'
          ? `/api/admin/custom-orders/${encodeURIComponent(orderId)}/resend-email`
          : `/api/admin/custom-orders/${encodeURIComponent(orderId)}/resend-message`;
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
        credentials: 'include'
      });
      const data = await res.json().catch(() => ({}));
      if (data.customOrder) {
        recentlySavedRef.current.set(data.customOrder.id, { order: data.customOrder, timestamp: Date.now() });
        setCustomOrders((prev) => prev.map((o) => (o.id === data.customOrder.id ? data.customOrder : o)));
        if (activeQrOrder?.id === data.customOrder.id) setActiveQrOrder(data.customOrder);
        if (detailModalOrder?.id === data.customOrder.id) setDetailModalOrder(data.customOrder);
      }

      if (res.ok) {
        setActionFeedback(data.message || `${channel === 'email' ? 'Email' : 'Message'} sent successfully.`);
      } else {
        setNotificationWarning(data.error || `Failed to resend ${channel}.`);
      }
    } catch (err: any) {
      setNotificationWarning(`Failed to resend ${channel}: ${err?.message || 'Network error'}`);
    } finally {
      setResendingState(null);
    }
  };

  // Upload image
  const handleUploadImageFile = async (file: File, target: 'create' | 'modal') => {
    if (!file) return;
    setIsUploadingImage(true);
    setUploadFeedback(null);

    const readLocalFile = (): Promise<string> =>
      new Promise((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result as string);
        reader.onerror = () => resolve('');
        reader.readAsDataURL(file);
      });

    try {
      const formData = new FormData();
      formData.append('image', file);

      let uploadHeaders: Record<string, string> = {};
      if (getAuthHeadersForFormData) {
        uploadHeaders = getAuthHeadersForFormData();
      } else {
        const base = getAuthHeaders();
        for (const [k, v] of Object.entries(base)) {
          if (k.toLowerCase() !== 'content-type') uploadHeaders[k] = v;
        }
      }

      const res = await fetch('/api/admin/custom-orders/upload-image', {
        method: 'POST',
        headers: uploadHeaders,
        credentials: 'include',
        body: formData
      });

      let finalUrl = '';
      if ((res.headers.get('content-type') || '').includes('application/json')) {
        const data = await res.json().catch(() => ({}));
        if (res.ok && data.url) finalUrl = data.url;
      }
      if (!finalUrl) finalUrl = await readLocalFile();

      if (target === 'create') setCreateImageUrl(finalUrl);
      else setShowcaseImageUrl(finalUrl);
      setUploadFeedback('Image attached successfully.');
      setTimeout(() => setUploadFeedback(null), 3000);
    } catch (err: any) {
      setUploadFeedback(`Upload failed: ${err.message}`);
    } finally {
      setIsUploadingImage(false);
    }
  };

  const handleOpenShowcaseModal = (order: CustomOrder) => {
    setShowcaseModalOrder(order);
    setShowcaseName(order.customOrderName || order.description || '');
    setShowcaseImageUrl(order.imageUrl || '');
    setShowcaseIsPublic(Boolean(order.isPublic));
    setEditCustomerName(order.customerName || '');
    setEditPhone(order.phone || '');
    setEditEmail(order.email || '');
    setEditDescription(order.description || '');
    setEditAmount(order.amount != null ? String(order.amount) : '');
    setEditDeliveryType(order.deliveryType || 'STORE_PICKUP');
    setEditPaymentStatus(order.paymentStatus || 'PAID');
    setEditNotes(order.notes || '');
    setEditModalTab('showcase');
    setUploadFeedback(null);
  };

  const handleSaveShowcaseSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!showcaseModalOrder) return;
    setIsSavingShowcase(true);
    setUploadFeedback(null);
    try {
      const payload: any = {
        customOrderName: showcaseName.trim() || null,
        imageUrl: showcaseImageUrl.trim() || null,
        isPublic: Boolean(showcaseIsPublic),
        customerName: editCustomerName.trim() || undefined,
        phone: editPhone.trim() || undefined,
        email: editEmail.trim() || undefined,
        description: editDescription.trim() || undefined,
        deliveryType: editDeliveryType,
        paymentStatus: editPaymentStatus || showcaseModalOrder.paymentStatus || 'PAID',
        notes: editNotes.trim() || undefined,
        createdAt: showcaseModalOrder.createdAt
      };
      if (editAmount && !isNaN(Number(editAmount))) payload.amount = Number(editAmount);

      const res = await fetch(`/api/admin/custom-orders/${encodeURIComponent(showcaseModalOrder.id)}`, {
        method: 'PATCH',
        headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
        credentials: 'include',
        body: JSON.stringify(payload)
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.customOrder) throw new Error(data.error || 'Failed to update custom order');

      recentlySavedRef.current.set(data.customOrder.id, { order: data.customOrder, timestamp: Date.now() });
      setCustomOrders((prev) => prev.map((o) => (o.id === data.customOrder.id ? { ...o, ...data.customOrder } : o)));
      if (activeQrOrder?.id === data.customOrder.id) setActiveQrOrder(data.customOrder);
      setShowcaseModalOrder(null);
      setActionFeedback('Custom order updated successfully.');
      setTimeout(() => setActionFeedback(null), 4000);
      if (onOrdersChange) onOrdersChange();
    } catch (err: any) {
      setUploadFeedback(`Save failed: ${err.message}`);
    } finally {
      setIsSavingShowcase(false);
    }
  };

  const handleTogglePublic = async (order: CustomOrder) => {
    const newStatus = !order.isPublic;
    try {
      const res = await fetch(`/api/admin/custom-orders/${encodeURIComponent(order.id)}`, {
        method: 'PATCH',
        headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
        credentials: 'include',
        body: JSON.stringify({ isPublic: newStatus })
      });
      const data = await res.json();
      if (res.ok && data.customOrder) {
        recentlySavedRef.current.set(data.customOrder.id, { order: data.customOrder, timestamp: Date.now() });
        setCustomOrders((prev) => prev.map((o) => (o.id === data.customOrder.id ? data.customOrder : o)));
        setActionFeedback(`Order #${order.id} ${newStatus ? 'published to' : 'hidden from'} showcase.`);
        setTimeout(() => setActionFeedback(null), 3000);
      }
    } catch (err: any) {
      setActionFeedback('Failed to update showcase status: ' + err.message);
    }
  };

  const handleVerifyStatus = async (orderId: string) => {
    setIsVerifying(true);
    try {
      const res = await fetch(`/api/admin/custom-orders/${encodeURIComponent(orderId)}/verify-status`, {
        method: 'POST',
        headers: getAuthHeaders(),
        credentials: 'include'
      });
      const data = await res.json();
      if (res.ok && data.customOrder) {
        recentlySavedRef.current.set(data.customOrder.id, { order: data.customOrder, timestamp: Date.now() });
        setCustomOrders((prev) => prev.map((o) => (o.id === data.customOrder.id ? data.customOrder : o)));
        if (activeQrOrder?.id === data.customOrder.id) setActiveQrOrder(data.customOrder);
        if (detailModalOrder?.id === data.customOrder.id) setDetailModalOrder(data.customOrder);
        setActionFeedback(data.message || 'Payment status checked.');
        if (data.customOrder.paymentStatus === 'PAID' && onOrderPaid) onOrderPaid();
        if (onOrdersChange) onOrdersChange();
      } else {
        setActionFeedback(data.error || 'Payment has not been credited yet.');
      }
    } catch (err: any) {
      setActionFeedback('Verification check failed: ' + err.message);
    } finally {
      setIsVerifying(false);
    }
  };

  const handleMarkAsPaid = (orderId: string) => {
    const target = customOrders.find((o) => o.id === orderId);
    const totalVal = Number(target?.finalPayableAmount ?? target?.amount ?? 0);
    const outstanding =
      target?.outstandingBalance != null
        ? Number(target.outstandingBalance)
        : Math.max(0, totalVal - Number(target?.netReceivedAmount ?? target?.totalReceivedAmount ?? 0));
    const hasPrior = Number(target?.netReceivedAmount ?? target?.totalReceivedAmount ?? 0) > 0;
    const defaultPurpose: CustomOrderPaymentPurpose = hasPrior
      ? 'BALANCE'
      : target?.paymentCollectionType === 'ADVANCE'
        ? 'ADVANCE'
        : 'FULL';
    const prefill =
      defaultPurpose === 'ADVANCE' && Number(target?.requestedAdvanceAmount || 0) > 0
        ? Math.min(Number(target?.requestedAdvanceAmount), outstanding)
        : outstanding;

    setManualPayModal({
      orderId,
      totalOrderValue: totalVal,
      outstandingBalance: outstanding,
      purpose: defaultPurpose,
      paymentMethod: 'UPI_OFFLINE',
      paymentReference: '',
      amountReceived: prefill > 0 ? prefill.toFixed(2) : '',
      paymentDate: new Date().toISOString().slice(0, 10),
      reason: '',
      evidenceReference: '',
      submitting: false,
      error: null
    });
  };

  const handleSubmitManualPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualPayModal) return;
    setManualPayModal((prev) => (prev ? { ...prev, submitting: true, error: null } : prev));
    try {
      const res = await fetch(`/api/admin/custom-orders/${encodeURIComponent(manualPayModal.orderId)}/mark-paid`, {
        method: 'POST',
        headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
        credentials: 'include',
        body: JSON.stringify({
          purpose: manualPayModal.purpose,
          paymentMethod: manualPayModal.paymentMethod,
          paymentReference: manualPayModal.paymentReference.trim(),
          amountReceived: Number(manualPayModal.amountReceived),
          paymentDate: manualPayModal.paymentDate,
          reason: manualPayModal.reason.trim(),
          evidenceReference: manualPayModal.evidenceReference.trim() || undefined
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setManualPayModal((prev) => (prev ? { ...prev, submitting: false, error: data.error || 'Failed to record manual payment.' } : prev));
        return;
      }
      if (data.customOrder) {
        recentlySavedRef.current.set(data.customOrder.id, { order: data.customOrder, timestamp: Date.now() });
        setCustomOrders((prev) => prev.map((o) => (o.id === data.customOrder.id ? data.customOrder : o)));
        if (activeQrOrder?.id === data.customOrder.id) setActiveQrOrder(data.customOrder);
        if (ledgerModal?.order.id === data.customOrder.id) {
          setLedgerModal((prev) =>
            prev
              ? {
                  ...prev,
                  order: data.customOrder,
                  payments: data.customOrder.payments || prev.payments,
                  invoice: data.customOrder.invoice || prev.invoice
                }
              : prev
          );
        }
        setActionFeedback(data.message || 'Manual offline payment recorded with audit log (MANUAL_OFFLINE).');
        if (onOrderPaid) onOrderPaid();
        if (onOrdersChange) onOrdersChange();
      }
      setManualPayModal(null);
    } catch (err: any) {
      setManualPayModal((prev) => (prev ? { ...prev, submitting: false, error: err?.message || 'Request failed.' } : prev));
    }
  };

  const handleOpenLedger = async (order: CustomOrder) => {
    setLedgerModal({
      order,
      payments: order.payments || [],
      invoice: order.invoice || null,
      loading: true,
      error: null
    });
    try {
      const res = await fetch(`/api/admin/custom-orders/${encodeURIComponent(order.id)}/payments`, {
        headers: getAuthHeaders(),
        credentials: 'include'
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setLedgerModal((prev) => (prev ? { ...prev, loading: false, error: data?.error || 'Failed to load ledger.' } : prev));
        return;
      }
      setLedgerModal({
        order: data.order ? { ...data.order, payments: data.payments, paymentSummary: data.paymentSummary, invoice: data.invoice } : order,
        payments: Array.isArray(data.payments) ? data.payments : [],
        invoice: data.invoice || null,
        loading: false,
        error: null
      });
    } catch (err: any) {
      setLedgerModal((prev) => (prev ? { ...prev, loading: false, error: err?.message || 'Network error.' } : prev));
    }
  };

  const handleOpenRequestPaymentModal = (order: CustomOrder) => {
    const totalVal = Number(order.finalPayableAmount ?? order.amount ?? 0);
    const outstanding =
      order.outstandingBalance != null
        ? Number(order.outstandingBalance)
        : Math.max(0, totalVal - Number(order.netReceivedAmount ?? order.totalReceivedAmount ?? 0));
    const hasPrior = Number(order.netReceivedAmount ?? order.totalReceivedAmount ?? 0) > 0;
    setRequestPayModal({
      order,
      purpose: hasPrior ? 'BALANCE' : order.paymentCollectionType === 'ADVANCE' ? 'ADVANCE' : 'BALANCE',
      amount: outstanding > 0 ? outstanding.toFixed(2) : '',
      notifyCustomer: true,
      submitting: false,
      error: null
    });
  };

  const handleSubmitRequestPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!requestPayModal) return;
    setRequestPayModal((prev) => (prev ? { ...prev, submitting: true, error: null } : prev));
    try {
      const res = await fetch(`/api/admin/custom-orders/${encodeURIComponent(requestPayModal.order.id)}/request-payment`, {
        method: 'POST',
        headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
        credentials: 'include',
        body: JSON.stringify({
          purpose: requestPayModal.purpose,
          amount: Number(requestPayModal.amount),
          notifyCustomer: requestPayModal.notifyCustomer
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setRequestPayModal((prev) => (prev ? { ...prev, submitting: false, error: data?.error || 'Could not generate payment QR.' } : prev));
        return;
      }
      if (data.customOrder) {
        recentlySavedRef.current.set(data.customOrder.id, { order: data.customOrder, timestamp: Date.now() });
        setCustomOrders((prev) => prev.map((o) => (o.id === data.customOrder.id ? data.customOrder : o)));
        setActiveQrOrder(data.customOrder);
        if (ledgerModal?.order.id === data.customOrder.id) {
          setLedgerModal((prev) =>
            prev ? { ...prev, order: data.customOrder, payments: data.customOrder.payments || prev.payments } : prev
          );
        }
        setActionFeedback(data.message || `New ${requestPayModal.purpose} QR generated.`);
        if (onOrdersChange) onOrdersChange();
      }
      setRequestPayModal(null);
    } catch (err: any) {
      setRequestPayModal((prev) => (prev ? { ...prev, submitting: false, error: err?.message || 'Request failed.' } : prev));
    }
  };

  const handleSubmitRefund = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!refundModal) return;
    setRefundModal((prev) => (prev ? { ...prev, submitting: true, error: null } : prev));
    try {
      const res = await fetch(
        `/api/admin/custom-orders/${encodeURIComponent(refundModal.orderId)}/payments/${encodeURIComponent(refundModal.payment.id)}/refund`,
        {
          method: 'POST',
          headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
          credentials: 'include',
          body: JSON.stringify({
            refundAmount: Number(refundModal.refundAmount),
            refundReference: refundModal.refundReference.trim(),
            refundReason: refundModal.refundReason.trim()
          })
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setRefundModal((prev) => (prev ? { ...prev, submitting: false, error: data?.error || 'Refund recording failed.' } : prev));
        return;
      }
      if (data.customOrder) {
        recentlySavedRef.current.set(data.customOrder.id, { order: data.customOrder, timestamp: Date.now() });
        setCustomOrders((prev) => prev.map((o) => (o.id === data.customOrder.id ? data.customOrder : o)));
        if (ledgerModal?.order.id === data.customOrder.id) {
          setLedgerModal((prev) =>
            prev ? { ...prev, order: data.customOrder, payments: data.customOrder.payments || prev.payments } : prev
          );
        }
        setActionFeedback(data.message || 'Refund recorded with audit trail.');
        if (onOrdersChange) onOrdersChange();
      }
      setRefundModal(null);
    } catch (err: any) {
      setRefundModal((prev) => (prev ? { ...prev, submitting: false, error: err?.message || 'Network error.' } : prev));
    }
  };

  const handleSubmitAmendTotal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!amendModal) return;
    setAmendModal((prev) => (prev ? { ...prev, submitting: true, error: null } : prev));
    try {
      const res = await fetch(`/api/admin/custom-orders/${encodeURIComponent(amendModal.order.id)}/amend-total`, {
        method: 'POST',
        headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
        credentials: 'include',
        body: JSON.stringify({
          newTotal: Number(amendModal.newTotal),
          reason: amendModal.reason.trim()
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setAmendModal((prev) => (prev ? { ...prev, submitting: false, error: data?.error || 'Failed to amend order total.' } : prev));
        return;
      }
      if (data.customOrder) {
        recentlySavedRef.current.set(data.customOrder.id, { order: data.customOrder, timestamp: Date.now() });
        setCustomOrders((prev) => prev.map((o) => (o.id === data.customOrder.id ? data.customOrder : o)));
        if (ledgerModal?.order.id === data.customOrder.id) {
          setLedgerModal((prev) =>
            prev ? { ...prev, order: data.customOrder, payments: data.customOrder.payments || prev.payments } : prev
          );
        }
        setActionFeedback(data.message || 'Order total amended and balance recalculated.');
        if (onOrdersChange) onOrdersChange();
      }
      setAmendModal(null);
    } catch (err: any) {
      setAmendModal((prev) => (prev ? { ...prev, submitting: false, error: err?.message || 'Network error.' } : prev));
    }
  };

  const handleUpdateManufacturingStatus = async (orderId: string, manufacturingStatus: CustomOrderManufacturingStatus) => {
    setUpdatingMfgId(orderId);
    try {
      const res = await fetch(`/api/admin/custom-orders/${encodeURIComponent(orderId)}/manufacturing-status`, {
        method: 'PATCH',
        headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
        credentials: 'include',
        body: JSON.stringify({ manufacturingStatus })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setActionFeedback(data?.error || 'Could not update manufacturing status.');
        return;
      }
      if (data.customOrder) {
        recentlySavedRef.current.set(data.customOrder.id, { order: data.customOrder, timestamp: Date.now() });
        setCustomOrders((prev) => prev.map((o) => (o.id === data.customOrder.id ? { ...o, ...data.customOrder } : o)));
        if (ledgerModal?.order.id === data.customOrder.id) {
          setLedgerModal((prev) => (prev ? { ...prev, order: { ...prev.order, ...data.customOrder } } : prev));
        }
        setActionFeedback(`Manufacturing status updated to ${manufacturingStatus.replace(/_/g, ' ')}.`);
      }
    } catch (err: any) {
      setActionFeedback('Failed to update manufacturing status: ' + (err?.message || 'Network error'));
    } finally {
      setUpdatingMfgId(null);
    }
  };

  const handleDownloadAuthenticatedPdf = async (url: string, filename: string) => {
    try {
      const res = await fetch(url, { headers: getAuthHeaders(), credentials: 'include' });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        setActionFeedback(err?.error || 'Failed to download PDF.');
        return;
      }
      const blob = await res.blob();
      const objUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = objUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(objUrl), 3000);
    } catch (err: any) {
      setActionFeedback('PDF download failed: ' + (err?.message || 'Network error'));
    }
  };

  const handleCancelOrder = (orderId: string) => {
    setPendingConfirm({
      title: `Deactivate QR Code (${orderId})`,
      message: 'Deactivate and expire this Cashfree payment link/QR? The customer will no longer be able to pay with this QR.',
      confirmLabel: 'Deactivate QR',
      tone: 'warning',
      onConfirm: async () => {
        const res = await fetch(`/api/admin/custom-orders/${encodeURIComponent(orderId)}/cancel`, {
          method: 'POST',
          headers: getAuthHeaders(),
          credentials: 'include'
        });
        const data = await res.json();
        if (res.ok && data.customOrder) {
          recentlySavedRef.current.set(data.customOrder.id, { order: data.customOrder, timestamp: Date.now() });
          setCustomOrders((prev) => prev.map((o) => (o.id === data.customOrder.id ? data.customOrder : o)));
          if (activeQrOrder?.id === data.customOrder.id) setActiveQrOrder(data.customOrder);
          setActionFeedback('QR Code deactivated successfully.');
          if (onOrdersChange) onOrdersChange();
        }
      }
    });
  };

  const handleDeleteOrder = (orderId: string) => {
    setPendingConfirm({
      title: `Delete Order (${orderId})`,
      message: `Permanently delete cancelled/expired custom order ${orderId}? Its order sequence number will be released for reuse.`,
      confirmLabel: 'Delete Permanently',
      tone: 'danger',
      onConfirm: async () => {
        setIsDeletingId(orderId);
        try {
          const res = await fetch(`/api/admin/custom-orders/${encodeURIComponent(orderId)}`, {
            method: 'DELETE',
            headers: getAuthHeaders(),
            credentials: 'include'
          });
          const data = await res.json();
          if (res.ok) {
            recentlySavedRef.current.delete(orderId);
            setCustomOrders((prev) => prev.filter((o) => o.id !== orderId));
            if (activeQrOrder?.id === orderId) setActiveQrOrder(null);
            if (detailModalOrder?.id === orderId) setDetailModalOrder(null);
            setActionFeedback(`Order ${orderId} deleted.`);
            if (onOrdersChange) onOrdersChange();
            if (onOrderPaid) onOrderPaid();
          } else {
            setNotificationWarning(data.error || 'Failed to delete custom order.');
          }
        } finally {
          setIsDeletingId(null);
        }
      }
    });
  };

  const handleUpdateReviewStatus = async (reviewId: string, status: 'APPROVED' | 'HIDDEN' | 'PENDING') => {
    setReviewActionLoadingId(reviewId);
    try {
      const res = await fetch(`/api/admin/custom-orders/reviews/${reviewId}`, {
        method: 'PATCH',
        headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
        credentials: 'include',
        body: JSON.stringify({ status })
      });
      if (res.ok) {
        setActionFeedback(`Review status updated to ${status}`);
        fetchReviews();
      }
    } finally {
      setReviewActionLoadingId(null);
    }
  };

  const handleDeleteReview = (reviewId: string) => {
    setPendingConfirm({
      title: 'Delete Review',
      message: 'Are you sure you want to permanently delete this customer review?',
      confirmLabel: 'Delete Review',
      tone: 'danger',
      onConfirm: async () => {
        setReviewActionLoadingId(reviewId);
        try {
          const res = await fetch(`/api/admin/custom-orders/reviews/${reviewId}`, {
            method: 'DELETE',
            headers: getAuthHeaders(),
            credentials: 'include'
          });
          if (res.ok) {
            setActionFeedback('Review permanently deleted');
            fetchReviews();
          }
        } finally {
          setReviewActionLoadingId(null);
        }
      }
    });
  };

  const handleCopyLink = (linkToCopy?: string) => {
    const link = linkToCopy || activeQrOrder?.paymentLink || '';
    if (!link) return;
    navigator.clipboard.writeText(link);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
  };

  const handleDownloadQr = () => {
    if (!activeQrOrder?.qrImageUrl) return;
    const link = document.createElement('a');
    link.href = activeQrOrder.qrImageUrl;
    link.download = `Nexra3D-CustomOrder-${activeQrOrder.id}.png`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const filteredOrders = customOrders.filter((ord) => {
    const paymentStatus = (ord.paymentStatus || 'AWAITING_PAYMENT').toUpperCase();
    const matchesStatus = statusFilter === 'ALL' || paymentStatus === statusFilter;
    const q = searchQuery.toLowerCase().trim();
    const matchesSearch =
      !q ||
      String(ord.customerName || '').toLowerCase().includes(q) ||
      String(ord.phone || '').includes(q) ||
      String(ord.email || '').toLowerCase().includes(q) ||
      String(ord.id || '').toLowerCase().includes(q) ||
      String(ord.customOrderName || '').toLowerCase().includes(q) ||
      String(ord.description || '').toLowerCase().includes(q);
    return matchesStatus && matchesSearch;
  });

  const totalOrders = customOrders.length;
  const awaitingCount = customOrders.filter((o) => o.paymentStatus === 'AWAITING_PAYMENT').length;
  const partiallyPaidCount = customOrders.filter((o) => o.paymentStatus === 'PARTIALLY_PAID').length;
  const paidOrders = customOrders.filter((o) => o.paymentStatus === 'PAID');
  const paidCount = paidOrders.length;
  const activeBookedOrders = customOrders.filter((o) => o.paymentStatus !== 'CANCELLED');
  const totalBookedValue = activeBookedOrders.reduce((sum, o) => sum + Number(o.finalPayableAmount ?? o.amount ?? 0), 0);
  const totalAdvanceReceived = customOrders.reduce((sum, o) => {
    const advSum = (o.payments || [])
      .filter((p) => p.status === 'SUCCESS' && p.purpose === 'ADVANCE')
      .reduce((s, p) => s + Math.max(0, Number(p.receivedAmount || 0) - Number(p.refundedAmount || 0)), 0);
    return sum + advSum;
  }, 0);
  const totalReceivedAll = customOrders.reduce((sum, o) => {
    if (o.netReceivedAmount != null) return sum + Number(o.netReceivedAmount);
    if (o.paymentStatus === 'PAID') return sum + Number(o.finalPayableAmount ?? o.amount ?? 0);
    return sum;
  }, 0);
  const totalOutstandingAll = activeBookedOrders.reduce((sum, o) => {
    if (o.outstandingBalance != null) return sum + Number(o.outstandingBalance);
    if (o.paymentStatus === 'PAID') return sum;
    return sum + Math.max(0, Number(o.finalPayableAmount ?? o.amount ?? 0) - Number(o.netReceivedAmount ?? 0));
  }, 0);

  return (
    <div className="space-y-5 text-xs text-slate-800">
      {/* Feedback Banners */}
      {actionFeedback && (
        <div className="bg-indigo-50 border border-indigo-200 text-indigo-900 p-3 rounded-xl flex items-center justify-between shadow-sm">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span className="font-semibold">{actionFeedback}</span>
          </div>
          <button onClick={() => setActionFeedback(null)} className="text-slate-400 hover:text-slate-700 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {notificationWarning && (
        <div className="bg-amber-50 border border-amber-300 text-amber-950 p-3.5 rounded-xl flex items-start justify-between gap-3 shadow-sm">
          <div className="flex items-start gap-2.5">
            <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <div className="text-xs leading-relaxed">
              <p className="font-bold">Notification Delivery Notice</p>
              <p>{notificationWarning}</p>
            </div>
          </div>
          <button onClick={() => setNotificationWarning(null)} className="text-amber-700 hover:text-amber-900 cursor-pointer shrink-0">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {fetchError && (
        <div className="bg-rose-50 border border-rose-200 text-rose-900 p-3.5 rounded-xl flex items-center justify-between shadow-sm">
          <div className="flex items-center gap-2.5">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            <div>
              <p className="font-bold text-xs text-rose-900">Unable to load orders from database</p>
              <p className="text-[11px] text-rose-700">{fetchError}</p>
            </div>
          </div>
          <button
            onClick={() => fetchCustomOrders()}
            className="px-3 py-1.5 bg-rose-600 hover:bg-rose-700 text-white font-bold rounded-lg text-xs cursor-pointer flex items-center gap-1"
          >
            <RefreshCw className={`w-3 h-3 ${isLoading ? 'animate-spin' : ''}`} />
            <span>Retry</span>
          </button>
        </div>
      )}

      {/* Header */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div className="flex items-center gap-2.5">
          <div className="p-2 bg-indigo-50 text-indigo-600 border border-indigo-200 rounded-xl">
            <QrCode className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-900 flex flex-wrap items-center gap-2">
              <span>Custom Orders & Cashfree QR Payments</span>
              <span className="text-[10px] font-mono font-medium px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200">
                1-Hour QR Validity • GST & Live Delhivery
              </span>
            </h2>
            <p className="text-[11px] text-slate-500">
              Create custom orders with Store Pickup or Delhivery Home Delivery, GST breakdown, order preview, 1-hour Cashfree QR, and Email/SMS alerts.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 w-full md:w-auto">
          <button
            onClick={() => (activeTab === 'ORDERS' ? fetchCustomOrders() : fetchReviews())}
            disabled={isLoading || isLoadingReviews}
            className="p-2 bg-white hover:bg-slate-100 text-slate-700 rounded-xl border border-slate-200 cursor-pointer flex items-center gap-1.5 shadow-xs"
          >
            <RefreshCw className={`w-4 h-4 ${isLoading || isLoadingReviews ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">Refresh</span>
          </button>

          {activeTab === 'ORDERS' && (
            <button
              onClick={() => {
                setFormError(null);
                setShowCreateModal(true);
              }}
              className="flex-1 md:flex-none bg-indigo-600 hover:bg-indigo-700 text-white font-bold px-4 py-2.5 rounded-xl flex items-center justify-center gap-2 cursor-pointer shadow-sm"
            >
              <Plus className="w-4 h-4" />
              <span>New Custom Order</span>
            </button>
          )}
        </div>
      </div>

      {/* Navigation Tabs */}
      <div className="flex items-center gap-2 border-b border-slate-200 pb-2">
        <button
          onClick={() => setActiveTab('ORDERS')}
          className={`flex items-center gap-2 px-4 py-2 rounded-xl font-bold text-xs cursor-pointer ${
            activeTab === 'ORDERS'
              ? 'bg-indigo-600 text-white shadow-sm'
              : 'bg-slate-100 text-slate-600 hover:bg-slate-200 border border-slate-200'
          }`}
        >
          <QrCode className="w-3.5 h-3.5" />
          <span>Custom Orders & QR ({customOrders.length})</span>
        </button>

        <button
          onClick={() => {
            setActiveTab('REVIEWS');
            fetchReviews();
          }}
          className={`flex items-center gap-2 px-4 py-2 rounded-xl font-bold text-xs cursor-pointer ${
            activeTab === 'REVIEWS'
              ? 'bg-indigo-600 text-white shadow-sm'
              : 'bg-slate-100 text-slate-600 hover:bg-slate-200 border border-slate-200'
          }`}
        >
          <Star className="w-3.5 h-3.5 text-amber-500" />
          <span>Showcase Reviews Moderation</span>
          {reviewsList.filter((r) => r.status === 'PENDING').length > 0 && (
            <span className="px-1.5 py-0.5 text-[9px] bg-amber-500 text-white font-black rounded-full">
              {reviewsList.filter((r) => r.status === 'PENDING').length}
            </span>
          )}
        </button>
      </div>

      {activeTab === 'ORDERS' ? (
        <>
          {/* Stat Cards */}
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-2.5">
            <div className="bg-white border border-slate-200 p-3 rounded-2xl space-y-0.5 shadow-xs">
              <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">Booked Value</span>
              <div className="text-lg font-extrabold text-slate-900">₹{totalBookedValue.toLocaleString('en-IN', { maximumFractionDigits: 2 })}</div>
              <span className="text-[10px] text-slate-500">{totalOrders} orders</span>
            </div>

            <div className="bg-amber-50/70 border border-amber-200 p-3 rounded-2xl space-y-0.5 shadow-xs">
              <span className="text-[10px] font-bold text-amber-800 uppercase tracking-wider block">Advance Received</span>
              <div className="text-lg font-extrabold text-amber-700">₹{totalAdvanceReceived.toLocaleString('en-IN', { maximumFractionDigits: 2 })}</div>
              <span className="text-[10px] text-amber-700/80">Deposits collected</span>
            </div>

            <div className="bg-emerald-50/70 border border-emerald-200 p-3 rounded-2xl space-y-0.5 shadow-xs">
              <span className="text-[10px] font-bold text-emerald-800 uppercase tracking-wider block">Total Received</span>
              <div className="text-lg font-extrabold text-emerald-700">₹{totalReceivedAll.toLocaleString('en-IN', { maximumFractionDigits: 2 })}</div>
              <span className="text-[10px] text-emerald-700/80">Net of refunds</span>
            </div>

            <div className="bg-rose-50/70 border border-rose-200 p-3 rounded-2xl space-y-0.5 shadow-xs">
              <span className="text-[10px] font-bold text-rose-800 uppercase tracking-wider block">Outstanding</span>
              <div className="text-lg font-extrabold text-rose-700">₹{totalOutstandingAll.toLocaleString('en-IN', { maximumFractionDigits: 2 })}</div>
              <span className="text-[10px] text-rose-700/80">{awaitingCount} awaiting</span>
            </div>

            <div className="bg-sky-50/70 border border-sky-200 p-3 rounded-2xl space-y-0.5 shadow-xs">
              <span className="text-[10px] font-bold text-sky-800 uppercase tracking-wider block">Partially Paid</span>
              <div className="text-lg font-extrabold text-sky-700">{partiallyPaidCount}</div>
              <span className="text-[10px] text-sky-700/80">Balance due</span>
            </div>

            <div className="bg-indigo-50/70 border border-indigo-200 p-3 rounded-2xl space-y-0.5 shadow-xs">
              <span className="text-[10px] font-bold text-indigo-800 uppercase tracking-wider block">Fully Paid</span>
              <div className="text-lg font-extrabold text-indigo-700">{paidCount}</div>
              <span className="text-[10px] text-indigo-700/80">Settled orders</span>
            </div>
          </div>

          {/* Search & Filter */}
          <div className="bg-white border border-slate-200 p-3 rounded-2xl flex flex-col sm:flex-row items-center justify-between gap-3 shadow-xs">
            <div className="relative w-full sm:w-80">
              <Search className="w-4 h-4 absolute left-3 top-2.5 text-slate-400" />
              <input
                type="text"
                placeholder="Search customer, phone, email, or order ID..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full bg-slate-50 border border-slate-300 rounded-xl pl-9 pr-3 py-2 text-slate-900 placeholder-slate-400 text-xs focus:outline-none focus:border-indigo-500"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1.5 w-full sm:w-auto">
              {(['ALL', 'AWAITING_PAYMENT', 'PARTIALLY_PAID', 'PAID', 'EXPIRED', 'PARTIALLY_REFUNDED', 'REFUNDED', 'CANCELLED'] as const).map((status) => {
                const isActive = statusFilter === status;
                return (
                  <button
                    key={status}
                    onClick={() => setStatusFilter(status)}
                    className={`px-2.5 py-1.5 rounded-xl font-semibold text-[11px] whitespace-nowrap cursor-pointer ${
                      isActive
                        ? 'bg-indigo-600 text-white shadow-xs'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200 border border-slate-200'
                    }`}
                  >
                    {status === 'ALL' && `All (${customOrders.length})`}
                    {status === 'AWAITING_PAYMENT' && `Awaiting (${awaitingCount})`}
                    {status === 'PARTIALLY_PAID' && `Partial (${partiallyPaidCount})`}
                    {status === 'PAID' && `Paid (${paidCount})`}
                    {status === 'EXPIRED' && `Expired (${customOrders.filter((o) => o.paymentStatus === 'EXPIRED').length})`}
                    {status === 'PARTIALLY_REFUNDED' && `Part Refund (${customOrders.filter((o) => o.paymentStatus === 'PARTIALLY_REFUNDED').length})`}
                    {status === 'REFUNDED' && `Refunded (${customOrders.filter((o) => o.paymentStatus === 'REFUNDED').length})`}
                    {status === 'CANCELLED' && `Cancelled (${customOrders.filter((o) => o.paymentStatus === 'CANCELLED').length})`}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Orders Table (compact, fits viewport without forced horizontal dragging on desktop) */}
          <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-sm">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 text-slate-600 border-b border-slate-200 font-bold uppercase tracking-wider text-[10px]">
                    <th className="py-2.5 px-3">Order</th>
                    <th className="py-2.5 px-3">Customer</th>
                    <th className="py-2.5 px-2.5">Item & GST</th>
                    <th className="py-2.5 px-2.5">Total</th>
                    <th className="py-2.5 px-2.5">Delivery & Notifications</th>
                    <th className="py-2.5 px-2.5">Status</th>
                    <th className="py-2.5 px-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {filteredOrders.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="p-8 text-center text-slate-500">
                        <div className="flex flex-col items-center justify-center space-y-2">
                          <QrCode className="w-8 h-8 text-slate-400" />
                          <p className="font-semibold text-slate-700">No custom orders found.</p>
                          <p className="text-[11px] text-slate-500">
                            {searchQuery ? 'Try adjusting your search or filter.' : 'Click "New Custom Order" above to create one.'}
                          </p>
                        </div>
                      </td>
                    </tr>
                  ) : (
                    filteredOrders.map((order) => {
                      const isPaid = order.paymentStatus === 'PAID';
                      const isPartiallyPaid = order.paymentStatus === 'PARTIALLY_PAID';
                      const isPartiallyRefunded = order.paymentStatus === 'PARTIALLY_REFUNDED';
                      const isRefunded = order.paymentStatus === 'REFUNDED';
                      const isPastExpiry = Boolean(order.expiresAt && new Date(order.expiresAt).getTime() <= Date.now());
                      const isExpired = order.paymentStatus === 'EXPIRED' || (order.paymentStatus === 'AWAITING_PAYMENT' && isPastExpiry);
                      const isCancelled = order.paymentStatus === 'CANCELLED';
                      const isAwaiting = order.paymentStatus === 'AWAITING_PAYMENT' && !isPastExpiry;
                      const payableAmount = Number(order.finalPayableAmount ?? order.amount ?? 0);
                      const netReceived = Number(order.netReceivedAmount ?? (isPaid ? payableAmount : 0));
                      const outstanding = order.outstandingBalance != null
                        ? Number(order.outstandingBalance)
                        : Math.max(0, payableAmount - netReceived);
                      const canBeDeleted = (isCancelled || isExpired) && netReceived <= 0;

                      return (
                        <tr key={order.id} className="hover:bg-slate-50/80 transition-colors align-top">
                          <td className="py-2.5 px-3">
                            <div className="font-mono font-bold text-amber-600 text-xs">{order.id}</div>
                            <div className="text-[10px] text-slate-500 mt-0.5">
                              {new Date(order.createdAt).toLocaleString('en-IN', {
                                day: '2-digit',
                                month: 'short',
                                hour: '2-digit',
                                minute: '2-digit'
                              })}
                            </div>
                            {order.paymentCollectionType === 'ADVANCE' && (
                              <span className="inline-block mt-1 mr-1 text-[9px] font-bold bg-amber-50 text-amber-800 border border-amber-200 px-1.5 py-0.5 rounded">
                                Advance{order.advancePercentage ? ` ${order.advancePercentage}%` : ''}
                              </span>
                            )}
                            {Number(order.qrRegeneratedCount || 0) > 0 && (
                              <span className="inline-block mt-1 text-[9px] font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200 px-1.5 py-0.5 rounded">
                                QR ×{order.qrRegeneratedCount}
                              </span>
                            )}
                            {order.invoice?.invoiceNumber && (
                              <div className="mt-1">
                                <span className="inline-block text-[9px] font-mono font-bold bg-emerald-50 text-emerald-800 border border-emerald-200 px-1.5 py-0.5 rounded">
                                  {order.invoice.invoiceNumber}
                                </span>
                              </div>
                            )}
                          </td>

                          <td className="py-2.5 px-3">
                            <div className="font-bold text-xs text-slate-900">{order.customerName}</div>
                            <div className="text-[10px] text-slate-600 flex items-center gap-1 mt-0.5 font-mono">
                              <Phone className="w-2.5 h-2.5 text-indigo-600 shrink-0" />
                              <span>{order.phone}</span>
                            </div>
                            {order.email && (
                              <div className="text-[10px] text-slate-500 truncate max-w-[155px]" title={order.email}>
                                {order.email}
                              </div>
                            )}
                          </td>

                          <td className="py-2.5 px-2.5">
                            <div className="font-semibold text-slate-800 max-w-[165px] line-clamp-1" title={order.customOrderName || order.description || 'Custom Order'}>
                              {order.customOrderName || order.description || 'Custom Order'}
                            </div>
                            <div className="text-[10px] text-slate-500 mt-0.5 flex flex-wrap items-center gap-1.5">
                              <span>Qty {order.quantity ?? 1}</span>
                              {Number(order.gstRate ?? 0) > 0 && (
                                <span className="px-1.5 py-0.2 bg-slate-100 border border-slate-200 rounded text-[9px] font-semibold">
                                  GST {order.gstRate}% ({formatInr(order.totalGstAmount)})
                                </span>
                              )}
                            </div>
                            <div className="mt-1">
                              <select
                                value={order.manufacturingStatus || (isPaid ? 'CONFIRMED' : isPartiallyPaid ? 'IN_PRODUCTION' : 'PENDING_CONFIRMATION')}
                                disabled={updatingMfgId === order.id}
                                onChange={(e) => handleUpdateManufacturingStatus(order.id, e.target.value as CustomOrderManufacturingStatus)}
                                className="text-[9px] font-semibold bg-slate-50 border border-slate-200 rounded px-1.5 py-0.5 text-slate-700 cursor-pointer"
                                title="Independent Manufacturing Status"
                              >
                                <option value="PENDING_CONFIRMATION">Pending Confirmation</option>
                                <option value="AWAITING_ADVANCE">Awaiting Advance</option>
                                <option value="CONFIRMED">Confirmed</option>
                                <option value="IN_PRODUCTION">In Production</option>
                                <option value="QUALITY_CHECK">Quality Check</option>
                                <option value="READY_FOR_PICKUP">Ready for Pickup</option>
                                <option value="READY_FOR_DISPATCH">Ready for Dispatch</option>
                                <option value="DISPATCHED">Dispatched</option>
                                <option value="DELIVERED">Delivered</option>
                                <option value="ON_HOLD">On Hold</option>
                                <option value="CANCELLED">Cancelled</option>
                              </select>
                            </div>
                          </td>

                          <td className="py-2.5 px-2.5 whitespace-nowrap">
                            <div className="text-xs font-black text-slate-900">{formatInr(payableAmount)}</div>
                            {(netReceived > 0 || isPartiallyPaid) && (
                              <div className="text-[10px] text-emerald-700 font-semibold">
                                Recd: {formatInr(netReceived)}
                              </div>
                            )}
                            {outstanding > 0 && !isCancelled && !isRefunded && (
                              <div className="text-[10px] text-rose-700 font-bold">
                                Bal: {formatInr(outstanding)}
                              </div>
                            )}
                            {Number(order.deliveryCharges || 0) > 0 && (
                              <div className="text-[10px] text-slate-500">
                                Ship: ₹{Number(order.deliveryCharges).toFixed(0)}
                              </div>
                            )}
                          </td>

                          <td className="py-2.5 px-2.5 space-y-1">
                            <div>
                              {order.deliveryType === 'STORE_PICKUP' ? (
                                <span className="inline-flex items-center gap-1 bg-indigo-50 text-indigo-700 border border-indigo-200 px-1.5 py-0.5 rounded text-[10px] font-semibold">
                                  <Building className="w-2.5 h-2.5 shrink-0" />
                                  <span>Store Pickup</span>
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 bg-slate-100 text-slate-700 border border-slate-200 px-1.5 py-0.5 rounded text-[10px] font-semibold">
                                  <Truck className="w-2.5 h-2.5 shrink-0" />
                                  <span>Home Delivery {order.deliveryPincode ? `(${order.deliveryPincode})` : ''}</span>
                                </span>
                              )}
                            </div>
                            <div className="flex flex-wrap items-center gap-1">
                              <span
                                className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[9px] font-bold ${getNotifBadgeClass(order.emailNotificationStatus)}`}
                                title={order.emailError || `Email status: ${order.emailNotificationStatus || 'PENDING'}`}
                              >
                                <Mail className="w-2.5 h-2.5" />
                                <span>{order.emailNotificationStatus || 'PENDING'}</span>
                              </span>
                              <span
                                className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[9px] font-bold ${getNotifBadgeClass(order.smsNotificationStatus)}`}
                                title={order.smsError || `SMS/WA status: ${order.smsNotificationStatus || 'PENDING'}`}
                              >
                                <MessageSquare className="w-2.5 h-2.5" />
                                <span>{order.smsNotificationStatus || 'PENDING'}</span>
                              </span>
                            </div>
                          </td>

                          <td className="py-2.5 px-2.5 whitespace-nowrap">
                            {isPaid && (
                              <span className="inline-flex items-center gap-1 bg-emerald-50 text-emerald-700 border border-emerald-200 px-2 py-0.5 rounded-full text-[10px] font-bold">
                                <CheckCircle2 className="w-3 h-3 text-emerald-600 shrink-0" />
                                <span>Paid</span>
                              </span>
                            )}
                            {isPartiallyPaid && (
                              <div className="space-y-0.5">
                                <span className="inline-flex items-center gap-1 bg-sky-50 text-sky-800 border border-sky-200 px-2 py-0.5 rounded-full text-[10px] font-bold">
                                  <Wallet className="w-3 h-3 text-sky-600 shrink-0" />
                                  <span>Partially Paid</span>
                                </span>
                                {order.expiresAt && new Date(order.expiresAt).getTime() > Date.now() && (
                                  <div className="text-[9px] text-amber-700 font-mono">
                                    Active QR exp {new Date(order.expiresAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}
                                  </div>
                                )}
                              </div>
                            )}
                            {isPartiallyRefunded && (
                              <span className="inline-flex items-center gap-1 bg-purple-50 text-purple-800 border border-purple-200 px-2 py-0.5 rounded-full text-[10px] font-bold">
                                <RotateCcw className="w-3 h-3 text-purple-600 shrink-0" />
                                <span>Part Refunded</span>
                              </span>
                            )}
                            {isRefunded && (
                              <span className="inline-flex items-center gap-1 bg-slate-100 text-slate-700 border border-slate-300 px-2 py-0.5 rounded-full text-[10px] font-bold">
                                <RotateCcw className="w-3 h-3 text-slate-500 shrink-0" />
                                <span>Refunded</span>
                              </span>
                            )}
                            {isAwaiting && (
                              <div className="space-y-0.5">
                                <span className="inline-flex items-center gap-1 bg-amber-50 text-amber-700 border border-amber-200 px-2 py-0.5 rounded-full text-[10px] font-bold">
                                  <Clock className="w-3 h-3 text-amber-600 shrink-0" />
                                  <span>Pending (1hr)</span>
                                </span>
                                {order.expiresAt && (
                                  <div className="text-[9px] text-slate-500 font-mono">
                                    Exp {new Date(order.expiresAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}
                                  </div>
                                )}
                              </div>
                            )}
                            {isExpired && (
                              <span className="inline-flex items-center gap-1 bg-rose-50 text-rose-700 border border-rose-200 px-2 py-0.5 rounded-full text-[10px] font-semibold">
                                <Clock className="w-3 h-3 text-rose-600 shrink-0" />
                                <span>Expired</span>
                              </span>
                            )}
                            {isCancelled && !isExpired && (
                              <span className="inline-flex items-center gap-1 bg-slate-100 text-slate-600 border border-slate-200 px-2 py-0.5 rounded-full text-[10px] font-semibold">
                                <Ban className="w-3 h-3 text-slate-500 shrink-0" />
                                <span>Cancelled</span>
                              </span>
                            )}
                          </td>

                          <td className="py-2.5 px-3 text-right">
                            <div className="flex flex-wrap items-center justify-end gap-1">
                              <button
                                onClick={() => handleOpenLedger(order)}
                                className="p-1 px-1.5 bg-sky-50 hover:bg-sky-100 text-sky-800 border border-sky-200 rounded-md cursor-pointer flex items-center gap-0.5 text-[10px] font-bold"
                                title="View Payment Ledger, Receipts & Refunds"
                              >
                                <History className="w-3 h-3" />
                                <span>Ledger</span>
                              </button>

                              <button
                                onClick={() => setDetailModalOrder(order)}
                                className="p-1 px-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 rounded-md cursor-pointer flex items-center gap-0.5 text-[10px] font-semibold"
                                title="View full Order, Package & Shipping Details"
                              >
                                <FileText className="w-3 h-3 text-indigo-600" />
                                <span>Details</span>
                              </button>

                              <button
                                onClick={() => setActiveQrOrder(order)}
                                className="p-1 px-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-md cursor-pointer flex items-center gap-0.5 text-[10px] font-bold"
                                title="View Cashfree QR"
                              >
                                <QrCode className="w-3 h-3" />
                                <span>QR</span>
                              </button>

                              {!isCancelled && !isRefunded && outstanding > 0 && (
                                <button
                                  onClick={() => handleOpenRequestPaymentModal(order)}
                                  className="p-1 px-1.5 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 rounded-md cursor-pointer flex items-center gap-0.5 text-[10px] font-bold"
                                  title="Generate Balance or Installment Cashfree QR"
                                >
                                  <Wallet className="w-3 h-3" />
                                  <span>{netReceived > 0 ? 'Balance QR' : 'Pay QR'}</span>
                                </button>
                              )}

                              {(isExpired || (isPartiallyPaid && isPastExpiry)) && outstanding > 0 && (
                                <button
                                  onClick={() => handleRegenerateExpiredQr(order)}
                                  disabled={isRegeneratingId === order.id}
                                  className="p-1 px-1.5 bg-purple-50 hover:bg-purple-100 text-purple-700 border border-purple-200 rounded-md cursor-pointer flex items-center gap-0.5 text-[10px] font-bold"
                                  title="Regenerate 1-Hour Expired QR on this same order"
                                >
                                  <RotateCcw className={`w-3 h-3 ${isRegeneratingId === order.id ? 'animate-spin' : ''}`} />
                                  <span>Regen QR</span>
                                </button>
                              )}

                              <button
                                onClick={() => handleGenerateNewQrForCustomer(order)}
                                className="p-1 px-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 rounded-md cursor-pointer flex items-center gap-0.5 text-[10px] font-bold"
                                title="New order with this customer's details auto-filled"
                              >
                                <Plus className="w-3 h-3" />
                                <span>New</span>
                              </button>

                              <button
                                onClick={() => handleOpenShowcaseModal(order)}
                                className="p-1 px-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 rounded-md cursor-pointer"
                                title="Edit Showcase & Order Info"
                              >
                                <Pencil className="w-3 h-3 text-cyan-600" />
                              </button>

                              {(isAwaiting || isExpired || isPartiallyPaid) && outstanding > 0 && (
                                <>
                                  <button
                                    onClick={() => handleVerifyStatus(order.id)}
                                    disabled={isVerifying}
                                    className="p-1 px-1.5 bg-amber-50 hover:bg-amber-100 text-amber-700 border border-amber-200 rounded-md cursor-pointer flex items-center gap-0.5 text-[10px] font-semibold"
                                    title="Verify payment status with Cashfree (works even after 1hr expiry)"
                                  >
                                    <RefreshCw className={`w-3 h-3 ${isVerifying ? 'animate-spin' : ''}`} />
                                    <span>Verify</span>
                                  </button>

                                  <button
                                    onClick={() => handleMarkAsPaid(order.id)}
                                    className="p-1 px-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 rounded-md cursor-pointer"
                                    title="Record Manual / Offline Payment (Advance / Balance / Full)"
                                  >
                                    <Check className="w-3 h-3" />
                                  </button>
                                </>
                              )}

                              {isAwaiting && (
                                <button
                                  onClick={() => handleCancelOrder(order.id)}
                                  className="p-1 px-1.5 bg-rose-50 hover:bg-rose-100 text-rose-600 border border-rose-200 rounded-md cursor-pointer"
                                  title="Cancel QR"
                                >
                                  <Ban className="w-3 h-3" />
                                </button>
                              )}

                              {canBeDeleted && (
                                <button
                                  onClick={() => handleDeleteOrder(order.id)}
                                  disabled={isDeletingId === order.id}
                                  className="p-1 px-1.5 bg-rose-50 hover:bg-rose-100 text-rose-600 border border-rose-200 rounded-md cursor-pointer"
                                  title="Delete cancelled/expired order"
                                >
                                  <Trash2 className={`w-3 h-3 ${isDeletingId === order.id ? 'animate-spin' : ''}`} />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      ) : (
        /* Review Moderation Tab */
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 p-3 rounded-2xl flex flex-wrap items-center justify-between gap-3">
            <div className="relative w-full sm:w-80">
              <Search className="w-4 h-4 absolute left-3 top-2.5 text-slate-400" />
              <input
                type="text"
                placeholder="Search reviews..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full bg-slate-50 border border-slate-300 rounded-xl pl-9 pr-3 py-2 text-xs"
              />
            </div>
            <div className="flex items-center gap-1.5">
              {(['ALL', 'PENDING', 'APPROVED', 'HIDDEN'] as const).map((filter) => (
                <button
                  key={filter}
                  onClick={() => setReviewsFilter(filter)}
                  className={`px-3 py-1.5 rounded-xl font-semibold text-[11px] cursor-pointer ${
                    reviewsFilter === filter ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-600 border border-slate-200'
                  }`}
                >
                  {filter} ({filter === 'ALL' ? reviewsList.length : reviewsList.filter((r) => r.status === filter).length})
                </button>
              ))}
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-sm">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 text-slate-600 border-b border-slate-200 text-[10px] uppercase font-bold">
                  <th className="p-3">Order</th>
                  <th className="p-3">Reviewer</th>
                  <th className="p-3">Rating</th>
                  <th className="p-3">Comment</th>
                  <th className="p-3">Status</th>
                  <th className="p-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {reviewsList
                  .filter((r) => (reviewsFilter === 'ALL' ? true : r.status === reviewsFilter))
                  .map((review) => (
                    <tr key={review.id} className="hover:bg-slate-50">
                      <td className="p-3 font-semibold">{review.customOrderName || review.customOrderId}</td>
                      <td className="p-3">{review.reviewerName || 'Visitor'}</td>
                      <td className="p-3 font-bold text-amber-600">{review.rating}/5 ★</td>
                      <td className="p-3 max-w-xs truncate">{review.comment}</td>
                      <td className="p-3 font-bold">{review.status}</td>
                      <td className="p-3 text-right space-x-1.5">
                        {review.status !== 'APPROVED' && (
                          <button
                            onClick={() => handleUpdateReviewStatus(review.id, 'APPROVED')}
                            disabled={reviewActionLoadingId === review.id}
                            className="px-2 py-1 bg-emerald-50 text-emerald-700 border border-emerald-200 rounded font-bold cursor-pointer"
                          >
                            Approve
                          </button>
                        )}
                        {review.status === 'APPROVED' && (
                          <button
                            onClick={() => handleUpdateReviewStatus(review.id, 'HIDDEN')}
                            disabled={reviewActionLoadingId === review.id}
                            className="px-2 py-1 bg-slate-100 text-slate-700 border border-slate-200 rounded font-bold cursor-pointer"
                          >
                            Hide
                          </button>
                        )}
                        <button
                          onClick={() => handleDeleteReview(review.id)}
                          disabled={reviewActionLoadingId === review.id}
                          className="p-1 bg-rose-50 text-rose-600 border border-rose-200 rounded cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL 1: CREATE CUSTOM ORDER (GST + DELHIVERY + PREVIEW GATE)         */}
      {/* ===================================================================== */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-4xl shadow-2xl overflow-hidden flex flex-col max-h-[94vh]">
            {/* Header */}
            <div className="p-4 sm:p-5 border-b border-slate-200 flex items-center justify-between bg-slate-50">
              <div className="flex items-center gap-3">
                <div className="p-2 bg-indigo-50 text-indigo-600 border border-indigo-200 rounded-xl">
                  <Receipt className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900">Create Custom Order</h3>
                  <p className="text-[11px] text-slate-500">
                    1-Hour Cashfree QR • GST Calculation • Live Delhivery Shipping • Customer Notifications
                  </p>
                </div>
              </div>
              <button
                onClick={() => {
                  setShowCreateModal(false);
                  setFormError(null);
                }}
                className="text-slate-400 hover:text-slate-700 p-1 rounded-lg hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handlePreviewOrder} className="p-4 sm:p-5 overflow-y-auto space-y-5 flex-1">
              {formError && (
                <div className="bg-rose-50 border border-rose-200 text-rose-800 p-3 rounded-xl flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
                  <span className="text-xs font-medium">{formError}</span>
                </div>
              )}

              {/* Saved Customer Autofill */}
              {savedCustomers.length > 0 && (
                <div className="bg-indigo-50/70 border border-indigo-200 rounded-xl p-3 space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-indigo-950 flex items-center gap-1.5">
                      <User className="w-3.5 h-3.5 text-indigo-600" />
                      <span>Auto-fill Returning Customer ({savedCustomers.length} saved)</span>
                    </span>
                    {customerName && (
                      <button
                        type="button"
                        onClick={resetCreateForm}
                        className="text-[11px] text-slate-600 hover:text-slate-900 underline cursor-pointer"
                      >
                        Clear Form
                      </button>
                    )}
                  </div>
                  <select
                    value={selectedSavedCustomer}
                    onChange={(e) => handleSelectSavedCustomer(e.target.value)}
                    className="w-full bg-white border border-indigo-300 rounded-lg p-2 text-xs font-medium text-slate-900 cursor-pointer"
                  >
                    <option value="">-- Choose a returning customer to auto-fill details & saved address --</option>
                    {savedCustomers.map((cust, idx) => (
                      <option key={`${cust.phone}-${idx}`} value={cust.phone}>
                        {cust.customerName} (+91 {cust.phone}){cust.email ? ` • ${cust.email}` : ''}{cust.deliveryPincode ? ` • PIN ${cust.deliveryPincode}` : ''}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                {/* Left Column: Customer, Item, Fulfillment */}
                <div className="lg:col-span-7 space-y-4">
                  {/* Customer Info */}
                  <div className="bg-slate-50/70 border border-slate-200 rounded-xl p-3.5 space-y-3">
                    <h4 className="text-xs font-extrabold text-slate-900 uppercase tracking-wider flex items-center gap-1.5">
                      <User className="w-3.5 h-3.5 text-indigo-600" />
                      <span>1. Customer Information</span>
                    </h4>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                          Customer Name <span className="text-rose-500">*</span>
                        </label>
                        <input
                          type="text"
                          placeholder="Full Name"
                          value={customerName}
                          onChange={(e) => {
                            setCustomerName(e.target.value);
                            if (!recipientName) setRecipientName(e.target.value);
                            invalidatePreview();
                          }}
                          className="w-full bg-white border border-slate-300 rounded-lg p-2 text-xs"
                          required
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                          Mobile Number <span className="text-rose-500">*</span>
                        </label>
                        <input
                          type="tel"
                          placeholder="10-digit mobile"
                          value={phone}
                          onChange={(e) => {
                            const clean = e.target.value.replace(/\D/g, '').slice(0, 10);
                            setPhone(clean);
                            if (!recipientPhone) setRecipientPhone(clean);
                            if (clean.length === 10) {
                              const m = savedCustomers.find((c) => c.phone === clean);
                              if (m && !customerName) applySavedCustomerProfile(m);
                            }
                            invalidatePreview();
                          }}
                          className="w-full bg-white border border-slate-300 rounded-lg p-2 text-xs font-mono"
                          required
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                          Email Address <span className="text-slate-400">(for receipt/QR)</span>
                        </label>
                        <input
                          type="email"
                          placeholder="customer@example.com"
                          value={email}
                          onChange={(e) => {
                            setEmail(e.target.value);
                            invalidatePreview();
                          }}
                          className="w-full bg-white border border-slate-300 rounded-lg p-2 text-xs"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Product & Pricing */}
                  <div className="bg-slate-50/70 border border-slate-200 rounded-xl p-3.5 space-y-3">
                    <h4 className="text-xs font-extrabold text-slate-900 uppercase tracking-wider flex items-center gap-1.5">
                      <Package className="w-3.5 h-3.5 text-indigo-600" />
                      <span>2. Product & Pricing</span>
                    </h4>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                        Product Name <span className="text-rose-500">*</span>
                      </label>
                      <input
                        type="text"
                        placeholder="e.g. Custom Lithophane Moon Lamp / CNC Enclosure"
                        value={productName}
                        onChange={(e) => {
                          setProductName(e.target.value);
                          invalidatePreview();
                        }}
                        className="w-full bg-white border border-slate-300 rounded-lg p-2 text-xs"
                        required
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700 mb-1">Product Description</label>
                      <textarea
                        rows={2}
                        placeholder="Dimensions, filament/resin material, color, finish..."
                        value={description}
                        onChange={(e) => {
                          setDescription(e.target.value);
                          invalidatePreview();
                        }}
                        className="w-full bg-white border border-slate-300 rounded-lg p-2 text-xs"
                      />
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-700 mb-1">Quantity *</label>
                        <input
                          type="number"
                          min={1}
                          step={1}
                          value={quantity}
                          onChange={(e) => {
                            setQuantity(e.target.value);
                            invalidatePreview();
                          }}
                          className="w-full bg-white border border-slate-300 rounded-lg p-2 text-xs font-bold"
                          required
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-700 mb-1">Unit Price (₹) *</label>
                        <input
                          type="number"
                          min={0.01}
                          step="0.01"
                          placeholder="0.00"
                          value={unitPrice}
                          onChange={(e) => {
                            setUnitPrice(e.target.value);
                            invalidatePreview();
                          }}
                          className="w-full bg-white border border-slate-300 rounded-lg p-2 text-xs font-bold"
                          required
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-700 mb-1">Subtotal (₹)</label>
                        <input
                          type="text"
                          readOnly
                          value={formatInr(liveGst.productSubtotal)}
                          className="w-full bg-slate-100 border border-slate-200 rounded-lg p-2 text-xs font-extrabold text-slate-700"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-700 mb-1">Discount (₹)</label>
                        <input
                          type="number"
                          min={0}
                          step="0.01"
                          value={discountAmount}
                          onChange={(e) => {
                            setDiscountAmount(e.target.value);
                            invalidatePreview();
                          }}
                          className="w-full bg-white border border-slate-300 rounded-lg p-2 text-xs"
                        />
                      </div>
                    </div>

                    {/* Phase 2: HSN/SAC & B2B Customer Billing */}
                    <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 bg-indigo-50/40 border border-indigo-100 rounded-xl p-2.5">
                      <div>
                        <label className="block text-[10px] font-semibold text-slate-600 mb-1">HSN / SAC Code</label>
                        <input
                          type="text"
                          placeholder="Optional 4–8 digit"
                          value={hsnSacCode}
                          onChange={(e) => {
                            setHsnSacCode(e.target.value.replace(/\D/g, '').slice(0, 8));
                            invalidatePreview();
                          }}
                          className="w-full bg-white border border-slate-300 rounded-lg p-1.5 text-xs font-mono"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-semibold text-slate-600 mb-1">Billing Type</label>
                        <select
                          value={customerBillingType}
                          onChange={(e) => {
                            setCustomerBillingType(e.target.value as 'B2C' | 'B2B');
                            invalidatePreview();
                          }}
                          className="w-full bg-white border border-slate-300 rounded-lg p-1.5 text-xs font-semibold"
                        >
                          <option value="B2C">B2C (Consumer)</option>
                          <option value="B2B">B2B (Business / GST)</option>
                        </select>
                      </div>
                      {customerBillingType === 'B2B' && (
                        <>
                          <div>
                            <label className="block text-[10px] font-semibold text-slate-600 mb-1">Legal Company Name</label>
                            <input
                              value={customerLegalName}
                              onChange={(e) => { setCustomerLegalName(e.target.value); invalidatePreview(); }}
                              placeholder="Registered name"
                              className="w-full bg-white border border-slate-300 rounded-lg p-1.5 text-xs"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] font-semibold text-slate-600 mb-1">Customer GSTIN</label>
                            <input
                              value={customerGstin}
                              maxLength={15}
                              onChange={(e) => { setCustomerGstin(e.target.value.toUpperCase()); invalidatePreview(); }}
                              placeholder="15-char GSTIN"
                              className="w-full bg-white border border-slate-300 rounded-lg p-1.5 text-xs font-mono"
                            />
                          </div>
                        </>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-700 mb-1">Applicable GST Rate (%)</label>
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {SUPPORTED_GST_RATES.map((r) => (
                            <button
                              key={r}
                              type="button"
                              onClick={() => {
                                setGstRate(r);
                                invalidatePreview();
                              }}
                              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border cursor-pointer ${
                                gstRate === r
                                  ? 'bg-indigo-600 text-white border-indigo-600'
                                  : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                              }`}
                            >
                              {r}%
                            </button>
                          ))}
                          <input
                            type="number"
                            min={0}
                            max={100}
                            step="0.1"
                            value={gstRate}
                            onChange={(e) => {
                              setGstRate(Math.max(0, Math.min(100, Number(e.target.value) || 0)));
                              invalidatePreview();
                            }}
                            className="w-16 bg-white border border-slate-300 rounded-lg px-2 py-1 text-xs font-bold"
                            title="Custom GST %"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block text-[11px] font-semibold text-slate-700 mb-1">Unit Price GST Mode</label>
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setGstMode('EXCLUSIVE');
                              invalidatePreview();
                            }}
                            className={`py-1.5 px-2 rounded-lg text-[11px] font-bold border cursor-pointer ${
                              gstMode === 'EXCLUSIVE'
                                ? 'bg-indigo-600 text-white border-indigo-600'
                                : 'bg-white text-slate-700 border-slate-300'
                            }`}
                          >
                            GST Exclusive
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setGstMode('INCLUSIVE');
                              invalidatePreview();
                            }}
                            className={`py-1.5 px-2 rounded-lg text-[11px] font-bold border cursor-pointer ${
                              gstMode === 'INCLUSIVE'
                                ? 'bg-indigo-600 text-white border-indigo-600'
                                : 'bg-white text-slate-700 border-slate-300'
                            }`}
                          >
                            GST Inclusive
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Delivery Method Switch */}
                  <div className="bg-slate-50/70 border border-slate-200 rounded-xl p-3.5 space-y-3">
                    <h4 className="text-xs font-extrabold text-slate-900 uppercase tracking-wider">3. Delivery Method</h4>
                    <div className="grid grid-cols-2 gap-3">
                      <button
                        type="button"
                        onClick={() => {
                          setDeliveryType('STORE_PICKUP');
                          setShippingQuote(null);
                          setShippingError(null);
                          invalidatePreview();
                        }}
                        className={`p-3 rounded-xl border flex items-center gap-2.5 text-left cursor-pointer ${
                          deliveryType === 'STORE_PICKUP'
                            ? 'bg-indigo-50 border-indigo-500 text-indigo-950 shadow-xs'
                            : 'bg-white border-slate-200 text-slate-600'
                        }`}
                      >
                        <Building className={`w-4 h-4 shrink-0 ${deliveryType === 'STORE_PICKUP' ? 'text-indigo-600' : 'text-slate-400'}`} />
                        <div>
                          <div className="font-bold text-xs">Store Pickup</div>
                          <div className="text-[10px] text-slate-500">₹0 Delivery Charges • {supplierState}</div>
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setDeliveryType('HOME_DELIVERY');
                          if (!recipientName && customerName) setRecipientName(customerName);
                          if (!recipientPhone && phone) setRecipientPhone(phone);
                          invalidatePreview();
                        }}
                        className={`p-3 rounded-xl border flex items-center gap-2.5 text-left cursor-pointer ${
                          deliveryType === 'HOME_DELIVERY'
                            ? 'bg-indigo-50 border-indigo-500 text-indigo-950 shadow-xs'
                            : 'bg-white border-slate-200 text-slate-600'
                        }`}
                      >
                        <Truck className={`w-4 h-4 shrink-0 ${deliveryType === 'HOME_DELIVERY' ? 'text-indigo-600' : 'text-slate-400'}`} />
                        <div>
                          <div className="font-bold text-xs">Home Delivery</div>
                          <div className="text-[10px] text-slate-500">Live Delhivery Courier & Rates</div>
                        </div>
                      </button>
                    </div>

                    {/* Home Delivery Address & Package Details (hidden when Store Pickup) */}
                    {deliveryType === 'HOME_DELIVERY' && (
                      <div className="space-y-4 pt-2 border-t border-slate-200">
                        <div className="space-y-2.5">
                          <div className="text-[11px] font-extrabold text-slate-800 flex items-center gap-1.5">
                            <MapPin className="w-3.5 h-3.5 text-indigo-600" />
                            <span>Delivery Address</span>
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                            <input
                              type="text"
                              placeholder="Recipient Name *"
                              value={recipientName || customerName}
                              onChange={(e) => {
                                setRecipientName(e.target.value);
                                if (!customerName) setCustomerName(e.target.value);
                                invalidatePreview();
                              }}
                              className="bg-white border border-slate-300 rounded-lg p-2 text-xs"
                              required
                            />
                            <input
                              type="tel"
                              placeholder="Delivery Mobile *"
                              value={recipientPhone || phone}
                              onChange={(e) => {
                                setRecipientPhone(e.target.value.replace(/\D/g, '').slice(0, 10));
                                invalidatePreview();
                              }}
                              className="bg-white border border-slate-300 rounded-lg p-2 text-xs font-mono"
                              required
                            />
                          </div>
                          <input
                            type="text"
                            placeholder="Address Line 1 (House / Flat / Street) *"
                            value={deliveryAddressLine1}
                            onChange={(e) => {
                              setDeliveryAddressLine1(e.target.value);
                              invalidatePreview();
                            }}
                            className="w-full bg-white border border-slate-300 rounded-lg p-2 text-xs"
                            required
                          />
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                            <input
                              type="text"
                              placeholder="Address Line 2 (Area / Colony)"
                              value={deliveryAddressLine2}
                              onChange={(e) => {
                                setDeliveryAddressLine2(e.target.value);
                                invalidatePreview();
                              }}
                              className="bg-white border border-slate-300 rounded-lg p-2 text-xs"
                            />
                            <input
                              type="text"
                              placeholder="Landmark"
                              value={deliveryLandmark}
                              onChange={(e) => {
                                setDeliveryLandmark(e.target.value);
                                invalidatePreview();
                              }}
                              className="bg-white border border-slate-300 rounded-lg p-2 text-xs"
                            />
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                            <div>
                              <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">PIN Code *</label>
                              <input
                                type="text"
                                maxLength={6}
                                placeholder="e.g. 500090"
                                value={deliveryPincode}
                                onChange={(e) => {
                                  setDeliveryPincode(e.target.value.replace(/\D/g, '').slice(0, 6));
                                  invalidatePreview();
                                }}
                                className="w-full bg-white border border-slate-300 rounded-lg p-2 text-xs font-mono font-bold"
                                required
                              />
                              {pincodeLookupStatus && (
                                <span className="text-[10px] text-emerald-700 font-medium block mt-0.5">{pincodeLookupStatus}</span>
                              )}
                            </div>
                            <div>
                              <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">City *</label>
                              <input
                                type="text"
                                placeholder="City"
                                value={deliveryCity}
                                onChange={(e) => {
                                  setDeliveryCity(e.target.value);
                                  invalidatePreview();
                                }}
                                className="w-full bg-white border border-slate-300 rounded-lg p-2 text-xs"
                                required
                              />
                            </div>
                            <div>
                              <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">State (Place of Supply) *</label>
                              <select
                                value={deliveryState}
                                onChange={(e) => {
                                  setDeliveryState(e.target.value);
                                  invalidatePreview();
                                }}
                                className="w-full bg-white border border-slate-300 rounded-lg p-2 text-xs cursor-pointer"
                                required
                              >
                                {INDIAN_STATES.map((st) => (
                                  <option key={st} value={st}>
                                    {st}
                                  </option>
                                ))}
                              </select>
                            </div>
                          </div>
                        </div>

                        {/* Package Dimensions & Delhivery Rate Lookup */}
                        <div className="bg-white border border-indigo-200 rounded-xl p-3 space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-[11px] font-extrabold text-indigo-950 flex items-center gap-1.5">
                              <Calculator className="w-3.5 h-3.5 text-indigo-600" />
                              <span>Package Details & Delhivery Rate Estimator</span>
                            </span>
                            <div className="flex items-center gap-1.5">
                              <select
                                value={delhiveryServiceType}
                                onChange={(e) => {
                                  setDelhiveryServiceType(e.target.value === 'EXPRESS' ? 'EXPRESS' : 'SURFACE');
                                  invalidatePreview();
                                }}
                                className="bg-slate-50 border border-slate-300 rounded-lg px-2 py-1 text-[11px] font-semibold cursor-pointer"
                              >
                                <option value="SURFACE">Delhivery Surface</option>
                                <option value="EXPRESS">Delhivery Express</option>
                              </select>
                              <button
                                type="button"
                                onClick={() => handleCalculateShipping(false)}
                                disabled={shippingLoading}
                                className="px-2.5 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50"
                              >
                                <RefreshCw className={`w-3 h-3 ${shippingLoading ? 'animate-spin' : ''}`} />
                                <span>Calculate Delivery Charges</span>
                              </button>
                            </div>
                          </div>

                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                            <div>
                              <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">Length (cm) *</label>
                              <input
                                type="number"
                                min={1}
                                step="0.1"
                                value={packageLengthCm}
                                onChange={(e) => {
                                  setPackageLengthCm(e.target.value);
                                  invalidatePreview();
                                }}
                                className="w-full bg-slate-50 border border-slate-300 rounded-lg p-1.5 text-xs font-mono"
                              />
                            </div>
                            <div>
                              <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">Width (cm) *</label>
                              <input
                                type="number"
                                min={1}
                                step="0.1"
                                value={packageWidthCm}
                                onChange={(e) => {
                                  setPackageWidthCm(e.target.value);
                                  invalidatePreview();
                                }}
                                className="w-full bg-slate-50 border border-slate-300 rounded-lg p-1.5 text-xs font-mono"
                              />
                            </div>
                            <div>
                              <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">Height (cm) *</label>
                              <input
                                type="number"
                                min={1}
                                step="0.1"
                                value={packageHeightCm}
                                onChange={(e) => {
                                  setPackageHeightCm(e.target.value);
                                  invalidatePreview();
                                }}
                                className="w-full bg-slate-50 border border-slate-300 rounded-lg p-1.5 text-xs font-mono"
                              />
                            </div>
                            <div>
                              <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">Actual Weight (kg) *</label>
                              <input
                                type="number"
                                min={0.05}
                                step="0.01"
                                value={actualWeightKg}
                                onChange={(e) => {
                                  setActualWeightKg(e.target.value);
                                  invalidatePreview();
                                }}
                                className="w-full bg-slate-50 border border-slate-300 rounded-lg p-1.5 text-xs font-mono"
                              />
                            </div>
                          </div>

                          <div className="grid grid-cols-3 gap-2 text-[11px] bg-slate-50 border border-slate-200 rounded-lg p-2">
                            <div>
                              <span className="text-slate-500 block text-[10px]">Actual Weight</span>
                              <span className="font-bold text-slate-900">{localWeightPreview.actualWeightKg} kg</span>
                            </div>
                            <div>
                              <span className="text-slate-500 block text-[10px]">Volumetric (÷{localWeightPreview.divisor})</span>
                              <span className="font-bold text-slate-900">{localWeightPreview.volumetricWeightKg} kg</span>
                            </div>
                            <div>
                              <span className="text-slate-500 block text-[10px]">Chargeable Weight</span>
                              <span className="font-extrabold text-indigo-700">{localWeightPreview.chargeableWeightKg} kg</span>
                            </div>
                          </div>

                          {shippingError && (
                            <div className="bg-rose-50 border border-rose-200 text-rose-800 rounded-lg p-2.5 text-[11px] flex items-start gap-2">
                              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                              <div>
                                <span className="font-bold block">Delhivery Verification Blocked:</span>
                                <span>{shippingError}</span>
                              </div>
                            </div>
                          )}

                          {shippingQuote && shippingQuote.success && shippingQuote.serviceable && (
                            <div className="bg-emerald-50 border border-emerald-200 text-emerald-900 rounded-lg p-2.5 text-[11px] flex flex-wrap items-center justify-between gap-2">
                              <div>
                                <span className="font-bold text-emerald-800">
                                  ✓ PIN {shippingQuote.destinationPincode} Serviceable ({shippingQuote.selectedServiceType})
                                </span>
                                <span className="block text-[10px] text-emerald-700">
                                  Origin {shippingQuote.originPincode} → {shippingQuote.destinationPincode}
                                  {shippingQuote.estimatedDeliveryText ? ` • ${shippingQuote.estimatedDeliveryText}` : ''}
                                </span>
                              </div>
                              <div className="text-right">
                                <span className="text-[10px] text-emerald-700 block">Live Delhivery Rate</span>
                                <span className="text-sm font-black text-emerald-900">
                                  {formatInr(shippingQuote.deliveryCharges)}
                                </span>
                              </div>
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Notes & Optional Showcase Image */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700 mb-1">Admin Notes (Optional)</label>
                      <input
                        type="text"
                        placeholder="Print settings, pickup schedule..."
                        value={notes}
                        onChange={(e) => setNotes(e.target.value)}
                        className="w-full bg-white border border-slate-300 rounded-lg p-2 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700 mb-1">Product Sample Photo (Optional)</label>
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          placeholder="Image URL or upload"
                          value={createImageUrl}
                          onChange={(e) => setCreateImageUrl(e.target.value)}
                          className="flex-1 bg-white border border-slate-300 rounded-lg p-2 text-xs"
                        />
                        <label className="px-2.5 py-2 bg-slate-100 hover:bg-slate-200 border border-slate-300 rounded-lg cursor-pointer text-[11px] font-semibold flex items-center gap-1">
                          <Upload className="w-3 h-3" />
                          <span>{isUploadingImage ? '...' : 'Upload'}</span>
                          <input
                            type="file"
                            accept="image/*"
                            className="hidden"
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              if (file) handleUploadImageFile(file, 'create');
                            }}
                          />
                        </label>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Right Column: Live Authoritative GST Breakdown & 1-Hour Rule */}
                <div className="lg:col-span-5 space-y-4">
                  <div className="bg-slate-900 text-white rounded-2xl p-4 space-y-3 shadow-lg sticky top-0">
                    <div className="flex items-center justify-between border-b border-slate-700 pb-2.5">
                      <div>
                        <span className="text-[10px] uppercase tracking-wider text-indigo-300 font-bold block">
                          Live Pricing & GST Summary
                        </span>
                        <span className="text-xs text-slate-300">
                          Supplier: {liveGst.supplierState} • Place of Supply: {liveGst.placeOfSupplyState}
                        </span>
                      </div>
                      <span className="px-2 py-0.5 rounded bg-indigo-500/20 border border-indigo-400/30 text-[10px] font-bold text-indigo-200">
                        {liveGst.isIntraState ? 'Intra-State' : 'Inter-State'}
                      </span>
                    </div>

                    <div className="space-y-1.5 text-xs">
                      <div className="flex justify-between text-slate-300">
                        <span>Product Subtotal ({quantity || 1} × ₹{Number(unitPrice || 0).toFixed(2)})</span>
                        <span className="font-semibold text-white">{formatInr(liveGst.productSubtotal)}</span>
                      </div>

                      {liveGst.discountAmount > 0 && (
                        <div className="flex justify-between text-emerald-400">
                          <span>Discount</span>
                          <span>-{formatInr(liveGst.discountAmount)}</span>
                        </div>
                      )}

                      <div className="flex justify-between text-slate-300">
                        <span>Delivery Charges ({deliveryType === 'STORE_PICKUP' ? 'Store Pickup' : 'Delhivery'})</span>
                        <span className="font-semibold text-white">
                          {liveGst.deliveryCharges === 0 ? '₹0.00' : formatInr(liveGst.deliveryCharges)}
                        </span>
                      </div>

                      <div className="flex justify-between text-slate-300 pt-1 border-t border-slate-800">
                        <span>Taxable Amount</span>
                        <span className="font-semibold text-white">{formatInr(liveGst.taxableAmount)}</span>
                      </div>

                      {liveGst.isIntraState ? (
                        <>
                          <div className="flex justify-between text-slate-300">
                            <span>CGST ({(liveGst.effectiveGstRate / 2).toFixed(1)}%)</span>
                            <span>{formatInr(liveGst.cgstAmount)}</span>
                          </div>
                          <div className="flex justify-between text-slate-300">
                            <span>SGST ({(liveGst.effectiveGstRate / 2).toFixed(1)}%)</span>
                            <span>{formatInr(liveGst.sgstAmount)}</span>
                          </div>
                        </>
                      ) : (
                        <div className="flex justify-between text-slate-300">
                          <span>IGST ({liveGst.effectiveGstRate}%)</span>
                          <span>{formatInr(liveGst.igstAmount)}</span>
                        </div>
                      )}

                      {liveGst.deliveryGstAmount > 0 && (
                        <div className="flex justify-between text-[11px] text-slate-400">
                          <span>Incl. Delivery GST ({liveGst.deliveryGstRate}%)</span>
                          <span>{formatInr(liveGst.deliveryGstAmount)}</span>
                        </div>
                      )}

                      <div className="flex justify-between text-slate-200 font-bold">
                        <span>Total GST</span>
                        <span>{formatInr(liveGst.totalGstAmount)}</span>
                      </div>

                      <div className="flex justify-between items-baseline pt-2.5 border-t border-slate-700">
                        <span className="text-sm font-extrabold">Final Payable Amount</span>
                        <span className="text-2xl font-black text-emerald-400">{formatInr(liveGst.finalPayableAmount)}</span>
                      </div>
                    </div>

                    {/* Payment Collection Settings */}
                    <div className="bg-slate-800/90 border border-slate-700 rounded-xl p-3 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-indigo-300 flex items-center gap-1.5">
                          <Wallet className="w-3.5 h-3.5" />
                          <span>Payment Collection</span>
                        </span>
                      </div>
                      <div className="grid grid-cols-2 gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setPaymentCollectionType('FULL');
                            invalidatePreview();
                          }}
                          className={`py-1.5 px-2 rounded-lg text-[11px] font-bold cursor-pointer border ${
                            paymentCollectionType === 'FULL'
                              ? 'bg-emerald-500 text-white border-emerald-400'
                              : 'bg-slate-900 text-slate-300 border-slate-700 hover:border-slate-500'
                          }`}
                        >
                          Full Payment (100%)
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setPaymentCollectionType('ADVANCE');
                            invalidatePreview();
                          }}
                          className={`py-1.5 px-2 rounded-lg text-[11px] font-bold cursor-pointer border ${
                            paymentCollectionType === 'ADVANCE'
                              ? 'bg-amber-500 text-slate-950 border-amber-400'
                              : 'bg-slate-900 text-slate-300 border-slate-700 hover:border-slate-500'
                          }`}
                        >
                          Advance / Partial
                        </button>
                      </div>

                      {paymentCollectionType === 'ADVANCE' && (
                        <div className="space-y-2 pt-1">
                          <div className="flex gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setAdvanceType('PERCENTAGE');
                                invalidatePreview();
                              }}
                              className={`flex-1 py-1 rounded text-[10px] font-bold cursor-pointer border ${
                                advanceType === 'PERCENTAGE'
                                  ? 'bg-indigo-500 text-white border-indigo-400'
                                  : 'bg-slate-900 text-slate-400 border-slate-700'
                              }`}
                            >
                              Percentage (%)
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setAdvanceType('FIXED');
                                invalidatePreview();
                              }}
                              className={`flex-1 py-1 rounded text-[10px] font-bold cursor-pointer border ${
                                advanceType === 'FIXED'
                                  ? 'bg-indigo-500 text-white border-indigo-400'
                                  : 'bg-slate-900 text-slate-400 border-slate-700'
                              }`}
                            >
                              Fixed Amount (₹)
                            </button>
                          </div>

                          {advanceType === 'PERCENTAGE' ? (
                            <div className="space-y-1.5">
                              <div className="grid grid-cols-5 gap-1">
                                {[25, 30, 40, 50, 75].map((pct) => (
                                  <button
                                    key={pct}
                                    type="button"
                                    onClick={() => {
                                      setAdvancePercentage(String(pct));
                                      invalidatePreview();
                                    }}
                                    className={`py-1 rounded text-[10px] font-bold cursor-pointer border ${
                                      Number(advancePercentage) === pct
                                        ? 'bg-amber-400 text-slate-950 border-amber-300'
                                        : 'bg-slate-900 text-slate-300 border-slate-700 hover:border-slate-500'
                                    }`}
                                  >
                                    {pct}%
                                  </button>
                                ))}
                              </div>
                              <input
                                type="number"
                                step="0.5"
                                min="1"
                                max="99"
                                value={advancePercentage}
                                onChange={(e) => {
                                  setAdvancePercentage(e.target.value);
                                  invalidatePreview();
                                }}
                                placeholder="Custom %"
                                className="w-full bg-slate-900 border border-slate-600 rounded-lg px-2.5 py-1.5 text-xs text-white font-mono"
                              />
                            </div>
                          ) : (
                            <input
                              type="number"
                              step="0.01"
                              min="1"
                              value={fixedAdvanceAmount}
                              onChange={(e) => {
                                setFixedAdvanceAmount(e.target.value);
                                invalidatePreview();
                              }}
                              placeholder="Enter advance amount in ₹"
                              className="w-full bg-slate-900 border border-slate-600 rounded-lg px-2.5 py-1.5 text-xs text-white font-mono"
                            />
                          )}

                          {liveAdvanceBreakdown.error ? (
                            <div className="text-[10px] text-rose-300 bg-rose-950/60 border border-rose-500/40 rounded-lg p-1.5">
                              {liveAdvanceBreakdown.error}
                            </div>
                          ) : (
                            <div className="bg-slate-900/90 border border-slate-700 rounded-lg p-2 space-y-1 text-[11px]">
                              <div className="flex justify-between">
                                <span className="text-amber-300 font-bold">
                                  Initial Advance ({liveAdvanceBreakdown.effectivePercent}%)
                                </span>
                                <span className="font-mono font-black text-amber-300">
                                  {formatInr(liveAdvanceBreakdown.initialPayablePaise / 100)}
                                </span>
                              </div>
                              <div className="flex justify-between">
                                <span className="text-slate-400">Remaining Balance</span>
                                <span className="font-mono font-bold text-slate-200">
                                  {formatInr(liveAdvanceBreakdown.remainingBalancePaise / 100)}
                                </span>
                              </div>
                              <div className="text-[9px] text-slate-400 pt-0.5">
                                Final GST invoice issues after full balance settlement.
                              </div>
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="bg-amber-500/15 border border-amber-400/30 rounded-xl p-2.5 text-[11px] text-amber-200 flex items-start gap-2">
                      <Clock className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
                      <span>
                        Cashfree Dynamic QR & Payment Link enforce a strict <strong>1-hour (60-minute)</strong> expiry and auto-notify the customer by Email & SMS/WhatsApp.
                      </span>
                    </div>

                    <div className="pt-2 space-y-2">
                      <button
                        type="submit"
                        disabled={
                          isBuildingPreview ||
                          Boolean(liveAdvanceBreakdown.error) ||
                          (deliveryType === 'HOME_DELIVERY' && (shippingLoading || Boolean(shippingError) || !shippingQuote?.success))
                        }
                        className="w-full bg-indigo-500 hover:bg-indigo-600 text-white font-extrabold py-3 px-4 rounded-xl flex items-center justify-center gap-2 cursor-pointer shadow-md disabled:opacity-50"
                      >
                        {isBuildingPreview ? (
                          <>
                            <RefreshCw className="w-4 h-4 animate-spin" />
                            <span>Validating Order & Shipping...</span>
                          </>
                        ) : (
                          <>
                            <Eye className="w-4 h-4" />
                            <span>Preview Order</span>
                          </>
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => setShowCreateModal(false)}
                        className="w-full bg-slate-800 hover:bg-slate-700 text-slate-300 font-semibold py-2.5 rounded-xl cursor-pointer text-xs"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL 1B: ORDER PREVIEW & ADMIN CONFIRMATION GATE                     */}
      {/* ===================================================================== */}
      {showPreviewModal && previewPayload && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-slate-900/70 backdrop-blur-xs">
          <div className="bg-white border border-slate-200 rounded-3xl w-full max-w-2xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
            <div className="p-5 bg-slate-900 text-white flex items-center justify-between border-b-4 border-indigo-500">
              <div className="flex items-center gap-3">
                <NexraLogo variant="dark" size="sm" />
                <div className="border-l border-slate-700 pl-3">
                  <div className="text-xs font-extrabold uppercase tracking-wider text-indigo-300">
                    Order Preview & Admin Confirmation
                  </div>
                  <div className="text-[11px] text-slate-300">
                    Review all totals, GST & delivery details before generating the 1-hour Cashfree QR
                  </div>
                </div>
              </div>
              <button
                onClick={() => setShowPreviewModal(false)}
                className="text-slate-400 hover:text-white p-1 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-1">
                  <div className="text-[10px] font-bold text-slate-500 uppercase">Customer Details</div>
                  <div className="font-bold text-slate-900">{previewPayload.customerName}</div>
                  <div className="text-slate-600 font-mono">+91 {previewPayload.phone}</div>
                  <div className="text-slate-600">{previewPayload.email || 'No email provided'}</div>
                </div>

                <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-1">
                  <div className="text-[10px] font-bold text-slate-500 uppercase">Delivery Method</div>
                  <div className="font-bold text-indigo-700">
                    {previewPayload.deliveryType === 'HOME_DELIVERY'
                      ? `Home Delivery (${previewPayload.shippingQuote?.selectedServiceType || 'Delhivery'})`
                      : 'Store Pickup (Pragati Nagar Studio)'}
                  </div>
                  {previewPayload.deliveryType === 'HOME_DELIVERY' ? (
                    <div className="text-slate-600">
                      {previewPayload.deliveryAddressLine1}, {previewPayload.deliveryCity}, {previewPayload.deliveryState} - {previewPayload.deliveryPincode}
                      <span className="block text-[10px] text-emerald-700 font-semibold mt-0.5">
                        ✓ Serviceable • Chargeable Weight: {previewPayload.chargeableWeightKg} kg
                        {previewPayload.shippingQuote?.estimatedDeliveryText ? ` • ${previewPayload.shippingQuote.estimatedDeliveryText}` : ''}
                      </span>
                    </div>
                  ) : (
                    <div className="text-slate-600">
                      Flat No - 202, Road No 10, ALEAP Industrial Area, Pragati Nagar, Hyderabad - 500090
                    </div>
                  )}
                </div>
              </div>

              {previewPayload.deliveryType === 'HOME_DELIVERY' && (
                <div className="bg-indigo-50/60 border border-indigo-200 rounded-xl p-3 grid grid-cols-4 gap-2 text-[11px]">
                  <div>
                    <span className="text-slate-500 block text-[10px]">Box Dimensions</span>
                    <span className="font-bold">
                      {previewPayload.packageLengthCm} × {previewPayload.packageWidthCm} × {previewPayload.packageHeightCm} cm
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block text-[10px]">Actual Weight</span>
                    <span className="font-bold">{previewPayload.actualWeightKg} kg</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block text-[10px]">Volumetric (÷{previewPayload.volumetricDivisor})</span>
                    <span className="font-bold">{previewPayload.volumetricWeightKg} kg</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block text-[10px]">Chargeable Weight</span>
                    <span className="font-extrabold text-indigo-700">{previewPayload.chargeableWeightKg} kg</span>
                  </div>
                </div>
              )}

              <div className="border border-slate-200 rounded-xl overflow-hidden">
                <table className="w-full text-left border-collapse">
                  <thead className="bg-slate-50 border-b border-slate-200 text-[10px] uppercase text-slate-600 font-bold">
                    <tr>
                      <th className="p-2.5">Item</th>
                      <th className="p-2.5 text-center">Qty</th>
                      <th className="p-2.5 text-right">Unit Price</th>
                      <th className="p-2.5 text-right">Subtotal</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td className="p-2.5">
                        <div className="font-bold text-slate-900">{previewPayload.customOrderName}</div>
                        {previewPayload.description && <div className="text-[11px] text-slate-500">{previewPayload.description}</div>}
                      </td>
                      <td className="p-2.5 text-center font-bold">{previewPayload.quantity}</td>
                      <td className="p-2.5 text-right">{formatInr(previewPayload.unitPrice)}</td>
                      <td className="p-2.5 text-right font-bold">{formatInr(previewPayload.productSubtotal)}</td>
                    </tr>
                  </tbody>
                </table>
              </div>

              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-1.5">
                <div className="flex justify-between text-slate-600">
                  <span>Product Subtotal ({previewPayload.gstMode === 'INCLUSIVE' ? 'GST Inclusive' : 'GST Exclusive'})</span>
                  <span className="font-semibold text-slate-900">{formatInr(previewPayload.productSubtotal)}</span>
                </div>
                {previewPayload.discountAmount > 0 && (
                  <div className="flex justify-between text-emerald-700">
                    <span>Discount</span>
                    <span>-{formatInr(previewPayload.discountAmount)}</span>
                  </div>
                )}
                <div className="flex justify-between text-slate-600">
                  <span>Delivery Charges</span>
                  <span className="font-semibold text-slate-900">{formatInr(previewPayload.deliveryCharges)}</span>
                </div>
                <div className="flex justify-between text-slate-600">
                  <span>Taxable Amount</span>
                  <span className="font-semibold text-slate-900">{formatInr(previewPayload.taxableAmount)}</span>
                </div>
                {previewPayload.gstBreakdown?.isIntraState ? (
                  <>
                    <div className="flex justify-between text-slate-600">
                      <span>CGST</span>
                      <span>{formatInr(previewPayload.cgstAmount)}</span>
                    </div>
                    <div className="flex justify-between text-slate-600">
                      <span>SGST</span>
                      <span>{formatInr(previewPayload.sgstAmount)}</span>
                    </div>
                  </>
                ) : (
                  <div className="flex justify-between text-slate-600">
                    <span>IGST</span>
                    <span>{formatInr(previewPayload.igstAmount)}</span>
                  </div>
                )}
                <div className="flex justify-between font-bold text-slate-800">
                  <span>Total GST ({previewPayload.gstRate}% • POS: {previewPayload.placeOfSupplyState})</span>
                  <span>{formatInr(previewPayload.totalGstAmount)}</span>
                </div>
                <div className="flex justify-between items-baseline pt-2 border-t border-slate-300">
                  <span className="text-sm font-black text-slate-900">Final Order Total</span>
                  <span className="text-xl font-black text-indigo-700">{formatInr(previewPayload.finalPayableAmount)}</span>
                </div>
                {previewPayload.paymentCollectionType === 'ADVANCE' && (
                  <div className="mt-2 pt-2 border-t border-amber-300 bg-amber-50 rounded-lg p-2.5 space-y-1">
                    <div className="flex justify-between text-amber-900 font-bold">
                      <span>
                        Collection Mode: Advance Payment
                        {previewPayload.advanceType === 'PERCENTAGE' && previewPayload.advancePercentage
                          ? ` (${previewPayload.advancePercentage}%)`
                          : ' (Fixed Amount)'}
                      </span>
                      <span className="font-mono text-sm">
                        {formatInr(previewPayload.initialPayableAmount ?? previewPayload.requestedAdvanceAmount)}
                      </span>
                    </div>
                    <div className="flex justify-between text-slate-700 text-[11px]">
                      <span>Remaining Balance Due Later</span>
                      <span className="font-mono font-bold">
                        {formatInr(previewPayload.remainingBalanceAmount ?? (Number(previewPayload.finalPayableAmount) - Number(previewPayload.requestedAdvanceAmount || 0)))}
                      </span>
                    </div>
                    <div className="text-[10px] text-amber-800">
                      Customer receives a Payment Acknowledgement receipt now. Final GST Tax Invoice generates automatically once fully paid.
                    </div>
                  </div>
                )}
              </div>

              <div className="bg-amber-50 border border-amber-200 rounded-xl p-2.5 text-[11px] text-amber-900 flex items-center gap-2">
                <Clock className="w-4 h-4 text-amber-600 shrink-0" />
                <span>
                  Confirming will generate a <strong>1-hour Cashfree {previewPayload.paymentCollectionType === 'ADVANCE' ? 'Advance Payment' : 'Payment'} QR</strong> and automatically dispatch Email & SMS/WhatsApp notices to the customer.
                </span>
              </div>
            </div>

            <div className="p-4 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setShowPreviewModal(false)}
                className="px-4 py-2.5 bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 rounded-xl font-bold cursor-pointer"
              >
                Edit Order
              </button>
              <button
                type="button"
                onClick={handleConfirmAndGenerateQr}
                disabled={isSubmitting}
                className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl font-extrabold flex items-center gap-2 cursor-pointer shadow-sm disabled:opacity-50"
              >
                {isSubmitting ? (
                  <>
                    <RefreshCw className="w-4 h-4 animate-spin" />
                    <span>Generating Cashfree QR & Notifying...</span>
                  </>
                ) : (
                  <>
                    <QrCode className="w-4 h-4" />
                    <span>
                      {previewPayload.paymentCollectionType === 'ADVANCE'
                        ? 'Confirm & Generate Advance QR'
                        : 'Confirm & Generate Payment QR'}
                    </span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL 2: ACTIVE QR PRESENTATION CARD                                  */}
      {/* ===================================================================== */}
      {activeQrOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white border border-slate-200 rounded-3xl w-full max-w-md shadow-2xl overflow-hidden flex flex-col max-h-[94vh]">
            <div className="p-4 border-b border-slate-200 flex items-center justify-between bg-slate-50">
              <div className="flex items-center gap-2">
                <QrCode className="w-4 h-4 text-indigo-600" />
                <span className="font-bold text-slate-900 text-xs">Cashfree 1-Hour Payment QR</span>
              </div>
              <button
                onClick={() => setActiveQrOrder(null)}
                className="text-slate-400 hover:text-slate-700 p-1 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 text-center space-y-4 overflow-y-auto">
              {/* Status */}
              <div className="flex justify-center">
                {activeQrOrder.paymentStatus === 'PAID' ? (
                  <div className="inline-flex items-center gap-1.5 bg-emerald-50 text-emerald-700 border border-emerald-200 px-3 py-1 rounded-full text-xs font-extrabold">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                    <span>Payment Received & Settled</span>
                  </div>
                ) : activeQrOrder.paymentStatus === 'EXPIRED' || (activeQrOrder.paymentStatus === 'AWAITING_PAYMENT' && activeQrOrder.expiresAt && new Date(activeQrOrder.expiresAt).getTime() <= Date.now()) ? (
                  <div className="inline-flex items-center gap-1.5 bg-rose-50 text-rose-700 border border-rose-200 px-3 py-1 rounded-full text-xs font-semibold">
                    <Clock className="w-4 h-4 text-rose-600" />
                    <span>1-Hour QR Expired</span>
                  </div>
                ) : activeQrOrder.paymentStatus === 'CANCELLED' ? (
                  <div className="inline-flex items-center gap-1.5 bg-slate-100 text-slate-600 border border-slate-200 px-3 py-1 rounded-full text-xs font-semibold">
                    <Ban className="w-4 h-4 text-slate-500" />
                    <span>QR Deactivated</span>
                  </div>
                ) : (
                  <div className="inline-flex items-center gap-1.5 bg-amber-50 text-amber-700 border border-amber-200 px-3 py-1 rounded-full text-xs font-bold">
                    <Clock className="w-3.5 h-3.5 text-amber-600" />
                    <span>Awaiting Payment (1hr Validity)</span>
                    {activeQrOrder.expiresAt && (
                      <span className="font-mono text-[10px] text-amber-700">
                        • Exp {new Date(activeQrOrder.expiresAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}
                      </span>
                    )}
                  </div>
                )}
              </div>

              {(() => {
                const totalOrderVal = Number(activeQrOrder.finalPayableAmount ?? activeQrOrder.amount ?? 0);
                const alreadyReceived = Number(activeQrOrder.netReceivedAmount ?? 0);
                const outstanding = activeQrOrder.outstandingBalance != null
                  ? Number(activeQrOrder.outstandingBalance)
                  : Math.max(0, totalOrderVal - alreadyReceived);
                const activeAttempt =
                  activeQrOrder.paymentSummary?.activeAttempt ||
                  [...(activeQrOrder.payments || [])].reverse().find((p) => p.status === 'PENDING' || p.status === 'CREATED') ||
                  null;
                const qrPurpose = activeAttempt?.purpose
                  ? activeAttempt.purpose
                  : alreadyReceived > 0
                    ? 'BALANCE'
                    : activeQrOrder.paymentCollectionType === 'ADVANCE'
                      ? 'ADVANCE'
                      : 'FULL';
                const currentPayable = activeAttempt?.requestedAmount
                  ? Number(activeAttempt.requestedAmount)
                  : qrPurpose === 'ADVANCE' && Number(activeQrOrder.requestedAdvanceAmount || 0) > 0
                    ? Math.min(Number(activeQrOrder.requestedAdvanceAmount), outstanding)
                    : outstanding > 0
                      ? outstanding
                      : totalOrderVal;
                const remainingAfter = Math.max(0, outstanding - currentPayable);
                const heading =
                  qrPurpose === 'ADVANCE'
                    ? 'ADVANCE PAYMENT'
                    : qrPurpose === 'BALANCE'
                      ? 'BALANCE PAYMENT'
                      : qrPurpose === 'INSTALLMENT'
                        ? 'INSTALLMENT PAYMENT'
                        : 'PAYMENT QR';
                return (
                  <div className="space-y-2">
                    <div className={`inline-block text-[10px] font-black tracking-widest uppercase px-2.5 py-0.5 rounded-full border ${
                      qrPurpose === 'ADVANCE'
                        ? 'bg-amber-50 text-amber-800 border-amber-300'
                        : qrPurpose === 'BALANCE' || qrPurpose === 'INSTALLMENT'
                          ? 'bg-sky-50 text-sky-800 border-sky-300'
                          : 'bg-indigo-50 text-indigo-800 border-indigo-200'
                    }`}>
                      {heading}
                    </div>
                    <div className="text-3xl font-black text-slate-900">
                      {formatInr(activeQrOrder.paymentStatus === 'PAID' ? totalOrderVal : currentPayable)}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      Order <strong className="text-amber-600 font-mono">{activeQrOrder.id}</strong> • {activeQrOrder.customerName}
                    </div>
                    {(qrPurpose !== 'FULL' || alreadyReceived > 0) && activeQrOrder.paymentStatus !== 'PAID' && (
                      <div className="bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-[11px] grid grid-cols-3 gap-1 text-center">
                        <div>
                          <div className="text-[9px] uppercase text-slate-500 font-bold">Total Order</div>
                          <div className="font-bold text-slate-900">{formatInr(totalOrderVal)}</div>
                        </div>
                        <div>
                          <div className="text-[9px] uppercase text-emerald-700 font-bold">Received</div>
                          <div className="font-bold text-emerald-700">{formatInr(alreadyReceived)}</div>
                        </div>
                        <div>
                          <div className="text-[9px] uppercase text-rose-700 font-bold">After This</div>
                          <div className="font-bold text-rose-700">{formatInr(remainingAfter)}</div>
                        </div>
                      </div>
                    )}
                    {Number(activeQrOrder.totalGstAmount || 0) > 0 && (
                      <div className="text-[10px] text-slate-500">
                        Taxable: {formatInr(activeQrOrder.taxableAmount)} + GST: {formatInr(activeQrOrder.totalGstAmount)}
                        {Number(activeQrOrder.deliveryCharges || 0) > 0 ? ` • Delivery: ₹${Number(activeQrOrder.deliveryCharges).toFixed(0)}` : ''}
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* QR Image */}
              <div className="bg-white p-3.5 rounded-2xl mx-auto w-56 h-56 shadow-md flex items-center justify-center border-4 border-indigo-100 relative">
                {activeQrOrder.qrImageUrl ? (
                  <img
                    src={activeQrOrder.qrImageUrl}
                    alt="Cashfree Payment QR"
                    className="w-full h-full object-contain"
                  />
                ) : (
                  <div className="text-slate-400 text-xs">QR unavailable</div>
                )}
                {activeQrOrder.paymentStatus === 'PAID' && (
                  <div className="absolute inset-0 bg-emerald-900/80 rounded-xl flex flex-col items-center justify-center text-white p-4">
                    <CheckCircle2 className="w-10 h-10 text-emerald-300 mb-1" />
                    <span className="font-extrabold text-sm">PAID IN FULL</span>
                  </div>
                )}
              </div>

              {/* Email & SMS Status + Resend Actions (no new Cashfree request created) */}
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 text-left space-y-2">
                <div className="flex items-center justify-between text-[11px]">
                  <div className="flex items-center gap-1.5">
                    <Mail className="w-3.5 h-3.5 text-slate-500" />
                    <span className="font-semibold">Email:</span>
                    <span className={`px-1.5 py-0.5 rounded border text-[9px] font-bold ${getNotifBadgeClass(activeQrOrder.emailNotificationStatus)}`}>
                      {activeQrOrder.emailNotificationStatus || 'PENDING'}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleResendNotification(activeQrOrder.id, 'email')}
                    disabled={resendingState?.id === activeQrOrder.id && resendingState?.channel === 'email'}
                    className="px-2 py-1 bg-white hover:bg-indigo-50 text-indigo-700 border border-indigo-200 rounded-lg text-[10px] font-bold flex items-center gap-1 cursor-pointer"
                  >
                    <Send className="w-3 h-3" />
                    <span>{resendingState?.id === activeQrOrder.id && resendingState?.channel === 'email' ? 'Sending...' : 'Resend Email'}</span>
                  </button>
                </div>

                {activeQrOrder.emailError && activeQrOrder.emailNotificationStatus === 'FAILED' && (
                  <div className="text-[10px] text-rose-700 bg-rose-50 rounded p-1.5">{activeQrOrder.emailError}</div>
                )}

                <div className="flex items-center justify-between text-[11px]">
                  <div className="flex items-center gap-1.5">
                    <MessageSquare className="w-3.5 h-3.5 text-slate-500" />
                    <span className="font-semibold">SMS / WA:</span>
                    <span className={`px-1.5 py-0.5 rounded border text-[9px] font-bold ${getNotifBadgeClass(activeQrOrder.smsNotificationStatus)}`}>
                      {activeQrOrder.smsNotificationStatus || 'PENDING'}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleResendNotification(activeQrOrder.id, 'sms')}
                    disabled={resendingState?.id === activeQrOrder.id && resendingState?.channel === 'sms'}
                    className="px-2 py-1 bg-white hover:bg-indigo-50 text-indigo-700 border border-indigo-200 rounded-lg text-[10px] font-bold flex items-center gap-1 cursor-pointer"
                  >
                    <Send className="w-3 h-3" />
                    <span>{resendingState?.id === activeQrOrder.id && resendingState?.channel === 'sms' ? 'Sending...' : 'Resend Message'}</span>
                  </button>
                </div>

                {activeQrOrder.smsError && activeQrOrder.smsNotificationStatus === 'FAILED' && (
                  <div className="text-[10px] text-rose-700 bg-rose-50 rounded p-1.5">{activeQrOrder.smsError}</div>
                )}
              </div>

              {/* Action Buttons */}
              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => handleCopyLink()}
                    className="flex-1 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold py-2.5 rounded-xl border border-slate-200 flex items-center justify-center gap-1.5 cursor-pointer text-xs"
                  >
                    {copiedLink ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
                    <span>{copiedLink ? 'Copied!' : 'Copy Payment Link'}</span>
                  </button>
                  <button
                    onClick={handleDownloadQr}
                    className="p-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl border border-slate-200 cursor-pointer"
                    title="Download QR PNG"
                  >
                    <Download className="w-4 h-4" />
                  </button>
                </div>

                {(activeQrOrder.paymentStatus === 'EXPIRED' ||
                  ((activeQrOrder.paymentStatus === 'AWAITING_PAYMENT' || activeQrOrder.paymentStatus === 'PARTIALLY_PAID') &&
                    activeQrOrder.expiresAt &&
                    new Date(activeQrOrder.expiresAt).getTime() <= Date.now())) && (
                  <button
                    type="button"
                    onClick={() => handleRegenerateExpiredQr(activeQrOrder)}
                    disabled={isRegeneratingId === activeQrOrder.id}
                    className="w-full bg-purple-600 hover:bg-purple-700 text-white font-bold py-2.5 rounded-xl flex items-center justify-center gap-2 cursor-pointer text-xs"
                  >
                    <RotateCcw className={`w-4 h-4 ${isRegeneratingId === activeQrOrder.id ? 'animate-spin' : ''}`} />
                    <span>Regenerate Expired QR (Same Order • 1 Hr)</span>
                  </button>
                )}

                {activeQrOrder.paymentStatus !== 'PAID' && (
                  <div className="flex items-center justify-between pt-2 border-t border-slate-200">
                    <button
                      onClick={() => handleVerifyStatus(activeQrOrder.id)}
                      disabled={isVerifying}
                      className="text-xs text-amber-600 hover:text-amber-700 flex items-center gap-1 font-semibold cursor-pointer"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${isVerifying ? 'animate-spin' : ''}`} />
                      <span>Verify Cashfree Status</span>
                    </button>
                    <button
                      onClick={() => handleMarkAsPaid(activeQrOrder.id)}
                      className="text-xs text-emerald-600 hover:underline font-semibold cursor-pointer"
                    >
                      Mark Paid (Cash/Direct)
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL 3: FULL ORDER DETAILS, PACKAGE DETAILS & SHIPPING DETAILS       */}
      {/* ===================================================================== */}
      {detailModalOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white border border-slate-200 rounded-3xl w-full max-w-2xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
            <div className="p-4 sm:p-5 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
              <div>
                <div className="text-xs font-extrabold text-slate-900 flex items-center gap-2">
                  <span className="font-mono text-amber-600">{detailModalOrder.id}</span>
                  <span>• Full Order, Package & Shipping Details</span>
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5">
                  Created {new Date(detailModalOrder.createdAt).toLocaleString('en-IN')}
                </div>
              </div>
              <button
                onClick={() => setDetailModalOrder(null)}
                className="text-slate-400 hover:text-slate-700 p-1 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4 text-xs">
              {/* Customer & Payment Gateways */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-1">
                  <div className="text-[10px] font-bold text-slate-500 uppercase">Customer</div>
                  <div className="font-bold text-slate-900">{detailModalOrder.customerName}</div>
                  <div className="font-mono text-slate-700">+91 {detailModalOrder.phone}</div>
                  <div className="text-slate-600">{detailModalOrder.email || 'Not provided'}</div>
                </div>
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-1">
                  <div className="text-[10px] font-bold text-slate-500 uppercase">Cashfree & Expiry</div>
                  <div className="font-bold text-slate-900">Status: {detailModalOrder.paymentStatus}</div>
                  <div className="text-slate-600 font-mono text-[11px]">
                    Order Ref: {detailModalOrder.cashfreeOrderId || detailModalOrder.razorpayOrderId || '—'}
                  </div>
                  {detailModalOrder.cashfreePaymentId && (
                    <div className="text-emerald-700 font-mono text-[11px] font-semibold">
                      Payment ID: {detailModalOrder.cashfreePaymentId}
                    </div>
                  )}
                  {detailModalOrder.expiresAt && (
                    <div className="text-slate-600 text-[11px]">
                      Expires: {new Date(detailModalOrder.expiresAt).toLocaleString('en-IN')}
                    </div>
                  )}
                </div>
              </div>

              {/* Financial & GST Breakdown */}
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-1.5">
                <div className="text-[10px] font-bold text-slate-500 uppercase mb-1">Order & GST Breakdown</div>
                <div className="flex justify-between">
                  <span className="text-slate-600">
                    {detailModalOrder.customOrderName || detailModalOrder.description || 'Custom Order'} (Qty {detailModalOrder.quantity ?? 1})
                  </span>
                  <span className="font-bold">{formatInr(detailModalOrder.productSubtotal ?? detailModalOrder.amount)}</span>
                </div>
                {Number(detailModalOrder.discountAmount || 0) > 0 && (
                  <div className="flex justify-between text-emerald-700">
                    <span>Discount</span>
                    <span>-{formatInr(detailModalOrder.discountAmount)}</span>
                  </div>
                )}
                <div className="flex justify-between text-slate-600">
                  <span>Delivery Charges</span>
                  <span>{formatInr(detailModalOrder.deliveryCharges ?? 0)}</span>
                </div>
                <div className="flex justify-between text-slate-600">
                  <span>Taxable Amount</span>
                  <span>{formatInr(detailModalOrder.taxableAmount ?? detailModalOrder.amount)}</span>
                </div>
                {Number(detailModalOrder.cgstAmount || 0) > 0 || Number(detailModalOrder.sgstAmount || 0) > 0 ? (
                  <>
                    <div className="flex justify-between text-slate-600">
                      <span>CGST</span>
                      <span>{formatInr(detailModalOrder.cgstAmount)}</span>
                    </div>
                    <div className="flex justify-between text-slate-600">
                      <span>SGST</span>
                      <span>{formatInr(detailModalOrder.sgstAmount)}</span>
                    </div>
                  </>
                ) : Number(detailModalOrder.igstAmount || 0) > 0 ? (
                  <div className="flex justify-between text-slate-600">
                    <span>IGST</span>
                    <span>{formatInr(detailModalOrder.igstAmount)}</span>
                  </div>
                ) : null}
                <div className="flex justify-between font-bold text-slate-800">
                  <span>Total GST ({detailModalOrder.gstRate ?? 0}% • {detailModalOrder.placeOfSupplyState || 'Telangana'})</span>
                  <span>{formatInr(detailModalOrder.totalGstAmount ?? 0)}</span>
                </div>
                <div className="flex justify-between font-black text-sm text-indigo-700 pt-1.5 border-t border-slate-200">
                  <span>Final Payable Amount</span>
                  <span>{formatInr(detailModalOrder.finalPayableAmount ?? detailModalOrder.amount)}</span>
                </div>
              </div>

              {/* Package Details & Shipping Details */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-1">
                  <div className="text-[10px] font-bold text-slate-500 uppercase">Shipping Details</div>
                  <div className="font-bold text-slate-900">
                    {detailModalOrder.deliveryType === 'HOME_DELIVERY' ? 'Home Delivery (Delhivery)' : 'Store Pickup (Pragati Nagar)'}
                  </div>
                  {detailModalOrder.deliveryType === 'HOME_DELIVERY' ? (
                    <>
                      <div className="text-slate-600">
                        {detailModalOrder.deliveryAddressLine1}
                        {detailModalOrder.deliveryAddressLine2 ? `, ${detailModalOrder.deliveryAddressLine2}` : ''}
                        {detailModalOrder.deliveryLandmark ? ` (Near ${detailModalOrder.deliveryLandmark})` : ''}
                      </div>
                      <div className="text-slate-700 font-semibold">
                        {detailModalOrder.deliveryCity}, {detailModalOrder.deliveryState} - {detailModalOrder.deliveryPincode}
                      </div>
                      <div className="text-[11px] text-emerald-700">
                        Service: {detailModalOrder.delhiveryServiceType || 'SURFACE'}
                        {detailModalOrder.delhiveryEstimatedText ? ` • ${detailModalOrder.delhiveryEstimatedText}` : ''}
                      </div>
                    </>
                  ) : (
                    <div className="text-slate-600">
                      Flat No - 202, Road No 10, ALEAP Industrial Area, Pragati Nagar, Hyderabad - 500090
                    </div>
                  )}
                </div>

                <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-1">
                  <div className="text-[10px] font-bold text-slate-500 uppercase">Package Details</div>
                  {detailModalOrder.deliveryType === 'HOME_DELIVERY' && detailModalOrder.packageLengthCm ? (
                    <>
                      <div>Dimensions: <strong>{detailModalOrder.packageLengthCm} × {detailModalOrder.packageWidthCm} × {detailModalOrder.packageHeightCm} cm</strong></div>
                      <div>Actual Weight: <strong>{detailModalOrder.actualWeightKg} kg</strong></div>
                      <div>Volumetric Weight (÷{detailModalOrder.volumetricDivisor || 5000}): <strong>{detailModalOrder.volumetricWeightKg} kg</strong></div>
                      <div>Chargeable Weight: <strong className="text-indigo-700">{detailModalOrder.chargeableWeightKg} kg</strong></div>
                    </>
                  ) : (
                    <div className="text-slate-500">Not applicable for Store Pickup orders.</div>
                  )}
                </div>
              </div>

              {/* Notifications Status + Manual Resend */}
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-2">
                <div className="text-[10px] font-bold text-slate-500 uppercase">Customer Notification Tracking</div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-semibold">Email Status: </span>
                    <span className={`px-1.5 py-0.5 rounded border text-[10px] font-bold ${getNotifBadgeClass(detailModalOrder.emailNotificationStatus)}`}>
                      {detailModalOrder.emailNotificationStatus || 'PENDING'}
                    </span>
                    {detailModalOrder.emailError && <span className="block text-[10px] text-rose-700 mt-0.5">{detailModalOrder.emailError}</span>}
                  </div>
                  <button
                    type="button"
                    onClick={() => handleResendNotification(detailModalOrder.id, 'email')}
                    disabled={resendingState?.id === detailModalOrder.id && resendingState?.channel === 'email'}
                    className="px-3 py-1.5 bg-white hover:bg-indigo-50 text-indigo-700 border border-indigo-200 rounded-lg font-bold text-[11px] flex items-center gap-1 cursor-pointer"
                  >
                    <Send className="w-3 h-3" />
                    <span>Resend Email</span>
                  </button>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200">
                  <div>
                    <span className="font-semibold">SMS / WhatsApp Status: </span>
                    <span className={`px-1.5 py-0.5 rounded border text-[10px] font-bold ${getNotifBadgeClass(detailModalOrder.smsNotificationStatus)}`}>
                      {detailModalOrder.smsNotificationStatus || 'PENDING'}
                    </span>
                    {detailModalOrder.smsProvider && <span className="text-[10px] text-slate-500 ml-1">({detailModalOrder.smsProvider})</span>}
                    {detailModalOrder.smsError && <span className="block text-[10px] text-rose-700 mt-0.5">{detailModalOrder.smsError}</span>}
                  </div>
                  <button
                    type="button"
                    onClick={() => handleResendNotification(detailModalOrder.id, 'sms')}
                    disabled={resendingState?.id === detailModalOrder.id && resendingState?.channel === 'sms'}
                    className="px-3 py-1.5 bg-white hover:bg-indigo-50 text-indigo-700 border border-indigo-200 rounded-lg font-bold text-[11px] flex items-center gap-1 cursor-pointer"
                  >
                    <Send className="w-3 h-3" />
                    <span>Resend Message</span>
                  </button>
                </div>
              </div>
            </div>

            <div className="p-4 border-t border-slate-200 bg-slate-50 flex justify-end gap-2">
              {detailModalOrder.paymentStatus === 'EXPIRED' && (
                <button
                  type="button"
                  onClick={() => handleRegenerateExpiredQr(detailModalOrder)}
                  disabled={isRegeneratingId === detailModalOrder.id}
                  className="px-4 py-2 bg-purple-600 hover:bg-purple-700 text-white rounded-xl font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Regenerate Expired QR</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setDetailModalOrder(null)}
                className="px-4 py-2 bg-slate-200 hover:bg-slate-300 text-slate-800 rounded-xl font-bold cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL 4: EDIT SHOWCASE & DETAILS MODAL                                */}
      {/* ===================================================================== */}
      {showcaseModalOrder && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-3xl w-full max-w-xl overflow-hidden shadow-2xl flex flex-col max-h-[92vh]">
            <div className="p-5 border-b border-slate-200 flex items-center justify-between bg-slate-50">
              <div>
                <h3 className="text-base font-bold text-slate-900">Edit Custom Order ({showcaseModalOrder.id})</h3>
                <p className="text-xs text-slate-500">{showcaseModalOrder.customerName}</p>
              </div>
              <button onClick={() => setShowcaseModalOrder(null)} className="text-slate-400 hover:text-slate-700 p-1 rounded-lg cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex border-b border-slate-200 bg-slate-50/50 px-5 pt-3 gap-2">
              <button
                type="button"
                onClick={() => setEditModalTab('showcase')}
                className={`pb-2.5 px-3 text-xs font-bold border-b-2 cursor-pointer ${
                  editModalTab === 'showcase' ? 'border-cyan-600 text-cyan-700' : 'border-transparent text-slate-500'
                }`}
              >
                Showcase & Photo
              </button>
              <button
                type="button"
                onClick={() => setEditModalTab('details')}
                className={`pb-2.5 px-3 text-xs font-bold border-b-2 cursor-pointer ${
                  editModalTab === 'details' ? 'border-cyan-600 text-cyan-700' : 'border-transparent text-slate-500'
                }`}
              >
                Order Details
              </button>
            </div>

            <form onSubmit={handleSaveShowcaseSettings} className="p-5 space-y-4 overflow-y-auto flex-1">
              {uploadFeedback && (
                <div className="p-3 rounded-xl text-xs font-semibold bg-emerald-50 border border-emerald-200 text-emerald-700">
                  {uploadFeedback}
                </div>
              )}

              {editModalTab === 'showcase' ? (
                <div className="space-y-4">
                  <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl flex items-center justify-between">
                    <div>
                      <div className="text-xs font-bold text-slate-900">Display on Public Showcase Gallery</div>
                      <div className="text-[11px] text-slate-500">/custom-orders</div>
                    </div>
                    <input
                      type="checkbox"
                      checked={showcaseIsPublic}
                      onChange={(e) => setShowcaseIsPublic(e.target.checked)}
                      className="w-5 h-5 cursor-pointer"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Showcase Name</label>
                    <input
                      type="text"
                      value={showcaseName}
                      onChange={(e) => setShowcaseName(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2.5 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Showcase Image</label>
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={showcaseImageUrl}
                        onChange={(e) => setShowcaseImageUrl(e.target.value)}
                        className="flex-1 bg-slate-50 border border-slate-300 rounded-xl p-2.5 text-xs"
                      />
                      <label className="px-3 py-2.5 bg-slate-100 border border-slate-300 rounded-xl text-xs font-semibold cursor-pointer">
                        <span>{isUploadingImage ? '...' : 'Upload'}</span>
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) handleUploadImageFile(f, 'modal');
                          }}
                        />
                      </label>
                    </div>
                    {showcaseImageUrl && (
                      <div className="mt-2 h-36 rounded-xl overflow-hidden border border-slate-200">
                        <OptimizedImage src={showcaseImageUrl} alt="Preview" priority={false} width={400} className="w-full h-full object-cover" />
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <input
                      type="text"
                      value={editCustomerName}
                      onChange={(e) => setEditCustomerName(e.target.value)}
                      placeholder="Customer Name"
                      className="bg-slate-50 border border-slate-300 rounded-xl p-2.5 text-xs"
                    />
                    <input
                      type="text"
                      value={editPhone}
                      onChange={(e) => setEditPhone(e.target.value)}
                      placeholder="Phone"
                      className="bg-slate-50 border border-slate-300 rounded-xl p-2.5 text-xs"
                    />
                    <input
                      type="email"
                      value={editEmail}
                      onChange={(e) => setEditEmail(e.target.value)}
                      placeholder="Email"
                      className="bg-slate-50 border border-slate-300 rounded-xl p-2.5 text-xs"
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <input
                      type="number"
                      step="0.01"
                      value={editAmount}
                      onChange={(e) => setEditAmount(e.target.value)}
                      className="bg-slate-50 border border-slate-300 rounded-xl p-2.5 text-xs font-bold"
                    />
                    <select
                      value={editPaymentStatus}
                      onChange={(e) => setEditPaymentStatus(e.target.value as CustomOrderPaymentStatus)}
                      className="bg-slate-50 border border-slate-300 rounded-xl p-2.5 text-xs font-bold"
                    >
                      <option value="PAID">PAID</option>
                      <option value="AWAITING_PAYMENT">AWAITING_PAYMENT</option>
                      <option value="EXPIRED">EXPIRED</option>
                      <option value="CANCELLED">CANCELLED</option>
                    </select>
                    <select
                      value={editDeliveryType}
                      onChange={(e) => setEditDeliveryType(e.target.value as CustomOrderDeliveryType)}
                      className="bg-slate-50 border border-slate-300 rounded-xl p-2.5 text-xs"
                    >
                      <option value="STORE_PICKUP">Store Pickup</option>
                      <option value="HOME_DELIVERY">Home Delivery</option>
                    </select>
                  </div>
                  <textarea
                    rows={2}
                    value={editDescription}
                    onChange={(e) => setEditDescription(e.target.value)}
                    placeholder="Description"
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2.5 text-xs"
                  />
                  <textarea
                    rows={2}
                    value={editNotes}
                    onChange={(e) => setEditNotes(e.target.value)}
                    placeholder="Notes"
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2.5 text-xs"
                  />
                </div>
              )}

              <div className="pt-3 border-t border-slate-200 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowcaseModalOrder(null)}
                  className="px-4 py-2 bg-slate-100 rounded-xl text-xs font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSavingShowcase}
                  className="px-5 py-2 bg-cyan-600 text-white rounded-xl text-xs font-bold cursor-pointer"
                >
                  {isSavingShowcase ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* INLINE CONFIRMATION MODAL (replaces window.confirm)                   */}
      {/* ===================================================================== */}
      {pendingConfirm && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-md p-5 space-y-4 shadow-2xl">
            <h3 className="text-sm font-extrabold text-slate-900">{pendingConfirm.title}</h3>
            <p className="text-xs text-slate-600 leading-relaxed">{pendingConfirm.message}</p>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setPendingConfirm(null)}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  const fn = pendingConfirm.onConfirm;
                  setPendingConfirm(null);
                  await fn();
                }}
                className={`px-4 py-2 rounded-xl text-xs font-bold text-white cursor-pointer ${
                  pendingConfirm.tone === 'danger'
                    ? 'bg-rose-600 hover:bg-rose-700'
                    : pendingConfirm.tone === 'warning'
                    ? 'bg-amber-600 hover:bg-amber-700'
                    : 'bg-emerald-600 hover:bg-emerald-700'
                }`}
              >
                {pendingConfirm.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* AUDITED MANUAL OFFLINE PAYMENT MODAL (Advance / Installment / Balance / Full) */}
      {/* ===================================================================== */}
      {manualPayModal && (
        <div className="fixed inset-0 z-[75] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <form onSubmit={handleSubmitManualPayment} className="bg-white border border-slate-200 rounded-2xl w-full max-w-md p-5 space-y-3.5 shadow-2xl">
            <h3 className="text-sm font-extrabold text-slate-900">Record Manual Offline Payment ({manualPayModal.orderId})</h3>
            <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-2.5">
              Recorded as <strong>MANUAL_OFFLINE</strong> with an immutable audit entry. Order Total: <strong>{formatInr(manualPayModal.totalOrderValue)}</strong> • Balance Due: <strong>{formatInr(manualPayModal.outstandingBalance)}</strong>.
            </p>
            {manualPayModal.error && (
              <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg p-2.5 font-semibold">{manualPayModal.error}</div>
            )}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[10px] font-bold text-slate-600 mb-1">Payment Purpose *</label>
                <select
                  required
                  value={manualPayModal.purpose}
                  onChange={(e) => setManualPayModal({ ...manualPayModal, purpose: e.target.value as CustomOrderPaymentPurpose })}
                  className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-300 bg-white font-semibold"
                >
                  <option value="ADVANCE">Advance</option>
                  <option value="INSTALLMENT">Installment / Partial</option>
                  <option value="BALANCE">Balance</option>
                  <option value="FULL">Full Settlement</option>
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-600 mb-1">Payment Method *</label>
                <select
                  required
                  value={manualPayModal.paymentMethod}
                  onChange={(e) => setManualPayModal({ ...manualPayModal, paymentMethod: e.target.value })}
                  className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-300 bg-white"
                >
                  <option value="UPI_OFFLINE">UPI (Offline)</option>
                  <option value="CASH">Cash</option>
                  <option value="BANK_TRANSFER">Bank Transfer</option>
                  <option value="NEFT_RTGS_IMPS">NEFT / RTGS / IMPS</option>
                  <option value="CARD_POS">Card (POS)</option>
                  <option value="CHEQUE">Cheque</option>
                  <option value="OTHER">Other</option>
                </select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[10px] font-bold text-slate-600 mb-1">Amount Received (₹) *</label>
                <input
                  required
                  type="number"
                  step="0.01"
                  min="0.01"
                  value={manualPayModal.amountReceived}
                  onChange={(e) => setManualPayModal({ ...manualPayModal, amountReceived: e.target.value })}
                  className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-300 font-mono"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-600 mb-1">Payment Date *</label>
                <input
                  required
                  type="date"
                  value={manualPayModal.paymentDate}
                  onChange={(e) => setManualPayModal({ ...manualPayModal, paymentDate: e.target.value })}
                  className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-300"
                />
              </div>
            </div>
            <div>
              <label className="block text-[10px] font-bold text-slate-600 mb-1">Reference / UTR / Receipt *</label>
              <input
                required
                minLength={3}
                value={manualPayModal.paymentReference}
                onChange={(e) => setManualPayModal({ ...manualPayModal, paymentReference: e.target.value })}
                placeholder="UTR / Cash Receipt No"
                className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-300"
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold text-slate-600 mb-1">Reason for Manual Confirmation *</label>
              <textarea
                required
                minLength={5}
                rows={2}
                value={manualPayModal.reason}
                onChange={(e) => setManualPayModal({ ...manualPayModal, reason: e.target.value })}
                placeholder="e.g., Advance paid in cash at Pragati Nagar studio counter"
                className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-300"
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold text-slate-600 mb-1">Evidence Reference (Optional)</label>
              <input
                value={manualPayModal.evidenceReference}
                onChange={(e) => setManualPayModal({ ...manualPayModal, evidenceReference: e.target.value })}
                placeholder="e.g., Bank statement line / receipt slip photo ID"
                className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-300"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setManualPayModal(null)}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={manualPayModal.submitting}
                className="px-4 py-2 rounded-xl text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
              >
                {manualPayModal.submitting ? 'Recording...' : 'Confirm Manual Payment'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ===================================================================== */}
      {/* PAYMENT LEDGER MODAL (History, Receipts, Refunds, Amend Total)        */}
      {/* ===================================================================== */}
      {ledgerModal && (
        <div className="fixed inset-0 z-[72] flex items-center justify-center p-4 bg-slate-900/65 backdrop-blur-xs">
          <div className="bg-white border border-slate-200 rounded-3xl w-full max-w-4xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
            <div className="p-4 bg-slate-900 text-white flex items-center justify-between">
              <div>
                <div className="text-xs font-extrabold uppercase tracking-wider text-sky-300 flex items-center gap-1.5">
                  <History className="w-4 h-4" />
                  <span>Payment Ledger — {ledgerModal.order.id}</span>
                </div>
                <div className="text-[11px] text-slate-300 mt-0.5">
                  {ledgerModal.order.customerName} • {ledgerModal.order.customOrderName || ledgerModal.order.description || 'Custom Order'}
                </div>
              </div>
              <button onClick={() => setLedgerModal(null)} className="text-slate-400 hover:text-white p-1 rounded-lg cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4 text-xs">
              {(() => {
                const ord = ledgerModal.order;
                const total = Number(ord.finalPayableAmount ?? ord.amount ?? 0);
                const received = Number(ord.totalReceivedAmount ?? ord.netReceivedAmount ?? 0);
                const refunded = Number(ord.totalRefundedAmount ?? 0);
                const net = Number(ord.netReceivedAmount ?? Math.max(0, received - refunded));
                const balance = ord.outstandingBalance != null ? Number(ord.outstandingBalance) : Math.max(0, total - net);
                return (
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                    <div className="bg-slate-50 border border-slate-200 rounded-xl p-2.5">
                      <span className="text-[10px] font-bold text-slate-500 uppercase block">Total Value</span>
                      <span className="text-sm font-black text-slate-900">{formatInr(total)}</span>
                    </div>
                    <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-2.5">
                      <span className="text-[10px] font-bold text-emerald-700 uppercase block">Total Received</span>
                      <span className="text-sm font-black text-emerald-700">{formatInr(received)}</span>
                    </div>
                    <div className="bg-purple-50 border border-purple-200 rounded-xl p-2.5">
                      <span className="text-[10px] font-bold text-purple-700 uppercase block">Refunded</span>
                      <span className="text-sm font-black text-purple-700">{formatInr(refunded)}</span>
                    </div>
                    <div className="bg-rose-50 border border-rose-200 rounded-xl p-2.5">
                      <span className="text-[10px] font-bold text-rose-700 uppercase block">Balance Due</span>
                      <span className="text-sm font-black text-rose-700">{formatInr(balance)}</span>
                    </div>
                    <div className="bg-indigo-50 border border-indigo-200 rounded-xl p-2.5">
                      <span className="text-[10px] font-bold text-indigo-700 uppercase block">Final Invoice</span>
                      <span className="text-xs font-mono font-bold text-indigo-800">{ledgerModal.invoice?.invoiceNumber || 'Not Issued'}</span>
                    </div>
                  </div>
                );
              })()}

              <div className="flex flex-wrap items-center gap-2">
                {ledgerModal.order.paymentStatus !== 'CANCELLED' &&
                  Number(ledgerModal.order.outstandingBalance ?? Number(ledgerModal.order.finalPayableAmount ?? ledgerModal.order.amount ?? 0) - Number(ledgerModal.order.netReceivedAmount ?? 0)) > 0 && (
                    <>
                      <button
                        type="button"
                        onClick={() => handleOpenRequestPaymentModal(ledgerModal.order)}
                        className="px-3 py-1.5 bg-amber-500 hover:bg-amber-600 text-white rounded-lg font-bold flex items-center gap-1.5 cursor-pointer"
                      >
                        <QrCode className="w-3.5 h-3.5" />
                        <span>Request Balance / Installment QR</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleMarkAsPaid(ledgerModal.order.id)}
                        className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg font-bold flex items-center gap-1.5 cursor-pointer"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>Record Manual Payment</span>
                      </button>
                    </>
                  )}
                {!ledgerModal.invoice?.invoiceNumber && ledgerModal.order.paymentStatus !== 'CANCELLED' && (
                  <button
                    type="button"
                    onClick={() =>
                      setAmendModal({
                        order: ledgerModal.order,
                        newTotal: Number(ledgerModal.order.finalPayableAmount ?? ledgerModal.order.amount ?? 0).toFixed(2),
                        reason: '',
                        submitting: false,
                        error: null
                      })
                    }
                    className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-300 rounded-lg font-bold flex items-center gap-1.5 cursor-pointer"
                  >
                    <Scale className="w-3.5 h-3.5" />
                    <span>Amend Order Total</span>
                  </button>
                )}
                {ledgerModal.invoice?.id && (
                  <button
                    type="button"
                    onClick={() =>
                      handleDownloadAuthenticatedPdf(
                        `/api/admin/invoices/${encodeURIComponent(ledgerModal.invoice!.id)}/pdf`,
                        `${(ledgerModal.invoice!.invoiceNumber || ledgerModal.order.id).replace(/\//g, '_')}.pdf`
                      )
                    }
                    className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg font-bold flex items-center gap-1.5 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Download Final Invoice ({ledgerModal.invoice.invoiceNumber})</span>
                  </button>
                )}
              </div>

              {ledgerModal.error && (
                <div className="p-2.5 bg-rose-50 border border-rose-200 text-rose-700 rounded-xl font-semibold">{ledgerModal.error}</div>
              )}

              {ledgerModal.loading ? (
                <div className="p-8 text-center text-slate-500">Loading payment ledger...</div>
              ) : ledgerModal.payments.length === 0 ? (
                <div className="p-8 text-center text-slate-500 border border-dashed border-slate-300 rounded-xl">
                  No payment attempts recorded yet for this custom order.
                </div>
              ) : (
                <div className="border border-slate-200 rounded-xl overflow-x-auto">
                  <table className="w-full text-left border-collapse text-[11px]">
                    <thead className="bg-slate-50 border-b border-slate-200 text-[10px] uppercase text-slate-600 font-bold">
                      <tr>
                        <th className="p-2.5">Date</th>
                        <th className="p-2.5">Purpose</th>
                        <th className="p-2.5">Provider / Method</th>
                        <th className="p-2.5">Reference / Receipt</th>
                        <th className="p-2.5 text-right">Requested</th>
                        <th className="p-2.5 text-right">Received</th>
                        <th className="p-2.5 text-right">Refunded</th>
                        <th className="p-2.5">Status</th>
                        <th className="p-2.5 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {ledgerModal.payments.map((p) => {
                        const refundable = Math.max(0, Number(p.receivedAmount || 0) - Number(p.refundedAmount || 0));
                        const canRefund = (p.status === 'SUCCESS' || p.status === 'PARTIALLY_REFUNDED') && refundable > 0;
                        return (
                          <tr key={p.id} className="hover:bg-slate-50">
                            <td className="p-2.5 whitespace-nowrap text-slate-600">
                              {new Date(p.paidAt || p.createdAt).toLocaleString('en-IN', {
                                day: '2-digit',
                                month: 'short',
                                year: 'numeric',
                                hour: '2-digit',
                                minute: '2-digit'
                              })}
                            </td>
                            <td className="p-2.5 font-bold text-slate-800">{p.purpose}</td>
                            <td className="p-2.5">
                              <div className="font-semibold">{p.paymentProvider}</div>
                              <div className="text-[10px] text-slate-500">{p.paymentMethod || '—'}</div>
                            </td>
                            <td className="p-2.5 font-mono text-[10px]">
                              <div>{p.cashfreePaymentId || p.transactionReference || p.cashfreeOrderId || '—'}</div>
                              {p.receiptNumber && (
                                <div className="text-indigo-700 font-bold">{p.receiptNumber}</div>
                              )}
                            </td>
                            <td className="p-2.5 text-right font-mono">{formatInr(p.requestedAmount)}</td>
                            <td className="p-2.5 text-right font-mono font-bold text-emerald-700">{formatInr(p.receivedAmount)}</td>
                            <td className="p-2.5 text-right font-mono text-purple-700">{formatInr(p.refundedAmount || 0)}</td>
                            <td className="p-2.5">
                              <span className={`px-2 py-0.5 rounded-full text-[9px] font-bold border ${
                                p.status === 'SUCCESS'
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                  : p.status === 'PENDING' || p.status === 'CREATED'
                                    ? 'bg-amber-50 text-amber-700 border-amber-200'
                                    : p.status === 'PARTIALLY_REFUNDED' || p.status === 'REFUNDED'
                                      ? 'bg-purple-50 text-purple-700 border-purple-200'
                                      : 'bg-rose-50 text-rose-700 border-rose-200'
                              }`}>
                                {p.status}
                              </span>
                            </td>
                            <td className="p-2.5 text-right whitespace-nowrap space-x-1">
                              {p.receiptNumber && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleDownloadAuthenticatedPdf(
                                      `/api/admin/custom-orders/${encodeURIComponent(ledgerModal.order.id)}/payments/${encodeURIComponent(p.id)}/receipt-pdf`,
                                      `${p.receiptNumber!.replace(/\//g, '_')}.pdf`
                                    )
                                  }
                                  className="px-2 py-1 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded text-[10px] font-bold cursor-pointer"
                                >
                                  Receipt PDF
                                </button>
                              )}
                              {canRefund && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setRefundModal({
                                      orderId: ledgerModal.order.id,
                                      payment: p,
                                      refundAmount: refundable.toFixed(2),
                                      refundReference: '',
                                      refundReason: '',
                                      submitting: false,
                                      error: null
                                    })
                                  }
                                  className="px-2 py-1 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded text-[10px] font-bold cursor-pointer"
                                >
                                  Refund
                                </button>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* REQUEST BALANCE / INSTALLMENT QR MODAL                                */}
      {/* ===================================================================== */}
      {requestPayModal && (
        <div className="fixed inset-0 z-[76] flex items-center justify-center p-4 bg-slate-900/65 backdrop-blur-xs">
          <form onSubmit={handleSubmitRequestPayment} className="bg-white border border-slate-200 rounded-2xl w-full max-w-md p-5 space-y-3.5 shadow-2xl">
            <h3 className="text-sm font-extrabold text-slate-900">Generate Payment QR ({requestPayModal.order.id})</h3>
            <p className="text-[11px] text-slate-600 bg-slate-50 border border-slate-200 rounded-lg p-2.5">
              Deactivates any previous pending link and creates a new <strong>1-hour Cashfree QR</strong> under the same custom order.
            </p>
            {requestPayModal.error && (
              <div className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg p-2.5 font-semibold">{requestPayModal.error}</div>
            )}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[10px] font-bold text-slate-600 mb-1">Purpose *</label>
                <select
                  value={requestPayModal.purpose}
                  onChange={(e) => setRequestPayModal({ ...requestPayModal, purpose: e.target.value as CustomOrderPaymentPurpose })}
                  className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-300 bg-white font-semibold"
                >
                  <option value="BALANCE">Balance Payment</option>
                  <option value="INSTALLMENT">Installment / Partial</option>
                  <option value="ADVANCE">Advance Payment</option>
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-600 mb-1">Amount (₹) *</label>
                <input
                  required
                  type="number"
                  step="0.01"
                  min="0.01"
                  value={requestPayModal.amount}
                  onChange={(e) => setRequestPayModal({ ...requestPayModal, amount: e.target.value })}
                  className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-300 font-mono"
                />
              </div>
            </div>
            <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={requestPayModal.notifyCustomer}
                onChange={(e) => setRequestPayModal({ ...requestPayModal, notifyCustomer: e.target.checked })}
              />
              <span>Notify customer via Email & SMS/WhatsApp</span>
            </label>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button type="button" onClick={() => setRequestPayModal(null)} className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold cursor-pointer">
                Cancel
              </button>
              <button type="submit" disabled={requestPayModal.submitting} className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold disabled:opacity-50 cursor-pointer">
                {requestPayModal.submitting ? 'Generating...' : 'Generate 1-Hour QR'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ===================================================================== */}
      {/* AUDITED REFUND MODAL                                                  */}
      {/* ===================================================================== */}
      {refundModal && (
        <div className="fixed inset-0 z-[77] flex items-center justify-center p-4 bg-slate-900/65 backdrop-blur-xs">
          <form onSubmit={handleSubmitRefund} className="bg-white border border-slate-200 rounded-2xl w-full max-w-md p-5 space-y-3.5 shadow-2xl">
            <h3 className="text-sm font-extrabold text-slate-900">Record Refund ({refundModal.payment.purpose})</h3>
            <p className="text-[11px] text-purple-900 bg-purple-50 border border-purple-200 rounded-lg p-2.5">
              Original Received: <strong>{formatInr(refundModal.payment.receivedAmount)}</strong> • Already Refunded: <strong>{formatInr(refundModal.payment.refundedAmount || 0)}</strong>. Payment history is never deleted.
            </p>
            {refundModal.error && (
              <div className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg p-2.5 font-semibold">{refundModal.error}</div>
            )}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[10px] font-bold text-slate-600 mb-1">Refund Amount (₹) *</label>
                <input
                  required
                  type="number"
                  step="0.01"
                  min="0.01"
                  value={refundModal.refundAmount}
                  onChange={(e) => setRefundModal({ ...refundModal, refundAmount: e.target.value })}
                  className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-300 font-mono"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-600 mb-1">Refund Reference *</label>
                <input
                  required
                  minLength={3}
                  value={refundModal.refundReference}
                  onChange={(e) => setRefundModal({ ...refundModal, refundReference: e.target.value })}
                  placeholder="Bank / Cashfree Ref"
                  className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-300"
                />
              </div>
            </div>
            <div>
              <label className="block text-[10px] font-bold text-slate-600 mb-1">Refund Reason *</label>
              <textarea
                required
                minLength={5}
                rows={2}
                value={refundModal.refundReason}
                onChange={(e) => setRefundModal({ ...refundModal, refundReason: e.target.value })}
                placeholder="e.g., Customer cancelled before manufacturing began"
                className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-300"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button type="button" onClick={() => setRefundModal(null)} className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold cursor-pointer">
                Cancel
              </button>
              <button type="submit" disabled={refundModal.submitting} className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold disabled:opacity-50 cursor-pointer">
                {refundModal.submitting ? 'Recording...' : 'Record Refund'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ===================================================================== */}
      {/* AMEND ORDER TOTAL MODAL                                               */}
      {/* ===================================================================== */}
      {amendModal && (
        <div className="fixed inset-0 z-[77] flex items-center justify-center p-4 bg-slate-900/65 backdrop-blur-xs">
          <form onSubmit={handleSubmitAmendTotal} className="bg-white border border-slate-200 rounded-2xl w-full max-w-md p-5 space-y-3.5 shadow-2xl">
            <h3 className="text-sm font-extrabold text-slate-900">Amend Order Total ({amendModal.order.id})</h3>
            <p className="text-[11px] text-slate-600 bg-slate-50 border border-slate-200 rounded-lg p-2.5">
              Current Total: <strong>{formatInr(amendModal.order.finalPayableAmount ?? amendModal.order.amount)}</strong> • Net Received: <strong>{formatInr(amendModal.order.netReceivedAmount ?? 0)}</strong>. All changes are permanently audited.
            </p>
            {amendModal.error && (
              <div className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg p-2.5 font-semibold">{amendModal.error}</div>
            )}
            <div>
              <label className="block text-[10px] font-bold text-slate-600 mb-1">New Total Order Value (₹) *</label>
              <input
                required
                type="number"
                step="0.01"
                min="0.01"
                value={amendModal.newTotal}
                onChange={(e) => setAmendModal({ ...amendModal, newTotal: e.target.value })}
                className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-300 font-mono"
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold text-slate-600 mb-1">Amendment Reason *</label>
              <textarea
                required
                minLength={5}
                rows={2}
                value={amendModal.reason}
                onChange={(e) => setAmendModal({ ...amendModal, reason: e.target.value })}
                placeholder="e.g., Added custom resin coating & extra mounting hardware"
                className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-300"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button type="button" onClick={() => setAmendModal(null)} className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold cursor-pointer">
                Cancel
              </button>
              <button type="submit" disabled={amendModal.submitting} className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold disabled:opacity-50 cursor-pointer">
                {amendModal.submitting ? 'Updating...' : 'Confirm Amendment'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

export default CustomOrdersPanel;
