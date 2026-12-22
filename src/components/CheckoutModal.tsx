import React, { useState, useEffect } from 'react';
import {
  X,
  ShieldCheck,
  CreditCard,
  Building2,
  CheckCircle2,
  MapPin,
  ArrowRight,
  Plus,
  Lock,
  Sparkles,
  Smartphone,
  Truck,
  Loader2,
  AlertCircle,
  Info,
  Tag
} from 'lucide-react';
import { Address, CartItem, Coupon, Order, PaymentMethod, User } from '../types';
import { apiFetch, getStoredToken } from '../lib/api';
import { INDIAN_STATES, lookupPincode } from '../lib/pincode';

interface CheckoutModalProps {
  isOpen: boolean;
  onClose: () => void;
  cartItems: CartItem[];
  cartSummary?: {
    subtotal?: number;
    tax?: number;
    shippingFee?: number;
    totalAmount?: number;
  } | null;
  savedAddresses: Address[];
  appliedCoupon: Coupon | null;
  discountAmount: number;
  onApplyCoupon?: (code: string) => Promise<{ success: boolean; message: string }>;
  onRemoveCoupon?: () => void;
  onAddNewAddress: (address: Partial<Address>) => Promise<Address>;
  onOrderCompleted: (order: Order) => void;
  currentUser?: User | null;
  onOpenAuth?: () => void;
}

export const CheckoutModal: React.FC<CheckoutModalProps> = ({
  isOpen,
  onClose,
  cartItems = [],
  cartSummary,
  savedAddresses = [],
  appliedCoupon,
  discountAmount = 0,
  onApplyCoupon,
  onRemoveCoupon,
  onAddNewAddress,
  onOrderCompleted,
  currentUser,
  onOpenAuth
}) => {
  const [liveAddresses, setLiveAddresses] = useState<Address[]>(savedAddresses || []);
  const addressList = Array.isArray(liveAddresses) && liveAddresses.length > 0
    ? liveAddresses
    : (Array.isArray(savedAddresses) ? savedAddresses : []);
  const safeCartItems = Array.isArray(cartItems) ? cartItems : [];

  // Promo Code State
  const [couponCodeInput, setCouponCodeInput] = useState('');
  const [isApplyingCoupon, setIsApplyingCoupon] = useState(false);
  const [couponFeedback, setCouponFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [step, setStep] = useState<'address' | 'payment' | 'cashfree_modal' | 'success'>('address');
  const [selectedAddressId, setSelectedAddressId] = useState<string>('');

  const [showAddAddressForm, setShowAddAddressForm] = useState(addressList.length === 0);
  const [newFullName, setNewFullName] = useState(currentUser?.name || '');
  const [newPhone, setNewPhone] = useState(currentUser?.phone || '');
  const [newStreet, setNewStreet] = useState('');
  const [newCity, setNewCity] = useState('');
  const [newState, setNewState] = useState('');
  const [newPostalCode, setNewPostalCode] = useState('');

  // Delivery Method & Live Delhivery Shipping State
  const [deliveryMethod, setDeliveryMethod] = useState<'HOME_DELIVERY' | 'STORE_PICKUP'>('HOME_DELIVERY');
  const [shippingEstimate, setShippingEstimate] = useState<any | null>(null);
  const [shippingLoading, setShippingLoading] = useState<boolean>(false);
  const [shippingError, setShippingError] = useState<string | null>(null);
  const [selectedShippingOptionId, setSelectedShippingOptionId] = useState<string>('delhivery-surface');
  const [deliveryDetailsExpanded, setDeliveryDetailsExpanded] = useState<boolean>(false);
  const [gstPreview, setGstPreview] = useState<any | null>(null);
  // Optional B2B / GST Billing Details
  const [isB2bBilling, setIsB2bBilling] = useState(false);
  const [billingLegalName, setBillingLegalName] = useState('');
  const [billingGstin, setBillingGstin] = useState('');
  const [billingGstinStatus, setBillingGstinStatus] = useState<{ valid: boolean; msg: string } | null>(null);

  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('CASHFREE');
  const [isProcessingOrder, setIsProcessingOrder] = useState(false);
  const [isVerifyingPayment, setIsVerifyingPayment] = useState(false);
  const [createdOrder, setCreatedOrder] = useState<Order | null>(null);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [cashfreeOrderDetails, setCashfreeOrderDetails] = useState<any | null>(null);

  const ensureCashfreeSdk = async (timeoutMs = 3000): Promise<boolean> => {
    if (typeof window === 'undefined') return false;
    if (typeof (window as any).Cashfree === 'function') return true;

    const existingScript = document.querySelector('script[src*="sdk.cashfree.com/js/v3/cashfree.js"]') as HTMLScriptElement | null;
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
        if (typeof (window as any).Cashfree === 'function') {
          done(true);
        }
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

  useEffect(() => {
    if (savedAddresses && savedAddresses.length > 0) {
      setLiveAddresses(savedAddresses);
    }
  }, [savedAddresses]);

  useEffect(() => {
    if (isOpen) {
      const syncAddresses = async () => {
        try {
          const res = await apiFetch('/api/addresses');
          if (res.ok) {
            const data = await res.json();
            if (Array.isArray(data) && data.length > 0) {
              setLiveAddresses(data);
              const defaultAddr = data.find((a: any) => a.isDefault) || data[0];
              if (defaultAddr && (!selectedAddressId || !data.some((a: any) => a.id === selectedAddressId))) {
                setSelectedAddressId(defaultAddr.id);
              }
              setShowAddAddressForm(false);
              return;
            }
          }
        } catch (err) {
          console.error('Checkout address sync error:', err);
        }

        if (savedAddresses && savedAddresses.length > 0) {
          const defaultAddr = savedAddresses.find((a) => a.isDefault) || savedAddresses[0];
          if (defaultAddr && !selectedAddressId) {
            setSelectedAddressId(defaultAddr.id);
          }
          setShowAddAddressForm(false);
        } else {
          setShowAddAddressForm(true);
        }
      };

      syncAddresses();

      if (currentUser) {
        setNewFullName(currentUser.name || '');
        setNewPhone(currentUser.phone || '');
        if ((currentUser as any).addresses && (currentUser as any).addresses.length > 0) {
          const defaultUserAddr = (currentUser as any).addresses.find((a: any) => a.isDefault) || (currentUser as any).addresses[0];
          setNewStreet(defaultUserAddr.streetAddress || defaultUserAddr.addressLine1 || '');
          setNewCity(defaultUserAddr.city || '');
          setNewState(defaultUserAddr.state || '');
          setNewPostalCode(defaultUserAddr.postalCode || '');
        } else {
          setNewStreet(currentUser.addressLine1 || '');
          setNewCity(currentUser.city || '');
          setNewState(currentUser.state || '');
          setNewPostalCode(currentUser.postalCode || '');
        }
      }
    }
  }, [isOpen]);

  // Active Pincode & Cart Weight
  const selectedAddress = addressList.find((a) => a.id === selectedAddressId);
  const activePincode = deliveryMethod === 'STORE_PICKUP' ? '500090' : (selectedAddress?.postalCode || newPostalCode || '').replace(/\D/g, '').trim();
  const activeDestinationState = deliveryMethod === 'STORE_PICKUP' ? 'Telangana' : (selectedAddress?.state || newState || 'Telangana');
  const cartWeightGrams = safeCartItems.reduce((acc, item) => acc + (item.quantity * 250), 500);

  // Auto-Fetch Delhivery Shipping Estimate whenever pincode, address, or cart items change (Home Delivery only)
  useEffect(() => {
    if (!isOpen || deliveryMethod === 'STORE_PICKUP') {
      setDeliveryDetailsExpanded(false);
      setShippingEstimate(null);
      setShippingError(null);
      setShippingLoading(false);
      return;
    }

    if (activePincode.length !== 6) {
      setDeliveryDetailsExpanded(false);
      setShippingEstimate(null);
      setShippingError(null);
      return;
    }

    let isMounted = true;
    const fetchShippingEstimate = async () => {
      setDeliveryDetailsExpanded(true);
      setShippingLoading(true);
      setShippingError(null);

      try {
        const res = await apiFetch('/api/shipping/estimate', {
          method: 'POST',
          body: JSON.stringify({
            destinationPincode: activePincode,
            orderValue: subtotal,
            paymentType: paymentMethod === 'COD' ? 'COD' : 'Pre-paid',
            items: safeCartItems.map((item) => ({
              productId: item.productId || item.product?.id,
              quantity: item.quantity,
              weight: item.product?.weight ? Number(item.product.weight) : undefined
            }))
          })
        });

        const data = await res.json();
        if (!isMounted) return;

        if (!res.ok) {
          setShippingEstimate(null);
          setShippingError(data.error || data.details || 'Shipping rate calculation failed.');
        } else if (!data.serviceable) {
          setShippingEstimate(null);
          const providerState = (data.providers && typeof data.providers === 'object') ? data.providers : null;
          const providerMessages = providerState
            ? Object.entries(providerState)
                .filter(([, value]: any[]) => value && !value.success && value.message)
                .map(([key, value]: any[]) => {
                  const errorType = value?.diagnostic?.errorType || value?.errorType || 'UPSTREAM_ERROR';
                  if (key === 'delhivery') {
                    if (errorType === 'CONFIG_ERROR') return 'Delhivery is not configured correctly.';
                    if (errorType === 'AUTH_ERROR') return 'Delhivery authentication failed.';
                    if (errorType === 'FORBIDDEN') return 'Delhivery is currently unavailable (access denied by courier service).';
                    if (errorType === 'WRONG_ENDPOINT') return 'Delhivery shipping endpoint is misconfigured.';
                    if (errorType === 'BAD_REQUEST') return 'Delhivery request is invalid.';
                    if (errorType === 'NETWORK_ERROR') return 'Delhivery shipping service is temporarily unavailable.';
                    return 'Delhivery is currently unavailable (courier service error).';
                  }
                  if (errorType === 'CONFIG_ERROR') return 'NimbusPost authentication is not configured.';
                  if (errorType === 'AUTH_ERROR') return 'NimbusPost authentication failed.';
                  if (errorType === 'FORBIDDEN') return 'NimbusPost access is denied by the courier service.';
                  if (errorType === 'WRONG_ENDPOINT') return 'NimbusPost endpoint is misconfigured.';
                  if (errorType === 'BAD_REQUEST') return 'NimbusPost request is invalid.';
                  if (errorType === 'NETWORK_ERROR') return 'NimbusPost shipping service is temporarily unavailable.';
                  return 'NimbusPost is currently unavailable (courier service error).';
                })
            : [];
          const realError = providerMessages[0] || (data.error || data.remarks || 'This delivery address is not serviceable by our shipping partners.');
          setShippingError(realError);
        } else {
          setShippingEstimate(data);
          setShippingError(null);
          if (data.options && data.options.length > 0) {
            const currentValid = data.options.some((o: any) => o.id === selectedShippingOptionId);
            if (!currentValid) {
              setSelectedShippingOptionId(data.options[0].id);
            }
          }
        }
      } catch (err: any) {
        if (!isMounted) return;
        console.error('Delhivery live estimation error:', err);
        setShippingError(err.message || 'Error checking Delhivery shipping rates.');
        setShippingEstimate(null);
      } finally {
        if (isMounted) setShippingLoading(false);
      }
    };

    fetchShippingEstimate();

    return () => {
      isMounted = false;
    };
  }, [activePincode, cartWeightGrams, isOpen, deliveryMethod]);

  const rawAvailableShippingOptions = shippingEstimate?.options || [];
  const rawSelectedShippingOption = rawAvailableShippingOptions.find((o: any) => o.id === selectedShippingOptionId) || rawAvailableShippingOptions[0];
  const rawShippingFee = deliveryMethod === 'STORE_PICKUP'
    ? 0
    : ((shippingEstimate && shippingEstimate.serviceable && !shippingError && rawSelectedShippingOption) ? rawSelectedShippingOption.charge : 0);

  // Sync authoritative backend GST breakdown (CGST/SGST/IGST + Inclusive/Exclusive + Delivery GST)
  useEffect(() => {
    if (!isOpen || safeCartItems.length === 0) return;
    let active = true;
    const timer = window.setTimeout(async () => {
      try {
        const res = await apiFetch('/api/checkout/gst-preview', {
          method: 'POST',
          body: JSON.stringify({
            deliveryMethod,
            deliveryCharges: rawShippingFee,
            destinationState: activeDestinationState,
            discountAmount,
            couponCode: appliedCoupon?.code || undefined,
            items: safeCartItems.map((item) => ({
              productId: item.productId || item.product?.id,
              name: item.product?.name || item.product?.title || 'Product',
              quantity: item.quantity,
              unitPrice: Number(item.product?.salePrice || item.product?.price || 0),
              taxPercentage: Number(item.taxPercentage ?? item.product?.taxPercentage ?? 0)
            }))
          })
        });
        if (res.ok && active) {
          const data = await res.json();
          if (active && data && typeof data.finalPayableAmount === 'number') {
            setGstPreview(data);
          }
        }
      } catch {
        // Fallback smoothly to summary numbers if offline
      }
    }, 180);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [isOpen, deliveryMethod, rawShippingFee, activeDestinationState, discountAmount, appliedCoupon?.code, safeCartItems.length]);

  if (!isOpen) return null;

  // Totals (backed by centralized backend GST breakdown when loaded)
  const fallbackSubtotal = cartSummary?.subtotal ?? safeCartItems.reduce(
    (acc, item) => acc + (item.product ? ((item.product.salePrice || item.product.price) * item.quantity) : 0),
    0
  );
  const fallbackTax = cartSummary?.tax ?? Math.round(
    safeCartItems.reduce((total, item) => {
      return (
        total +
        ((item.product?.salePrice || item.product?.price || 0) * item.quantity * (item.taxPercentage ?? item.product?.taxPercentage ?? 0)) / 100
      );
    }, 0)
  );

  const availableShippingOptions = rawAvailableShippingOptions;
  const selectedShippingOption = rawSelectedShippingOption;
  const shippingFee = gstPreview ? Number(gstPreview.deliveryCharges) : rawShippingFee;
  const subtotal = gstPreview ? Number(gstPreview.productSubtotal) : fallbackSubtotal;
  const taxableAmount = gstPreview ? Number(gstPreview.taxableAmount) : Math.max(0, subtotal + shippingFee - discountAmount);
  const cgstAmount = gstPreview ? Number(gstPreview.cgstAmount || 0) : 0;
  const sgstAmount = gstPreview ? Number(gstPreview.sgstAmount || 0) : 0;
  const igstAmount = gstPreview ? Number(gstPreview.igstAmount || 0) : 0;
  const deliveryGstAmount = gstPreview ? Number(gstPreview.deliveryGstAmount || 0) : 0;
  const tax = gstPreview ? Number(gstPreview.totalGstAmount) : fallbackTax;
  const gstMode = gstPreview?.gstMode || 'EXCLUSIVE';
  const supplierState = gstPreview?.supplierState || 'Telangana';
  const placeOfSupplyState = gstPreview?.placeOfSupplyState || activeDestinationState;
  const effectiveDiscount = gstPreview ? Number(gstPreview.discountAmount) : discountAmount;
  const grandTotal = gstPreview
    ? Number(gstPreview.finalPayableAmount)
    : Math.max(0, subtotal + tax + shippingFee - discountAmount);

  const handleSaveAddress = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFullName || !newStreet || !newCity || !newPostalCode) return;
    const created = await onAddNewAddress({
      fullName: newFullName,
      phone: newPhone || '+91 98765 43210',
      streetAddress: newStreet,
      city: newCity,
      state: newState || 'Karnataka',
      postalCode: newPostalCode,
      country: 'India',
      type: 'HOME'
    });
    if (created && created.id) {
      setLiveAddresses((prev) => [...prev.filter((a) => a.id !== created.id), created]);
      setSelectedAddressId(created.id);
    }
    setShowAddAddressForm(false);
  };

  const handleExecuteCheckout = async () => {
    setCheckoutError(null);

    if (safeCartItems.length === 0) {
      setCheckoutError('Your cart is empty. Please add items to your cart before proceeding to checkout.');
      return;
    }

    if (!currentUser && !getStoredToken()) {
      setCheckoutError('Authentication required. Please log in.');
      return;
    }

    const chosenAddress = deliveryMethod === 'STORE_PICKUP'
      ? null
      : (addressList.find((a) => a.id === selectedAddressId) || addressList[0]);
    if (deliveryMethod !== 'STORE_PICKUP' && !chosenAddress && addressList.length > 0) {
      setCheckoutError('Please select or add a shipping address.');
      return;
    }

    setIsProcessingOrder(true);
    setIsVerifyingPayment(false);

    try {
      const checkoutPromise = apiFetch('/api/checkout', {
        method: 'POST',
        body: JSON.stringify({
          deliveryMethod,
          addressId: chosenAddress?.id,
          shippingAddress: deliveryMethod === 'STORE_PICKUP'
            ? {
                fullName: currentUser?.name || newFullName || 'Store Pickup Customer',
                phone: currentUser?.phone || newPhone || '',
                email: currentUser?.email || '',
                streetAddress: 'Flat No - 202, Road No 10, ALEAP Industrial Area, Pragati Nagar',
                city: 'Hyderabad',
                state: 'Telangana',
                postalCode: '500090',
                country: 'India',
                deliveryMethod: 'PICKUP',
                fulfillmentType: 'STORE_PICKUP',
                isStorePickup: true
              }
            : (chosenAddress || {
                fullName: newFullName || currentUser?.name || 'Customer',
                phone: newPhone || currentUser?.phone || '+91 98765 43210',
                streetAddress: newStreet || 'Standard Address',
                city: newCity || 'City',
                state: newState || 'Telangana',
                postalCode: newPostalCode || '500090',
                country: 'India'
              }),
          paymentMethod,
          couponCode: appliedCoupon?.code,
          shippingFee: deliveryMethod === 'STORE_PICKUP' ? 0 : shippingFee,
          selectedShippingOptionId: deliveryMethod === 'STORE_PICKUP' ? 'pickup-store' : selectedShippingOptionId,
          shippingProvider: deliveryMethod === 'STORE_PICKUP' ? 'NEXRA Store' : (selectedShippingOption?.provider || 'Delhivery'),
          courierName: deliveryMethod === 'STORE_PICKUP' ? 'Store Pickup - Pragati Nagar, Hyderabad' : (selectedShippingOption?.name || 'Delhivery Surface'),
          destinationPincode: deliveryMethod === 'STORE_PICKUP' ? '500090' : (chosenAddress?.postalCode || newPostalCode || activePincode || '500090'),
          estimatedDeliveryDate: deliveryMethod === 'STORE_PICKUP' ? 'Ready for pickup once printed' : shippingEstimate?.estimatedDeliveryDate,
          customerBillingType: isB2bBilling && billingGstin.trim() ? 'B2B' : 'B2C',
          customerLegalName: isB2bBilling ? billingLegalName.trim() || undefined : undefined,
          customerGstin: isB2bBilling ? billingGstin.trim().toUpperCase() || undefined : undefined,
          billingState: deliveryMethod === 'STORE_PICKUP' ? 'Telangana' : (chosenAddress?.state || newState || undefined),
          billingPincode: deliveryMethod === 'STORE_PICKUP' ? '500090' : (chosenAddress?.postalCode || newPostalCode || undefined),
          createPaymentSession: paymentMethod !== 'COD',
          returnUrl: `${window.location.origin}/?cashfree_order_id={order_id}`,
          items: safeCartItems.map((ci) => ({
            productId: ci.productId || ci.product?.id,
            quantity: ci.quantity,
            variantId: ci.variantId,
            customizationText: ci.customizationText || (ci as any).customizationText || ((ci.product?.title || ci.product?.name || '').includes('• For:') ? (ci.product?.title || ci.product?.name || '').split('• For:')[1]?.trim() : undefined) || undefined,
            selectedColour: ci.selectedColour,
            selectedWattage: ci.selectedWattage,
            customizationImages: ci.customizationImages || (ci as any).customizationImages || []
          }))
        })
      });

      const [checkoutRes, sdkReady] = await Promise.all([
        checkoutPromise,
        paymentMethod !== 'COD' ? ensureCashfreeSdk(2500) : Promise.resolve(false)
      ]);

      const checkoutData = await checkoutRes.json();
      if (!checkoutRes.ok || !checkoutData.success) {
        throw new Error(checkoutData.error || 'Failed to initiate order checkout');
      }

      const orderObj = checkoutData.order;

      if (paymentMethod === 'COD') {
        setIsProcessingOrder(false);
        setCreatedOrder(orderObj);
        onOrderCompleted(orderObj);
        setStep('success');
      } else {
        let cfData = checkoutData.cashfreeOrder || null;
        if (!cfData) {
          const cfRes = await apiFetch('/api/payments/cashfree/create-order', {
            method: 'POST',
            body: JSON.stringify({
              orderId: orderObj.id,
              amount: orderObj.totalAmount,
              currency: 'INR',
              returnUrl: `${window.location.origin}/?cashfree_order_id={order_id}&db_order_id=${encodeURIComponent(orderObj.id)}`
            })
          });

          cfData = await cfRes.json();
          if (!cfRes.ok) {
            throw new Error(cfData.error || 'Failed to create Cashfree payment order');
          }
        }

        const cashfreeOrder = {
          ...cfData,
          orderId: orderObj.id,
          order: orderObj
        };
        setCashfreeOrderDetails(cashfreeOrder);
        setCreatedOrder(orderObj);

        const cfOrderId = cfData.order_id || cfData.id || cfData.cashfreeOrderId;
        const paymentSessionId = cfData.payment_session_id || cfData.paymentSessionId;
        const canOpenSdk = sdkReady || typeof (window as any).Cashfree === 'function';

        setIsProcessingOrder(false);

        // Open Cashfree Drop-in Checkout JS v3 Modal when live credentials & SDK are available
        if (!cfData.isSimulated && paymentSessionId && canOpenSdk) {
          try {
            const cashfree = (window as any).Cashfree({
              mode: cfData.environment === 'PRODUCTION' ? 'production' : 'sandbox'
            });
            cashfree
              .checkout({
                paymentSessionId,
                redirectTarget: '_modal'
              })
              .then(async (result: any) => {
                if (result?.error) {
                  setIsProcessingOrder(false);
                  setIsVerifyingPayment(false);
                  setStep('payment');
                  setCheckoutError(result.error.message || 'Payment modal closed or failed. Please try again.');
                  return;
                }

                setIsProcessingOrder(true);
                setIsVerifyingPayment(true);
                setCheckoutError(null);
                try {
                  const verifyRes = await apiFetch('/api/payments/cashfree/verify', {
                    method: 'POST',
                    body: JSON.stringify({
                      orderId: orderObj.id,
                      cashfree_order_id: cfOrderId
                    })
                  });
                  const verifyData = await verifyRes.json();
                  setIsProcessingOrder(false);
                  setIsVerifyingPayment(false);
                  if (verifyRes.ok && verifyData.success) {
                    const finalOrder = verifyData.order || orderObj;
                    setCreatedOrder(finalOrder);
                    onOrderCompleted(finalOrder);
                    setStep('success');
                  } else {
                    setCheckoutError(verifyData.error || 'Cashfree payment verification failed');
                    setStep('payment');
                  }
                } catch (err: any) {
                  console.error('Verify error:', err);
                  setCheckoutError(err.message || 'Payment verification failed');
                  setIsProcessingOrder(false);
                  setIsVerifyingPayment(false);
                  setStep('payment');
                }
              })
              .catch((sdkErr: any) => {
                setIsProcessingOrder(false);
                setIsVerifyingPayment(false);
                setStep('payment');
                setCheckoutError(sdkErr?.message || 'Cashfree payment could not be completed.');
              });
          } catch (initErr: any) {
            setIsProcessingOrder(false);
            setIsVerifyingPayment(false);
            setStep('payment');
            setCheckoutError(initErr?.message || 'Unable to launch Cashfree checkout.');
          }
        } else {
          setStep('cashfree_modal');
        }
      }
    } catch (err: any) {
      console.error('Checkout error:', err);
      setCheckoutError(err.message || 'An error occurred during checkout');
      setIsProcessingOrder(false);
      setIsVerifyingPayment(false);
    }
  };

  const handleSimulateCashfreeSuccess = async () => {
    if (!cashfreeOrderDetails) return;
    setIsProcessingOrder(true);
    setCheckoutError(null);

    const cfPayId = `cf_pay_${Math.random().toString(36).substring(2, 10).toUpperCase()}`;
    const cfOrderId =
      cashfreeOrderDetails.cashfreeOrderId ||
      cashfreeOrderDetails.order_id ||
      cashfreeOrderDetails.id;
    const mockSignature = `sig_${Math.random().toString(36).substring(2, 12)}`;

    try {
      const res = await apiFetch('/api/payments/cashfree/verify', {
        method: 'POST',
        body: JSON.stringify({
          orderId: cashfreeOrderDetails.orderId,
          cashfree_order_id: cfOrderId,
          cashfree_payment_id: cfPayId,
          signature: mockSignature
        })
      });

      const data = await res.json();
      setIsProcessingOrder(false);

      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Cashfree payment verification failed');
      }

      const finalOrder = data.order || cashfreeOrderDetails.order;
      setCreatedOrder(finalOrder);
      onOrderCompleted(finalOrder);
      setStep('success');
    } catch (err: any) {
      console.error('Payment Verification Error:', err);
      setCheckoutError(err.message || 'Payment verification failed');
      setIsProcessingOrder(false);
    }
  };

  const handleSimulateCashfreeFailure = async (reason: string) => {
    if (!cashfreeOrderDetails) return;
    setIsProcessingOrder(true);

    try {
      await apiFetch('/api/payments/cashfree/fail', {
        method: 'POST',
        body: JSON.stringify({
          orderId: cashfreeOrderDetails.orderId,
          failureReason: reason
        })
      });
    } catch (err) {
      console.error(err);
    } finally {
      setIsProcessingOrder(false);
      setStep('payment');
      setCheckoutError(`Payment failed: ${reason}. You can retry payment.`);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-100 flex flex-col w-full h-full min-h-screen text-slate-900 font-sans animate-in fade-in">
      {/* FULL-WIDTH DARK SECURE HEADER */}
      <header className="w-full bg-slate-950 text-white px-4 sm:px-8 py-4 border-b border-slate-800 flex items-center justify-between shrink-0 shadow-md">
        <div className="flex items-center space-x-3">
          <div className="w-9 h-9 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center shrink-0">
            <Lock className="w-5 h-5 text-emerald-400" />
          </div>
          <div>
            <h1 className="text-base sm:text-lg font-black tracking-tight">256-Bit Encrypted Secure Checkout</h1>
            <p className="text-xs text-slate-400 font-medium">Order Total: <span className="text-emerald-400 font-bold">₹{Number(grandTotal || 0).toLocaleString('en-IN')}</span></p>
          </div>
        </div>

        <button
          onClick={onClose}
          aria-label="Close checkout"
          className="p-2 text-slate-400 hover:text-white bg-slate-900 hover:bg-slate-800 border border-slate-800 rounded-full transition-all cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>
      </header>

      {/* FULL-WIDTH PROGRESS / STEP INDICATOR */}
      {step !== 'success' && (
        <div className="w-full bg-white border-b border-slate-200 py-3.5 px-4 sm:px-8 shrink-0 shadow-2xs">
          <div className="max-w-7xl mx-auto flex items-center justify-center space-x-6 text-xs sm:text-sm font-extrabold">
            <button
              type="button"
              onClick={() => setStep('address')}
              className={`flex items-center gap-2 cursor-pointer transition-colors ${
                step === 'address' ? 'text-indigo-600 font-black' : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              <span className={`w-6 h-6 rounded-full flex items-center justify-center text-xs ${
                step === 'address' ? 'bg-indigo-600 text-white' : 'bg-slate-200 text-slate-600'
              }`}>1</span>
              <span>1. Delivery Address</span>
            </button>

            <span className="text-slate-300 font-normal">/</span>

            <div className={`flex items-center gap-2 ${
              step === 'payment' || step === 'cashfree_modal' ? 'text-indigo-600 font-black' : 'text-slate-400'
            }`}>
              <span className={`w-6 h-6 rounded-full flex items-center justify-center text-xs ${
                step === 'payment' || step === 'cashfree_modal' ? 'bg-indigo-600 text-white' : 'bg-slate-200 text-slate-500'
              }`}>2</span>
              <span>2. Payment Gateway</span>
            </div>
          </div>
        </div>
      )}

      {/* MAIN CONTENT AREA - FULL WIDTH & RESPONSIVE */}
      <main className="flex-1 w-full overflow-y-auto px-4 sm:px-8 lg:px-12 py-6 sm:py-8">
        <div className="w-full max-w-7xl mx-auto space-y-6">
          {checkoutError && (
            <div className="bg-rose-50 border border-rose-200 text-rose-800 rounded-2xl p-4 text-xs font-semibold flex items-center justify-between gap-3 shadow-xs">
              <div className="flex items-center gap-2">
                <AlertCircle className="w-5 h-5 text-rose-600 shrink-0" />
                <span>{checkoutError}</span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {(checkoutError.toLowerCase().includes('authentication') || checkoutError.toLowerCase().includes('log in')) && onOpenAuth && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenAuth();
                    }}
                    className="bg-indigo-600 hover:bg-indigo-700 text-white font-bold px-3 py-1.5 rounded-xl text-xs cursor-pointer shadow-xs"
                  >
                    Log In / Register
                  </button>
                )}
                <button onClick={() => setCheckoutError(null)} className="text-rose-600 font-bold hover:underline cursor-pointer">
                  Dismiss
                </button>
              </div>
            </div>
          )}

          {/* STEP 1: DELIVERY METHOD, ADDRESS & DELIVERY DETAILS */}
          {step === 'address' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start w-full">
              {/* LEFT COLUMN: 60-65% (col-span-7) */}
              <div className="lg:col-span-7 space-y-6 min-w-0">
                {/* Delivery Method Selector */}
                <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-2xs space-y-3">
                  <h2 className="text-sm font-black text-slate-900 flex items-center gap-2">
                    <Truck className="w-4 h-4 text-indigo-600" />
                    <span>Choose Delivery Method</span>
                  </h2>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => setDeliveryMethod('HOME_DELIVERY')}
                      className={`p-4 rounded-xl border text-left transition-all cursor-pointer ${
                        deliveryMethod === 'HOME_DELIVERY'
                          ? 'border-indigo-600 bg-indigo-50/50 ring-2 ring-indigo-500/20'
                          : 'border-slate-200 bg-white hover:border-slate-300'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-black text-xs text-slate-900 flex items-center gap-1.5">
                          <Truck className="w-4 h-4 text-indigo-600" />
                          Home Delivery
                        </span>
                        <span className="text-[10px] font-bold text-indigo-700 bg-indigo-100 px-2 py-0.5 rounded">Delhivery / Courier</span>
                      </div>
                      <p className="text-[11px] text-slate-500 mt-1">Delivered to your door with live shipping & GST calculated by destination state.</p>
                    </button>

                    <button
                      type="button"
                      onClick={() => setDeliveryMethod('STORE_PICKUP')}
                      className={`p-4 rounded-xl border text-left transition-all cursor-pointer ${
                        deliveryMethod === 'STORE_PICKUP'
                          ? 'border-emerald-600 bg-emerald-50/50 ring-2 ring-emerald-500/20'
                          : 'border-slate-200 bg-white hover:border-slate-300'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-black text-xs text-slate-900 flex items-center gap-1.5">
                          <Building2 className="w-4 h-4 text-emerald-600" />
                          Store Pickup
                        </span>
                        <span className="text-[10px] font-bold text-emerald-700 bg-emerald-100 px-2 py-0.5 rounded">₹0 Shipping</span>
                      </div>
                      <p className="text-[11px] text-slate-500 mt-1">Collect from Pragati Nagar Studio, Hyderabad - 500090 (Zero delivery charge).</p>
                    </button>
                  </div>
                </div>

                {deliveryMethod === 'STORE_PICKUP' ? (
                  <div className="bg-emerald-50/70 border border-emerald-200 rounded-2xl p-6 space-y-3 shadow-2xs">
                    <div className="flex items-center justify-between flex-wrap gap-2">
                      <h3 className="text-sm font-black text-emerald-950 flex items-center gap-2">
                        <Building2 className="w-5 h-5 text-emerald-600" />
                        <span>NEXRA 3D Studio — Store Pickup Address</span>
                      </h3>
                      <span className="text-[10px] font-extrabold bg-emerald-600 text-white px-2.5 py-1 rounded-full">
                        Shipping ₹0 • Intra-State (Telangana)
                      </span>
                    </div>
                    <p className="text-xs text-emerald-900 font-semibold leading-relaxed">
                      Flat No - 202, Road No 10, ALEAP Industrial Area, Pragati Nagar, Hyderabad - 500090, Telangana
                    </p>
                    <p className="text-[11px] text-emerald-700">
                      Delivery address & courier charges are skipped. GST (CGST + SGST) applies on the store counter supply in Telangana.
                    </p>
                  </div>
                ) : (
                  <>
                <div className="flex items-center justify-between bg-white p-5 rounded-2xl border border-slate-200/80 shadow-2xs">
                  <h2 className="text-base sm:text-lg font-black text-slate-900 flex items-center gap-2.5">
                    <MapPin className="w-5 h-5 text-indigo-600 shrink-0" />
                    <span>Select Delivery Address</span>
                  </h2>

                  <button
                    type="button"
                    onClick={() => setShowAddAddressForm(!showAddAddressForm)}
                    className="text-xs text-indigo-600 font-extrabold hover:text-indigo-800 flex items-center gap-1.5 cursor-pointer bg-indigo-50 hover:bg-indigo-100 px-3 py-1.5 rounded-xl transition-colors"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Add New Address</span>
                  </button>
                </div>

                {/* Saved Addresses List */}
                <div className="grid grid-cols-1 gap-4">
                  {addressList.map((addr) => (
                    <label
                      key={addr.id}
                      onClick={() => setSelectedAddressId(addr.id)}
                      className={`p-5 rounded-2xl border transition-all cursor-pointer flex items-start space-x-4 ${
                        selectedAddressId === addr.id
                          ? 'border-indigo-600 bg-white ring-2 ring-indigo-500/20 shadow-md'
                          : 'border-slate-200 bg-white hover:border-slate-300 shadow-2xs'
                      }`}
                    >
                      <input
                        type="radio"
                        name="selected_address"
                        checked={selectedAddressId === addr.id}
                        onChange={() => setSelectedAddressId(addr.id)}
                        className="mt-1 text-indigo-600 focus:ring-indigo-500 w-4 h-4"
                      />
                      <div className="flex-1 text-xs space-y-1.5 min-w-0">
                        <div className="flex items-center space-x-2">
                          <span className="font-black text-slate-900 text-sm">{addr.fullName}</span>
                          <span className="bg-slate-100 text-slate-700 text-[10px] font-extrabold px-2 py-0.5 rounded-md uppercase border border-slate-200">
                            {addr.type}
                          </span>
                        </div>
                        <p className="text-slate-600 font-medium leading-relaxed">
                          {addr.streetAddress}, {addr.apartment && `${addr.apartment}, `}
                          {addr.city}, {addr.state} - <strong className="text-slate-800 font-extrabold">{addr.postalCode}</strong>
                        </p>
                        <span className="text-slate-500 font-semibold block">Phone: {addr.phone}</span>
                      </div>
                    </label>
                  ))}
                </div>

                {/* Add New Address Form */}
                {showAddAddressForm && (
                  <form onSubmit={handleSaveAddress} className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4 shadow-sm">
                    <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                      <Plus className="w-4 h-4 text-indigo-600" />
                      <span>Add New Shipping Address</span>
                    </h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <input
                        type="text"
                        placeholder="Full Name"
                        required
                        value={newFullName}
                        onChange={(e) => setNewFullName(e.target.value)}
                        className="bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs text-slate-800 font-medium focus:outline-none focus:border-indigo-600 focus:bg-white transition-all"
                      />
                      <input
                        type="text"
                        placeholder="Mobile Phone Number"
                        required
                        value={newPhone}
                        onChange={(e) => setNewPhone(e.target.value)}
                        className="bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs text-slate-800 font-medium focus:outline-none focus:border-indigo-600 focus:bg-white transition-all"
                      />
                    </div>

                    <input
                      type="text"
                      placeholder="Street Address, House/Flat No."
                      required
                      value={newStreet}
                      onChange={(e) => setNewStreet(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs text-slate-800 font-medium focus:outline-none focus:border-indigo-600 focus:bg-white transition-all"
                    />

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                      <div>
                        <input
                          type="text"
                          placeholder="PIN Code (6 digits)"
                          required
                          value={newPostalCode}
                          onChange={async (e) => {
                            const val = e.target.value;
                            setNewPostalCode(val);
                            const clean = val.replace(/\D/g, '');
                            if (clean.length === 6) {
                              const res = await lookupPincode(clean);
                              if (res) {
                                if (res.city) setNewCity(res.city);
                                if (res.state) setNewState(res.state);
                              }
                            }
                          }}
                          className="w-full bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs text-slate-800 font-medium focus:outline-none focus:border-indigo-600 focus:bg-white transition-all"
                        />
                        <span className="text-[10px] text-slate-400 mt-1 block font-medium">Auto-fetches City & State</span>
                      </div>
                      <div>
                        <input
                          type="text"
                          placeholder="City"
                          required
                          value={newCity}
                          onChange={(e) => setNewCity(e.target.value)}
                          className="w-full bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs text-slate-800 font-medium focus:outline-none focus:border-indigo-600 focus:bg-white transition-all"
                        />
                      </div>
                      <div>
                        <select
                          required
                          value={newState}
                          onChange={(e) => setNewState(e.target.value)}
                          className="w-full bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs text-slate-800 font-semibold focus:outline-none focus:border-indigo-600 focus:bg-white transition-all"
                        >
                          <option value="">Select State</option>
                          {INDIAN_STATES.map((st) => (
                            <option key={st} value={st}>{st}</option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <button
                      type="submit"
                      className="bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold text-xs px-5 py-3 rounded-xl cursor-pointer transition-colors shadow-sm"
                    >
                      Save Address & Continue
                    </button>
                  </form>
                )}
                  </>
                )}
              </div>

              {/* RIGHT COLUMN: 35-40% (col-span-5) */}
              <div className="lg:col-span-5 space-y-6 min-w-0">
                {/* Delivery Details Card (Home Delivery only; compact badge for Store Pickup) */}
                {deliveryMethod === 'HOME_DELIVERY' && (
                <div className="bg-white p-6 rounded-2xl border border-slate-200 space-y-4 shadow-sm">
                  <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                    <h3 className="text-sm font-black text-slate-900 flex items-center gap-2">
                      <Truck className="w-4 h-4 text-indigo-600" />
                      <span>Delivery Details</span>
                    </h3>
                    <span className="text-[10px] text-indigo-700 font-extrabold bg-indigo-50 border border-indigo-100 px-2.5 py-1 rounded-full">
                      Fast Delivery
                    </span>
                  </div>

                  {(!activePincode || activePincode.length !== 6) && (
                    <div className="bg-slate-50 border border-slate-200/80 rounded-xl p-4 text-xs text-slate-500 text-center font-medium">
                      Please select or add a delivery address to view courier shipping options.
                    </div>
                  )}

                  {activePincode && activePincode.length === 6 && (
                    <div className="space-y-3">
                      {shippingLoading && (
                        <div className="bg-indigo-50/70 border border-indigo-200/80 rounded-xl p-4 flex items-center justify-center space-x-3 text-xs font-bold text-indigo-700">
                          <Loader2 className="w-4 h-4 animate-spin text-indigo-600 shrink-0" />
                          <span>Checking delivery availability & shipping options...</span>
                        </div>
                      )}

                      {!shippingLoading && shippingError && (
                        <div className="bg-rose-50 border border-rose-200 rounded-xl p-4 flex items-center space-x-3 text-xs font-bold text-rose-700">
                          <AlertCircle className="w-5 h-5 text-rose-600 shrink-0" />
                          <div>
                            <span className="block font-extrabold text-rose-900">{shippingError}</span>
                            <p className="text-[11px] font-normal text-rose-600 mt-0.5">
                              {shippingError.toLowerCase().includes('not serviceable')
                                ? 'Please select another delivery address or pincode.'
                                : 'Please verify delivery details or courier configuration.'}
                            </p>
                          </div>
                        </div>
                      )}

                      {!shippingLoading && shippingEstimate && shippingEstimate.serviceable && (
                        <div className="space-y-3 text-xs">
                          <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                            <div className="flex items-center space-x-1.5 text-emerald-700 font-extrabold text-xs">
                              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                              <span>
                                Delivery Available {shippingEstimate.city ? `to ${shippingEstimate.city}, ${shippingEstimate.state}` : `(PIN: ${activePincode})`}
                              </span>
                            </div>
                            {shippingEstimate.codAvailable && (
                              <span className="bg-emerald-100 text-emerald-800 text-[10px] font-bold px-2 py-0.5 rounded-md">
                                COD Available
                              </span>
                            )}
                          </div>

                          {/* Shipping Options Selector */}
                          <div className="space-y-2">
                            {shippingEstimate?.hasMissingWeightOrDims && (
                              <div className="bg-amber-50 border border-amber-200/80 rounded-xl p-3 flex items-start space-x-2 text-[11px] text-amber-800">
                                <Info className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                                <div className="leading-tight">
                                  <span className="font-extrabold block text-amber-900">Standard Parcel Rate (0.5 kg)</span>
                                  <span className="text-[10px] text-amber-700 font-medium">Item weight & dimensions estimated using standard 0.5 kg defaults.</span>
                                </div>
                              </div>
                            )}

                            <div className="flex items-center justify-between pt-1">
                              <span className="text-[11px] font-extrabold text-slate-800 uppercase tracking-wider">
                                Select Shipping Option
                              </span>
                              <span className="text-[10px] text-slate-400 font-medium">Standard & Express</span>
                            </div>

                            <div className="space-y-2">
                              {availableShippingOptions.map((opt: any) => (
                                <label
                                  key={opt.id}
                                  onClick={() => setSelectedShippingOptionId(opt.id)}
                                  className={`p-3.5 rounded-xl border transition-all cursor-pointer flex items-center justify-between ${
                                    selectedShippingOptionId === opt.id
                                      ? 'border-indigo-600 bg-indigo-50/50 ring-2 ring-indigo-500/20'
                                      : 'border-slate-200 bg-white hover:bg-slate-50'
                                  }`}
                                >
                                  <div className="flex items-center space-x-3">
                                    <input
                                      type="radio"
                                      name="checkout_shipping_option"
                                      checked={selectedShippingOptionId === opt.id}
                                      onChange={() => setSelectedShippingOptionId(opt.id)}
                                      className="text-indigo-600 focus:ring-indigo-500 w-4 h-4"
                                    />
                                    <div>
                                      <span className="font-extrabold text-slate-900 text-xs block">{opt.name}</span>
                                      <span className="text-[10px] text-slate-500 font-medium">{opt.description || opt.etaText}</span>
                                    </div>
                                  </div>
                                  <div className="text-right shrink-0">
                                    <span className="font-black text-slate-900 text-xs block">
                                      {opt.charge === 0 ? <span className="text-emerald-600 font-black">FREE</span> : `₹${opt.charge}`}
                                    </span>
                                    <span className="text-[10px] font-semibold text-slate-500">{opt.etaText}</span>
                                  </div>
                                </label>
                              ))}
                            </div>
                          </div>
                        </div>
                      )}

                      {/* Optional B2B / GST Tax Invoice Details */}
                      <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3.5 space-y-2.5">
                        <label className="flex items-center gap-2 text-xs font-bold text-slate-800 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={isB2bBilling}
                            onChange={(e) => {
                              setIsB2bBilling(e.target.checked);
                              setBillingGstinStatus(null);
                            }}
                            className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                          />
                          <span>Need a GST Tax Invoice for Business (B2B)?</span>
                        </label>
                        {isB2bBilling && (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                            <div>
                              <label className="block text-[10px] font-bold text-slate-600 mb-1">Business Legal Name</label>
                              <input
                                value={billingLegalName}
                                onChange={(e) => setBillingLegalName(e.target.value)}
                                placeholder="Registered company name"
                                className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 bg-white"
                              />
                            </div>
                            <div>
                              <label className="block text-[10px] font-bold text-slate-600 mb-1">Customer GSTIN (15 chars)</label>
                              <div className="flex gap-1.5">
                                <input
                                  value={billingGstin}
                                  maxLength={15}
                                  onChange={(e) => {
                                    setBillingGstin(e.target.value.toUpperCase());
                                    setBillingGstinStatus(null);
                                  }}
                                  placeholder="e.g. 36ABCDE1234F1Z5"
                                  className="flex-1 px-3 py-2 text-xs font-mono rounded-xl border border-slate-300 bg-white"
                                />
                                <button
                                  type="button"
                                  onClick={async () => {
                                    if (!billingGstin.trim()) return;
                                    try {
                                      const res = await fetch('/api/gst/validate-gstin', {
                                        method: 'POST',
                                        headers: { 'Content-Type': 'application/json' },
                                        body: JSON.stringify({ gstin: billingGstin.trim() })
                                      });
                                      const data = await res.json();
                                      setBillingGstinStatus(
                                        data.valid
                                          ? { valid: true, msg: `Verified: ${data.stateName} (${data.stateCode})` }
                                          : { valid: false, msg: data.error || 'Invalid GSTIN' }
                                      );
                                    } catch {
                                      setBillingGstinStatus({ valid: false, msg: 'Could not verify GSTIN.' });
                                    }
                                  }}
                                  className="px-2.5 py-2 rounded-xl bg-slate-900 text-white text-[10px] font-bold cursor-pointer shrink-0"
                                >
                                  Verify
                                </button>
                              </div>
                              {billingGstinStatus && (
                                <p className={`text-[10px] mt-1 font-semibold ${billingGstinStatus.valid ? 'text-emerald-700' : 'text-red-600'}`}>
                                  {billingGstinStatus.msg}
                                </p>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
                )}

                {/* Promo Code / Coupon Box */}
                <div className="bg-white p-6 rounded-2xl border border-slate-200 space-y-3 text-xs shadow-sm">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center space-x-2 font-black text-slate-900 text-xs">
                      <Tag className="w-4 h-4 text-indigo-600" />
                      <span>Apply Promo Code / Coupon</span>
                    </div>
                    {appliedCoupon && (
                      <span className="text-[10px] bg-emerald-100 text-emerald-800 font-extrabold px-2.5 py-0.5 rounded-full">
                        APPLIED
                      </span>
                    )}
                  </div>

                  {appliedCoupon ? (
                    <div className="bg-emerald-50 border border-emerald-200 p-3.5 rounded-xl flex items-center justify-between text-xs">
                      <div className="flex items-center space-x-2.5">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                        <div>
                          <span className="font-mono font-black text-emerald-950 text-sm block">{appliedCoupon.code}</span>
                          <span className="text-[11px] text-emerald-700 font-semibold">Saved ₹{discountAmount} on this order</span>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          if (onRemoveCoupon) onRemoveCoupon();
                          setCouponFeedback(null);
                        }}
                        className="text-rose-600 hover:text-rose-800 text-xs font-extrabold cursor-pointer hover:underline px-2 py-1"
                      >
                        Remove
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <form
                        onSubmit={async (e) => {
                          e.preventDefault();
                          if (!couponCodeInput.trim()) return;
                          setIsApplyingCoupon(true);
                          setCouponFeedback(null);
                          try {
                            if (onApplyCoupon) {
                              const res = await onApplyCoupon(couponCodeInput.trim());
                              if (res.success) {
                                setCouponFeedback({ type: 'success', text: res.message });
                                setCouponCodeInput('');
                              } else {
                                setCouponFeedback({ type: 'error', text: res.message });
                              }
                            } else {
                              setCouponFeedback({ type: 'error', text: 'Coupon service unavailable' });
                            }
                          } catch {
                            setCouponFeedback({ type: 'error', text: 'Error applying coupon' });
                          } finally {
                            setIsApplyingCoupon(false);
                          }
                        }}
                        className="flex gap-2"
                      >
                        <input
                          type="text"
                          placeholder="Enter promo code (e.g. FESTIVE20)"
                          value={couponCodeInput}
                          onChange={(e) => setCouponCodeInput(e.target.value)}
                          className="flex-1 bg-slate-50 border border-slate-200 text-slate-900 text-xs rounded-xl px-3.5 py-2.5 uppercase font-mono font-extrabold focus:outline-none focus:border-indigo-600 focus:bg-white transition-all"
                        />
                        <button
                          type="submit"
                          disabled={isApplyingCoupon || !couponCodeInput.trim()}
                          className="bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold text-xs px-5 py-2.5 rounded-xl transition-colors cursor-pointer disabled:opacity-50 shrink-0"
                        >
                          {isApplyingCoupon ? 'Applying...' : 'Apply'}
                        </button>
                      </form>

                      {couponFeedback && (
                        <p className={`text-[11px] font-bold ${couponFeedback.type === 'success' ? 'text-emerald-600' : 'text-rose-600'}`}>
                          {couponFeedback.text}
                        </p>
                      )}
                    </div>
                  )}
                </div>

                {/* Order Summary Breakdown Box (Authoritative GST Breakdown) */}
                <div className="bg-white p-6 rounded-2xl border border-slate-200 space-y-2.5 text-xs shadow-sm">
                  <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                    <h4 className="font-extrabold text-slate-900 text-xs uppercase tracking-wider">
                      Order & GST Summary
                    </h4>
                    <span className="text-[10px] font-bold text-indigo-700 bg-indigo-50 border border-indigo-100 px-2 py-0.5 rounded">
                      {gstMode === 'INCLUSIVE' ? 'GST Inclusive' : 'GST Exclusive'}
                    </span>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <span>Product Subtotal</span>
                    <span className="font-bold text-slate-800">₹{subtotal.toLocaleString('en-IN')}</span>
                  </div>
                  {effectiveDiscount > 0 && (
                    <div className="flex justify-between text-emerald-600 font-bold">
                      <span>Discount {appliedCoupon ? `(${appliedCoupon.code})` : ''}</span>
                      <span>-₹{effectiveDiscount.toLocaleString('en-IN')}</span>
                    </div>
                  )}
                  <div className="flex justify-between text-slate-600 items-center">
                    <span className="flex items-center gap-1.5">
                      <span>Delivery Charges</span>
                      <span className="text-[10px] text-indigo-600 font-bold bg-indigo-50 px-2 py-0.5 rounded truncate max-w-[140px]">
                        {deliveryMethod === 'STORE_PICKUP' ? 'Store Pickup' : (selectedShippingOption?.name || 'Delhivery')}
                      </span>
                    </span>
                    <span className="font-black text-slate-900">
                      {deliveryMethod === 'STORE_PICKUP' ? (
                        <span className="text-emerald-600 font-black">₹0</span>
                      ) : shippingLoading ? (
                        <span className="text-slate-400 italic font-medium">Calculating...</span>
                      ) : shippingError ? (
                        <span className="text-rose-600 font-bold">Unserviceable</span>
                      ) : shippingFee === 0 ? (
                        <span className="text-emerald-600 uppercase font-black">₹0</span>
                      ) : (
                        `₹${shippingFee.toLocaleString('en-IN')}`
                      )}
                    </span>
                  </div>
                  <div className="flex justify-between text-slate-600 border-t border-slate-100 pt-2">
                    <span>Taxable Amount</span>
                    <span className="font-bold text-slate-800">₹{taxableAmount.toLocaleString('en-IN')}</span>
                  </div>
                  <div className="flex justify-between text-[11px] text-slate-500">
                    <span>Place of Supply</span>
                    <span className="font-semibold text-slate-700">
                      {placeOfSupplyState} ({igstAmount > 0 ? 'Inter-State IGST' : `Intra-State • ${supplierState}`})
                    </span>
                  </div>
                  {igstAmount > 0 ? (
                    <div className="flex justify-between text-slate-600">
                      <span>IGST</span>
                      <span className="font-bold text-slate-800">₹{igstAmount.toLocaleString('en-IN')}</span>
                    </div>
                  ) : (
                    <>
                      <div className="flex justify-between text-slate-600">
                        <span>CGST</span>
                        <span className="font-bold text-slate-800">₹{cgstAmount.toLocaleString('en-IN')}</span>
                      </div>
                      <div className="flex justify-between text-slate-600">
                        <span>SGST</span>
                        <span className="font-bold text-slate-800">₹{sgstAmount.toLocaleString('en-IN')}</span>
                      </div>
                    </>
                  )}
                  {deliveryGstAmount > 0 && (
                    <div className="flex justify-between text-[11px] text-slate-500">
                      <span>GST on Delivery (incl. above)</span>
                      <span className="font-semibold">₹{deliveryGstAmount.toLocaleString('en-IN')}</span>
                    </div>
                  )}
                  <div className="flex justify-between text-slate-700 font-bold">
                    <span>Total GST</span>
                    <span>₹{tax.toLocaleString('en-IN')}</span>
                  </div>
                  <div className="pt-3 border-t border-slate-200 flex justify-between items-center text-sm font-black text-slate-900">
                    <span>Final Payable Amount</span>
                    <span className="text-indigo-600 text-lg">₹{grandTotal.toLocaleString('en-IN')}</span>
                  </div>
                </div>

                {/* Continue to Payment Button */}
                <button
                  disabled={deliveryMethod === 'HOME_DELIVERY' && ((!selectedAddressId && !showAddAddressForm) || shippingLoading || Boolean(shippingError) || (activePincode.length === 6 && !shippingEstimate?.serviceable))}
                  onClick={() => setStep('payment')}
                  className="w-full bg-indigo-600 hover:bg-indigo-700 text-white font-black text-base py-4 rounded-2xl flex items-center justify-center space-x-2 transition-all shadow-md cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <span>Continue to Payment</span>
                  <ArrowRight className="w-5 h-5" />
                </button>
              </div>
            </div>
          )}

          {/* STEP 2: PAYMENT METHOD CHOICE */}
          {step === 'payment' && (
            <div className="max-w-2xl mx-auto bg-white p-8 rounded-3xl border border-slate-200 shadow-sm space-y-6">
              <h3 className="text-base font-black text-slate-900">Select Payment Method</h3>

              <div className="space-y-4">
                {/* Cashfree Online Option */}
                <label
                  onClick={() => setPaymentMethod('CASHFREE')}
                  className={`p-5 rounded-2xl border transition-all cursor-pointer flex items-center justify-between ${
                    paymentMethod === 'CASHFREE'
                      ? 'border-indigo-600 bg-indigo-50/50 ring-2 ring-indigo-500/20 shadow-xs'
                      : 'border-slate-200 bg-white hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-center space-x-4">
                    <input
                      type="radio"
                      name="payment_choice"
                      checked={paymentMethod === 'CASHFREE'}
                      onChange={() => setPaymentMethod('CASHFREE')}
                      className="text-indigo-600 focus:ring-indigo-500 w-4 h-4"
                    />
                    <div className="flex items-center space-x-3">
                      <div className="w-10 h-10 rounded-xl bg-emerald-600 text-white flex items-center justify-center font-black text-xs shrink-0 shadow-xs">
                        CF
                      </div>
                      <div>
                        <span className="font-black text-slate-900 text-sm block">
                          Cashfree Online Payment (UPI, Cards, NetBanking)
                        </span>
                        <span className="text-xs text-slate-500 font-medium">
                          Instant verification & 100% money back guarantee
                        </span>
                      </div>
                    </div>
                  </div>
                  <span className="bg-emerald-100 text-emerald-800 text-[10px] font-black px-2.5 py-1 rounded-md">
                    RECOMMENDED
                  </span>
                </label>

                {/* Cash on Delivery Option */}
                <label
                  onClick={() => setPaymentMethod('COD')}
                  className={`p-5 rounded-2xl border transition-all cursor-pointer flex items-center justify-between ${
                    paymentMethod === 'COD'
                      ? 'border-indigo-600 bg-indigo-50/50 ring-2 ring-indigo-500/20 shadow-xs'
                      : 'border-slate-200 bg-white hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-center space-x-4">
                    <input
                      type="radio"
                      name="payment_choice"
                      checked={paymentMethod === 'COD'}
                      onChange={() => setPaymentMethod('COD')}
                      className="text-indigo-600 focus:ring-indigo-500 w-4 h-4"
                    />
                    <div className="flex items-center space-x-3">
                      <Building2 className="w-7 h-7 text-slate-700 shrink-0" />
                      <div>
                        <span className="font-extrabold text-slate-900 text-sm block">Cash on Delivery (COD)</span>
                        <span className="text-xs text-slate-500 font-medium">Pay cash upon parcel arrival</span>
                      </div>
                    </div>
                  </div>
                </label>
              </div>

              <div className="flex space-x-4 pt-2">
                <button
                  onClick={() => setStep('address')}
                  className="w-1/3 bg-slate-100 hover:bg-slate-200 text-slate-700 font-extrabold text-xs py-4 rounded-2xl transition-colors cursor-pointer"
                >
                  Back
                </button>
                <button
                  onClick={handleExecuteCheckout}
                  disabled={isProcessingOrder}
                  className="w-2/3 bg-emerald-600 hover:bg-emerald-700 text-white font-black text-sm py-4 rounded-2xl flex items-center justify-center space-x-2 transition-all shadow-md cursor-pointer disabled:opacity-50"
                >
                  {isProcessingOrder ? (
                    <>
                      <Loader2 className="w-5 h-5 animate-spin" />
                      <span>
                        {isVerifyingPayment
                          ? 'Confirming Payment & Order Status...'
                          : paymentMethod !== 'COD'
                          ? 'Opening Cashfree Gateway...'
                          : 'Confirming Order...'}
                      </span>
                    </>
                  ) : (
                    <>
                      <ShieldCheck className="w-5 h-5" />
                      <span>
                        {paymentMethod !== 'COD' ? 'Launch Cashfree Gateway' : 'Confirm Order (COD)'}
                      </span>
                    </>
                  )}
                </button>
              </div>
            </div>
          )}

          {/* STEP 3: CASHFREE SIMULATION POPUP */}
          {step === 'cashfree_modal' && (
            <div className="max-w-xl mx-auto bg-white p-8 rounded-3xl border border-slate-200 shadow-md space-y-6 text-center">
              <div className="bg-emerald-700 text-white p-6 rounded-2xl shadow-lg space-y-3">
                <div className="w-12 h-12 bg-white text-emerald-700 font-black rounded-xl flex items-center justify-center text-lg mx-auto shadow-md">
                  CF
                </div>
                <h3 className="text-xl font-black">Cashfree Payment Gateway</h3>
                <p className="text-emerald-100 text-xs font-medium">
                  Cashfree Test Checkout • Order Amount: <strong className="text-white font-bold">₹{Number(grandTotal || 0).toLocaleString('en-IN')}</strong>
                </p>
              </div>

              <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 text-left space-y-2 text-xs font-medium">
                <div className="flex justify-between">
                  <span className="text-slate-500">Merchant:</span>
                  <span className="font-bold text-slate-800">NEXRA 3D Store</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Gateway Mode:</span>
                  <span className="font-mono text-slate-800 font-bold">
                    {cashfreeOrderDetails?.environment || 'SANDBOX'}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Supported Methods:</span>
                  <span className="text-slate-800 font-semibold">Google Pay, PhonePe, UPI QR, Cards, NetBanking</span>
                </div>
              </div>

              <div className="space-y-3">
                <button
                  onClick={handleSimulateCashfreeSuccess}
                  disabled={isProcessingOrder}
                  className="w-full bg-emerald-600 hover:bg-emerald-700 text-white font-black text-sm py-4 rounded-2xl flex items-center justify-center space-x-2 transition-all shadow-md cursor-pointer disabled:opacity-50"
                >
                  {isProcessingOrder ? (
                    <span>Verifying Payment & Creating Order...</span>
                  ) : (
                    <>
                      <CheckCircle2 className="w-5 h-5" />
                      <span>Simulate Successful Cashfree Payment</span>
                    </>
                  )}
                </button>

                <button
                  onClick={() => handleSimulateCashfreeFailure('Payment declined by issuing bank')}
                  disabled={isProcessingOrder}
                  className="w-full bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-bold text-xs py-3 rounded-xl transition-all cursor-pointer disabled:opacity-50"
                >
                  Simulate Payment Failure
                </button>

                <button
                  onClick={() => handleSimulateCashfreeFailure('Payment cancelled by user')}
                  className="text-xs text-slate-500 hover:text-slate-800 underline font-bold block mx-auto pt-1 cursor-pointer"
                >
                  Cancel Payment
                </button>
              </div>
            </div>
          )}

          {/* STEP 4: SUCCESS RECEIPT */}
          {step === 'success' && createdOrder && (
            <div className="max-w-xl mx-auto bg-white p-8 rounded-3xl border border-slate-200 shadow-md text-center space-y-6">
              <div className="w-16 h-16 bg-emerald-100 text-emerald-600 rounded-full flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-10 h-10" />
              </div>

              <div>
                <h3 className="text-2xl font-black text-slate-900">Order Placed Successfully!</h3>
                <p className="text-xs text-slate-500 mt-1.5 font-medium">
                  Order Number: <strong className="text-indigo-600 font-mono font-bold">{createdOrder.orderNumber}</strong>
                </p>
              </div>

              <div className="bg-slate-50 rounded-2xl p-5 border border-slate-200/80 text-left text-xs space-y-2.5 font-medium">
                <div className="flex justify-between">
                  <span className="text-slate-500">Estimated Delivery:</span>
                  <span className="font-bold text-emerald-600">{createdOrder.estimatedDeliveryDate}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Courier Partner:</span>
                  <span className="font-bold text-slate-800">{createdOrder.courierName}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Tracking Number:</span>
                  <span className="font-mono font-bold text-slate-800">{createdOrder.trackingNumber}</span>
                </div>
              </div>

              <button
                onClick={onClose}
                className="w-full bg-slate-900 hover:bg-indigo-600 text-white font-black text-sm py-4 rounded-2xl transition-colors cursor-pointer shadow-sm"
              >
                Done
              </button>
            </div>
          )}

          {/* SECURITY FOOTER */}
          <footer className="pt-8 pb-4 text-center border-t border-slate-200/80 text-xs text-slate-400 font-medium flex items-center justify-center space-x-2">
            <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0" />
            <span>Your data and payment details are protected with bank-level 256-bit SSL encryption.</span>
          </footer>
        </div>
      </main>
    </div>
  );
};
