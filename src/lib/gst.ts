/**
 * Centralized GST Calculation Service (NEXRA 3D)
 *
 * Uses exact integer-paise arithmetic to avoid floating-point drift across
 * Custom Orders (Store Pickup & Home Delivery) and Website Storefront Orders
 * (Store Pickup & Home Delivery).
 */

export type GstPricingMode = 'EXCLUSIVE' | 'INCLUSIVE';
export type OrderDeliveryMethod = 'STORE_PICKUP' | 'HOME_DELIVERY';
export type GstTaxType = 'CGST_SGST' | 'IGST' | 'NONE';
export type ShippingTaxTreatment =
  | 'COMPOSITE_PRINCIPAL'
  | 'MIXED_HIGHEST'
  | 'INDEPENDENT_SAC'
  | 'EXEMPT';

export const DEFAULT_SUPPLIER_STATE = 'Telangana';
export const SUPPORTED_GST_RATES = [0, 5, 12, 18, 28] as const;

const STATE_ALIAS_MAP: Record<string, string> = {
  'ap': 'andhra pradesh',
  'andhra pradesh': 'andhra pradesh',
  'ar': 'arunachal pradesh',
  'arunachal pradesh': 'arunachal pradesh',
  'as': 'assam',
  'assam': 'assam',
  'br': 'bihar',
  'bihar': 'bihar',
  'cg': 'chhattisgarh',
  'chhattisgarh': 'chhattisgarh',
  'ga': 'goa',
  'goa': 'goa',
  'gj': 'gujarat',
  'gujarat': 'gujarat',
  'hr': 'haryana',
  'haryana': 'haryana',
  'hp': 'himachal pradesh',
  'himachal pradesh': 'himachal pradesh',
  'jh': 'jharkhand',
  'jharkhand': 'jharkhand',
  'ka': 'karnataka',
  'karnataka': 'karnataka',
  'kl': 'kerala',
  'kerala': 'kerala',
  'mp': 'madhya pradesh',
  'madhya pradesh': 'madhya pradesh',
  'mh': 'maharashtra',
  'maharashtra': 'maharashtra',
  'mn': 'manipur',
  'manipur': 'manipur',
  'ml': 'meghalaya',
  'meghalaya': 'meghalaya',
  'mz': 'mizoram',
  'mizoram': 'mizoram',
  'nl': 'nagaland',
  'nagaland': 'nagaland',
  'od': 'odisha',
  'or': 'odisha',
  'odisha': 'odisha',
  'orissa': 'odisha',
  'pb': 'punjab',
  'punjab': 'punjab',
  'rj': 'rajasthan',
  'rajasthan': 'rajasthan',
  'sk': 'sikkim',
  'sikkim': 'sikkim',
  'tn': 'tamil nadu',
  'tamil nadu': 'tamil nadu',
  'tamilnadu': 'tamil nadu',
  'ts': 'telangana',
  'tg': 'telangana',
  'telangana': 'telangana',
  'tr': 'tripura',
  'tripura': 'tripura',
  'up': 'uttar pradesh',
  'uttar pradesh': 'uttar pradesh',
  'uk': 'uttarakhand',
  'uttarakhand': 'uttarakhand',
  'uttaranchal': 'uttarakhand',
  'wb': 'west bengal',
  'west bengal': 'west bengal',
  'an': 'andaman and nicobar islands',
  'andaman and nicobar islands': 'andaman and nicobar islands',
  'ch': 'chandigarh',
  'chandigarh': 'chandigarh',
  'dn': 'dadra and nagar haveli and daman and diu',
  'dd': 'dadra and nagar haveli and daman and diu',
  'dl': 'delhi',
  'delhi': 'delhi',
  'nct of delhi': 'delhi',
  'new delhi': 'delhi',
  'jk': 'jammu and kashmir',
  'jammu and kashmir': 'jammu and kashmir',
  'la': 'ladakh',
  'ladakh': 'ladakh',
  'ld': 'lakshadweep',
  'lakshadweep': 'lakshadweep',
  'py': 'puducherry',
  'puducherry': 'puducherry',
  'pondicherry': 'puducherry'
};

const CANONICAL_STATE_DISPLAY: Record<string, string> = {
  'andhra pradesh': 'Andhra Pradesh',
  'arunachal pradesh': 'Arunachal Pradesh',
  'assam': 'Assam',
  'bihar': 'Bihar',
  'chhattisgarh': 'Chhattisgarh',
  'goa': 'Goa',
  'gujarat': 'Gujarat',
  'haryana': 'Haryana',
  'himachal pradesh': 'Himachal Pradesh',
  'jharkhand': 'Jharkhand',
  'karnataka': 'Karnataka',
  'kerala': 'Kerala',
  'madhya pradesh': 'Madhya Pradesh',
  'maharashtra': 'Maharashtra',
  'manipur': 'Manipur',
  'meghalaya': 'Meghalaya',
  'mizoram': 'Mizoram',
  'nagaland': 'Nagaland',
  'odisha': 'Odisha',
  'punjab': 'Punjab',
  'rajasthan': 'Rajasthan',
  'sikkim': 'Sikkim',
  'tamil nadu': 'Tamil Nadu',
  'telangana': 'Telangana',
  'tripura': 'Tripura',
  'uttar pradesh': 'Uttar Pradesh',
  'uttarakhand': 'Uttarakhand',
  'west bengal': 'West Bengal',
  'andaman and nicobar islands': 'Andaman and Nicobar Islands',
  'chandigarh': 'Chandigarh',
  'dadra and nagar haveli and daman and diu': 'Dadra and Nagar Haveli and Daman and Diu',
  'delhi': 'Delhi',
  'jammu and kashmir': 'Jammu and Kashmir',
  'ladakh': 'Ladakh',
  'lakshadweep': 'Lakshadweep',
  'puducherry': 'Puducherry'
};

export function normalizeIndianStateKey(rawState?: string | null): string {
  const cleaned = String(rawState || '')
    .trim()
    .toLowerCase()
    .replace(/\./g, '')
    .replace(/&/g, 'and')
    .replace(/\s+/g, ' ');
  if (!cleaned) return '';
  return STATE_ALIAS_MAP[cleaned] || cleaned;
}

export function formatIndianStateDisplay(rawState?: string | null, fallback = DEFAULT_SUPPLIER_STATE): string {
  const key = normalizeIndianStateKey(rawState);
  if (!key) return fallback;
  return CANONICAL_STATE_DISPLAY[key] || String(rawState || '').trim();
}

export function getSupplierState(): string {
  const envState =
    typeof process !== 'undefined' && process.env
      ? process.env.SUPPLIER_STATE || process.env.STORE_STATE || DEFAULT_SUPPLIER_STATE
      : DEFAULT_SUPPLIER_STATE;
  return formatIndianStateDisplay(envState, DEFAULT_SUPPLIER_STATE);
}

export function rupeesToPaise(amount: number | string | null | undefined): number {
  const n = Number(amount);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100);
}

export function paiseToRupees(paise: number): number {
  if (!Number.isFinite(paise)) return 0;
  return Math.round(paise) / 100;
}

export function clampGstRate(rate: number | string | null | undefined): number {
  const n = Number(rate);
  if (!Number.isFinite(n) || n < 0) return 0;
  if (n > 100) return 100;
  return Math.round(n * 100) / 100;
}

export interface GstLineItemInput {
  id?: string;
  name?: string;
  quantity: number;
  unitPrice: number;
  gstRate: number;
  pricingMode?: GstPricingMode;
}

export interface GstLineItemBreakdown {
  id?: string;
  name: string;
  quantity: number;
  unitPrice: number;
  unitPricePaise: number;
  gstRate: number;
  pricingMode: GstPricingMode;
  lineGrossAmount: number;
  discountAllocated: number;
  taxableAmount: number;
  gstAmount: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  lineTotal: number;
  taxablePaise: number;
  gstPaise: number;
  lineTotalPaise: number;
}

export interface GstCalculationInput {
  items: GstLineItemInput[];
  discountAmount?: number;
  deliveryMethod: OrderDeliveryMethod;
  deliveryCharges?: number;
  deliveryDiscountAmount?: number;
  deliveryChargesPricingMode?: GstPricingMode;
  deliveryGstRate?: number;
  shippingTaxTreatment?: ShippingTaxTreatment;
  carrierInwardGstMode?: GstPricingMode;
  carrierInwardGstRate?: number;
  supplierState?: string;
  supplierRegistered?: boolean;
  destinationState?: string | null;
  defaultPricingMode?: GstPricingMode;
}

export interface GstCalculationResult {
  deliveryMethod: OrderDeliveryMethod;
  supplierState: string;
  supplierRegistered: boolean;
  placeOfSupplyState: string;
  isIntraState: boolean;
  taxType: GstTaxType;
  gstMode: GstPricingMode;
  shippingTaxTreatment: ShippingTaxTreatment;
  effectiveGstRate: number;
  highestItemGstRate: number;
  deliveryGstRate: number;
  productSubtotal: number;
  productTaxableAmount: number;
  productGstAmount: number;
  discountAmount: number;
  deliveryGrossCharges: number;
  deliveryDiscountAmount: number;
  deliveryCharges: number;
  deliveryTaxableAmount: number;
  deliveryGstAmount: number;
  deliveryTotalWithGst: number;
  taxableAmount: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  totalGstAmount: number;
  finalPayableAmount: number;
  warnings: string[];
  paise: {
    productSubtotal: number;
    productTaxable: number;
    productGst: number;
    discount: number;
    deliveryCharges: number;
    deliveryTaxable: number;
    deliveryGst: number;
    taxable: number;
    cgst: number;
    sgst: number;
    igst: number;
    totalGst: number;
    finalPayable: number;
  };
  items: GstLineItemBreakdown[];
}

export function calculateGstBreakdown(input: GstCalculationInput): GstCalculationResult {
  const deliveryMethod: OrderDeliveryMethod =
    input.deliveryMethod === 'STORE_PICKUP' ? 'STORE_PICKUP' : 'HOME_DELIVERY';
  const defaultPricingMode: GstPricingMode =
    input.defaultPricingMode === 'INCLUSIVE' ? 'INCLUSIVE' : 'EXCLUSIVE';

  const supplierState = formatIndianStateDisplay(
    input.supplierState || getSupplierState(),
    DEFAULT_SUPPLIER_STATE
  );
  const placeOfSupplyState =
    deliveryMethod === 'STORE_PICKUP'
      ? supplierState
      : formatIndianStateDisplay(input.destinationState, supplierState);

  const isIntraState =
    normalizeIndianStateKey(placeOfSupplyState) === normalizeIndianStateKey(supplierState);

  const safeItems = Array.isArray(input.items) ? input.items : [];
  const rawGrossPerLine = safeItems.map((it) => {
    const qty = Math.max(0, Math.floor(Number(it.quantity) || 0));
    const unitPricePaise = Math.max(0, rupeesToPaise(it.unitPrice));
    return unitPricePaise * qty;
  });
  const totalGrossPaise = rawGrossPerLine.reduce((sum, p) => sum + p, 0);

  // Allocate order-level discount proportionally across items (exact paise)
  const requestedDiscountPaise = Math.max(0, rupeesToPaise(input.discountAmount));
  const totalDiscountPaise = Math.min(totalGrossPaise, requestedDiscountPaise);

  const lineDiscountsPaise = new Array<number>(safeItems.length).fill(0);
  if (totalDiscountPaise > 0 && totalGrossPaise > 0) {
    let assigned = 0;
    let maxIdx = 0;
    for (let i = 0; i < safeItems.length; i++) {
      if (rawGrossPerLine[i] > rawGrossPerLine[maxIdx]) maxIdx = i;
      const share = Math.floor((totalDiscountPaise * rawGrossPerLine[i]) / totalGrossPaise);
      lineDiscountsPaise[i] = share;
      assigned += share;
    }
    const remainder = totalDiscountPaise - assigned;
    if (remainder > 0 && safeItems.length > 0) {
      lineDiscountsPaise[maxIdx] += remainder;
    }
  }

  const supplierRegistered = input.supplierRegistered !== false;
  const warnings: string[] = [];

  if (!supplierRegistered) {
    warnings.push('Supplier is unregistered (or composition dealer): outward GST is forced to 0%.');
  }

  let productGrossPaise = 0;
  let productTaxablePaise = 0;
  let productGstPaise = 0;
  let dominantTaxablePaise = -1;
  let dominantGstRate = 0;
  let highestItemGstRate = 0;
  const distinctRates = new Set<number>();

  const itemBreakdowns: GstLineItemBreakdown[] = safeItems.map((it, idx) => {
    const qty = Math.max(0, Math.floor(Number(it.quantity) || 0));
    const unitPricePaise = Math.max(0, rupeesToPaise(it.unitPrice));
    const grossPaise = rawGrossPerLine[idx];
    const discountPaise = lineDiscountsPaise[idx] || 0;
    const netLinePaise = Math.max(0, grossPaise - discountPaise);
    const rate = supplierRegistered ? clampGstRate(it.gstRate) : 0;
    const rateBasisPoints = Math.round(rate * 100); // 18% -> 1800
    const mode: GstPricingMode = it.pricingMode === 'INCLUSIVE'
      ? 'INCLUSIVE'
      : it.pricingMode === 'EXCLUSIVE'
      ? 'EXCLUSIVE'
      : defaultPricingMode;

    if (rate > highestItemGstRate) highestItemGstRate = rate;
    distinctRates.add(rate);

    let taxablePaise = 0;
    let gstPaise = 0;
    let lineTotalPaise = 0;

    if (!supplierRegistered) {
      taxablePaise = netLinePaise;
      gstPaise = 0;
      lineTotalPaise = netLinePaise;
    } else if (mode === 'INCLUSIVE') {
      // Price already includes GST: extract base taxable value without double taxation
      taxablePaise =
        rateBasisPoints > 0
          ? Math.round((netLinePaise * 10000) / (10000 + rateBasisPoints))
          : netLinePaise;
      gstPaise = netLinePaise - taxablePaise;
      lineTotalPaise = netLinePaise;
    } else {
      taxablePaise = netLinePaise;
      gstPaise =
        rateBasisPoints > 0 ? Math.round((taxablePaise * rateBasisPoints) / 10000) : 0;
      lineTotalPaise = taxablePaise + gstPaise;
    }

    productGrossPaise += grossPaise;
    productTaxablePaise += taxablePaise;
    productGstPaise += gstPaise;

    if (taxablePaise > dominantTaxablePaise) {
      dominantTaxablePaise = taxablePaise;
      dominantGstRate = rate;
    }

    const cgstLinePaise = gstPaise > 0 && isIntraState ? Math.floor(gstPaise / 2) : 0;
    const sgstLinePaise = gstPaise > 0 && isIntraState ? gstPaise - cgstLinePaise : 0;
    const igstLinePaise = gstPaise > 0 && !isIntraState ? gstPaise : 0;

    return {
      id: it.id,
      name: String(it.name || 'Item'),
      quantity: qty,
      unitPrice: paiseToRupees(unitPricePaise),
      unitPricePaise,
      gstRate: rate,
      pricingMode: mode,
      lineGrossAmount: paiseToRupees(grossPaise),
      discountAllocated: paiseToRupees(discountPaise),
      taxableAmount: paiseToRupees(taxablePaise),
      gstAmount: paiseToRupees(gstPaise),
      cgstAmount: paiseToRupees(cgstLinePaise),
      sgstAmount: paiseToRupees(sgstLinePaise),
      igstAmount: paiseToRupees(igstLinePaise),
      lineTotal: paiseToRupees(lineTotalPaise),
      taxablePaise,
      gstPaise,
      lineTotalPaise
    };
  });

  // Delivery charges & outward customer GST treatment (decoupled from carrier inward GST)
  const rawGrossDeliveryPaise =
    deliveryMethod === 'STORE_PICKUP' ? 0 : Math.max(0, rupeesToPaise(input.deliveryCharges));
  const deliveryDiscountPaise =
    rawGrossDeliveryPaise === 0
      ? 0
      : Math.min(rawGrossDeliveryPaise, Math.max(0, rupeesToPaise(input.deliveryDiscountAmount)));
  const rawDeliveryPaise = Math.max(0, rawGrossDeliveryPaise - deliveryDiscountPaise);

  const requestedTreatment: ShippingTaxTreatment =
    input.shippingTaxTreatment || 'COMPOSITE_PRINCIPAL';

  if (distinctRates.size > 1 && requestedTreatment === 'COMPOSITE_PRINCIPAL' && input.deliveryGstRate === undefined && rawDeliveryPaise > 0) {
    warnings.push(
      'Mixed-rate cart detected with COMPOSITE_PRINCIPAL shipping treatment. Review whether supplies are naturally bundled (Sec. 8(a)) or mixed/independent (Sec. 8(b) / SAC).'
    );
  }

  let deliveryGstRate = 0;
  if (!supplierRegistered || rawDeliveryPaise === 0) {
    deliveryGstRate = 0;
  } else if (requestedTreatment === 'EXEMPT') {
    deliveryGstRate = 0;
  } else if (requestedTreatment === 'INDEPENDENT_SAC') {
    deliveryGstRate =
      input.deliveryGstRate !== undefined && input.deliveryGstRate !== null
        ? clampGstRate(input.deliveryGstRate)
        : 18;
  } else if (requestedTreatment === 'MIXED_HIGHEST') {
    deliveryGstRate =
      input.deliveryGstRate !== undefined && input.deliveryGstRate !== null
        ? clampGstRate(input.deliveryGstRate)
        : highestItemGstRate;
  } else {
    // COMPOSITE_PRINCIPAL (default backward-compatible mode)
    deliveryGstRate =
      input.deliveryGstRate !== undefined && input.deliveryGstRate !== null
        ? clampGstRate(input.deliveryGstRate)
        : dominantGstRate;
  }

  const deliveryMode: GstPricingMode =
    input.deliveryChargesPricingMode === 'INCLUSIVE'
      ? 'INCLUSIVE'
      : 'EXCLUSIVE';

  const deliveryRateBp = Math.round(deliveryGstRate * 100);
  let deliveryTaxablePaise = 0;
  let deliveryGstPaise = 0;
  let deliveryTotalPaise = 0;

  if (rawDeliveryPaise > 0) {
    if (!supplierRegistered) {
      deliveryTaxablePaise = rawDeliveryPaise;
      deliveryGstPaise = 0;
      deliveryTotalPaise = rawDeliveryPaise;
    } else if (deliveryMode === 'INCLUSIVE') {
      deliveryTaxablePaise =
        deliveryRateBp > 0
          ? Math.round((rawDeliveryPaise * 10000) / (10000 + deliveryRateBp))
          : rawDeliveryPaise;
      deliveryGstPaise = rawDeliveryPaise - deliveryTaxablePaise;
      deliveryTotalPaise = rawDeliveryPaise;
    } else {
      deliveryTaxablePaise = rawDeliveryPaise;
      deliveryGstPaise =
        deliveryRateBp > 0 ? Math.round((deliveryTaxablePaise * deliveryRateBp) / 10000) : 0;
      deliveryTotalPaise = deliveryTaxablePaise + deliveryGstPaise;
    }
  }

  const totalTaxablePaise = productTaxablePaise + deliveryTaxablePaise;
  const totalGstPaise = productGstPaise + deliveryGstPaise;
  const finalPayablePaise = totalTaxablePaise + totalGstPaise;

  const cgstPaise = totalGstPaise > 0 && isIntraState ? Math.floor(totalGstPaise / 2) : 0;
  const sgstPaise = totalGstPaise > 0 && isIntraState ? totalGstPaise - cgstPaise : 0;
  const igstPaise = totalGstPaise > 0 && !isIntraState ? totalGstPaise : 0;

  const taxType: GstTaxType =
    totalGstPaise === 0 ? 'NONE' : isIntraState ? 'CGST_SGST' : 'IGST';

  return {
    deliveryMethod,
    supplierState,
    supplierRegistered,
    placeOfSupplyState,
    isIntraState,
    taxType,
    gstMode: defaultPricingMode,
    shippingTaxTreatment: requestedTreatment,
    effectiveGstRate: !supplierRegistered
      ? 0
      : safeItems.length === 1
      ? clampGstRate(safeItems[0].gstRate)
      : dominantGstRate,
    highestItemGstRate: supplierRegistered ? highestItemGstRate : 0,
    deliveryGstRate,
    productSubtotal: paiseToRupees(productGrossPaise),
    productTaxableAmount: paiseToRupees(productTaxablePaise),
    productGstAmount: paiseToRupees(productGstPaise),
    discountAmount: paiseToRupees(totalDiscountPaise),
    deliveryGrossCharges: paiseToRupees(rawGrossDeliveryPaise),
    deliveryDiscountAmount: paiseToRupees(deliveryDiscountPaise),
    deliveryCharges: paiseToRupees(deliveryTaxablePaise),
    deliveryTaxableAmount: paiseToRupees(deliveryTaxablePaise),
    deliveryGstAmount: paiseToRupees(deliveryGstPaise),
    deliveryTotalWithGst: paiseToRupees(deliveryTotalPaise),
    taxableAmount: paiseToRupees(totalTaxablePaise),
    cgstAmount: paiseToRupees(cgstPaise),
    sgstAmount: paiseToRupees(sgstPaise),
    igstAmount: paiseToRupees(igstPaise),
    totalGstAmount: paiseToRupees(totalGstPaise),
    finalPayableAmount: paiseToRupees(finalPayablePaise),
    warnings,
    paise: {
      productSubtotal: productGrossPaise,
      productTaxable: productTaxablePaise,
      productGst: productGstPaise,
      discount: totalDiscountPaise,
      deliveryCharges: deliveryTaxablePaise,
      deliveryTaxable: deliveryTaxablePaise,
      deliveryGst: deliveryGstPaise,
      taxable: totalTaxablePaise,
      cgst: cgstPaise,
      sgst: sgstPaise,
      igst: igstPaise,
      totalGst: totalGstPaise,
      finalPayable: finalPayablePaise
    },
    items: itemBreakdowns
  };
}
