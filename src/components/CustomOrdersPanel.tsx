import React, { useState, useEffect, useRef } from 'react';
import {
  QrCode,
  Plus,
  Search,
  Filter,
  RefreshCw,
  Copy,
  Check,
  ExternalLink,
  Download,
  AlertCircle,
  CheckCircle2,
  Clock,
  X,
  CreditCard,
  Phone,
  Mail,
  FileText,
  Truck,
  Building,
  Ban,
  ArrowRight,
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
  User
} from 'lucide-react';
import { CustomOrder, CustomOrderDeliveryType, CustomOrderPaymentStatus, AdminCustomOrderReview } from '../types';
import { OptimizedImage } from './OptimizedImage';

interface CustomOrdersPanelProps {
  getAuthHeaders: (extra?: Record<string, string>) => Record<string, string>;
  getAuthHeadersForFormData?: (extra?: Record<string, string>) => Record<string, string>;
  onOrderPaid?: () => void;
  onOrdersChange?: () => void;
  initialCreateOpen?: boolean;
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

  // Review Moderation State
  const [reviewsList, setReviewsList] = useState<AdminCustomOrderReview[]>([]);
  const [isLoadingReviews, setIsLoadingReviews] = useState(false);
  const [reviewsFilter, setReviewsFilter] = useState<'ALL' | 'PENDING' | 'APPROVED' | 'HIDDEN'>('ALL');
  const [reviewActionLoadingId, setReviewActionLoadingId] = useState<string | null>(null);

  // Create Modal State
  const [showCreateModal, setShowCreateModal] = useState(initialCreateOpen);
  const [customerName, setCustomerName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [deliveryType, setDeliveryType] = useState<CustomOrderDeliveryType>('STORE_PICKUP');
  const [notes, setNotes] = useState('');
  const [createCustomOrderName, setCreateCustomOrderName] = useState('');
  const [createImageUrl, setCreateImageUrl] = useState('');
  const [createIsPublic, setCreateIsPublic] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [validityMinutes, setValidityMinutes] = useState<number>(10080); // Default 7 days (10080 minutes)

  // Stored Customer Profiles for Auto-Fill & Instant Re-generation
  const [savedCustomers, setSavedCustomers] = useState<{
    customerName: string;
    phone: string;
    email?: string;
    deliveryType?: CustomOrderDeliveryType;
    lastUsed?: number;
  }[]>([]);
  const [selectedSavedCustomer, setSelectedSavedCustomer] = useState<string>('');

  // Edit & Showcase Modal State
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
  const [fetchError, setFetchError] = useState<string | null>(null);

  const pollIntervalRef = useRef<NodeJS.Timeout | null>(null);
  // Track recently saved orders to prevent race conditions or stale cache overwrite
  const recentlySavedRef = useRef<Map<string, { order: CustomOrder; timestamp: number }>>(new Map());

  // Fetch Custom Orders from server
  const fetchCustomOrders = async () => {
    setIsLoading(true);
    setFetchError(null);
    try {
      const res = await fetch(`/api/admin/custom-orders?_t=${Date.now()}`, {
        headers: {
          ...getAuthHeaders(),
          'Cache-Control': 'no-cache, no-store, must-revalidate',
          'Pragma': 'no-cache'
        },
        cache: 'no-store',
        credentials: 'include'
      });
      if (res.ok) {
        const data = await res.json();
        const items: CustomOrder[] = Array.isArray(data) ? data : (data?.customOrders || data?.orders || data?.data || []);
        if (Array.isArray(items)) {
          setCustomOrders((prev) => {
            const now = Date.now();
            return items.map((fetchedOrder: CustomOrder) => {
              const saved = recentlySavedRef.current.get(fetchedOrder.id);
              if (saved && (now - saved.timestamp < 30000)) {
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
      console.error('Failed to load custom orders from database:', err);
      setFetchError(err.message || 'Error connecting to database');
    } finally {
      setIsLoading(false);
    }
  };

  // Fetch Reviews for Moderation
  const fetchReviews = async () => {
    setIsLoadingReviews(true);
    try {
      const res = await fetch('/api/admin/custom-orders/reviews', {
        headers: getAuthHeaders(),
        credentials: 'include'
      });
      if (res.ok) {
        const data = await res.json();
        const items = Array.isArray(data) ? data : (data?.reviews || data?.data || []);
        if (Array.isArray(items)) {
          setReviewsList(items);
        }
      }
    } catch (err) {
      console.error('Failed to load reviews for moderation:', err);
    } finally {
      setIsLoadingReviews(false);
    }
  };

  const handleUpdateReviewStatus = async (reviewId: string, status: 'APPROVED' | 'HIDDEN' | 'PENDING') => {
    setReviewActionLoadingId(reviewId);
    try {
      const res = await fetch(`/api/admin/custom-orders/reviews/${reviewId}`, {
        method: 'PATCH',
        headers: {
          ...getAuthHeaders(),
          'Content-Type': 'application/json'
        },
        credentials: 'include',
        body: JSON.stringify({ status })
      });
      if (res.ok) {
        setActionFeedback(`Review status updated to ${status}`);
        fetchReviews();
      } else {
        const err = await res.json();
        alert(err.error || 'Failed to update review status');
      }
    } catch (e: any) {
      alert(e.message || 'Error updating review');
    } finally {
      setReviewActionLoadingId(null);
    }
  };

  const handleDeleteReview = async (reviewId: string) => {
    if (!window.confirm('Are you sure you want to permanently delete this review?')) return;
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
      } else {
        const err = await res.json();
        alert(err.error || 'Failed to delete review');
      }
    } catch (e: any) {
      alert(e.message || 'Error deleting review');
    } finally {
      setReviewActionLoadingId(null);
    }
  };

  useEffect(() => {
    fetchCustomOrders();
    fetchReviews();
  }, []);

  // Real-time polling when a QR modal is open and in AWAITING_PAYMENT status
  useEffect(() => {
    if (activeQrOrder && activeQrOrder.paymentStatus === 'AWAITING_PAYMENT' && !showcaseModalOrder && !isSavingShowcase) {
      pollIntervalRef.current = setInterval(async () => {
        if (isSavingShowcase || showcaseModalOrder) return;
        try {
          const res = await fetch(`/api/admin/custom-orders/${activeQrOrder.id}?_t=${Date.now()}`, {
            headers: {
              ...getAuthHeaders(),
              'Cache-Control': 'no-cache, no-store',
              'Pragma': 'no-cache'
            },
            cache: 'no-store',
            credentials: 'include'
          });
          if (res.ok) {
            const updated = await res.json();
            if (updated && updated.paymentStatus !== activeQrOrder.paymentStatus) {
              setActiveQrOrder(updated);
              setCustomOrders((prev) => prev.map((o) => (o.id === updated.id ? updated : o)));
              if (updated.paymentStatus === 'PAID') {
                if (onOrderPaid) onOrderPaid();
              }
            }
          }
        } catch (e) {
          // silent error in polling
        }
      }, 3500);
    } else {
      if (pollIntervalRef.current) {
        clearInterval(pollIntervalRef.current);
        pollIntervalRef.current = null;
      }
    }

    return () => {
      if (pollIntervalRef.current) {
        clearInterval(pollIntervalRef.current);
        pollIntervalRef.current = null;
      }
    };
  }, [activeQrOrder, showcaseModalOrder, isSavingShowcase]);

  // Sync and persist customer details from localStorage and custom orders
  useEffect(() => {
    try {
      const stored = localStorage.getItem('nexra_admin_saved_custom_customers');
      let parsed = stored ? JSON.parse(stored) : [];
      if (!Array.isArray(parsed)) parsed = [];

      // Extract unique customers from existing customOrders
      const fromOrders: typeof savedCustomers = [];
      const seenPhones = new Set<string>();

      for (const ord of customOrders) {
        const cleanP = String(ord.phone || '').trim().replace(/\D/g, '');
        if (cleanP.length === 10 && !seenPhones.has(cleanP)) {
          seenPhones.add(cleanP);
          fromOrders.push({
            customerName: ord.customerName,
            phone: cleanP,
            email: ord.email || undefined,
            deliveryType: ord.deliveryType || 'STORE_PICKUP'
          });
        }
      }

      // Merge: priority to parsed, then fromOrders
      const mergedMap = new Map<string, typeof savedCustomers[0]>();
      for (const c of fromOrders) mergedMap.set(c.phone, c);
      for (const c of parsed) mergedMap.set(c.phone, c);

      const mergedList = Array.from(mergedMap.values()).sort((a, b) =>
        (b.lastUsed || 0) - (a.lastUsed || 0)
      );

      setSavedCustomers(mergedList);
    } catch (e) {
      console.warn('Could not load saved customers:', e);
    }
  }, [customOrders]);

  // Background auto-refresh every 20 seconds when on ORDERS tab to ensure status updates automatically
  useEffect(() => {
    if (activeTab !== 'ORDERS') return;
    const interval = setInterval(() => {
      if (!isSubmitting && !isSavingShowcase && !showcaseModalOrder) {
        fetchCustomOrders();
      }
    }, 20000);
    return () => clearInterval(interval);
  }, [activeTab, isSubmitting, isSavingShowcase, showcaseModalOrder]);

  // Save/Update customer details in local storage
  const saveCustomerDetails = (customer: {
    customerName: string;
    phone: string;
    email?: string;
    deliveryType?: CustomOrderDeliveryType;
  }) => {
    try {
      const cleanP = customer.phone.replace(/\D/g, '').slice(0, 10);
      if (cleanP.length !== 10) return;

      const newEntry = {
        customerName: customer.customerName.trim(),
        phone: cleanP,
        email: customer.email?.trim() || undefined,
        deliveryType: customer.deliveryType || 'STORE_PICKUP',
        lastUsed: Date.now()
      };

      setSavedCustomers((prev) => {
        const updated = [newEntry, ...prev.filter((c) => c.phone !== cleanP)];
        try {
          localStorage.setItem('nexra_admin_saved_custom_customers', JSON.stringify(updated.slice(0, 100)));
        } catch {}
        return updated;
      });
    } catch {}
  };

  // Select customer from stored list to auto-fill details
  const handleSelectSavedCustomer = (phoneOrName: string) => {
    setSelectedSavedCustomer(phoneOrName);
    if (!phoneOrName) return;

    const matched = savedCustomers.find(
      (c) => c.phone === phoneOrName || c.customerName.toLowerCase() === phoneOrName.toLowerCase()
    );
    if (matched) {
      setCustomerName(matched.customerName);
      setPhone(matched.phone);
      if (matched.email) setEmail(matched.email);
      if (matched.deliveryType) setDeliveryType(matched.deliveryType);
      setFormError(null);
      setActionFeedback(`Auto-filled customer details for ${matched.customerName}!`);
      setTimeout(() => setActionFeedback(null), 3000);
    }
  };

  // Option at already generated QR to generate a new QR with auto-filled customer details
  const handleGenerateNewQrForCustomer = (order: CustomOrder) => {
    const cleanP = String(order.phone || '').replace(/\D/g, '').slice(0, 10);
    setCustomerName(order.customerName || '');
    setPhone(cleanP);
    setEmail(order.email || '');
    setDeliveryType(order.deliveryType || 'STORE_PICKUP');
    setDescription(order.description || '');
    setAmount('');
    setNotes(order.notes || '');
    setCreateCustomOrderName(order.customOrderName || '');
    setValidityMinutes(10080); // 7 days
    setActiveQrOrder(null);
    setShowCreateModal(true);
    setFormError(null);
    setSelectedSavedCustomer(cleanP);
    setActionFeedback(`Customer details auto-filled from Order ${order.id}! Enter new amount and generate QR.`);
    setTimeout(() => setActionFeedback(null), 5000);
  };

  // Handle Form Submission: Create Order & Generate Cashfree QR / Payment Link
  const handleCreateCustomOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    // Strict validation matching prompt specifications
    if (!customerName.trim() || customerName.trim().length < 2) {
      setFormError('Customer Name is required (minimum 2 characters).');
      return;
    }

    const cleanPhone = phone.trim().replace(/\D/g, '');
    if (!/^[6-9]\d{9}$/.test(cleanPhone)) {
      setFormError('Please enter a valid 10-digit Indian mobile number (e.g. 9876543210).');
      return;
    }

    const numAmount = parseFloat(amount);
    if (isNaN(numAmount) || numAmount < 1) {
      setFormError('Custom Amount in ₹ is required (minimum ₹1).');
      return;
    }

    setIsSubmitting(true);

    try {
      const res = await fetch('/api/admin/custom-orders', {
        method: 'POST',
        headers: getAuthHeaders(),
        credentials: 'include',
        body: JSON.stringify({
          customerName: customerName.trim(),
          phone: cleanPhone,
          email: email.trim() || undefined,
          description: description.trim() || undefined,
          amount: numAmount,
          deliveryType,
          notes: notes.trim() || undefined,
          customOrderName: createCustomOrderName.trim() || undefined,
          imageUrl: createImageUrl.trim() || undefined,
          isPublic: createIsPublic,
          validityMinutes: validityMinutes || 10080
        })
      });

      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.error || 'Failed to create custom order');
      }

      if (data.customOrder) {
        // Save customer details in storage for future instant auto-fill
        saveCustomerDetails({
          customerName: customerName.trim(),
          phone: cleanPhone,
          email: email.trim() || undefined,
          deliveryType
        });

        // Prepend to orders list
        setCustomOrders((prev) => [data.customOrder, ...prev]);

        // Reset form
        setCustomerName('');
        setPhone('');
        setEmail('');
        setDescription('');
        setAmount('');
        setDeliveryType('STORE_PICKUP');
        setNotes('');
        setCreateCustomOrderName('');
        setCreateImageUrl('');
        setCreateIsPublic(false);
        setSelectedSavedCustomer('');
        setShowCreateModal(false);

        // Open QR Presentation card
        setActiveQrOrder(data.customOrder);
        setActionFeedback(
          data.customOrder.isSimulated
            ? 'Test preview QR generated (Cashfree API keys are not configured in this environment).'
            : 'Live Cashfree QR & Payment Link generated! Settlement linked to your Cashfree account.'
        );
        setTimeout(() => setActionFeedback(null), 5000);
        if (onOrdersChange) onOrdersChange();
      }
    } catch (err: any) {
      setFormError(err.message || 'Error generating Cashfree QR code.');
    } finally {
      setIsSubmitting(false);
    }
  };

  // Upload image to Cloudinary or base64 fallback
  const handleUploadImageFile = async (file: File, target: 'create' | 'modal') => {
    if (!file) return;
    setIsUploadingImage(true);
    setUploadFeedback(null);

    // Read local file as base64 for instant preview or offline fallback
    const readLocalFile = (): Promise<string> => {
      return new Promise((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result as string);
        reader.onerror = () => resolve('');
        reader.readAsDataURL(file);
      });
    };

    try {
      const formData = new FormData();
      formData.append('image', file);

      // Prepare headers without Content-Type so the browser sets multipart boundary
      let uploadHeaders: Record<string, string> = {};
      if (getAuthHeadersForFormData) {
        uploadHeaders = getAuthHeadersForFormData();
      } else {
        const base = getAuthHeaders ? getAuthHeaders() : {};
        for (const [k, v] of Object.entries(base)) {
          if (k.toLowerCase() !== 'content-type') {
            uploadHeaders[k] = v;
          }
        }
      }

      const res = await fetch('/api/admin/custom-orders/upload-image', {
        method: 'POST',
        headers: uploadHeaders,
        credentials: 'include',
        body: formData
      });

      let finalUrl = '';
      const ct = res.headers.get('content-type') || '';
      if (ct.includes('application/json')) {
        const data = await res.json().catch(() => ({}));
        if (res.ok && data.url) {
          finalUrl = data.url;
        } else if (data.error) {
          throw new Error(data.error);
        }
      }

      if (!finalUrl) {
        // Fall back to local data URI so user is never blocked
        const localData = await readLocalFile();
        if (localData) {
          finalUrl = localData;
        } else {
          throw new Error(`Server returned HTTP ${res.status}`);
        }
      }

      if (target === 'create') {
        setCreateImageUrl(finalUrl);
      } else {
        setShowcaseImageUrl(finalUrl);
      }
      setUploadFeedback('Image attached and preview ready! ✅');
      setTimeout(() => setUploadFeedback(null), 4000);
    } catch (err: any) {
      console.warn('Image upload error, checking local fallback:', err);
      try {
        const localData = await readLocalFile();
        if (localData) {
          if (target === 'create') {
            setCreateImageUrl(localData);
          } else {
            setShowcaseImageUrl(localData);
          }
          setUploadFeedback('Image loaded locally and attached! ✅');
          setTimeout(() => setUploadFeedback(null), 4000);
          return;
        }
      } catch (_) {}
      setUploadFeedback(`Upload failed: ${err.message}`);
    } finally {
      setIsUploadingImage(false);
    }
  };

  // Open Edit & Showcase modal for an order
  const handleOpenShowcaseModal = (order: CustomOrder) => {
    setShowcaseModalOrder(order);
    setShowcaseName(order.customOrderName || (order as any).custom_order_name || order.description || '');
    setShowcaseImageUrl(order.imageUrl || (order as any).image_url || '');
    setShowcaseIsPublic(order.isPublic !== undefined ? Boolean(order.isPublic) : Boolean((order as any).is_public));
    setEditCustomerName(order.customerName || (order as any).customer_name || '');
    setEditPhone(order.phone || (order as any).phone_number || '');
    setEditEmail(order.email || (order as any).customer_email || '');
    setEditDescription(order.description || (order as any).desc || '');
    const amt = order.amount ?? (order as any).total_amount;
    setEditAmount(amt != null ? String(amt) : '');
    setEditDeliveryType((order.deliveryType || (order as any).delivery_type || 'STORE_PICKUP') as any);
    const resolvedStatus = (order.paymentStatus || (order as any).payment_status || 'PAID') as CustomOrderPaymentStatus;
    setEditPaymentStatus(resolvedStatus);
    setEditNotes(order.notes || (order as any).note || '');
    setEditModalTab('showcase');
    setUploadFeedback(null);
  };

  // Save Custom Order & Showcase Settings (PATCH)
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

      if (editAmount && !isNaN(Number(editAmount))) {
        payload.amount = Number(editAmount);
      }

      const res = await fetch(`/api/admin/custom-orders/${encodeURIComponent(showcaseModalOrder.id)}`, {
        method: 'PATCH',
        headers: {
          ...getAuthHeaders(),
          'Content-Type': 'application/json'
        },
        credentials: 'include',
        body: JSON.stringify(payload)
      });

      const ct = res.headers.get('content-type') || '';
      let data: any = {};
      if (ct.includes('application/json')) {
        data = await res.json().catch(() => ({}));
      } else {
        const text = await res.text().catch(() => '');
        throw new Error(text || `Server responded with HTTP ${res.status}`);
      }

      if (!res.ok || !data.customOrder) {
        throw new Error(data.error || 'Failed to update custom order');
      }

      const updatedOrder = data.customOrder;
      recentlySavedRef.current.set(updatedOrder.id, {
        order: updatedOrder,
        timestamp: Date.now()
      });

      setCustomOrders((prev) => {
        const orderIdClean = String(updatedOrder.id || '').trim().toLowerCase();
        const exists = prev.some((o) => String(o.id || '').trim().toLowerCase() === orderIdClean);
        if (exists) {
          return prev.map((o) => (String(o.id || '').trim().toLowerCase() === orderIdClean ? { ...o, ...updatedOrder } : o));
        }
        return [updatedOrder, ...prev];
      });

      if (activeQrOrder && String(activeQrOrder.id || '').trim().toLowerCase() === String(updatedOrder.id || '').trim().toLowerCase()) {
        setActiveQrOrder((prev) => (prev ? { ...prev, ...updatedOrder } : updatedOrder));
      }

      setShowcaseModalOrder(null);
      setActionFeedback('Custom order & showcase updated successfully! ✅');
      setTimeout(() => setActionFeedback(null), 4000);
      if (onOrdersChange) onOrdersChange();
      await fetchCustomOrders();
    } catch (err: any) {
      setUploadFeedback(`Save failed: ${err.message}`);
    } finally {
      setIsSavingShowcase(false);
    }
  };

  // Quick toggle isPublic
  const handleTogglePublic = async (order: CustomOrder) => {
    const newStatus = !order.isPublic;
    try {
      const res = await fetch(`/api/admin/custom-orders/${order.id}`, {
        method: 'PATCH',
        headers: {
          ...getAuthHeaders(),
          'Content-Type': 'application/json'
        },
        credentials: 'include',
        body: JSON.stringify({
          isPublic: newStatus
        })
      });
      const data = await res.json();
      if (res.ok && data.customOrder) {
        recentlySavedRef.current.set(data.customOrder.id, { order: data.customOrder, timestamp: Date.now() });
        setCustomOrders((prev) => prev.map((o) => (o.id === data.customOrder.id ? data.customOrder : o)));
        setActionFeedback(`Order #${order.id} ${newStatus ? 'published to' : 'hidden from'} public showcase.`);
        setTimeout(() => setActionFeedback(null), 3000);
        if (onOrdersChange) onOrdersChange();
      }
    } catch (err: any) {
      alert('Failed to update showcase status: ' + err.message);
    }
  };

  // Copy payment link to clipboard
  const handleCopyLink = (linkToCopy?: string) => {
    const link = linkToCopy || activeQrOrder?.paymentLink || '';
    if (!link) return;
    navigator.clipboard.writeText(link);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
  };

  // Download QR image
  const handleDownloadQr = () => {
    if (!activeQrOrder?.qrImageUrl) return;
    const link = document.createElement('a');
    link.href = activeQrOrder.qrImageUrl;
    link.download = `Nexra3D-CustomOrder-${activeQrOrder.id}.png`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Check / Verify Payment status manually
  const handleVerifyStatus = async (orderId: string) => {
    setIsVerifying(true);
    try {
      const res = await fetch(`/api/admin/custom-orders/${orderId}/verify-status`, {
        method: 'POST',
        headers: getAuthHeaders(),
        credentials: 'include'
      });
      const data = await res.json();
      if (res.ok && data.customOrder) {
        recentlySavedRef.current.set(data.customOrder.id, { order: data.customOrder, timestamp: Date.now() });
        setCustomOrders((prev) => prev.map((o) => (o.id === data.customOrder.id ? data.customOrder : o)));
        if (activeQrOrder?.id === data.customOrder.id) {
          setActiveQrOrder(data.customOrder);
        }
        setActionFeedback(data.message || 'Payment status updated.');
        setTimeout(() => setActionFeedback(null), 4000);
        if (onOrdersChange) onOrdersChange();
        if (data.customOrder.paymentStatus === 'PAID' && onOrderPaid) {
          onOrderPaid();
        }
      } else {
        setActionFeedback(data.error || 'Payment has not been credited yet.');
        setTimeout(() => setActionFeedback(null), 4000);
      }
    } catch (err: any) {
      setActionFeedback('Verification check failed: ' + err.message);
      setTimeout(() => setActionFeedback(null), 4000);
    } finally {
      setIsVerifying(false);
    }
  };

  // Cancel / Expire QR action
  const handleCancelOrder = async (orderId: string) => {
    if (!window.confirm('Are you sure you want to deactivate and expire this QR code? The customer will no longer be able to pay with it.')) {
      return;
    }

    try {
      const res = await fetch(`/api/admin/custom-orders/${orderId}/cancel`, {
        method: 'POST',
        headers: getAuthHeaders(),
        credentials: 'include'
      });
      const data = await res.json();
      if (res.ok && data.customOrder) {
        recentlySavedRef.current.set(data.customOrder.id, { order: data.customOrder, timestamp: Date.now() });
        setCustomOrders((prev) => prev.map((o) => (o.id === data.customOrder.id ? data.customOrder : o)));
        if (activeQrOrder?.id === data.customOrder.id) {
          setActiveQrOrder(data.customOrder);
        }
        setActionFeedback('QR Code deactivated successfully.');
        setTimeout(() => setActionFeedback(null), 3000);
        if (onOrdersChange) onOrdersChange();
      }
    } catch (err: any) {
      alert('Error cancelling order: ' + err.message);
    }
  };

  // Mark as Paid (Admin In-Person / Counter Override)
  const handleMarkAsPaid = async (orderId: string) => {
    if (!window.confirm('Mark this custom order as Paid? (Use if customer paid directly via counter cash, terminal, or direct transfer)')) {
      return;
    }

    try {
      const res = await fetch(`/api/admin/custom-orders/${orderId}/mark-paid`, {
        method: 'POST',
        headers: getAuthHeaders(),
        credentials: 'include'
      });
      const data = await res.json();
      if (res.ok && data.customOrder) {
        recentlySavedRef.current.set(data.customOrder.id, { order: data.customOrder, timestamp: Date.now() });
        setCustomOrders((prev) => prev.map((o) => (o.id === data.customOrder.id ? data.customOrder : o)));
        if (activeQrOrder?.id === data.customOrder.id) {
          setActiveQrOrder(data.customOrder);
        }
        setActionFeedback('Custom order marked as Paid ✅');
        setTimeout(() => setActionFeedback(null), 4000);
        if (onOrdersChange) onOrdersChange();
        if (onOrderPaid) onOrderPaid();
      }
    } catch (err: any) {
      alert('Error marking as paid: ' + err.message);
    }
  };

  // Delete Expired or Cancelled Custom Order
  // Permanently removes the record and releases its order sequence number for reuse
  const handleDeleteOrder = async (orderId: string) => {
    if (!window.confirm(`Are you sure you want to permanently delete custom order ${orderId}?\n\nIts sequence number will be released for reuse in subsequent orders.`)) {
      return;
    }

    setIsDeletingId(orderId);
    try {
      const res = await fetch(`/api/admin/custom-orders/${orderId}`, {
        method: 'DELETE',
        headers: getAuthHeaders(),
        credentials: 'include'
      });
      const data = await res.json();
      if (res.ok) {
        recentlySavedRef.current.delete(orderId);
        setCustomOrders((prev) => prev.filter((o) => o.id !== orderId));
        if (activeQrOrder?.id === orderId) {
          setActiveQrOrder(null);
        }
        setActionFeedback(`Order ${orderId} deleted. Sequence number released for reuse.`);
        setTimeout(() => setActionFeedback(null), 4000);
        if (onOrdersChange) onOrdersChange();
        if (onOrderPaid) onOrderPaid();
      } else {
        alert(data.error || 'Failed to delete custom order');
      }
    } catch (err: any) {
      alert('Error deleting custom order: ' + err.message);
    } finally {
      setIsDeletingId(null);
    }
  };

  // Filtered list
  const filteredOrders = customOrders.filter((ord) => {
    const paymentStatus = (ord.paymentStatus || (ord as any).payment_status || 'AWAITING_PAYMENT').toUpperCase();
    const matchesStatus = statusFilter === 'ALL' || paymentStatus === statusFilter;
    const query = searchQuery.toLowerCase().trim();
    const customerName = String(ord.customerName || (ord as any).customer_name || '');
    const phone = String(ord.phone || (ord as any).phone_number || '');
    const email = String(ord.email || (ord as any).customer_email || '');
    const id = String(ord.id || (ord as any).order_id || '');
    const customOrderName = String(ord.customOrderName || (ord as any).custom_order_name || '');
    const description = String(ord.description || '');

    const matchesSearch =
      !query ||
      customerName.toLowerCase().includes(query) ||
      phone.includes(query) ||
      email.toLowerCase().includes(query) ||
      id.toLowerCase().includes(query) ||
      customOrderName.toLowerCase().includes(query) ||
      description.toLowerCase().includes(query);

    return matchesStatus && matchesSearch;
  });

  // Calculate quick metrics
  const totalOrders = customOrders.length;
  const awaitingCount = customOrders.filter((o) => (o.paymentStatus || (o as any).payment_status) === 'AWAITING_PAYMENT').length;
  const paidOrders = customOrders.filter((o) => (o.paymentStatus || (o as any).payment_status) === 'PAID');
  const paidCount = paidOrders.length;
  const totalSettled = paidOrders.reduce((sum, o) => sum + (Number(o.amount) || 0), 0);

  return (
    <div className="space-y-6 text-xs text-slate-800">
      {/* Action Feedback Banner */}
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

      {/* Fetch Error Banner */}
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
            className="px-3 py-1.5 bg-rose-600 hover:bg-rose-700 text-white font-bold rounded-lg text-xs transition-colors cursor-pointer flex items-center gap-1 shadow-sm"
          >
            <RefreshCw className={`w-3 h-3 ${isLoading ? 'animate-spin' : ''}`} />
            <span>Retry</span>
          </button>
        </div>
      )}

      {/* Top Header & Metrics */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <div className="p-2 bg-indigo-50 text-indigo-600 border border-indigo-200 rounded-xl">
              <QrCode className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <span>Custom Orders & Cashfree QR Payments</span>
                <span className="text-[10px] font-mono font-medium px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200">
                  Cashfree Direct Settlement
                </span>
              </h2>
              <p className="text-[11px] text-slate-500">
                Generate one-off orders, create dynamic UPI payment QR codes, and receive direct account settlements.
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 w-full md:w-auto">
          <button
            onClick={() => {
              if (activeTab === 'ORDERS') fetchCustomOrders();
              else fetchReviews();
            }}
            disabled={isLoading || isLoadingReviews}
            className="p-2 bg-white hover:bg-slate-100 text-slate-700 rounded-xl border border-slate-200 transition-colors cursor-pointer flex items-center gap-1.5 shadow-xs"
            title="Refresh list"
          >
            <RefreshCw className={`w-4 h-4 ${(isLoading || isLoadingReviews) ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">Refresh</span>
          </button>

          {activeTab === 'ORDERS' && (
            <button
              onClick={() => setShowCreateModal(true)}
              className="flex-1 md:flex-none bg-indigo-600 hover:bg-indigo-700 text-white font-bold px-4 py-2.5 rounded-xl transition-all duration-200 flex items-center justify-center gap-2 cursor-pointer shadow-sm active:scale-95"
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
          className={`flex items-center gap-2 px-4 py-2 rounded-xl font-bold text-xs transition-colors cursor-pointer ${
            activeTab === 'ORDERS'
              ? 'bg-indigo-600 text-white shadow-sm'
              : 'bg-slate-100 text-slate-600 hover:bg-slate-200 hover:text-slate-900 border border-slate-200'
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
          className={`flex items-center gap-2 px-4 py-2 rounded-xl font-bold text-xs transition-colors cursor-pointer ${
            activeTab === 'REVIEWS'
              ? 'bg-indigo-600 text-white shadow-sm'
              : 'bg-slate-100 text-slate-600 hover:bg-slate-200 hover:text-slate-900 border border-slate-200'
          }`}
        >
          <Star className="w-3.5 h-3.5 text-amber-500" />
          <span>Showcase Reviews Moderation</span>
          {reviewsList.filter((r) => r.status === 'PENDING').length > 0 && (
            <span className="px-1.5 py-0.5 text-[9px] bg-amber-500 text-white font-black rounded-full animate-pulse">
              {reviewsList.filter((r) => r.status === 'PENDING').length} Pending
            </span>
          )}
        </button>
      </div>

      {activeTab === 'ORDERS' ? (
        <>
          {/* Stat Cards */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="bg-white border border-slate-200 p-3.5 rounded-2xl space-y-1 shadow-xs">
              <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">Total Custom Orders</span>
              <div className="text-xl font-extrabold text-slate-900">{totalOrders}</div>
              <span className="text-[10px] text-slate-500">Bespoke 3D jobs & parts</span>
            </div>

            <div className="bg-white border border-slate-200 p-3.5 rounded-2xl space-y-1 shadow-xs">
              <span className="text-[10px] font-bold text-amber-600 uppercase tracking-wider block">Awaiting Payment</span>
              <div className="text-xl font-extrabold text-amber-600 flex items-center gap-1.5">
                <span>{awaitingCount}</span>
                {awaitingCount > 0 && <span className="w-2 h-2 rounded-full bg-amber-500 animate-ping" />}
              </div>
              <span className="text-[10px] text-slate-500">Live QR active</span>
            </div>

            <div className="bg-white border border-slate-200 p-3.5 rounded-2xl space-y-1 shadow-xs">
              <span className="text-[10px] font-bold text-emerald-600 uppercase tracking-wider block">Paid & Settled</span>
              <div className="text-xl font-extrabold text-emerald-600">{paidCount}</div>
              <span className="text-[10px] text-slate-500">Credited into bank</span>
            </div>

            <div className="bg-white border border-slate-200 p-3.5 rounded-2xl space-y-1 shadow-xs">
              <span className="text-[10px] font-bold text-indigo-600 uppercase tracking-wider block">Total Settled Revenue</span>
              <div className="text-xl font-extrabold text-indigo-600">₹{totalSettled.toLocaleString('en-IN')}</div>
              <span className="text-[10px] text-slate-500">Direct Cashfree account</span>
            </div>
          </div>

      {/* Filter and Search Bar */}
      <div className="bg-white border border-slate-200 p-3 rounded-2xl flex flex-col sm:flex-row items-center justify-between gap-3 shadow-xs">
        <div className="relative w-full sm:w-80">
          <Search className="w-4 h-4 absolute left-3 top-2.5 text-slate-400" />
          <input
            type="text"
            placeholder="Search by customer, phone, or order ID..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full bg-slate-50 border border-slate-300 rounded-xl pl-9 pr-3 py-2 text-slate-900 placeholder-slate-400 text-xs focus:outline-none focus:border-indigo-500"
          />
        </div>

        {/* Status Pills */}
        <div className="flex items-center gap-1.5 w-full sm:w-auto overflow-x-auto pb-1 sm:pb-0">
          {(['ALL', 'AWAITING_PAYMENT', 'PAID', 'CANCELLED'] as const).map((status) => {
            const isActive = statusFilter === status;
            return (
              <button
                key={status}
                onClick={() => setStatusFilter(status)}
                className={`px-3 py-1.5 rounded-xl font-semibold text-[11px] whitespace-nowrap transition-colors cursor-pointer ${
                  isActive
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200 hover:text-slate-900 border border-slate-200'
                }`}
              >
                {status === 'ALL' && `All (${customOrders.length})`}
                {status === 'AWAITING_PAYMENT' && `Awaiting (${awaitingCount})`}
                {status === 'PAID' && `Paid (${paidCount})`}
                {status === 'CANCELLED' && `Cancelled (${customOrders.filter((o) => o.paymentStatus === 'CANCELLED' || o.paymentStatus === 'EXPIRED').length})`}
              </button>
            );
          })}
        </div>
      </div>

      {/* Custom Orders Table / Cards */}
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 text-slate-600 border-b border-slate-200 font-bold uppercase tracking-wider text-[10px]">
                <th className="py-2.5 px-2.5 whitespace-nowrap">Order ID & Date</th>
                <th className="py-2.5 px-2.5">Customer</th>
                <th className="py-2.5 px-2">Description</th>
                <th className="py-2.5 px-2 whitespace-nowrap">Amount</th>
                <th className="py-2.5 px-2">Delivery</th>
                <th className="py-2.5 px-2">Status</th>
                <th className="py-2.5 px-2">Showcase</th>
                <th className="py-2.5 px-2.5 text-right whitespace-nowrap">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {filteredOrders.length === 0 ? (
                <tr>
                  <td colSpan={8} className="p-8 text-center text-slate-500">
                    <div className="flex flex-col items-center justify-center space-y-2">
                      <QrCode className="w-8 h-8 text-slate-400" />
                      <p className="font-semibold text-slate-700">No custom orders found.</p>
                      <p className="text-[11px] text-slate-500">
                        {searchQuery ? 'Try adjusting your search query or filters.' : 'Click "+ New Custom Order" above to create one and generate a payment QR.'}
                      </p>
                    </div>
                  </td>
                </tr>
              ) : (
                filteredOrders.map((order) => {
                  const isPaid = order.paymentStatus === 'PAID';
                  const isPastExpiry = Boolean(order.expiresAt && new Date(order.expiresAt).getTime() <= Date.now());
                  const isExpired = order.paymentStatus === 'EXPIRED' || (order.paymentStatus === 'AWAITING_PAYMENT' && isPastExpiry);
                  const isCancelled = order.paymentStatus === 'CANCELLED';
                  const isAwaiting = order.paymentStatus === 'AWAITING_PAYMENT' && !isPastExpiry;
                  const canBeDeleted = isCancelled || isExpired;

                  return (
                    <tr key={order.id} className="hover:bg-slate-50/80 transition-colors">
                      {/* ID & Date */}
                      <td className="py-2.5 px-2.5 whitespace-nowrap">
                        <div className="font-mono font-bold text-amber-600 text-xs">
                          {order.id}
                        </div>
                        <div className="text-[10px] text-slate-500 flex items-center gap-1 mt-0.5">
                          <Clock className="w-2.5 h-2.5 text-slate-400 shrink-0" />
                          <span>{new Date(order.createdAt).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>
                        </div>
                      </td>

                      {/* Customer */}
                      <td className="py-2.5 px-2.5">
                        <div className="font-bold text-xs text-slate-900 truncate max-w-[125px]" title={order.customerName}>
                          {order.customerName}
                        </div>
                        <div className="text-[10px] text-slate-600 flex items-center gap-1 mt-0.5">
                          <Phone className="w-2.5 h-2.5 text-indigo-600 shrink-0" />
                          <span className="font-mono">{order.phone}</span>
                        </div>
                        {order.email && (
                          <div className="text-[9px] text-slate-400 truncate max-w-[125px]" title={order.email}>
                            {order.email}
                          </div>
                        )}
                      </td>

                      {/* Description */}
                      <td className="py-2.5 px-2">
                        <div className="text-xs text-slate-700 truncate max-w-[135px]" title={order.description || order.customOrderName || 'Custom 3D Printing'}>
                          {order.description || order.customOrderName || 'Custom 3D Printing'}
                        </div>
                        {order.notes && (
                          <span className="text-[9px] text-slate-400 truncate max-w-[135px] block mt-0.5" title={`Note: ${order.notes}`}>
                            Note: {order.notes}
                          </span>
                        )}
                      </td>

                      {/* Amount */}
                      <td className="py-2.5 px-2 whitespace-nowrap">
                        <span className="text-xs font-black text-slate-900">
                          ₹{Number(order.amount).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                        </span>
                      </td>

                      {/* Delivery */}
                      <td className="py-2.5 px-2 whitespace-nowrap">
                        {order.deliveryType === 'STORE_PICKUP' ? (
                          <span className="inline-flex items-center gap-1 bg-indigo-50 text-indigo-700 border border-indigo-200 px-1.5 py-0.5 rounded text-[10px] font-semibold">
                            <Building className="w-2.5 h-2.5 shrink-0" />
                            <span>Pickup</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 bg-slate-100 text-slate-700 border border-slate-200 px-1.5 py-0.5 rounded text-[10px] font-semibold">
                            <Truck className="w-2.5 h-2.5 shrink-0" />
                            <span>Delivery</span>
                          </span>
                        )}
                      </td>

                      {/* Status Badge */}
                      <td className="py-2.5 px-2 whitespace-nowrap">
                        {isPaid && (
                          <span className="inline-flex items-center gap-1 bg-emerald-50 text-emerald-700 border border-emerald-200 px-2 py-0.5 rounded-full text-[10px] font-bold">
                            <CheckCircle2 className="w-3 h-3 text-emerald-600 shrink-0" />
                            <span>Paid</span>
                          </span>
                        )}

                        {isAwaiting && (
                          <span className="inline-flex items-center gap-1 bg-amber-50 text-amber-700 border border-amber-200 px-2 py-0.5 rounded-full text-[10px] font-bold animate-pulse" title={order.expiresAt ? `Valid till ${new Date(order.expiresAt).toLocaleDateString('en-IN')}` : undefined}>
                            <Clock className="w-3 h-3 text-amber-600 shrink-0" />
                            <span>Pending</span>
                          </span>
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

                      {/* Public Showcase Status & Preview */}
                      <td className="py-2.5 px-2 whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          {/* Image thumbnail */}
                          <div className="w-7 h-7 rounded bg-slate-100 border border-slate-200 overflow-hidden shrink-0 flex items-center justify-center">
                            {order.imageUrl ? (
                              <OptimizedImage
                                src={order.imageUrl}
                                alt="Showcase"
                                priority={false}
                                width={56}
                                className="w-full h-full object-cover"
                                pictureClassName="w-full h-full block"
                              />
                            ) : (
                              <ImageIcon className="w-3 h-3 text-slate-400" />
                            )}
                          </div>

                          <button
                            onClick={() => handleTogglePublic(order)}
                            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-bold cursor-pointer transition-colors ${
                              order.isPublic
                                ? 'bg-cyan-50 text-cyan-700 border border-cyan-200 hover:bg-cyan-100'
                                : 'bg-slate-100 text-slate-500 border border-slate-200 hover:text-slate-800'
                            }`}
                            title={order.isPublic ? 'Visible on /custom-orders (Click to hide)' : 'Hidden (Click to publish)'}
                          >
                            {order.isPublic ? (
                              <>
                                <Sparkles className="w-2.5 h-2.5 text-cyan-600" />
                                <span>Live</span>
                              </>
                            ) : (
                              <>
                                <EyeOff className="w-2.5 h-2.5 text-slate-400" />
                                <span>Hidden</span>
                              </>
                            )}
                          </button>
                        </div>
                      </td>

                      {/* Actions */}
                      <td className="py-2.5 px-2.5 text-right whitespace-nowrap">
                        <div className="flex items-center justify-end gap-1">
                          {/* View QR Code button */}
                          <button
                            onClick={() => setActiveQrOrder(order)}
                            className="p-1 px-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-md transition-colors cursor-pointer flex items-center gap-0.5 text-[10px] font-bold shrink-0"
                            title="View Payment QR and UPI link"
                          >
                            <QrCode className="w-3 h-3" />
                            <span>QR</span>
                          </button>

                          {/* Generate New QR for this customer with auto-filled details */}
                          <button
                            onClick={() => handleGenerateNewQrForCustomer(order)}
                            className="p-1 px-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 rounded-md transition-colors cursor-pointer flex items-center gap-0.5 text-[10px] font-bold shrink-0"
                            title={`Generate a new QR for ${order.customerName} with details auto-filled`}
                          >
                            <Plus className="w-3 h-3" />
                            <span>New</span>
                          </button>

                          {/* Edit Custom Order & Showcase button */}
                          <button
                            onClick={() => handleOpenShowcaseModal(order)}
                            className="p-1 px-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 rounded-md transition-colors cursor-pointer flex items-center gap-0.5 text-[10px] font-semibold shrink-0"
                            title="Edit Order Details & Public Showcase"
                          >
                            <Pencil className="w-3 h-3 text-cyan-600" />
                            <span>Edit</span>
                          </button>

                          {/* Verify / Check Status button if Awaiting or Expired (allowed even after 1 hr) */}
                          {(isAwaiting || isExpired) && (
                            <button
                              onClick={() => handleVerifyStatus(order.id)}
                              disabled={isVerifying}
                              className="p-1 px-1.5 bg-amber-50 hover:bg-amber-100 text-amber-700 border border-amber-200 rounded-md transition-colors cursor-pointer flex items-center gap-0.5 text-[10px] font-semibold shrink-0"
                              title="Check payment status directly with Cashfree"
                            >
                              <RefreshCw className={`w-3 h-3 ${isVerifying ? 'animate-spin' : ''}`} />
                              <span>Verify</span>
                            </button>
                          )}

                          {/* Mark as Paid manual override for cash or in-store */}
                          {(isAwaiting || isExpired) && (
                            <button
                              onClick={() => handleMarkAsPaid(order.id)}
                              className="p-1 px-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 rounded-md transition-colors cursor-pointer text-[10px] font-bold shrink-0"
                              title="Mark as Paid (Counter cash / direct settlement override)"
                            >
                              <Check className="w-3 h-3" />
                            </button>
                          )}

                          {/* Cancel / Expire QR button */}
                          {isAwaiting && (
                            <button
                              onClick={() => handleCancelOrder(order.id)}
                              className="p-1 px-1.5 bg-rose-50 hover:bg-rose-100 text-rose-600 border border-rose-200 rounded-md transition-colors cursor-pointer text-[10px] font-semibold shrink-0"
                              title="Deactivate / Expire QR code"
                            >
                              <Ban className="w-3 h-3" />
                            </button>
                          )}

                          {/* Delete button for Cancelled / Expired orders */}
                          {canBeDeleted && (
                            <button
                              onClick={() => handleDeleteOrder(order.id)}
                              disabled={isDeletingId === order.id}
                              className="p-1 px-1.5 bg-rose-50 hover:bg-rose-100 text-rose-600 border border-rose-200 rounded-md transition-colors cursor-pointer text-[10px] font-semibold shrink-0"
                              title="Delete expired/cancelled custom order"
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
    /* ========================================================================= */
    /* REVIEW MODERATION TAB */
    /* ========================================================================= */
    <div className="space-y-4">
      {/* Review Metrics */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white border border-slate-200 p-3.5 rounded-2xl space-y-1 shadow-xs">
          <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">Total Reviews</span>
          <div className="text-xl font-extrabold text-slate-900">{reviewsList.length}</div>
          <span className="text-[10px] text-slate-500">Submitted by website visitors</span>
        </div>

        <div className="bg-white border border-slate-200 p-3.5 rounded-2xl space-y-1 shadow-xs">
          <span className="text-[10px] font-bold text-amber-600 uppercase tracking-wider block">Pending Moderation</span>
          <div className="text-xl font-extrabold text-amber-600 flex items-center gap-1.5">
            <span>{reviewsList.filter((r) => r.status === 'PENDING').length}</span>
            {reviewsList.filter((r) => r.status === 'PENDING').length > 0 && (
              <span className="w-2 h-2 rounded-full bg-amber-500 animate-ping" />
            )}
          </div>
          <span className="text-[10px] text-slate-500">Requires review before going live</span>
        </div>

        <div className="bg-white border border-slate-200 p-3.5 rounded-2xl space-y-1 shadow-xs">
          <span className="text-[10px] font-bold text-emerald-600 uppercase tracking-wider block">Approved & Live</span>
          <div className="text-xl font-extrabold text-emerald-600">
            {reviewsList.filter((r) => r.status === 'APPROVED').length}
          </div>
          <span className="text-[10px] text-slate-500">Visible on /custom-orders</span>
        </div>

        <div className="bg-white border border-slate-200 p-3.5 rounded-2xl space-y-1 shadow-xs">
          <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">Hidden Reviews</span>
          <div className="text-xl font-extrabold text-slate-700">
            {reviewsList.filter((r) => r.status === 'HIDDEN').length}
          </div>
          <span className="text-[10px] text-slate-500">Unpublished from public</span>
        </div>
      </div>

      {/* Review Filter and Search Bar */}
      <div className="bg-white border border-slate-200 p-3 rounded-2xl flex flex-col sm:flex-row items-center justify-between gap-3 shadow-xs">
        <div className="relative w-full sm:w-80">
          <Search className="w-4 h-4 absolute left-3 top-2.5 text-slate-400" />
          <input
            type="text"
            placeholder="Search reviews by name or text..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full bg-slate-50 border border-slate-300 rounded-xl pl-9 pr-3 py-2 text-slate-900 placeholder-slate-400 text-xs focus:outline-none focus:border-indigo-500"
          />
        </div>

        {/* Filter Pills */}
        <div className="flex items-center gap-1.5 w-full sm:w-auto overflow-x-auto pb-1 sm:pb-0">
          {(['ALL', 'PENDING', 'APPROVED', 'HIDDEN'] as const).map((filter) => {
            const isActive = reviewsFilter === filter;
            const count =
              filter === 'ALL'
                ? reviewsList.length
                : reviewsList.filter((r) => r.status === filter).length;

            return (
              <button
                key={filter}
                onClick={() => setReviewsFilter(filter)}
                className={`px-3 py-1.5 rounded-xl font-semibold text-[11px] whitespace-nowrap transition-colors cursor-pointer ${
                  isActive
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200 hover:text-slate-900 border border-slate-200'
                }`}
              >
                {filter} ({count})
              </button>
            );
          })}
        </div>
      </div>

      {/* Reviews Table */}
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 text-slate-600 border-b border-slate-200 font-bold uppercase tracking-wider text-[10px]">
                <th className="p-3.5">Creation / Order</th>
                <th className="p-3.5">Reviewer Name</th>
                <th className="p-3.5">Rating</th>
                <th className="p-3.5">Review Comment</th>
                <th className="p-3.5">Date</th>
                <th className="p-3.5">Status</th>
                <th className="p-3.5 text-right">Moderation Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {reviewsList
                .filter((r) => {
                  if (reviewsFilter !== 'ALL' && r.status !== reviewsFilter) return false;
                  if (!searchQuery.trim()) return true;
                  const q = searchQuery.toLowerCase();
                  return (
                    (r.reviewerName || '').toLowerCase().includes(q) ||
                    (r.comment || '').toLowerCase().includes(q) ||
                    (r.customOrderName || '').toLowerCase().includes(q)
                  );
                })
                .length === 0 ? (
                <tr>
                  <td colSpan={7} className="p-8 text-center text-slate-500">
                    <div className="flex flex-col items-center justify-center space-y-2">
                      <Star className="w-8 h-8 text-slate-400" />
                      <p className="font-semibold text-slate-700">No reviews found in this category.</p>
                      <p className="text-[11px] text-slate-500">
                        Public reviews submitted on /custom-orders will appear here for admin moderation.
                      </p>
                    </div>
                  </td>
                </tr>
              ) : (
                reviewsList
                  .filter((r) => {
                    if (reviewsFilter !== 'ALL' && r.status !== reviewsFilter) return false;
                    if (!searchQuery.trim()) return true;
                    const q = searchQuery.toLowerCase();
                    return (
                      (r.reviewerName || '').toLowerCase().includes(q) ||
                      (r.comment || '').toLowerCase().includes(q) ||
                      (r.customOrderName || '').toLowerCase().includes(q)
                    );
                  })
                  .map((review) => {
                    const isActionLoading = reviewActionLoadingId === review.id;

                    return (
                      <tr key={review.id} className="hover:bg-slate-50 transition-colors">
                        <td className="p-3.5">
                          <div className="font-bold text-slate-900">{review.customOrderName || 'Custom Order'}</div>
                          <div className="text-[10px] text-slate-500 font-mono mt-0.5">{review.customOrderId}</div>
                        </td>

                        <td className="p-3.5">
                          <div className="font-bold text-slate-800">{review.reviewerName || 'Visitor'}</div>
                        </td>

                        <td className="p-3.5">
                          <div className="flex items-center gap-0.5 text-amber-400">
                            {Array.from({ length: 5 }).map((_, idx) => (
                              <Star
                                key={idx}
                                className={`w-3.5 h-3.5 ${
                                  idx < review.rating ? 'fill-amber-400 text-amber-400' : 'text-slate-300'
                                }`}
                              />
                            ))}
                            <span className="text-xs font-bold text-slate-700 ml-1">{review.rating}/5</span>
                          </div>
                        </td>

                        <td className="p-3.5 max-w-xs">
                          <p className="text-slate-700 line-clamp-2 text-xs">{review.comment}</p>
                        </td>

                        <td className="p-3.5 text-[11px] text-slate-500 whitespace-nowrap">
                          {new Date(review.createdAt).toLocaleDateString('en-IN', {
                            month: 'short',
                            day: 'numeric',
                            year: 'numeric'
                          })}
                        </td>

                        <td className="p-3.5 whitespace-nowrap">
                          {review.status === 'APPROVED' ? (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                              <Check className="w-3 h-3" /> Live (Approved)
                            </span>
                          ) : review.status === 'HIDDEN' ? (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold bg-slate-100 text-slate-600 border border-slate-200">
                              <EyeOff className="w-3 h-3" /> Hidden
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200">
                              <Clock className="w-3 h-3" /> Pending Approval
                            </span>
                          )}
                        </td>

                        <td className="p-3.5 text-right whitespace-nowrap">
                          <div className="flex items-center justify-end gap-1.5">
                            {review.status !== 'APPROVED' && (
                              <button
                                onClick={() => handleUpdateReviewStatus(review.id, 'APPROVED')}
                                disabled={isActionLoading}
                                className="px-2.5 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 rounded-lg text-xs font-bold transition-colors cursor-pointer flex items-center gap-1"
                                title="Approve and make visible on /custom-orders"
                              >
                                <Check className="w-3.5 h-3.5" />
                                <span>Approve</span>
                              </button>
                            )}

                            {review.status === 'APPROVED' && (
                              <button
                                onClick={() => handleUpdateReviewStatus(review.id, 'HIDDEN')}
                                disabled={isActionLoading}
                                className="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 rounded-lg text-xs font-bold transition-colors cursor-pointer flex items-center gap-1"
                                title="Hide from public showcase"
                              >
                                <EyeOff className="w-3.5 h-3.5" />
                                <span>Hide</span>
                              </button>
                            )}

                            <button
                              onClick={() => handleDeleteReview(review.id)}
                              disabled={isActionLoading}
                              className="p-1.5 bg-rose-50 hover:bg-rose-100 text-rose-600 border border-rose-200 rounded-lg transition-colors cursor-pointer"
                              title="Permanently delete review"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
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
    </div>
  )}

      {/* ========================================================================= */}
      {/* MODAL 1: CREATE NEW CUSTOM ORDER & GENERATE QR */}
      {/* ========================================================================= */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs animate-fade-in">
          <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-lg shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
            {/* Modal Header */}
            <div className="p-4 sm:p-5 border-b border-slate-200 flex items-center justify-between bg-slate-50">
              <div className="flex items-center gap-2.5">
                <div className="p-2 bg-indigo-50 text-indigo-600 border border-indigo-200 rounded-xl">
                  <Receipt className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900">Create New Custom Order</h3>
                  <p className="text-[11px] text-slate-500">Generate a custom Cashfree UPI Payment QR & Link</p>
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

            {/* Modal Body / Form */}
            <form onSubmit={handleCreateCustomOrder} className="p-5 overflow-y-auto space-y-4 flex-1">
              {formError && (
                <div className="bg-rose-50 border border-rose-200 text-rose-800 p-3 rounded-xl flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
                  <span className="text-xs">{formError}</span>
                </div>
              )}

              {/* Stored Customer Auto-fill / Returning Customer Picker */}
              {savedCustomers.length > 0 && (
                <div className="bg-indigo-50/80 border border-indigo-200 rounded-xl p-3 space-y-1.5">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-indigo-950">
                      <User className="w-3.5 h-3.5 text-indigo-600" />
                      <span>Select Stored Customer ({savedCustomers.length} saved)</span>
                    </div>
                    {customerName && (
                      <button
                        type="button"
                        onClick={() => {
                          setCustomerName('');
                          setPhone('');
                          setEmail('');
                          setSelectedSavedCustomer('');
                        }}
                        className="text-[11px] text-slate-500 hover:text-slate-800 underline cursor-pointer"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                  <select
                    value={selectedSavedCustomer}
                    onChange={(e) => handleSelectSavedCustomer(e.target.value)}
                    className="w-full bg-white border border-indigo-300 rounded-lg p-2 text-slate-900 text-xs focus:outline-none focus:border-indigo-600 cursor-pointer font-medium"
                  >
                    <option value="">-- Choose a returning customer to auto-fill --</option>
                    {savedCustomers.map((cust, idx) => (
                      <option key={`${cust.phone}-${idx}`} value={cust.phone}>
                        {cust.customerName} (+91 {cust.phone}){cust.email ? ` • ${cust.email}` : ''}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* Customer Name */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Customer Name <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  placeholder="e.g. Ramesh Varma"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2.5 text-slate-900 placeholder-slate-400 text-xs focus:outline-none focus:border-indigo-500"
                  required
                />
              </div>

              {/* Phone & Email Row */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Phone Number <span className="text-rose-500">*</span>
                  </label>
                  <div className="relative">
                    <span className="absolute left-3 top-2.5 text-slate-400 text-xs font-mono font-bold">+91</span>
                    <input
                      type="tel"
                      placeholder="9876543210"
                      value={phone}
                      onChange={(e) => {
                        const clean = e.target.value.replace(/\D/g, '').slice(0, 10);
                        setPhone(clean);
                        // Auto-fill if phone matches a stored customer exactly
                        if (clean.length === 10) {
                          const matched = savedCustomers.find((c) => c.phone === clean);
                          if (matched && !customerName) {
                            setCustomerName(matched.customerName);
                            if (matched.email && !email) setEmail(matched.email);
                            if (matched.deliveryType) setDeliveryType(matched.deliveryType);
                          }
                        }
                      }}
                      className="w-full bg-slate-50 border border-slate-300 rounded-xl pl-11 pr-3 py-2.5 text-slate-900 placeholder-slate-400 text-xs font-mono focus:outline-none focus:border-indigo-500"
                      required
                    />
                  </div>
                  <span className="text-[10px] text-slate-500 mt-1 block">10-digit Indian mobile number</span>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Customer Email <span className="text-slate-400">(Optional)</span>
                  </label>
                  <input
                    type="email"
                    placeholder="customer@example.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2.5 text-slate-900 placeholder-slate-400 text-xs focus:outline-none focus:border-indigo-500"
                  />
                </div>
              </div>

              {/* Amount in INR */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Custom Amount in ₹ <span className="text-rose-500">*</span>
                </label>
                <div className="relative">
                  <span className="absolute left-3 top-2.5 text-slate-500 font-bold text-sm">₹</span>
                  <input
                    type="number"
                    step="0.01"
                    min="1"
                    placeholder="e.g. 2500"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl pl-8 pr-3 py-2.5 text-slate-900 font-extrabold text-sm placeholder-slate-400 focus:outline-none focus:border-indigo-500"
                    required
                  />
                </div>
                <span className="text-[10px] text-slate-500 mt-1 block">
                  Amount in INR (min ₹1.00). Settles directly into your linked Cashfree bank account.
                </span>
              </div>

              {/* QR Code Validity Duration */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  QR Code Validity <span className="text-slate-400">(Auto-close timer)</span>
                </label>
                <select
                  value={validityMinutes}
                  onChange={(e) => setValidityMinutes(Number(e.target.value))}
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2.5 text-slate-900 text-xs focus:outline-none focus:border-indigo-500 font-medium cursor-pointer"
                >
                  <option value={10080}>7 Days (Recommended — plenty of time for customer to pay)</option>
                  <option value={43200}>30 Days (Extended)</option>
                  <option value={4320}>3 Days (72 Hours)</option>
                  <option value={1440}>1 Day (24 Hours)</option>
                </select>
                <span className="text-[10px] text-slate-500 mt-1 block">
                  Prevents premature 1-hour expiration so customers can comfortably complete payments.
                </span>
              </div>

              {/* Delivery Type */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Fulfillment / Delivery Type <span className="text-rose-500">*</span>
                </label>
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => setDeliveryType('STORE_PICKUP')}
                    className={`p-3 rounded-xl border flex items-center gap-2 text-left cursor-pointer transition-all ${
                      deliveryType === 'STORE_PICKUP'
                        ? 'bg-indigo-50 border-indigo-500 text-indigo-900 shadow-xs'
                        : 'bg-slate-50 border-slate-200 text-slate-600 hover:border-slate-300'
                    }`}
                  >
                    <Building className={`w-4 h-4 ${deliveryType === 'STORE_PICKUP' ? 'text-indigo-600' : 'text-slate-400'}`} />
                    <div>
                      <div className="font-bold text-xs">Store Pickup</div>
                      <div className="text-[10px] text-slate-500">ALEAP Pragati Nagar</div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setDeliveryType('HOME_DELIVERY')}
                    className={`p-3 rounded-xl border flex items-center gap-2 text-left cursor-pointer transition-all ${
                      deliveryType === 'HOME_DELIVERY'
                        ? 'bg-indigo-50 border-indigo-500 text-indigo-900 shadow-xs'
                        : 'bg-slate-50 border-slate-200 text-slate-600 hover:border-slate-300'
                    }`}
                  >
                    <Truck className={`w-4 h-4 ${deliveryType === 'HOME_DELIVERY' ? 'text-indigo-600' : 'text-slate-400'}`} />
                    <div>
                      <div className="font-bold text-xs">Home Delivery</div>
                      <div className="text-[10px] text-slate-500">Courier Shipping</div>
                    </div>
                  </button>
                </div>
              </div>

              {/* Description */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Order Description / Item Details
                </label>
                <textarea
                  rows={2}
                  placeholder="e.g. 4x Carbon-Fiber PLA Propeller Hubs (0.12mm high-precision infill)"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2.5 text-slate-900 placeholder-slate-400 text-xs focus:outline-none focus:border-indigo-500"
                />
              </div>

              {/* Optional Public Showcase Settings */}
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
                    <Sparkles className="w-3.5 h-3.5 text-cyan-600" />
                    <span>Public Showcase Listing (Optional)</span>
                  </div>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={createIsPublic}
                      onChange={(e) => setCreateIsPublic(e.target.checked)}
                      className="w-4 h-4 rounded text-cyan-600 bg-white border-slate-300 focus:ring-cyan-500 cursor-pointer"
                    />
                    <span className="text-[11px] font-semibold text-slate-700">Publish to /custom-orders</span>
                  </label>
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    Showcase Title / Model Name
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. Lithophane Moon Lamp - 15cm Custom Sphere"
                    value={createCustomOrderName}
                    onChange={(e) => setCreateCustomOrderName(e.target.value)}
                    className="w-full bg-white border border-slate-300 rounded-lg p-2 text-slate-900 placeholder-slate-400 text-xs focus:outline-none focus:border-cyan-500"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    Product / Sample Photo
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      placeholder="Image URL or upload a file"
                      value={createImageUrl}
                      onChange={(e) => setCreateImageUrl(e.target.value)}
                      className="flex-1 bg-white border border-slate-300 rounded-lg p-2 text-slate-900 placeholder-slate-400 text-xs focus:outline-none focus:border-cyan-500"
                    />
                    <label className="bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold px-3 py-2 rounded-lg cursor-pointer border border-slate-300 flex items-center gap-1 shrink-0 transition-colors">
                      <Upload className="w-3.5 h-3.5 text-cyan-600" />
                      <span>{isUploadingImage ? 'Uploading...' : 'Upload'}</span>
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
                  {createImageUrl && (
                    <div className="mt-2 flex items-center gap-2">
                      <OptimizedImage
                        src={createImageUrl}
                        alt="Preview"
                        priority={false}
                        width={96}
                        className="w-12 h-12 object-cover rounded-md border border-slate-200"
                        pictureClassName="w-12 h-12 shrink-0 block"
                      />
                      <span className="text-[10px] text-emerald-600 font-semibold">Image ready for showcase</span>
                    </div>
                  )}
                </div>
              </div>

              {/* Notes */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Internal Admin Notes <span className="text-slate-400">(Optional)</span>
                </label>
                <input
                  type="text"
                  placeholder="e.g. Walk-in customer, collecting Saturday morning"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2.5 text-slate-900 placeholder-slate-400 text-xs focus:outline-none focus:border-indigo-500"
                />
              </div>

              {/* Submit Buttons */}
              <div className="pt-2 flex items-center gap-3 border-t border-slate-200">
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="flex-1 bg-indigo-600 hover:bg-indigo-700 text-white font-bold py-3 rounded-xl transition-all duration-200 flex items-center justify-center gap-2 cursor-pointer shadow-sm disabled:opacity-50"
                >
                  {isSubmitting ? (
                    <>
                      <RefreshCw className="w-4 h-4 animate-spin" />
                      <span>Generating Cashfree QR...</span>
                    </>
                  ) : (
                    <>
                      <QrCode className="w-4 h-4" />
                      <span>Generate Payment QR</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold px-4 py-3 rounded-xl transition-colors cursor-pointer border border-slate-200"
                >
                  Cancel
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 2: DYNAMIC CASHFREE PAYMENT QR PRESENTATION CARD */}
      {/* ========================================================================= */}
      {activeQrOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs animate-fade-in">
          <div className="bg-white border border-slate-200 rounded-3xl w-full max-w-md shadow-2xl overflow-hidden flex flex-col">
            {/* Modal Header */}
            <div className="p-4 border-b border-slate-200 flex items-center justify-between bg-slate-50">
              <div className="flex items-center gap-2">
                <div className="p-1.5 bg-indigo-50 text-indigo-600 rounded-lg border border-indigo-200">
                  <QrCode className="w-4 h-4" />
                </div>
                <span className="font-bold text-slate-900 text-xs">
                  Cashfree UPI Payment QR Code
                </span>
              </div>
              <button
                onClick={() => setActiveQrOrder(null)}
                className="text-slate-400 hover:text-slate-700 p-1 rounded-lg hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-6 text-center space-y-4">
              {/* Payment Status Pill */}
              <div className="flex justify-center">
                {activeQrOrder.paymentStatus === 'PAID' ? (
                  <div className="inline-flex items-center gap-1.5 bg-emerald-50 text-emerald-700 border border-emerald-200 px-3 py-1 rounded-full text-xs font-extrabold">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                    <span>Payment Received & Settled ✅</span>
                  </div>
                ) : activeQrOrder.paymentStatus === 'EXPIRED' || (activeQrOrder.paymentStatus === 'AWAITING_PAYMENT' && activeQrOrder.expiresAt && new Date(activeQrOrder.expiresAt).getTime() <= Date.now()) ? (
                  <div className="inline-flex items-center gap-1.5 bg-rose-50 text-rose-700 border border-rose-200 px-3 py-1 rounded-full text-xs font-semibold">
                    <Clock className="w-4 h-4 text-rose-600" />
                    <span>QR Code Expired</span>
                  </div>
                ) : activeQrOrder.paymentStatus === 'CANCELLED' ? (
                  <div className="inline-flex items-center gap-1.5 bg-slate-100 text-slate-600 border border-slate-200 px-3 py-1 rounded-full text-xs font-semibold">
                    <Ban className="w-4 h-4 text-slate-500" />
                    <span>QR Code Deactivated</span>
                  </div>
                ) : (
                  <div className="inline-flex items-center gap-1.5 bg-amber-50 text-amber-700 border border-amber-200 px-3 py-1 rounded-full text-xs font-bold">
                    <Clock className="w-3.5 h-3.5 text-amber-600 animate-spin" />
                    <span>Awaiting UPI Payment Scan</span>
                    {activeQrOrder.expiresAt && (
                      <span className="text-[11px] font-normal text-amber-600 ml-1 font-mono">
                        (Valid till {new Date(activeQrOrder.expiresAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })})
                      </span>
                    )}
                  </div>
                )}
              </div>

              {/* Amount Display */}
              <div>
                <span className="text-3xl font-black text-slate-900 tracking-tight">
                  ₹{Number(activeQrOrder.amount).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                </span>
                <span className="text-[11px] text-slate-500 block mt-0.5">
                  Order <strong className="text-amber-600 font-mono">{activeQrOrder.id}</strong> • {activeQrOrder.customerName}
                </span>
              </div>

              {/* QR Code Container */}
              <div className="bg-white p-4 rounded-2xl mx-auto w-64 h-64 shadow-md flex items-center justify-center border-4 border-indigo-100 relative group">
                {activeQrOrder.qrImageUrl ? (
                  <img
                    src={activeQrOrder.qrImageUrl}
                    alt="Cashfree Dynamic Payment QR"
                    loading="lazy"
                    decoding="async"
                    className="w-full h-full object-contain"
                  />
                ) : (
                  <div className="text-slate-400 text-xs">Generating QR...</div>
                )}

                {activeQrOrder.paymentStatus === 'PAID' && (
                  <div className="absolute inset-0 bg-emerald-900/80 backdrop-blur-xs rounded-xl flex flex-col items-center justify-center text-white p-4">
                    <CheckCircle2 className="w-12 h-12 text-emerald-300 mb-1" />
                    <span className="font-extrabold text-sm text-white">PAID IN FULL</span>
                    <span className="text-[10px] text-emerald-200">Credited to Cashfree Account</span>
                  </div>
                )}
              </div>

              {/* Cashfree Mode & Reference Badge */}
              <div className="flex flex-wrap items-center justify-center gap-1.5">
                {activeQrOrder.isSimulated ? (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200">
                    <AlertCircle className="w-3 h-3" />
                    <span>Test Preview QR (Cashfree Keys Missing)</span>
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">
                    <ShieldCheck className="w-3 h-3 text-indigo-600" />
                    <span>Live Cashfree Gateway</span>
                  </span>
                )}
                {(activeQrOrder.razorpayQrId || activeQrOrder.razorpayOrderId) && (
                  <span className="text-[10px] font-mono text-slate-400">
                    Ref: {activeQrOrder.razorpayQrId || activeQrOrder.razorpayOrderId}
                  </span>
                )}
              </div>

              {/* UPI & App Notice */}
              <p className="text-[11px] text-slate-500 max-w-xs mx-auto leading-relaxed">
                {activeQrOrder.paymentLink && /^https?:\/\//i.test(activeQrOrder.paymentLink) ? (
                  <>
                    Scan with <strong className="text-slate-800">Phone Camera</strong> or share the{' '}
                    <strong className="text-slate-800">Cashfree Payment Link</strong> for UPI, GPay, PhonePe, Cards &amp; NetBanking.
                  </>
                ) : (
                  <>
                    Scan with any UPI App: <strong className="text-slate-800">GPay, PhonePe, Paytm, CRED, or BHIM</strong>.
                    Amount is locked to exact order value.
                  </>
                )}
              </p>

              {/* Actions & Links */}
              <div className="space-y-2 pt-2">
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => handleCopyLink()}
                    className="flex-1 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold py-2.5 rounded-xl border border-slate-200 transition-colors flex items-center justify-center gap-2 cursor-pointer text-xs"
                  >
                    {copiedLink ? (
                      <>
                        <Check className="w-4 h-4 text-emerald-600" />
                        <span className="text-emerald-600">Payment Link Copied!</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-4 h-4 text-slate-500" />
                        <span>Copy Payment Link</span>
                      </>
                    )}
                  </button>

                  <button
                    onClick={handleDownloadQr}
                    className="p-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl border border-slate-200 transition-colors cursor-pointer"
                    title="Download QR code image for customer printing"
                  >
                    <Download className="w-4 h-4" />
                  </button>
                </div>

                {activeQrOrder.paymentLink && (
                  <a
                    href={activeQrOrder.paymentLink}
                    target="_blank"
                    rel="noreferrer"
                    className="w-full bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-semibold py-2 rounded-xl border border-indigo-200 transition-colors flex items-center justify-center gap-1.5 text-xs block"
                  >
                    <span>
                      {/^https?:\/\//i.test(activeQrOrder.paymentLink)
                        ? 'Open Cashfree Payment Page'
                        : 'Open in UPI Mobile App'}
                    </span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                )}

                {/* Option to generate a new QR for this customer */}
                <button
                  type="button"
                  onClick={() => handleGenerateNewQrForCustomer(activeQrOrder)}
                  className="w-full bg-emerald-600 hover:bg-emerald-700 text-white font-bold py-2.5 rounded-xl transition-colors flex items-center justify-center gap-2 cursor-pointer text-xs shadow-xs"
                  title={`Generate a new QR for ${activeQrOrder.customerName} with details auto-filled`}
                >
                  <Plus className="w-4 h-4" />
                  <span>Generate New QR for {activeQrOrder.customerName}</span>
                </button>
              </div>

              {/* Live Status Checks & Footer Buttons */}
              <div className="pt-2 border-t border-slate-200 space-y-2">
                {activeQrOrder.paymentStatus === 'PAID' ? (
                  <span className="text-[11px] text-slate-500 block">
                    Settlement recorded on {new Date(activeQrOrder.paidAt || Date.now()).toLocaleDateString('en-IN')}
                  </span>
                ) : (
                  <>
                    <div className="flex items-center justify-between">
                      <button
                        onClick={() => handleVerifyStatus(activeQrOrder.id)}
                        disabled={isVerifying}
                        className="text-xs text-amber-600 hover:text-amber-700 flex items-center gap-1.5 font-semibold cursor-pointer"
                        title="Check payment status directly with Cashfree (works even after expiry)"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${isVerifying ? 'animate-spin' : ''}`} />
                        <span>{isVerifying ? 'Checking Cashfree...' : 'Check Payment Status'}</span>
                      </button>

                      <button
                        onClick={() => handleMarkAsPaid(activeQrOrder.id)}
                        className="text-[11px] text-emerald-600 hover:underline font-semibold cursor-pointer"
                      >
                        Mark as Paid (Cash/Direct)
                      </button>
                    </div>

                    {(activeQrOrder.paymentStatus === 'EXPIRED' || activeQrOrder.paymentStatus === 'CANCELLED') && (
                      <div className="flex items-center justify-between pt-1 border-t border-slate-100 text-[11px] text-slate-500">
                        <span>
                          {activeQrOrder.paymentStatus === 'CANCELLED' ? 'Order cancelled' : 'QR expired (check status above or generate new QR)'}
                        </span>
                        <button
                          onClick={() => handleDeleteOrder(activeQrOrder.id)}
                          disabled={isDeletingId === activeQrOrder.id}
                          className="px-2 py-0.5 bg-rose-50 hover:bg-rose-100 text-rose-600 border border-rose-200 rounded text-[10px] font-semibold flex items-center gap-1 cursor-pointer transition-colors"
                        >
                          <Trash2 className={`w-3 h-3 ${isDeletingId === activeQrOrder.id ? 'animate-spin' : ''}`} />
                          <span>Delete Order</span>
                        </button>
                      </div>
                    )}
                  </>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Edit Custom Order & Showcase Modal */}
      {showcaseModalOrder && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-3xl w-full max-w-xl overflow-hidden shadow-2xl flex flex-col max-h-[92vh]">
            {/* Modal Header */}
            <div className="p-5 border-b border-slate-200 flex items-center justify-between bg-slate-50">
              <div className="flex items-center gap-3">
                <div className="p-2.5 bg-cyan-50 border border-cyan-200 rounded-xl text-cyan-700">
                  <Pencil className="w-5 h-5" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-base font-bold text-slate-900">Edit Custom Order</h3>
                    <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider ${
                      editPaymentStatus === 'PAID'
                        ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                        : editPaymentStatus === 'AWAITING_PAYMENT'
                        ? 'bg-amber-50 text-amber-700 border border-amber-200'
                        : 'bg-slate-100 text-slate-600 border border-slate-200'
                    }`}>
                      {editPaymentStatus === 'PAID' ? 'Paid' : editPaymentStatus === 'AWAITING_PAYMENT' ? 'Awaiting Payment' : editPaymentStatus}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500">
                    Order <span className="font-mono text-amber-600 font-bold">{showcaseModalOrder.id}</span> • {showcaseModalOrder.customerName || 'Customer'}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setShowcaseModalOrder(null)}
                className="text-slate-400 hover:text-slate-700 p-1 rounded-lg hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Navigation Tabs */}
            <div className="flex border-b border-slate-200 bg-slate-50/50 px-5 pt-3 gap-2">
              <button
                type="button"
                onClick={() => setEditModalTab('showcase')}
                className={`pb-2.5 px-3 text-xs font-bold border-b-2 flex items-center gap-1.5 transition-colors cursor-pointer ${
                  editModalTab === 'showcase'
                    ? 'border-cyan-600 text-cyan-700'
                    : 'border-transparent text-slate-500 hover:text-slate-900'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Showcase & Photo</span>
              </button>

              <button
                type="button"
                onClick={() => setEditModalTab('details')}
                className={`pb-2.5 px-3 text-xs font-bold border-b-2 flex items-center gap-1.5 transition-colors cursor-pointer ${
                  editModalTab === 'details'
                    ? 'border-cyan-600 text-cyan-700'
                    : 'border-transparent text-slate-500 hover:text-slate-900'
                }`}
              >
                <User className="w-3.5 h-3.5" />
                <span>Order & Customer Details</span>
              </button>
            </div>

            {/* Modal Body */}
            <form onSubmit={handleSaveShowcaseSettings} className="p-5 space-y-4 overflow-y-auto flex-1">
              {uploadFeedback && (
                <div className={`p-3 rounded-xl text-xs font-semibold ${
                  uploadFeedback.includes('failed') ? 'bg-rose-50 border border-rose-200 text-rose-700' : 'bg-emerald-50 border border-emerald-200 text-emerald-700'
                }`}>
                  {uploadFeedback}
                </div>
              )}

              {editModalTab === 'showcase' && (
                <div className="space-y-4">
                  {/* Public Visibility Toggle */}
                  <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl flex items-center justify-between">
                    <div>
                      <div className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                        <Eye className="w-4 h-4 text-cyan-600" />
                        <span>Display on Public Showcase Gallery</span>
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        Visible to all visitors at <span className="font-mono text-cyan-700">/custom-orders</span>
                      </div>
                    </div>

                    <label className="relative inline-flex items-center cursor-pointer">
                      <input
                        type="checkbox"
                        checked={showcaseIsPublic}
                        onChange={(e) => setShowcaseIsPublic(e.target.checked)}
                        className="sr-only peer"
                      />
                      <div className="w-11 h-6 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-cyan-600"></div>
                    </label>
                  </div>

                  {/* Showcase Title */}
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Custom Order Name / Title <span className="text-cyan-600">*</span>
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. Lithophane Moon Lamp with Wooden Base"
                      value={showcaseName}
                      onChange={(e) => setShowcaseName(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2.5 text-slate-900 placeholder-slate-400 text-xs focus:outline-none focus:border-cyan-500"
                    />
                    <span className="text-[10px] text-slate-500 mt-1 block">
                      Public title displayed on the showcase gallery card.
                    </span>
                  </div>

                  {/* Finished Product Photo */}
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Showcase Photo
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        placeholder="Image URL or upload a file"
                        value={showcaseImageUrl}
                        onChange={(e) => setShowcaseImageUrl(e.target.value)}
                        className="flex-1 bg-slate-50 border border-slate-300 rounded-xl p-2.5 text-slate-900 placeholder-slate-400 text-xs focus:outline-none focus:border-cyan-500"
                      />
                      <label className="bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold px-3 py-2.5 rounded-xl cursor-pointer border border-slate-300 flex items-center gap-1.5 shrink-0 transition-colors">
                        <Upload className="w-3.5 h-3.5 text-cyan-600" />
                        <span>{isUploadingImage ? 'Uploading...' : 'Upload File'}</span>
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            if (file) handleUploadImageFile(file, 'modal');
                          }}
                        />
                      </label>
                    </div>

                    {/* Preview */}
                    {showcaseImageUrl ? (
                      <div className="mt-3 relative rounded-xl overflow-hidden border border-slate-200 bg-slate-50 aspect-video max-h-48 flex items-center justify-center group">
                        <OptimizedImage
                          src={showcaseImageUrl}
                          alt="Showcase Preview"
                          priority={false}
                          width={600}
                          className="w-full h-full object-cover"
                          pictureClassName="w-full h-full block"
                        />
                        <button
                          type="button"
                          onClick={() => setShowcaseImageUrl('')}
                          className="absolute top-2 right-2 p-1.5 bg-black/70 hover:bg-rose-600 text-white rounded-lg text-xs cursor-pointer transition-colors"
                          title="Remove image"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    ) : (
                      <div className="mt-3 border border-dashed border-slate-300 rounded-xl p-6 text-center text-slate-400">
                        <ImageIcon className="w-8 h-8 mx-auto mb-1 text-slate-400" />
                        <p className="text-xs text-slate-600">No image uploaded yet</p>
                        <p className="text-[10px] text-slate-400">Upload high-res photo of the finished 3D print or paste URL</p>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {editModalTab === 'details' && (
                <div className="space-y-4">
                  {/* Customer Info */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Customer Name
                      </label>
                      <input
                        type="text"
                        value={editCustomerName}
                        onChange={(e) => setEditCustomerName(e.target.value)}
                        className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2.5 text-slate-900 placeholder-slate-400 text-xs focus:outline-none focus:border-cyan-500"
                        placeholder="Customer Name"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Phone Number
                      </label>
                      <input
                        type="text"
                        value={editPhone}
                        onChange={(e) => setEditPhone(e.target.value)}
                        className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2.5 text-slate-900 placeholder-slate-400 text-xs focus:outline-none focus:border-cyan-500"
                        placeholder="+91 98765 43210"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Email Address
                      </label>
                      <input
                        type="email"
                        value={editEmail}
                        onChange={(e) => setEditEmail(e.target.value)}
                        className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2.5 text-slate-900 placeholder-slate-400 text-xs focus:outline-none focus:border-cyan-500"
                        placeholder="client@example.com"
                      />
                    </div>
                  </div>

                  {/* Amount, Payment Status & Delivery Type */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Amount (₹)
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        value={editAmount}
                        onChange={(e) => setEditAmount(e.target.value)}
                        className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2.5 text-slate-900 placeholder-slate-400 text-xs focus:outline-none focus:border-cyan-500 font-mono font-bold"
                        placeholder="e.g. 1500"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Payment Status
                      </label>
                      <select
                        value={editPaymentStatus}
                        onChange={(e) => setEditPaymentStatus(e.target.value as CustomOrderPaymentStatus)}
                        className={`w-full bg-slate-50 border rounded-xl p-2.5 text-xs font-bold focus:outline-none cursor-pointer ${
                          editPaymentStatus === 'PAID'
                            ? 'border-emerald-300 text-emerald-700 bg-emerald-50'
                            : editPaymentStatus === 'AWAITING_PAYMENT'
                            ? 'border-amber-300 text-amber-700 bg-amber-50'
                            : editPaymentStatus === 'CANCELLED'
                            ? 'border-rose-300 text-rose-700 bg-rose-50'
                            : 'border-slate-300 text-slate-700'
                        }`}
                      >
                        <option value="PAID">✅ Paid (Settled)</option>
                        <option value="AWAITING_PAYMENT">⏳ Awaiting Payment</option>
                        <option value="EXPIRED">⚠️ Expired</option>
                        <option value="CANCELLED">❌ Cancelled</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Fulfillment / Delivery
                      </label>
                      <select
                        value={editDeliveryType}
                        onChange={(e) => setEditDeliveryType(e.target.value as CustomOrderDeliveryType)}
                        className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2.5 text-slate-900 text-xs focus:outline-none focus:border-cyan-500"
                      >
                        <option value="STORE_PICKUP">Store Pickup (In-person)</option>
                        <option value="HOME_DELIVERY">Home Delivery / Shipping</option>
                      </select>
                    </div>
                  </div>

                  {/* Description */}
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Order Description / Specifications
                    </label>
                    <textarea
                      rows={3}
                      value={editDescription}
                      onChange={(e) => setEditDescription(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2.5 text-slate-900 placeholder-slate-400 text-xs focus:outline-none focus:border-cyan-500"
                      placeholder="e.g. 3D printed mechanical enclosure in PETG Black, 0.2mm layer height"
                    />
                  </div>

                  {/* Notes */}
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Internal Notes / Print Settings
                    </label>
                    <textarea
                      rows={2}
                      value={editNotes}
                      onChange={(e) => setEditNotes(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2.5 text-slate-900 placeholder-slate-400 text-xs focus:outline-none focus:border-cyan-500"
                      placeholder="Special instructions, slicer profile, or client notes..."
                    />
                  </div>
                </div>
              )}

              {/* Modal Actions */}
              <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setShowcaseModalOrder(null)}
                  className="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold cursor-pointer border border-slate-200"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSavingShowcase}
                  className="px-5 py-2.5 rounded-xl bg-cyan-600 hover:bg-cyan-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer shadow-xs disabled:opacity-50"
                >
                  {isSavingShowcase ? (
                    <>
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      <span>Saving...</span>
                    </>
                  ) : (
                    <>
                      <Check className="w-3.5 h-3.5" />
                      <span>Save Changes</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
export default CustomOrdersPanel;
