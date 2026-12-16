import React, { useState, useEffect, useRef, useCallback, Suspense, lazy } from 'react';
import { Navbar } from './components/Navbar';
import { HeroBanner } from './components/HeroBanner';
import { HomeSEOSections } from './components/HomeSEOSections';
import { Footer } from './components/Footer';
import { WhatsAppFloatingButton } from './components/WhatsAppFloatingButton';
import { CookieConsentBanner } from './components/CookieConsentBanner';
import { ErrorBoundary } from './components/ErrorBoundary';
import { isSupabaseConfigured, ensureSupabaseConfig } from './lib/supabaseConfig';
import { ShieldCheck, ArrowRight } from 'lucide-react';
import { apiFetch, getStoredToken, getStoredUser, clearStoredAuth, setStoredAuth } from './lib/api';
import {
  Product,
  Category,
  User,
  CartItem,
  Address,
  Coupon,
  Order,
  EmailNotification,
  ProductFilterState,
  Service
} from './types';
import { useSEO } from './hooks/useSEO';

// Code Splitting: Lazy loaded pages and major views (loaded on route navigation)
const ProductGrid = lazy(() => import('./components/ProductGrid').then((m) => ({ default: m.ProductGrid })));
const AerospacePage = lazy(() => import('./components/AerospacePage').then((m) => ({ default: m.AerospacePage })));
const ServicesPage = lazy(() => import('./components/ServicesPage').then((m) => ({ default: m.ServicesPage })));
const ServiceDetailPage = lazy(() => import('./components/ServiceDetailPage').then((m) => ({ default: m.ServiceDetailPage })));
const CustomOrdersShowcasePage = lazy(() => import('./components/CustomOrdersShowcasePage').then((m) => ({ default: m.CustomOrdersShowcasePage })));
const AboutPage = lazy(() => import('./components/AboutPage').then((m) => ({ default: m.AboutPage })));
const ContactPage = lazy(() => import('./components/ContactPage').then((m) => ({ default: m.ContactPage })));
const PrivacyPolicyPage = lazy(() => import('./components/PrivacyPolicyPage').then((m) => ({ default: m.PrivacyPolicyPage })));
const LoginPage = lazy(() => import('./components/LoginPage').then((m) => ({ default: m.LoginPage })));
const RegisterPage = lazy(() => import('./components/RegisterPage').then((m) => ({ default: m.RegisterPage })));
const ForgotPasswordPage = lazy(() => import('./components/ForgotPasswordPage').then((m) => ({ default: m.ForgotPasswordPage })));
const ResetPasswordPage = lazy(() => import('./components/ResetPasswordPage').then((m) => ({ default: m.ResetPasswordPage })));
const AccountDashboard = lazy(() => import('./components/AccountDashboard').then((m) => ({ default: m.AccountDashboard })));
const UnauthorizedPage = lazy(() => import('./components/UnauthorizedPage').then((m) => ({ default: m.UnauthorizedPage })));
const CartPage = lazy(() => import('./components/CartPage').then((m) => ({ default: m.CartPage })));
const WishlistPage = lazy(() => import('./components/WishlistPage').then((m) => ({ default: m.WishlistPage })));
const AdminLoginPage = lazy(() => import('./components/AdminLoginPage').then((m) => ({ default: m.AdminLoginPage })));
const CustomOrderPayPage = lazy(() => import('./components/CustomOrderPayPage').then((m) => ({ default: m.CustomOrderPayPage })));

// Code Splitting: Admin Dashboard (240KB+ component lazy-loaded strictly on admin launch)
const AdminDashboard = lazy(() => import('./components/AdminDashboard').then((m) => ({ default: m.AdminDashboard })));

// Code Splitting: Lazy loaded Modals & Drawers (loaded on demand only when opened)
const ProductDetailsModal = lazy(() => import('./components/ProductDetailsModal').then((m) => ({ default: m.ProductDetailsModal })));
const CartDrawer = lazy(() => import('./components/CartDrawer').then((m) => ({ default: m.CartDrawer })));
const CheckoutModal = lazy(() => import('./components/CheckoutModal').then((m) => ({ default: m.CheckoutModal })));
const OrderTrackingModal = lazy(() => import('./components/OrderTrackingModal').then((m) => ({ default: m.OrderTrackingModal })));
const WishlistModal = lazy(() => import('./components/WishlistModal').then((m) => ({ default: m.WishlistModal })));
const UserProfileModal = lazy(() => import('./components/UserProfileModal').then((m) => ({ default: m.UserProfileModal })));
const AuthModal = lazy(() => import('./components/AuthModal').then((m) => ({ default: m.AuthModal })));
const EmailInboxModal = lazy(() => import('./components/EmailInboxModal').then((m) => ({ default: m.EmailInboxModal })));
const QuoteRequestModal = lazy(() => import('./components/QuoteRequestModal').then((m) => ({ default: m.QuoteRequestModal })));
const InstagramPopup = lazy(() => import('./components/InstagramPopup').then((m) => ({ default: m.InstagramPopup })));

// Suspense Loading Fallbacks
const PageLoadingFallback: React.FC = () => (
  <div className="min-h-[50vh] flex flex-col items-center justify-center p-8 w-full">
    <div className="w-8 h-8 border-3 border-amber-600 border-t-transparent rounded-full animate-spin mb-3" />
    <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Loading...</span>
  </div>
);

const ModalLoadingFallback: React.FC = () => (
  <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
    <div className="bg-slate-900 border border-slate-700 rounded-2xl px-5 py-4 shadow-2xl flex items-center space-x-3 text-white">
      <div className="w-5 h-5 border-2 border-amber-500 border-t-transparent rounded-full animate-spin" />
      <span className="text-xs font-semibold text-slate-300">Loading...</span>
    </div>
  </div>
);

type ViewType =
  | 'home'
  | 'shop'
  | 'aerospace'
  | 'services'
  | 'service-detail'
  | 'custom-orders'
  | 'about'
  | 'contact'
  | 'privacy-policy'
  | 'login'
  | 'register'
  | 'forgot-password'
  | 'reset-password'
  | 'account'
  | 'unauthorized'
  | 'cart'
  | 'wishlist'
  | 'custom-pay'
  | 'admin';

const VIEW_METADATA: Record<ViewType, { title: string; description: string }> = {
  home: {
    title: '3D Printing & Custom 3D Printing Services in India | NEXRA 3D',
    description: 'Custom 3D printing services, personalized photo lithophane lamps, customized gifts, divine idols, and precision 3D printed products in India | NEXRA 3D'
  },
  shop: {
    title: '3D Printed Products & Custom Gifts | NEXRA 3D',
    description: 'Browse our complete catalog of personalized lithophane lamps, customized gifts, divine idols, home decor, and anime collectibles.'
  },
  aerospace: {
    title: 'Custom 3D Printing & Prototyping Solutions | NEXRA 3D',
    description: 'Custom 3D printing, lightweight high-performance polymers, and precision rapid prototyping engineered for demanding applications.'
  },
  services: {
    title: 'Custom 3D Printing Services in India | NEXRA 3D',
    description: 'End-to-end 3D printing, custom design personalization, photo lithophane carving, and on-demand rapid prototyping services across India.'
  },
  'service-detail': {
    title: 'Custom 3D Printing Solutions | NEXRA 3D',
    description: 'Explore custom 3D printing and personalized manufacturing solutions tailored for high precision creations.'
  },
  'custom-orders': {
    title: 'Custom 3D Printing Showcase & Portfolio | NEXRA 3D',
    description: 'Explore completed bespoke 3D-printed creations crafted by NEXRA 3D, including lithophanes, engineering prototypes, and verified customer reviews.'
  },
  about: {
    title: 'About Us | NEXRA 3D',
    description: 'Discover NEXRA 3D - creating handcrafted, precision personalized 3D printed lamps, gifts, and decor across India.'
  },
  contact: {
    title: 'Contact Us | NEXRA 3D',
    description: 'Get in touch with NEXRA 3D for personalized gifts, custom printing orders, and customer support.'
  },
  'privacy-policy': {
    title: 'Privacy Policy | NEXRA 3D',
    description: 'Learn how NEXRA 3D protects your privacy, personal data, CAD files, and intellectual property.'
  },
  login: {
    title: 'Customer Login | NEXRA 3D',
    description: 'Sign in to your NEXRA 3D customer account to track orders, manage custom quotes, and view saved items.'
  },
  register: {
    title: 'Create Account | NEXRA 3D',
    description: 'Join NEXRA 3D for personalized custom 3D printing quotes, instant order tracking, and exclusive discounts.'
  },
  'forgot-password': {
    title: 'Forgot Password | NEXRA 3D',
    description: 'Recover and reset your NEXRA 3D account password securely.'
  },
  'reset-password': {
    title: 'Reset Password | NEXRA 3D',
    description: 'Set a new secure password for your NEXRA 3D account.'
  },
  account: {
    title: 'My Account | NEXRA 3D',
    description: 'Manage your profile, shipping addresses, live order history, and account settings.'
  },
  unauthorized: {
    title: 'Access Denied | NEXRA 3D',
    description: 'You do not have permission to view this restricted page.'
  },
  cart: {
    title: 'Shopping Cart | NEXRA 3D',
    description: 'Review your selected custom lamps, gifts, and 3D printed products, and proceed to secure checkout.'
  },
  wishlist: {
    title: 'My Wishlist | NEXRA 3D',
    description: 'View and manage your saved custom 3D printed creations and favorite products.'
  },
  'custom-pay': {
    title: 'Custom Order Payment | NEXRA 3D',
    description: 'Complete your custom 3D printing order payment securely via Cashfree.'
  },
  admin: {
    title: 'Admin Portal | NEXRA 3D',
    description: 'NEXRA 3D store administration, catalog management, customer orders, and live shipping analytics.'
  }
};

const viewToPathMap: Record<ViewType, string> = {
  home: '/',
  shop: '/shop',
  aerospace: '/aerospace',
  services: '/services',
  'service-detail': '/services',
  'custom-orders': '/custom-orders',
  about: '/about',
  contact: '/contact',
  'privacy-policy': '/privacy-policy',
  login: '/login',
  register: '/register',
  'forgot-password': '/forgot-password',
  'reset-password': '/reset-password',
  account: '/account',
  unauthorized: '/unauthorized',
  cart: '/cart',
  wishlist: '/wishlist',
  'custom-pay': '/custom-pay',
  admin: '/admin'
};

const getPathForView = (view: ViewType): string => {
  return viewToPathMap[view] || '/';
};

const getViewFromPath = (pathname: string, hash: string = ''): ViewType => {
  if (hash.includes('type=recovery') || hash.includes('type=recovery_token')) {
    return 'reset-password';
  }
  const cleanPath = pathname.toLowerCase().trim().replace(/\/$/, '') || '/';

  if (cleanPath === '/admin') return 'admin';
  if (cleanPath === '/shop') return 'shop';
  if (cleanPath.startsWith('/custom-pay/')) return 'custom-pay';
  if (cleanPath === '/custom-orders' || cleanPath === '/customorders' || cleanPath.startsWith('/custom-orders/')) return 'custom-orders';
  if (cleanPath === '/aerospace') return 'aerospace';
  if (cleanPath === '/services') return 'services';
  if (cleanPath === '/about') return 'about';
  if (cleanPath === '/contact') return 'contact';
  if (cleanPath === '/privacy-policy' || cleanPath === '/privacy') return 'privacy-policy';
  if (cleanPath === '/login') return 'login';
  if (cleanPath === '/register') return 'register';
  if (cleanPath === '/forgot-password') return 'forgot-password';
  if (cleanPath === '/reset-password') return 'reset-password';
  if (cleanPath === '/account') return 'account';
  if (cleanPath === '/unauthorized') return 'unauthorized';
  if (cleanPath === '/cart') return 'cart';
  if (cleanPath === '/wishlist') return 'wishlist';

  return 'home';
};

export default function App() {
  // Navigation / View Router State (persisted across refreshes and deep link URLs)
  const [currentView, setCurrentView] = useState<ViewType>(() =>
    getViewFromPath(window.location.pathname, window.location.hash)
  );
  const [accountSubSection, setAccountSubSection] = useState<'overview' | 'profile' | 'password' | 'orders' | 'wishlist' | 'addresses' | 'privacy'>('overview');


  // Synchronous cache retrieval for instant frame-0 rendering
  const getInitialCachedProducts = (): Product[] => {
    try {
      if (typeof window === 'undefined') return [];
      const cached = sessionStorage.getItem('nexra_default_products');
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {}
    return [];
  };

  const initialProducts = getInitialCachedProducts();

  // Global App State
  const [user, setUser] = useState<User | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [products, setProducts] = useState<Product[]>(initialProducts);
  const [allProducts, setAllProducts] = useState<Product[]>(initialProducts);
  const [services, setServices] = useState<Service[]>([]);
  const [selectedService, setSelectedService] = useState<Service | null>(null);

  const [cartData, setCartData] = useState<any>(null);
  const [cartItems, setCartItems] = useState<CartItem[]>([]);
  const [isCartLoading, setIsCartLoading] = useState(false);
  const [wishlistData, setWishlistData] = useState<any>(null);
  const [wishlistProductIds, setWishlistProductIds] = useState<string[]>([]);
  const [isWishlistLoading, setIsWishlistLoading] = useState(false);
  const [savedAddresses, setSavedAddresses] = useState<Address[]>([]);
  const [userOrders, setUserOrders] = useState<Order[]>([]);
  const [coupons, setCoupons] = useState<Coupon[]>([]);
  const [emails, setEmails] = useState<EmailNotification[]>([]);

  // Loading States
  const [isProductsLoading, setIsProductsLoading] = useState(initialProducts.length === 0);

  // Client-side cache for instant filter switching & revalidation
  const productCacheRef = useRef<Map<string, { data: Product[]; timestamp: number }>>(new Map());

  // Invalidation function to wipe client caches when product mutations occur
  const invalidateClientProductCache = useCallback(() => {
    productCacheRef.current.clear();
    try {
      sessionStorage.removeItem('nexra_default_products');
    } catch {}
  }, []);

  // Serialization queue for cart mutations to prevent race conditions during rapid clicks
  const cartMutationQueueRef = useRef<Promise<any>>(Promise.resolve());

  // Resilient mutation queue runner: catches prior errors to avoid stalling subsequent mutations
  const enqueueCartMutation = useCallback(<T,>(mutationFn: () => Promise<T>): Promise<T> => {
    return new Promise<T>((resolve, reject) => {
      cartMutationQueueRef.current = cartMutationQueueRef.current
        .catch(() => {
          // Absorb error from earlier rejected task so subsequent user mutations execute normally
        })
        .then(async () => {
          try {
            const res = await mutationFn();
            resolve(res);
          } catch (err) {
            reject(err);
          }
        });
    });
  }, []);

  // Filter State
  const [filters, setFilters] = useState<ProductFilterState>(() => {
    if (typeof window === 'undefined') {
      return { sortBy: 'popular', inStockOnly: false, onSaleOnly: false };
    }
    const params = new URLSearchParams(window.location.search);
    const catParam = params.get('category');
    const subcatParam = params.get('subcategory');
    const searchParam = params.get('search') || params.get('q');
    return {
      categoryId: catParam || undefined,
      subcategoryId: subcatParam || undefined,
      searchQuery: searchParam || '',
      sortBy: 'popular',
      inStockOnly: false,
      onSaleOnly: false
    };
  });

  // Modal / Drawer Toggles
  const [isInstagramPopupOpen, setIsInstagramPopupOpen] = useState(true);
  const [isCartOpen, setIsCartOpen] = useState(false);
  const [isCheckoutOpen, setIsCheckoutOpen] = useState(false);
  const [isAuthOpen, setIsAuthOpen] = useState(false);
  const [isWishlistOpen, setIsWishlistOpen] = useState(false);
  const [isProfileOpen, setIsProfileOpen] = useState(false);
  const [isAdminOpen, setIsAdminOpen] = useState(false);
  const [isEmailInboxOpen, setIsEmailInboxOpen] = useState(false);

  // Quote Modal State
  const [isQuoteModalOpen, setIsQuoteModalOpen] = useState(false);
  const [quoteService, setQuoteService] = useState<Service | null>(null);

  // Selected Item Details Modals
  const [quickViewProduct, setQuickViewProduct] = useState<Product | null>(null);
  const [trackingOrder, setTrackingOrder] = useState<Order | null>(null);

  // Dynamic Page Title & SEO synchronization for all views & active items
  const activeMeta = VIEW_METADATA[currentView] || VIEW_METADATA.home;
  const isPrivateView = ['admin', 'cart', 'wishlist', 'account', 'custom-pay', 'login', 'register', 'forgot-password', 'reset-password', 'unauthorized'].includes(currentView);

  // Category-specific SEO when on shop page
  const selectedCat = (currentView === 'shop' && filters.categoryId)
    ? categories.find((c) => c.id === filters.categoryId || c.slug === filters.categoryId)
    : null;

  let activeTitle = activeMeta.title;
  let activeDescription = activeMeta.description;
  let activeCanonicalUrl = viewToPathMap[currentView] || '/';

  if (selectedCat) {
    if (selectedCat.slug === 'lamps' || selectedCat.name.toLowerCase().includes('lamp')) {
      activeTitle = '3D Printed Lamps & Custom Lamps | NEXRA 3D';
    } else {
      activeTitle = `${selectedCat.name} | 3D Printed Products | NEXRA 3D`;
    }
    activeDescription = `Discover custom 3D printed ${selectedCat.name.toLowerCase()} at NEXRA 3D. Precision crafted, personalized gifts, and high quality prints delivered across India.`;
    activeCanonicalUrl = `/shop?category=${encodeURIComponent(selectedCat.slug || selectedCat.id)}`;
  } else if (currentView === 'service-detail' && selectedService) {
    activeTitle = `${selectedService.name || selectedService.seoTitle || 'Custom 3D Printing Service'} | NEXRA 3D`;
    activeDescription = selectedService.description || activeMeta.description;
    activeCanonicalUrl = `/services?service=${encodeURIComponent(selectedService.slug || selectedService.id)}`;
  } else if (currentView === 'shop') {
    activeCanonicalUrl = '/shop';
  }

  // When quickViewProduct is active
  const quickViewCatName = quickViewProduct
    ? (categories.find((c) => c.id === quickViewProduct.categoryId)?.name || quickViewProduct.category?.name)
    : null;

  const productTitle = quickViewProduct
    ? (quickViewCatName
        ? `${quickViewProduct.name || quickViewProduct.title} | 3D Printed ${quickViewCatName} | NEXRA 3D`
        : `${quickViewProduct.name || quickViewProduct.title} | NEXRA 3D`)
    : activeTitle;

  const productDescription = quickViewProduct
    ? (quickViewProduct.shortDescription || quickViewProduct.description || activeDescription)
    : activeDescription;

  const productUrl = quickViewProduct
    ? `/shop?product=${encodeURIComponent(quickViewProduct.slug || quickViewProduct.id)}`
    : activeCanonicalUrl;

  const productSchemaData = quickViewProduct ? {
    '@type': 'Product',
    '@id': `https://www.nexra3d.in/shop?product=${encodeURIComponent(quickViewProduct.slug || quickViewProduct.id)}#product`,
    name: quickViewProduct.name || quickViewProduct.title,
    description: quickViewProduct.shortDescription || quickViewProduct.description,
    image: quickViewProduct.images && quickViewProduct.images.length > 0
      ? quickViewProduct.images
      : (quickViewProduct.imageUrl ? [quickViewProduct.imageUrl] : []),
    sku: quickViewProduct.sku || quickViewProduct.id,
    brand: {
      '@type': 'Brand',
      name: quickViewProduct.brand || 'NEXRA 3D'
    },
    offers: {
      '@type': 'Offer',
      priceCurrency: 'INR',
      price: quickViewProduct.price,
      availability: (quickViewProduct.stockQuantity ?? quickViewProduct.stock ?? 1) > 0
        ? 'https://schema.org/InStock'
        : 'https://schema.org/OutOfStock',
      url: `https://www.nexra3d.in/shop?product=${encodeURIComponent(quickViewProduct.slug || quickViewProduct.id)}`
    },
    ...(quickViewProduct.reviewCount && quickViewProduct.reviewCount > 0 ? {
      aggregateRating: {
        '@type': 'AggregateRating',
        ratingValue: quickViewProduct.rating || 5,
        reviewCount: quickViewProduct.reviewCount
      }
    } : {})
  } : undefined;

  const breadcrumbSchemaData = quickViewProduct ? {
    '@type': 'BreadcrumbList',
    itemListElement: [
      {
        '@type': 'ListItem',
        position: 1,
        name: 'Home',
        item: 'https://www.nexra3d.in/'
      },
      {
        '@type': 'ListItem',
        position: 2,
        name: 'Shop',
        item: 'https://www.nexra3d.in/shop'
      },
      {
        '@type': 'ListItem',
        position: 3,
        name: quickViewProduct.name || quickViewProduct.title,
        item: `https://www.nexra3d.in/shop?product=${encodeURIComponent(quickViewProduct.slug || quickViewProduct.id)}`
      }
    ]
  } : (selectedCat ? {
    '@type': 'BreadcrumbList',
    itemListElement: [
      {
        '@type': 'ListItem',
        position: 1,
        name: 'Home',
        item: 'https://www.nexra3d.in/'
      },
      {
        '@type': 'ListItem',
        position: 2,
        name: 'Shop',
        item: 'https://www.nexra3d.in/shop'
      },
      {
        '@type': 'ListItem',
        position: 3,
        name: selectedCat.name,
        item: `https://www.nexra3d.in/shop?category=${encodeURIComponent(selectedCat.slug || selectedCat.id)}`
      }
    ]
  } : undefined);

  useSEO({
    title: productTitle,
    description: productDescription,
    image: quickViewProduct?.imageUrl || quickViewProduct?.images?.[0] || 'https://www.nexra3d.in/logo.png',
    url: productUrl,
    noindex: isPrivateView,
    productSchema: productSchemaData,
    breadcrumbSchema: breadcrumbSchemaData
  });

  // Coupon state
  const [appliedCoupon, setAppliedCoupon] = useState<Coupon | null>(null);
  const [discountAmount, setDiscountAmount] = useState<number>(0);

  // Success Toast state
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3000);
  };

  // Check current session from cookie/JWT
  const checkSession = async () => {
    try {
      const storedToken = getStoredToken();
      const storedUser = getStoredUser();

      const res = await apiFetch('/api/auth/me');
      let data: any = {};
      try {
        const text = await res.text();
        data = text ? JSON.parse(text) : {};
      } catch {}

      if (res.ok && data?.user) {
        setUser(data.user);
        setStoredAuth(data.token || storedToken, data.user);
      } else if (res.status === 401) {
        clearStoredAuth();
        setUser(null);
      } else if (storedUser) {
        setUser(storedUser);
      }
    } catch (err) {
      console.error('Session check failed:', err);
      const storedUser = getStoredUser();
      if (storedUser) {
        setUser(storedUser);
      }
    }
  };

  const formatCartItems = (rawItems: any[]): CartItem[] => {
    if (!Array.isArray(rawItems)) return [];
    return rawItems.map((i: any) => {
      const p = i.product || {};
      const unitPrice = Number(i.unitPrice ?? i.price ?? p.price ?? 0);
      const unitMrp = Number(i.unitMrp ?? i.mrp ?? p.mrp ?? unitPrice);
      const rawStock = i.availableStock ?? i.variant?.stockQuantity ?? p.stockQuantity ?? p.stock ?? 100;
      const availableStock = typeof rawStock === 'number' ? rawStock : (!isNaN(Number(rawStock)) ? Number(rawStock) : 100);
      const qty = Number(i.quantity) || 1;
      const lineTotal = Number(i.lineTotal ?? i.totalPrice ?? (unitPrice * qty));
      const isAvailable = i.isAvailable !== undefined ? Boolean(i.isAvailable) : (p.isActive !== false);
      const isStockSufficient = i.isStockSufficient !== undefined ? Boolean(i.isStockSufficient) : (isAvailable && availableStock >= qty);

      return {
        id: i.id,
        cartId: i.cartId,
        productId: i.productId,
        unitPrice,
        unitMrp,
        price: unitPrice,
        mrp: unitMrp,
        lineTotal,
        totalPrice: lineTotal,
        availableStock,
        isAvailable,
        isStockSufficient,
        stockIssue: i.stockIssue || null,
        name: p.name || p.title || i.title || i.name || 'Product',
        title: p.name || p.title || i.title || i.name || 'Product',
        imageUrl: p.imageUrl || (p.images && p.images[0]) || i.imageUrl || '',
        product: {
          id: p.id || i.productId,
          name: p.name || p.title || i.title || 'Product',
          title: p.name || p.title || i.title || 'Product',
          brand: p.category?.name || p.brand || 'Brand',
          price: unitPrice,
          salePrice: unitPrice,
          mrp: unitMrp,
          stock: availableStock,
          stockQuantity: availableStock,
          slug: p.slug || '',
          sku: p.sku || '',
          categoryId: p.categoryId || '',
          images: Array.isArray(p.images) && p.images.length > 0 ? p.images : [p.imageUrl || i.imageUrl || ''],
          imageUrl: p.imageUrl || i.imageUrl || '',
          isActive: isAvailable
        },
        quantity: qty,
        variantId: i.variantId || null,
        variant: i.variant || null,
        selectedColour: i.selectedColour || i.variant?.colour || null,
        selectedWattage: i.selectedWattage || i.variant?.wattage || null,
        customizationText: i.customizationText || null,
        taxPercentage: Number(i.taxPercentage ?? p.taxPercentage ?? 0)
      } as any;
    });
  };

  const fetchCart = async () => {
    setIsCartLoading(true);
    try {
      const res = await apiFetch('/api/cart');
      if (res.ok) {
        const data = await res.json();
        setCartData(data);
        setCartItems(formatCartItems(data?.items));
      } else {
        setCartData(null);
        setCartItems([]);
      }
    } catch (err) {
      console.error('Fetch cart error:', err);
    } finally {
      setIsCartLoading(false);
    }
  };

  const fetchWishlist = async () => {
    setIsWishlistLoading(true);
    try {
      const res = await apiFetch('/api/wishlist');
      if (res.ok) {
        const data = await res.json();
        setWishlistData(data);
        if (data && Array.isArray(data.items)) {
          const ids = data.items.map((i: any) => i.productId);
          setWishlistProductIds(ids);
        } else {
          setWishlistProductIds([]);
        }
      } else {
        setWishlistData(null);
        setWishlistProductIds([]);
      }
    } catch (err) {
      console.error('Fetch wishlist error:', err);
    } finally {
      setIsWishlistLoading(false);
    }
  };

  // Helper for safe JSON fetching
  const safeFetchJson = async (url: string, options?: RequestInit) => {
    try {
      const res = await apiFetch(url, options);
      if (!res.ok) return null;
      const contentType = res.headers.get('content-type');
      if (!contentType || !contentType.includes('application/json')) {
        return null;
      }
      return await res.json();
    } catch (e) {
      console.error(`Fetch error for ${url}:`, e);
      return null;
    }
  };

  // Fetch all products for admin catalog and global store counts
  const fetchAllProducts = async (forceAdmin = false) => {
    try {
      const url = forceAdmin
        ? '/api/products?limit=500&includeInactive=true'
        : '/api/products?limit=500';
      const data = await safeFetchJson(url);
      if (Array.isArray(data)) {
        setAllProducts(data);
      } else if (data && Array.isArray(data.products)) {
        setAllProducts(data.products);
      }
    } catch (err) {
      console.error('Error fetching all products:', err);
    }
  };

  // Fetch User Addresses
  const fetchSavedAddresses = async () => {
    const addrData = await safeFetchJson('/api/addresses');
    setSavedAddresses(Array.isArray(addrData) ? addrData : []);
  };

  // Fetch Orders
  const fetchOrders = async () => {
    try {
      const ordData = await safeFetchJson('/api/orders');
      if (Array.isArray(ordData)) {
        setUserOrders(ordData);
      } else if (ordData && Array.isArray(ordData.orders)) {
        setUserOrders(ordData.orders);
      }
    } catch (err) {
      console.error('Error fetching orders:', err);
    }
  };

  // Central refresh for user-specific data (parallelized)
  const refreshUserData = async () => {
    await Promise.allSettled([
      fetchCart(),
      fetchWishlist(),
      fetchSavedAddresses(),
      fetchOrders()
    ]);
  };

  // Fetch initial data on boot (parallelized)
  const fetchData = async () => {
    try {
      await checkSession();

      // Parallelize independent catalog & reference requests
      const [catData, srvData, coupData, emlData] = await Promise.all([
        safeFetchJson('/api/categories'),
        safeFetchJson('/api/services'),
        safeFetchJson('/api/coupons'),
        safeFetchJson('/api/emails')
      ]);

      if (Array.isArray(catData)) setCategories(catData);
      if (Array.isArray(srvData)) setServices(srvData);
      if (Array.isArray(coupData)) setCoupons(coupData);
      if (Array.isArray(emlData)) setEmails(emlData);

      // Refresh user-specific data
      await refreshUserData();
    } catch (err) {
      console.error('Error initializing app state:', err);
    }
  };

  // Handle Logout
  const handleLogout = async () => {
    try {
      if (isSupabaseConfigured) {
        try {
          const { getSupabaseClient } = await import('./lib/supabase');
          const sb = await getSupabaseClient();
          if (sb) await sb.auth.signOut();
        } catch (_) {}
      }
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch (err) {
      console.error('Logout error:', err);
    } finally {
      clearStoredAuth();
      setUser(null);
      setCartData(null);
      setCartItems([]);
      setWishlistData(null);
      setWishlistProductIds([]);
      setSavedAddresses([]);
      setUserOrders([]);
      setIsAdminOpen(false);
      setCurrentView('home');
      if (window.location.pathname !== '/') {
        window.history.pushState(null, '', '/');
      }
      showToast('Logged out of account');
    }
  };

  // Handle Open Admin Dashboard
  const handleOpenAdmin = () => {
    if (window.location.pathname !== '/admin') {
      window.history.pushState(null, '', '/admin');
    }
    setCurrentView('admin');
    if (user?.role === 'ADMIN') {
      setIsAdminOpen(true);
      fetchAllProducts(true);
    } else {
      setIsAdminOpen(false);
    }
  };

  // Fetch Products whenever filters change (with Stale-While-Revalidate caching)
  const fetchFilteredProducts = async () => {
    const queryParams = new URLSearchParams();
    queryParams.append('limit', '500');
    if (filters.categoryId) queryParams.append('category', filters.categoryId);
    if (filters.subcategoryId) queryParams.append('subcategory', filters.subcategoryId);
    if (filters.searchQuery) queryParams.append('search', filters.searchQuery);
    if (filters.minPrice) queryParams.append('minPrice', filters.minPrice.toString());
    if (filters.maxPrice) queryParams.append('maxPrice', filters.maxPrice.toString());
    if (filters.sortBy) queryParams.append('sortBy', filters.sortBy);
    if (filters.inStockOnly) queryParams.append('inStock', 'true');
    if (filters.onSaleOnly) queryParams.append('onSale', 'true');
    if (filters.brands && filters.brands.length > 0) {
      queryParams.append('brands', filters.brands.join(','));
    }

    const cacheKey = queryParams.toString();
    const cachedEntry = productCacheRef.current.get(cacheKey);

    // Stale-While-Revalidate: If we have cached products for this query, display immediately!
    if (cachedEntry && cachedEntry.data.length > 0) {
      setProducts(cachedEntry.data);
      setIsProductsLoading(false);
    } else if (products.length === 0) {
      // Only show skeleton loader if no products are currently visible on screen
      setIsProductsLoading(true);
    }

    try {
      const res = await apiFetch(`/api/products?${cacheKey}`);
      const data = await res.json();
      const productList = Array.isArray(data) ? data : (data && Array.isArray(data.products) ? data.products : []);

      // Always update visible products with fresh revalidated server data
      setProducts(productList);
      productCacheRef.current.set(cacheKey, { data: productList, timestamp: Date.now() });

      if (productList.length > 0) {
        setAllProducts((prev) => (prev.length === 0 ? productList : prev));
        // Save default catalog in sessionStorage for instant startup on subsequent reloads
        try {
          if (!filters.categoryId && !filters.searchQuery) {
            sessionStorage.setItem('nexra_default_products', JSON.stringify(productList.slice(0, 50)));
          }
        } catch {}
      } else if (!filters.categoryId && !filters.searchQuery) {
        try {
          sessionStorage.removeItem('nexra_default_products');
        } catch {}
      }
    } catch (err) {
      console.error('Error fetching products:', err);
      if (!cachedEntry && products.length === 0) {
        setProducts([]);
      }
    } finally {
      setIsProductsLoading(false);
    }
  };

  useEffect(() => {
    fetchData();

    const handleUnauthorized = () => {
      setUser(null);
      clearStoredAuth();
    };

    const handleProductsUpdated = () => {
      invalidateClientProductCache();
      fetchFilteredProducts();
      fetchAllProducts(true);
    };

    window.addEventListener('auth_unauthorized', handleUnauthorized);
    window.addEventListener('products_updated', handleProductsUpdated);
    return () => {
      window.removeEventListener('auth_unauthorized', handleUnauthorized);
      window.removeEventListener('products_updated', handleProductsUpdated);
    };
  }, []);

  // React to user login / logout state changes
  useEffect(() => {
    if (user?.id) {
      refreshUserData();
    } else {
      setCartData(null);
      setCartItems([]);
      setWishlistData(null);
      setWishlistProductIds([]);
      setSavedAddresses([]);
      setUserOrders([]);
    }
  }, [user?.id]);

  // Verify Cashfree redirect return parameters if customer returns via return_url
  useEffect(() => {
    if (typeof window === 'undefined' || !user?.id) return;
    const params = new URLSearchParams(window.location.search);
    const cfOrderId = params.get('cashfree_order_id');
    const dbOrderId = params.get('db_order_id') || undefined;
    if (!cfOrderId) return;

    let cancelled = false;
    (async () => {
      try {
        const res = await apiFetch('/api/payments/cashfree/verify', {
          method: 'POST',
          body: JSON.stringify({
            orderId: dbOrderId,
            cashfree_order_id: cfOrderId
          })
        });
        const data = await res.json().catch(() => ({}));
        if (!cancelled) {
          params.delete('cashfree_order_id');
          params.delete('db_order_id');
          const nextSearch = params.toString();
          window.history.replaceState(null, '', window.location.pathname + (nextSearch ? `?${nextSearch}` : ''));

          if (res.ok && data?.success) {
            await refreshUserData();
            setAccountSubSection('orders');
            setCurrentView('account');
            showToast('Cashfree payment verified! Order confirmed.');
          } else if (data?.error) {
            showToast(data.error);
          }
        }
      } catch (err) {
        console.error('Cashfree redirect verification error:', err);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [user?.id]);

  // URL persistence synchronization (Sync currentView -> address bar and localStorage)
  useEffect(() => {
    localStorage.setItem('nexra_current_view', currentView);
    const targetPath = getPathForView(currentView);
    const search = window.location.search;
    if (
      window.location.pathname !== targetPath &&
      currentView !== 'service-detail' &&
      !(currentView === 'custom-orders' && window.location.pathname.startsWith('/custom-orders/')) &&
      !(currentView === 'custom-pay' && window.location.pathname.startsWith('/custom-pay/'))
    ) {
      window.history.pushState(null, '', targetPath + search);
    }
  }, [currentView]);

  // Global popstate / URL deep link router listener
  useEffect(() => {
    const handleUrlRoute = () => {
      const nextView = getViewFromPath(window.location.pathname, window.location.hash);
      setCurrentView(nextView);
    };

    window.addEventListener('popstate', handleUrlRoute);
    return () => window.removeEventListener('popstate', handleUrlRoute);
  }, []);

  // Deep link router for ?product=ID URL parameter
  useEffect(() => {
    const checkProductUrl = async () => {
      const searchParams = new URLSearchParams(window.location.search);
      const targetProductId = searchParams.get('product') || searchParams.get('productId');
      if (targetProductId) {
        let match = allProducts.find(
          (p) => p.id === targetProductId || p.slug === targetProductId || p.sku === targetProductId
        );
        if (!match) {
          try {
            const fetched = await safeFetchJson(`/api/products/${targetProductId}`);
            if (fetched && (fetched.id || fetched.slug)) {
              match = fetched;
            }
          } catch (e) {
            console.error('Deep link product fetch error:', e);
          }
        }
        if (match) {
          setQuickViewProduct(match);
        }
      }
    };

    checkProductUrl();
  }, [allProducts]);

  // Supabase Auth listener (Google OAuth & Password Recovery handling)
  useEffect(() => {
    let subscription: any = null;
    let isMounted = true;

    // Check URL hash/query for recovery token
    const checkRecovery = () => {
      const hash = window.location.hash;
      const search = window.location.search;
      if (hash.includes('type=recovery') || search.includes('type=recovery')) {
        setCurrentView('reset-password');
        window.history.pushState(null, '', '/reset-password');
      }
    };
    checkRecovery();

    const initAuth = async () => {
      if (!isSupabaseConfigured) {
        await ensureSupabaseConfig();
      }
      if (!isMounted) return;

      const { getSupabaseClient } = await import('./lib/supabase');
      const sb = await getSupabaseClient();
      if (!sb || !isMounted) return;

      const handleUserSession = async (session: any) => {
        if (!session?.user?.email) return;
        try {
          const syncRes = await fetch('/api/auth/supabase-sync', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              email: session.user.email,
              name: session.user.user_metadata?.full_name || session.user.user_metadata?.name || session.user.email.split('@')[0],
              avatar: session.user.user_metadata?.avatar_url
            })
          });
          const syncData = await syncRes.json();
          if (syncRes.ok && syncData.user && isMounted) {
            setStoredAuth(syncData.token, syncData.user);
            setUser(syncData.user);
            await refreshUserData();
            const path = window.location.pathname;
            if (path === '/login' || path === '/register' || path === '/forgot-password') {
              setCurrentView('home');
              window.history.pushState(null, '', '/');
            }
          }
        } catch (err) {
          console.error('Failed to sync Supabase auth user:', err);
        }
      };

      // Check current session immediately in case user redirected back from OAuth
      const { data: sessionData } = await sb.auth.getSession();
      if (sessionData?.session) {
        await handleUserSession(sessionData.session);
      }

      const { data } = sb.auth.onAuthStateChange(async (event, session) => {
        if (event === 'PASSWORD_RECOVERY') {
          setCurrentView('reset-password');
          window.history.pushState(null, '', '/reset-password');
        } else if (session) {
          await handleUserSession(session);
        }
      });
      subscription = data?.subscription;
    };

    initAuth().catch(() => {});

    return () => {
      isMounted = false;
      subscription?.unsubscribe();
    };
  }, []);

  // Ensure Admin Dashboard opens ONLY when user is authenticated as ADMIN on /admin view
  useEffect(() => {
    if (currentView === 'admin') {
      if (user?.role === 'ADMIN') {
        setIsAdminOpen(true);
      } else {
        setIsAdminOpen(false);
      }
    } else {
      setIsAdminOpen(false);
    }
  }, [currentView, user]);


  useEffect(() => {
    fetchFilteredProducts();
  }, [filters]);

  // Scroll to top on view route navigation
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [currentView]);

  // Wishlist Actions
  const handleToggleWishlist = async (productOrId: Product | string) => {
    const prodId = typeof productOrId === 'string' ? productOrId : productOrId.id;
    try {
      const res = await apiFetch('/api/wishlist/toggle', {
        method: 'POST',
        body: JSON.stringify({ productId: prodId })
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || 'Failed to update wishlist');
        return;
      }
      setWishlistData(data.wishlist);
      if (data.wishlist && Array.isArray(data.wishlist.items)) {
        const ids = data.wishlist.items.map((i: any) => i.productId);
        setWishlistProductIds(ids);
      }
      showToast(data.isWishlisted ? 'Added to Wishlist!' : 'Removed from Wishlist');
    } catch (err) {
      console.error('Toggle wishlist error:', err);
    }
  };

  const handleRemoveFromWishlist = async (productId: string) => {
    try {
      const res = await apiFetch(`/api/wishlist/items/${productId}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || 'Failed to remove from wishlist');
        throw new Error(data.error || 'Failed to remove from wishlist');
      }
      setWishlistData(data);
      if (data && Array.isArray(data.items)) {
        const ids = data.items.map((i: any) => i.productId);
        setWishlistProductIds(ids);
      }
      showToast('Removed from Wishlist');
    } catch (err: any) {
      console.error('Remove wishlist error:', err);
      throw err;
    }
  };

  const handleClearWishlist = async () => {
    try {
      const res = await apiFetch('/api/wishlist', { method: 'DELETE' });
      const data = await res.json();
      setWishlistData(data);
      setWishlistProductIds([]);
      showToast('Wishlist cleared');
    } catch (err: any) {
      console.error('Clear wishlist error:', err);
      throw err;
    }
  };

  // Cart Actions (with Optimistic UI and Rollback)
  const handleAddToCart = async (
    productOrId: Product | string,
    variantIdOrQty?: string | number,
    quantity = 1,
    customizationText?: string,
    selectedColour?: string,
    selectedWattage?: string,
    customizationImages?: any[]
  ) => {
    if (!user) {
      setIsAuthOpen(true);
      showToast('Please log in or create an account to add items to cart');
      return;
    }

    const prodId = typeof productOrId === 'string' ? productOrId : productOrId.id;
    let actualVariantId: string | undefined = undefined;
    let actualQty = 1;

    if (typeof variantIdOrQty === 'number') {
      actualQty = variantIdOrQty;
    } else {
      actualVariantId = variantIdOrQty;
      actualQty = quantity;
    }

    const trimmedCustomization = (customizationText || '').trim();
    const hasCustomImages = Array.isArray(customizationImages) && customizationImages.length > 0;

    // Retrieve product details for instantaneous optimistic rendering
    const prodObj = typeof productOrId === 'object'
      ? productOrId
      : (products.find((p) => p.id === prodId) || allProducts.find((p) => p.id === prodId));

    // SNAPSHOT PREVIOUS STATE FOR AUTOMATIC ROLLBACK
    const prevCartItems = [...cartItems];
    const prevCartData = cartData ? { ...cartData } : null;

    // Check if matching item already exists in current local cart
    const existingIndex = prevCartItems.findIndex((item) => {
      if (hasCustomImages) return false;
      const idMatch = item.productId === prodId || item.product?.id === prodId;
      const varMatch = (item.variantId || null) === (actualVariantId || null);
      const colMatch = (item.selectedColour || null) === (selectedColour || null);
      const watMatch = (item.selectedWattage || null) === (selectedWattage || null);
      const custMatch = (item.customizationText || null) === (trimmedCustomization || null);
      return idMatch && varMatch && colMatch && watMatch && custMatch;
    });

    let optimisticItems: CartItem[];
    if (existingIndex >= 0) {
      optimisticItems = prevCartItems.map((item, idx) => {
        if (idx === existingIndex) {
          const newQty = item.quantity + actualQty;
          const uPrice = Number((item as any).unitPrice ?? (item as any).price ?? item.product?.price ?? prodObj?.price ?? 0);
          const uMrp = Number((item as any).unitMrp ?? (item as any).mrp ?? item.product?.mrp ?? prodObj?.mrp ?? uPrice);
          const avStock = Number((item as any).availableStock ?? item.product?.stockQuantity ?? prodObj?.stockQuantity ?? 100);
          return {
            ...item,
            quantity: newQty,
            unitPrice: uPrice,
            unitMrp: uMrp,
            price: uPrice,
            mrp: uMrp,
            lineTotal: uPrice * newQty,
            totalPrice: uPrice * newQty,
            availableStock: avStock,
            isAvailable: true,
            isStockSufficient: avStock >= newQty
          } as any;
        }
        return item;
      });
    } else {
      const selectedVar = prodObj?.variants?.find((v: any) => v.id === actualVariantId);
      const price = Number(selectedVar?.price ?? prodObj?.price ?? 0);
      const mrp = Number(selectedVar?.mrp ?? prodObj?.mrp ?? price);
      const rawStock = selectedVar?.stockQuantity ?? prodObj?.stockQuantity ?? prodObj?.stock ?? 100;
      const stock = typeof rawStock === 'number' ? rawStock : (!isNaN(Number(rawStock)) ? Number(rawStock) : 100);
      const img = prodObj?.imageUrl || (prodObj?.images && prodObj.images[0]) || '';
      const lineTotal = price * actualQty;

      const optimisticItem: any = {
        id: `temp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        productId: prodId,
        unitPrice: price,
        unitMrp: mrp,
        price,
        mrp,
        lineTotal,
        totalPrice: lineTotal,
        availableStock: stock,
        isAvailable: prodObj?.isActive !== false,
        isStockSufficient: stock >= actualQty,
        stockIssue: stock >= actualQty ? null : `Only ${stock} units available`,
        name: prodObj?.name || prodObj?.title || 'Product',
        title: prodObj?.name || prodObj?.title || 'Product',
        imageUrl: img,
        product: {
          id: prodId,
          name: prodObj?.name || prodObj?.title || 'Product',
          title: prodObj?.name || prodObj?.title || 'Product',
          brand: prodObj?.category?.name || prodObj?.brand || 'Brand',
          price,
          salePrice: price,
          mrp,
          stock,
          stockQuantity: stock,
          slug: prodObj?.slug || '',
          sku: prodObj?.sku || '',
          categoryId: prodObj?.categoryId || '',
          images: Array.isArray(prodObj?.images) && prodObj.images.length > 0 ? prodObj.images : [img],
          imageUrl: img,
          isActive: prodObj?.isActive !== false
        },
        quantity: actualQty,
        variantId: actualVariantId || null,
        variant: selectedVar || null,
        selectedColour: selectedColour || null,
        selectedWattage: selectedWattage || null,
        customizationText: trimmedCustomization || null,
        taxPercentage: Number(prodObj?.taxPercentage ?? 0)
      };
      optimisticItems = [optimisticItem, ...prevCartItems];
    }

    // 1. INSTANT UI UPDATE (<1ms feedback)
    setCartItems(optimisticItems);
    const optimisticSubtotal = optimisticItems.reduce((sum: number, item: any) => {
      const uPrice = Number(item.unitPrice ?? item.price ?? item.product?.price ?? 0);
      return sum + (uPrice * item.quantity);
    }, 0);
    setCartData((prev: any) => ({
      ...(prev || {}),
      items: optimisticItems,
      totalItems: optimisticItems.reduce((acc, item) => acc + item.quantity, 0),
      subtotal: optimisticSubtotal,
      totalAmount: optimisticSubtotal
    }));

    showToast('Item added to Shopping Cart!');

    // 2. BACKGROUND PERSISTENCE WITH SERIALIZED QUEUE
    return enqueueCartMutation(async () => {
      try {
        const res = await apiFetch('/api/cart/items', {
          method: 'POST',
          body: JSON.stringify({
            productId: prodId,
            variantId: actualVariantId,
            quantity: actualQty,
            customizationText: trimmedCustomization,
            selectedColour,
            selectedWattage,
            customizationImages: customizationImages || []
          })
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || 'Failed to add item to cart');
        }
        setCartData(data);
        setCartItems(formatCartItems(data?.items));
      } catch (err: any) {
        console.error('Add to cart background sync failed, rolling back:', err);
        setCartItems(prevCartItems);
        setCartData(prevCartData);
        showToast(err.message || 'Failed to add item to cart');
        throw err;
      }
    });
  };

  const handleUpdateCartQuantity = async (itemIdOrProductId: string, quantity: number) => {
    let targetItemId = itemIdOrProductId;
    if (cartData && Array.isArray(cartData.items)) {
      const matched = cartData.items.find((i: any) => i.id === itemIdOrProductId || i.productId === itemIdOrProductId);
      if (matched) targetItemId = matched.id;
    }

    // SNAPSHOT PREVIOUS STATE FOR ROLLBACK
    const prevCartItems = [...cartItems];
    const prevCartData = cartData ? { ...cartData } : null;

    // INSTANT OPTIMISTIC UPDATE
    let optimisticItems: CartItem[];
    if (quantity <= 0) {
      optimisticItems = prevCartItems.filter((i) => i.id !== targetItemId && i.productId !== itemIdOrProductId);
    } else {
      optimisticItems = prevCartItems.map((i) => {
        if (i.id === targetItemId || i.productId === itemIdOrProductId) {
          const uPrice = Number((i as any).unitPrice ?? (i as any).price ?? i.product?.price ?? 0);
          const uMrp = Number((i as any).unitMrp ?? (i as any).mrp ?? i.product?.mrp ?? uPrice);
          const avStock = Number((i as any).availableStock ?? i.product?.stockQuantity ?? 100);
          return {
            ...i,
            quantity,
            unitPrice: uPrice,
            unitMrp: uMrp,
            price: uPrice,
            mrp: uMrp,
            lineTotal: uPrice * quantity,
            totalPrice: uPrice * quantity,
            availableStock: avStock,
            isAvailable: true,
            isStockSufficient: avStock >= quantity
          } as any;
        }
        return i;
      });
    }

    setCartItems(optimisticItems);
    const optimisticSubtotal = optimisticItems.reduce((sum: number, item: any) => {
      const uPrice = Number(item.unitPrice ?? item.price ?? item.product?.price ?? 0);
      return sum + (uPrice * item.quantity);
    }, 0);
    setCartData((prev: any) => ({
      ...(prev || {}),
      items: optimisticItems,
      totalItems: optimisticItems.reduce((acc, item) => acc + item.quantity, 0),
      subtotal: optimisticSubtotal,
      totalAmount: optimisticSubtotal
    }));

    return enqueueCartMutation(async () => {
      try {
        const res = await apiFetch(`/api/cart/items/${targetItemId}`, {
          method: 'PUT',
          body: JSON.stringify({ quantity })
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || 'Failed to update item quantity');
        }
        setCartData(data);
        setCartItems(formatCartItems(data?.items));
      } catch (err: any) {
        console.error('Update cart quantity background sync failed, rolling back:', err);
        setCartItems(prevCartItems);
        setCartData(prevCartData);
        showToast(err.message || 'Failed to update item quantity');
        throw err;
      }
    });
  };

  const handleRemoveCartItem = async (itemIdOrProductId: string) => {
    let targetItemId = itemIdOrProductId;
    if (cartData && Array.isArray(cartData.items)) {
      const matched = cartData.items.find((i: any) => i.id === itemIdOrProductId || i.productId === itemIdOrProductId);
      if (matched) targetItemId = matched.id;
    }

    // SNAPSHOT PREVIOUS STATE FOR ROLLBACK
    const prevCartItems = [...cartItems];
    const prevCartData = cartData ? { ...cartData } : null;

    // INSTANT OPTIMISTIC UPDATE
    const optimisticItems = prevCartItems.filter((i) => i.id !== targetItemId && i.productId !== itemIdOrProductId);
    setCartItems(optimisticItems);
    const optimisticSubtotal = optimisticItems.reduce((sum, item) => sum + ((item.product?.price || 0) * item.quantity), 0);
    setCartData((prev: any) => ({
      ...(prev || {}),
      items: optimisticItems,
      totalItems: optimisticItems.reduce((acc, item) => acc + item.quantity, 0),
      subtotal: optimisticSubtotal,
      totalAmount: optimisticSubtotal
    }));

    showToast('Item removed from Cart');

    return enqueueCartMutation(async () => {
      try {
        const res = await apiFetch(`/api/cart/items/${targetItemId}`, { method: 'DELETE' });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || 'Failed to remove item');
        }
        setCartData(data);
        setCartItems(formatCartItems(data?.items));
      } catch (err: any) {
        console.error('Remove cart item background sync failed, rolling back:', err);
        setCartItems(prevCartItems);
        setCartData(prevCartData);
        showToast(err.message || 'Failed to remove item');
        throw err;
      }
    });
  };

  const handleClearCart = async () => {
    try {
      const res = await apiFetch('/api/cart', { method: 'DELETE' });
      const data = await res.json();
      setCartData(data);
      setCartItems([]);
      showToast('Cart cleared');
    } catch (err: any) {
      console.error('Clear cart error:', err);
      throw err;
    }
  };

  // Coupon Application
  const handleApplyCoupon = async (code: string) => {
    const subtotal = cartItems.reduce(
      (acc, item) => acc + (item.product.salePrice || item.product.price) * item.quantity,
      0
    );

    try {
      const res = await apiFetch('/api/coupons/apply', {
        method: 'POST',
        body: JSON.stringify({ code, cartTotal: subtotal })
      });
      const data = await res.json();
      if (res.ok) {
        setAppliedCoupon(data.coupon);
        setDiscountAmount(data.discountAmount);
        return { success: true, message: `Coupon applied! Saved ₹${data.discountAmount}` };
      } else {
        return { success: false, message: data.error || 'Invalid Coupon Code' };
      }
    } catch (err) {
      return { success: false, message: 'Server error applying coupon' };
    }
  };

  const handleRemoveCoupon = () => {
    setAppliedCoupon(null);
    setDiscountAmount(0);
  };

  const handleProceedToCheckout = () => {
    if (!user && !getStoredToken()) {
      setIsAuthOpen(true);
      return;
    }
    fetchSavedAddresses();
    setIsCheckoutOpen(true);
  };

  // Address Actions
  const handleAddNewAddress = async (addr: Partial<Address>) => {
    try {
      const res = await apiFetch('/api/addresses', {
        method: 'POST',
        body: JSON.stringify(addr)
      });
      const created = await res.json();
      setSavedAddresses([...savedAddresses, created]);
      showToast('New Shipping Address Saved');
      return created;
    } catch (err) {
      console.error(err);
    }
  };

  // Order Complete Listener
  const handleOrderCompleted = async (order: Order) => {
    setUserOrders((prev) => [order, ...prev.filter((o) => o.id !== order.id)]);
    setCartItems([]);
    setAppliedCoupon(null);
    setDiscountAmount(0);
    showToast(`Order #${order.orderNumber} placed successfully!`);

    // Sync fresh email logs & products
    fetchData();
    fetchFilteredProducts();
  };

  // Wishlist products object array
  const safeProducts = Array.isArray(products) ? products : [];
  const safeWishlistIds = Array.isArray(wishlistProductIds) ? wishlistProductIds : [];
  const wishlistProducts = safeProducts.filter((p) => safeWishlistIds.includes(p.id));

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 font-sans antialiased flex flex-col selection:bg-indigo-500 selection:text-white">
      {/* Success Notification Toast */}
      {toastMessage && (
        <div className="fixed bottom-6 right-6 z-50 bg-slate-900 text-white text-xs font-extrabold px-4 py-3 rounded-2xl shadow-2xl border border-indigo-500 flex items-center space-x-2 animate-in slide-in-from-bottom">
          <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* Global Navbar */}
      <Navbar
        currentUser={user}
        categories={categories}
        cartCount={cartItems.reduce((acc, item) => acc + item.quantity, 0)}
        wishlistCount={wishlistProductIds.length}
        unreadEmailCount={emails.filter((e) => e.status === 'DELIVERED').length}
        searchQuery={filters.searchQuery || ''}
        onSearchChange={(q) => {
          setFilters({ ...filters, searchQuery: q });
          if (currentView !== 'home' && currentView !== 'shop') setCurrentView('shop');
        }}
        selectedCategoryId={filters.categoryId}
        onCategorySelect={(catId) => {
          setFilters({ ...filters, categoryId: catId, subcategoryId: undefined });
          setCurrentView('shop');
        }}
        onOpenCart={() => setCurrentView('cart')}
        onOpenWishlist={() => setCurrentView('wishlist')}
        onOpenAuth={() => setCurrentView('login')}
        onOpenProfile={() => {
          if (user) {
            setAccountSubSection('overview');
            setCurrentView('account');
          } else {
            setCurrentView('login');
          }
        }}
        onOpenEmails={() => setIsEmailInboxOpen(true)}
        onOpenAdmin={handleOpenAdmin}
        onOpenArchDoc={() => {}}
        onQuickUserSwitch={async (role) => {
          const targetEmail = role === 'ADMIN' ? 'admin@store.com' : 'alex@example.com';
          const targetPass = role === 'ADMIN' ? 'admin123' : 'customer123';
          try {
            const res = await apiFetch('/api/auth/login', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ email: targetEmail, password: targetPass })
            });
            const data = await res.json();
            if (data.user) {
              setUser(data.user);
              await refreshUserData();
              showToast(`Switched account to ${role} (${data.user.name})`);
            }
          } catch (err) {
            console.error(err);
          }
        }}
        onNavigateHome={() => {
          setQuickViewProduct(null);
          setCurrentView('home');
        }}
        onNavigateShop={() => {
          setQuickViewProduct(null);
          setFilters({ ...filters, categoryId: undefined, subcategoryId: undefined });
          setCurrentView('shop');
        }}
        onNavigateServices={() => {
          setQuickViewProduct(null);
          setCurrentView('services');
        }}
        onNavigateAerospace={() => {
          setQuickViewProduct(null);
          setFilters({ ...filters, categoryId: 'cat-aerospace-drones', subcategoryId: undefined });
          setCurrentView('aerospace');
        }}
        onNavigateAbout={() => {
          setQuickViewProduct(null);
          setCurrentView('about');
        }}
        onNavigateContact={() => {
          setQuickViewProduct(null);
          setCurrentView('contact');
        }}
        onNavigateCustomOrders={() => {
          setQuickViewProduct(null);
          setCurrentView('custom-orders');
        }}
        onRequestQuoteClick={() => {
          setQuoteService(null);
          setIsQuoteModalOpen(true);
        }}
        onNavigateLogin={() => {
          setQuickViewProduct(null);
          setCurrentView('login');
        }}
        onNavigateRegister={() => {
          setQuickViewProduct(null);
          setCurrentView('register');
        }}
        onNavigateAccount={() => {
          setQuickViewProduct(null);
          if (user) {
            setAccountSubSection('overview');
            setCurrentView('account');
          } else {
            setCurrentView('login');
          }
        }}
      />

      {/* VIEW ROUTER BODY (Code-split with Suspense) */}
      <Suspense fallback={<PageLoadingFallback />}>
        {currentView === 'login' && (
        <LoginPage
          onLoginSuccess={(loggedUser) => {
            setUser(loggedUser);
            refreshUserData();
            setCurrentView('home');
            showToast(`Welcome back, ${loggedUser.name}!`);
          }}
          onNavigateRegister={() => setCurrentView('register')}
          onNavigateHome={() => setCurrentView('home')}
          onNavigateForgotPassword={() => setCurrentView('forgot-password')}
        />
      )}

      {currentView === 'register' && (
        <RegisterPage
          onRegisterSuccess={(newUser) => {
            setUser(newUser);
            refreshUserData();
            setCurrentView('home');
            showToast(`Account created successfully! Welcome, ${newUser.name}`);
          }}
          onNavigateLogin={() => setCurrentView('login')}
          onNavigateHome={() => setCurrentView('home')}
        />
      )}

      {currentView === 'forgot-password' && (
        <ForgotPasswordPage
          onNavigateLogin={() => setCurrentView('login')}
          onNavigateHome={() => setCurrentView('home')}
        />
      )}

      {currentView === 'reset-password' && (
        <ResetPasswordPage
          onNavigateLogin={() => setCurrentView('login')}
          onNavigateHome={() => setCurrentView('home')}
        />
      )}


      {currentView === 'account' && (
        <AccountDashboard
          user={user}
          currentSubSection={accountSubSection}
          onNavigateSubSection={(sec) => setAccountSubSection(sec)}
          onUpdateUserSuccess={(updatedUser) => {
            setUser(updatedUser);
            showToast('Account details updated');
          }}
          onLogout={handleLogout}
          onNavigateHome={() => setCurrentView('home')}
          onNavigateLogin={() => setCurrentView('login')}
          onSelectOrderToTrack={(orderToTrack) => setTrackingOrder(orderToTrack)}
          orders={userOrders}
          onAddressesChanged={fetchSavedAddresses}
        />
      )}

      {currentView === 'unauthorized' && (
        <UnauthorizedPage
          onNavigateHome={() => setCurrentView('home')}
          onNavigateAccount={() => {
            setAccountSubSection('overview');
            setCurrentView('account');
          }}
          onNavigateLogin={() => setCurrentView('login')}
        />
      )}

      {currentView === 'cart' && (
        <CartPage
          currentUser={user}
          cartData={cartData}
          isLoading={isCartLoading}
          onUpdateQuantity={handleUpdateCartQuantity}
          onRemoveItem={handleRemoveCartItem}
          onClearCart={handleClearCart}
          onProceedToCheckout={handleProceedToCheckout}
          onNavigateHome={() => setCurrentView('home')}
          onNavigateLogin={() => setCurrentView('login')}
        />
      )}

      {currentView === 'wishlist' && (
        <WishlistPage
          currentUser={user}
          wishlistData={wishlistData}
          isLoading={isWishlistLoading}
          onRemoveFromWishlist={handleRemoveFromWishlist}
          onAddToCart={async (productId, variantId, quantity) => {
            const product = products.find((p) => p.id === productId);
            if (product) {
              await handleAddToCart(product, variantId, quantity || 1);
            }
          }}
          onClearWishlist={handleClearWishlist}
          onNavigateHome={() => setCurrentView('home')}
          onNavigateLogin={() => setCurrentView('login')}
        />
      )}

      {currentView === 'admin' && (
        user?.role === 'ADMIN' ? (
          <div className="min-h-[75vh] bg-slate-50 flex flex-col items-center justify-center p-8 text-center text-slate-900 font-sans">
            <div className="max-w-md space-y-4 bg-white p-8 rounded-3xl border border-slate-200 shadow-xl">
              <div className="w-16 h-16 rounded-2xl bg-indigo-50 text-indigo-600 border border-indigo-100 flex items-center justify-center mx-auto shadow-md shadow-indigo-100">
                <ShieldCheck className="w-10 h-10" />
              </div>
              <h2 className="text-2xl font-black tracking-tight text-slate-900">NEXRA Admin Portal</h2>
              <p className="text-xs text-slate-600 leading-relaxed">
                You are currently logged in as Administrator (<span className="text-emerald-600 font-mono font-bold">{user.email}</span>).
              </p>
              <div className="flex flex-wrap gap-3 justify-center pt-3">
                <button
                  onClick={() => setIsAdminOpen(true)}
                  className="bg-indigo-600 hover:bg-indigo-700 text-white font-black text-xs px-5 py-3 rounded-xl transition-all cursor-pointer shadow-md shadow-indigo-200 flex items-center gap-2"
                >
                  <ShieldCheck className="w-4 h-4" />
                  <span>Launch Admin Dashboard</span>
                </button>
                <button
                  onClick={() => {
                    setCurrentView('home');
                    if (window.location.pathname === '/admin') {
                      window.history.pushState(null, '', '/');
                    }
                  }}
                  className="bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs px-5 py-3 rounded-xl transition-all cursor-pointer border border-slate-200"
                >
                  Back to Main Store
                </button>
              </div>
            </div>
          </div>
        ) : (
          <AdminLoginPage
            onLoginSuccess={(loggedUser) => {
              setUser(loggedUser);
              setIsAdminOpen(true);
              setCurrentView('admin');
              refreshUserData();
              showToast(`Welcome Admin, ${loggedUser.name}!`);
            }}
            onNavigateHome={() => {
              setCurrentView('home');
              if (window.location.pathname === '/admin') {
                window.history.pushState(null, '', '/');
              }
            }}
          />
        )
      )}

      {currentView === 'about' && (
        <AboutPage
          onRequestQuoteClick={() => {
            setQuoteService(null);
            setIsQuoteModalOpen(true);
          }}
          onExploreServices={() => setCurrentView('services')}
        />
      )}

      {currentView === 'contact' && (
        <ContactPage
          onRequestQuoteClick={() => {
            setQuoteService(null);
            setIsQuoteModalOpen(true);
          }}
        />
      )}

      {currentView === 'privacy-policy' && (
        <PrivacyPolicyPage
          onNavigateHome={() => setCurrentView('home')}
          onOpenPrivacyRequest={() => {
            if (user) {
              setAccountSubSection('privacy');
              setCurrentView('account');
            } else {
              setCurrentView('login');
            }
          }}
        />
      )}

      {currentView === 'custom-pay' && (
        <CustomOrderPayPage
          orderId={decodeURIComponent(
            window.location.pathname.replace(/^\/custom-pay\//i, '').replace(/\/$/, '')
          )}
          onNavigateHome={() => setCurrentView('home')}
        />
      )}

      {currentView === 'custom-orders' && (
        <CustomOrdersShowcasePage
          initialOrderId={
            window.location.pathname.startsWith('/custom-orders/')
              ? decodeURIComponent(window.location.pathname.replace('/custom-orders/', '').replace(/\/$/, ''))
              : null
          }
          onRequestQuoteClick={() => {
            setQuoteService(null);
            setIsQuoteModalOpen(true);
          }}
          onNavigateHome={() => setCurrentView('home')}
        />
      )}

      {currentView === 'services' && (
        <ServicesPage
          services={services}
          onSelectServiceForQuote={(srv) => {
            setQuoteService(srv);
            setIsQuoteModalOpen(true);
          }}
          onRequestQuoteClick={() => {
            setQuoteService(null);
            setIsQuoteModalOpen(true);
          }}
          onViewServiceDetail={(srv) => {
            setSelectedService(srv);
            setCurrentView('service-detail');
          }}
        />
      )}

      {currentView === 'service-detail' && selectedService && (
        <ServiceDetailPage
          service={selectedService}
          allServices={services}
          onRequestQuote={(srv) => {
            setQuoteService(srv);
            setIsQuoteModalOpen(true);
          }}
          onBackToServices={() => setCurrentView('services')}
          onSelectService={(srv) => setSelectedService(srv)}
        />
      )}

      {/* Home View */}
      {currentView === 'home' && (
        <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 flex-1 w-full">
          <HeroBanner
            categories={categories}
            onSelectCategory={(catId) => {
              setFilters({ ...filters, categoryId: catId });
              setCurrentView('shop');
            }}
            onExploreProducts={() => {
              setFilters({ ...filters, categoryId: undefined });
              setCurrentView('shop');
            }}
            onRequestQuoteClick={() => {
              setQuoteService(null);
              setIsQuoteModalOpen(true);
            }}
            onExploreServices={() => setCurrentView('services')}
          />
          <HomeSEOSections
            onNavigateShop={() => {
              setFilters({ ...filters, categoryId: undefined });
              setCurrentView('shop');
            }}
            onNavigateServices={() => setCurrentView('services')}
            onNavigateCustomOrders={() => setCurrentView('custom-orders')}
            onNavigateCategory={(catSlug) => {
              const matchedCat = categories.find((c) => (c.slug || '').toLowerCase().includes(catSlug.toLowerCase()));
              if (matchedCat) {
                setFilters({ ...filters, categoryId: matchedCat.id });
              }
              setCurrentView('shop');
            }}
            onNavigateAbout={() => setCurrentView('about')}
            onNavigateContact={() => setCurrentView('contact')}
          />
        </main>
      )}

      {/* Aerospace / Drones View */}
      {currentView === 'aerospace' && (
        <main className="flex-1 w-full">
          <AerospacePage
            onRequestQuote={() => {
              setQuoteService(null);
              setIsQuoteModalOpen(true);
            }}
            onNavigateShop={() => {
              setFilters({ ...filters, categoryId: undefined, subcategoryId: undefined });
              setCurrentView('shop');
            }}
            onNavigateContact={() => setCurrentView('contact')}
          />
        </main>
      )}

      {/* Shop View */}
      {currentView === 'shop' && (
        <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 flex-1 w-full">
          <ProductGrid
            products={products}
            categories={categories}
            filters={filters}
            onFilterChange={(newFilters) => setFilters(newFilters)}
            wishlistProductIds={wishlistProductIds}
            onToggleWishlist={handleToggleWishlist}
            onAddToCart={handleAddToCart}
            onQuickView={(p) => setQuickViewProduct(p)}
            isLoading={isProductsLoading}
          />
        </main>
      )}
      </Suspense>

      {/* Global Footer */}
      <Footer
        onNavigateHome={() => {
          setQuickViewProduct(null);
          setCurrentView('home');
        }}
        onNavigateShop={() => {
          setQuickViewProduct(null);
          setCurrentView('shop');
        }}
        onNavigateServices={() => {
          setQuickViewProduct(null);
          setCurrentView('services');
        }}
        onNavigateAbout={() => {
          setQuickViewProduct(null);
          setCurrentView('about');
        }}
        onNavigateContact={() => {
          setQuickViewProduct(null);
          setCurrentView('contact');
        }}
        onNavigatePrivacyPolicy={() => {
          setQuickViewProduct(null);
          setCurrentView('privacy-policy');
        }}
        onNavigateCustomOrders={() => {
          setQuickViewProduct(null);
          setCurrentView('custom-orders');
        }}
        onRequestQuoteClick={() => {
          setQuoteService(null);
          setIsQuoteModalOpen(true);
        }}
      />

      {/* Privacy Cookie Consent Banner */}
      <CookieConsentBanner onNavigatePrivacyPolicy={() => setCurrentView('privacy-policy')} />

      {/* MODALS & DRAWERS (Code-split with Suspense, loaded on-demand) */}
      <Suspense fallback={<ModalLoadingFallback />}>
        {/* Quote Request Modal */}
        {isQuoteModalOpen && (
          <QuoteRequestModal
            isOpen={isQuoteModalOpen}
            onClose={() => setIsQuoteModalOpen(false)}
            selectedService={quoteService}
            services={services}
            onQuoteSubmitted={(req) => {
              showToast(`Quote request #${req.id.slice(-6).toUpperCase()} submitted successfully!`);
            }}
          />
        )}

        {/* 1. Product Quick View Details Modal */}
        {quickViewProduct && (
          <ProductDetailsModal
            product={quickViewProduct}
            onClose={() => {
              setQuickViewProduct(null);
              if (typeof window !== 'undefined') {
                const url = new URL(window.location.href);
                url.searchParams.delete('product');
                url.searchParams.delete('productId');
                window.history.replaceState(null, '', url.pathname + (url.search ? url.search : ''));
              }
            }}
            isWishlisted={wishlistProductIds.includes(quickViewProduct.id)}
            onToggleWishlist={handleToggleWishlist}
            onAddToCart={(p, variantId, qty, customizationText, selectedColour, selectedWattage, customizationImages) =>
              handleAddToCart(p, variantId, qty || 1, customizationText, selectedColour, selectedWattage, customizationImages)
            }
            onBuyNow={(p, customizationText, selectedColour, selectedWattage, variantId, customizationImages) => {
              handleAddToCart(p, variantId, 1, customizationText, selectedColour, selectedWattage, customizationImages);
              handleProceedToCheckout();
            }}
            onSelectRelatedProduct={(p) => setQuickViewProduct(p)}
          />
        )}

        {/* 2. Cart Drawer */}
        {isCartOpen && (
          <CartDrawer
            isOpen={isCartOpen}
            onClose={() => setIsCartOpen(false)}
            cartItems={cartItems}
            cartSummary={cartData}
            onUpdateQuantity={handleUpdateCartQuantity}
            onRemoveItem={handleRemoveCartItem}
            appliedCoupon={appliedCoupon}
            discountAmount={discountAmount}
            onApplyCoupon={handleApplyCoupon}
            onRemoveCoupon={handleRemoveCoupon}
            onProceedToCheckout={handleProceedToCheckout}
          />
        )}

        {/* 3. Checkout Modal (Cashfree + COD) */}
        {isCheckoutOpen && (
          <CheckoutModal
            isOpen={isCheckoutOpen}
            onClose={() => setIsCheckoutOpen(false)}
            cartItems={cartItems}
            cartSummary={cartData}
            savedAddresses={savedAddresses}
            appliedCoupon={appliedCoupon}
            discountAmount={discountAmount}
            onApplyCoupon={handleApplyCoupon}
            onRemoveCoupon={handleRemoveCoupon}
            onAddNewAddress={handleAddNewAddress}
            onOrderCompleted={handleOrderCompleted}
            currentUser={user}
            onOpenAuth={() => {
              setIsCheckoutOpen(false);
              setIsAuthOpen(true);
            }}
          />
        )}

        {/* 4. Order Tracking Modal */}
        {trackingOrder && (
          <OrderTrackingModal
            order={trackingOrder}
            onClose={() => setTrackingOrder(null)}
          />
        )}

        {/* 5. Wishlist Modal */}
        {isWishlistOpen && (
          <WishlistModal
            isOpen={isWishlistOpen}
            onClose={() => setIsWishlistOpen(false)}
            wishlistProducts={wishlistProducts}
            onRemoveFromWishlist={handleToggleWishlist}
            onAddToCart={handleAddToCart}
          />
        )}

        {/* 6. User Profile & Order History Modal */}
        {isProfileOpen && (
          <UserProfileModal
            isOpen={isProfileOpen}
            user={user}
            onClose={() => setIsProfileOpen(false)}
            addresses={savedAddresses}
            orders={userOrders}
            onAddNewAddress={handleAddNewAddress}
            onTrackOrder={(ord) => setTrackingOrder(ord)}
            onLogout={() => {
              handleLogout();
              setIsProfileOpen(false);
            }}
          />
        )}

        {/* 7. Auth Login / Register Modal */}
        {isAuthOpen && (
          <AuthModal
            isOpen={isAuthOpen}
            onClose={() => setIsAuthOpen(false)}
            onLoginSuccess={(u) => {
              setUser(u);
              refreshUserData();
              setIsAuthOpen(false);
              setIsProfileOpen(false);
              showToast(`Welcome back, ${u.name}!`);
            }}
            onNavigateForgotPassword={() => {
              setIsAuthOpen(false);
              setCurrentView('forgot-password');
            }}
          />
        )}

        {/* 8. Resend Email Logs Inspector Modal */}
        {isEmailInboxOpen && (
          <EmailInboxModal
            isOpen={isEmailInboxOpen}
            onClose={() => setIsEmailInboxOpen(false)}
            emails={emails}
          />
        )}

        {/* 9. Admin Dashboard (Heaviest component, rendered only when opened) */}
        {isAdminOpen && (
          <ErrorBoundary fallbackTitle="Unable to load Admin Dashboard">
            <AdminDashboard
              isOpen={isAdminOpen}
              onClose={() => setIsAdminOpen(false)}
              products={allProducts.length > 0 ? allProducts : products}
              categories={categories}
              orders={userOrders}
              coupons={coupons}
              onRefreshData={() => {
                invalidateClientProductCache();
                fetchData();
                fetchAllProducts(true);
                fetchFilteredProducts();
              }}
            />
          </ErrorBoundary>
        )}

        {/* Instagram Promotional Popup on Website Open */}
        {isInstagramPopupOpen && (
          <InstagramPopup
            isOpen={isInstagramPopupOpen}
            onClose={() => setIsInstagramPopupOpen(false)}
          />
        )}
      </Suspense>

      {/* Floating WhatsApp Quick Contact Button */}
      <WhatsAppFloatingButton />
    </div>
  );
}
