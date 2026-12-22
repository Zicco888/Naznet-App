import QRCode from 'qrcode';
import { pbDb, runPbRequest, escapePbFilterValue } from './pocketbaseClient';
import { SingleShopTarget } from './nigeriaDirectory';
import {
  normalizeBusinessCategory,
  resolveShopBusinessCategory,
  resolveShopCacRcNumber,
} from './businessCategories';
import { resolveShopPhotoFields } from './shopInvoices';
import { resolveShopSellingLocation } from './sellingLocation';
import { getThumbnailUrl } from './imageOptimization';

export const NAZNET_QR_BRAND_COLOR = '#4F2EBF';
// Deep dark Naznet purple for maximum QR contrast while staying on-brand
export const NAZNET_QR_MODULE_COLOR = '#1E0B4B';
export const NAZNET_SHOP_QR_PREFIX = 'NAZNET_SHOP:';
const SHOP_QR_LOCAL_KEY = 'naznet_shop_qr_codes_v1';

export interface ShopQrCardInput {
  shopId: string;
  shopName: string;
  logoUrl?: string | null;
  marketName?: string | null;
  state?: string | null;
  phone?: string | null;
}

/**
 * ONE FORMAT FOR ALL:
 * Always encode ONLY `NAZNET_SHOP:<SHOP_ID>` (no URL, no JSON, no scheme).
 */
export function buildShopQrPayload(shopId: string): string {
  const cleanId = String(shopId || '').trim();
  return `${NAZNET_SHOP_QR_PREFIX}${cleanId}`;
}

/**
 * Parse a scanned QR string and return the Naznet shopId if valid, or null if invalid.
 * Accepts:
 * 1. "NAZNET_SHOP:<shopId>" (primary canonical format)
 * 2. "NAZNET_SHOP=<shopId>" (or anywhere inside scanned text)
 * 3. Bare Shop ID alone (alphanumeric / UUID / PocketBase ID, 8–64 chars, no spaces)
 */
export function parseNaznetShopQrPayload(raw: string): string | null {
  const text = String(raw || '').trim();
  if (!text) return null;

  // 1. Primary format: NAZNET_SHOP:<shopId> (starts with or contains NAZNET_SHOP:)
  const colonPrefixMatch = text.match(/NAZNET_SHOP\s*:\s*([A-Za-z0-9_-]{4,64})/i);
  if (colonPrefixMatch?.[1]) {
    return colonPrefixMatch[1].trim();
  }

  // 2. Alternate format: NAZNET_SHOP=<shopId>
  const eqPrefixMatch = text.match(/NAZNET_SHOP\s*=\s*([A-Za-z0-9_-]{4,64})/i);
  if (eqPrefixMatch?.[1]) {
    return eqPrefixMatch[1].trim();
  }

  // 3. Bare Shop ID alone (PocketBase 15-char ID or UUID, no spaces or URL slashes)
  if (/^[A-Za-z0-9_-]{8,64}$/.test(text)) {
    return text;
  }

  return null;
}

function readLocalShopQrMap(): Record<string, string> {
  if (typeof localStorage === 'undefined') return {};
  try {
    const raw = localStorage.getItem(SHOP_QR_LOCAL_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function writeLocalShopQr(shopId: string, qrValue: string): void {
  if (typeof localStorage === 'undefined' || !shopId) return;
  try {
    const map = readLocalShopQrMap();
    map[shopId] = qrValue;
    localStorage.setItem(SHOP_QR_LOCAL_KEY, JSON.stringify(map));
  } catch {
    // ignore
  }
}

export function hasLocalShopQr(shopId?: string | null): boolean {
  if (!shopId) return false;
  const map = readLocalShopQrMap();
  return Boolean(map[String(shopId).trim()]);
}

/**
 * Save qrValue = "NAZNET_SHOP:" + shopId on the shop record in PocketBase (`vendors` / `shops`).
 */
export async function saveShopQrCodeToPocketBase(
  shopId: string
): Promise<{ success: boolean; savedToPocketBase: boolean; qrValue: string }> {
  const cleanId = String(shopId || '').trim();
  if (!cleanId) {
    return { success: false, savedToPocketBase: false, qrValue: '' };
  }

  const qrValue = buildShopQrPayload(cleanId);
  writeLocalShopQr(cleanId, qrValue);

  // 1. Try via pbDb (automatically resolves logical `shops` -> PocketBase `vendors` or `shops`)
  try {
    const { error } = await pbDb.from('shops').update({ qrValue }).eq('id', cleanId);
    if (!error) {
      return { success: true, savedToPocketBase: true, qrValue };
    }
  } catch {
    // try direct collection updates below
  }

  // 2. Direct PocketBase update across candidate collections & field names
  const collections = ['vendors', 'shops'];
  const payloads: Array<Record<string, any>> = [
    { qrValue },
    { qr_value: qrValue },
    { qrCode: qrValue },
  ];

  for (const colName of collections) {
    let colMissing = false;
    for (const payload of payloads) {
      try {
        await runPbRequest((client) => client.collection(colName).update(cleanId, payload));
        return { success: true, savedToPocketBase: true, qrValue };
      } catch (err: any) {
        const status = Number(err?.status ?? err?.response?.code ?? 0);
        if (status === 404) {
          colMissing = true;
          break;
        }
      }
    }
    if (colMissing) continue;
  }

  return { success: true, savedToPocketBase: false, qrValue };
}

/**
 * Fetch a shop by ID (or qrValue) from PocketBase (`vendors` / `shops` / `pb_vendors`)
 * and map it into a complete SingleShopTarget so SingleShopScreen opens that shop & its products directly.
 */
export async function fetchShopByIdFromPocketBase(
  shopId: string
): Promise<{ found: boolean; target?: SingleShopTarget; error?: string }> {
  const cleanId = String(shopId || '').trim();
  if (!cleanId) {
    return { found: false, error: 'Invalid Naznet Shop QR' };
  }

  const expectedQrValue = buildShopQrPayload(cleanId);
  let row: any = null;

  // 1. Primary lookup via pbDb (automatically resolves `shops` -> `vendors` / `shops` and normalizes fields)
  try {
    const { data } = await pbDb.from('shops').select('*').eq('id', cleanId).maybeSingle();
    if (data && data.id) {
      row = data;
    }
  } catch {
    // fallback below
  }

  // 2. Direct PocketBase lookup across `vendors`, `shops`, and `pb_vendors`
  if (!row) {
    const collections = ['vendors', 'shops', 'pb_vendors'];
    for (const colName of collections) {
      try {
        const found = await runPbRequest((client) => client.collection(colName).getOne(cleanId));
        if (found && found.id) {
          row = found;
          break;
        }
      } catch {
        // try filter match on qrValue / qrCode / id
        const escId = escapePbFilterValue(cleanId);
        const escQr = escapePbFilterValue(expectedQrValue);
        const filters = [
          `qrValue = "${escQr}"`,
          `qrCode = "${escQr}"`,
          `qrCode = "${escId}"`,
          `id = "${escId}"`,
        ];
        for (const filter of filters) {
          try {
            const res: any = await runPbRequest((client) =>
              client.collection(colName).getList(1, 1, { filter })
            );
            if (Array.isArray(res?.items) && res.items.length > 0) {
              row = res.items[0];
              break;
            }
          } catch {
            // continue
          }
        }
        if (row) break;
      }
    }
  }

  if (!row || !row.id) {
    return { found: false, error: 'Invalid Naznet Shop QR' };
  }

  const photos = resolveShopPhotoFields(row);
  const category = normalizeBusinessCategory(resolveShopBusinessCategory(row));
  const rcNum = resolveShopCacRcNumber(row);
  const sellingLoc = resolveShopSellingLocation(row, row.state || null);

  const target: SingleShopTarget = {
    shopId: String(row.id),
    shopName: String(row.name || row.shop_name || 'Naznet Verified Shop'),
    ownerId: row.owner_id ? String(row.owner_id) : row.user_id ? String(row.user_id) : null,
    ownerName: row.owner_name ? String(row.owner_name) : null,
    ownerPhotoUrl: photos.ownerPhotoUrl || null,
    logoUrl: photos.logoUrl || null,
    cacCertificateUrl: photos.cacCertificateUrl || null,
    cacRcNumber: rcNum || null,
    cacVerified: Boolean(row.cac_verified || photos.cacCertificateUrl),
    businessCategory: category,
    stallNumber: row.stall_number ? String(row.stall_number) : null,
    marketName: row.market_name || row.market ? String(row.market_name || row.market) : null,
    state: row.state ? String(row.state) : null,
    city: row.city ? String(row.city) : null,
    sellingLocation: sellingLoc || null,
    phone: row.phone ? String(row.phone) : null,
    description: row.description ? String(row.description) : null,
    businessType: row.business_type || row.category ? String(row.business_type || row.category) : null,
    rating: Number(row.rating) || 4.9,
    isVerified: String(row.status || 'active').toLowerCase() !== 'pending',
    createdAt: row.created || row.created_at || null,
    returnTo: 'market',
  };

  return { found: true, target };
}

async function loadCorsSafeImage(url?: string | null): Promise<HTMLImageElement | null> {
  const clean = String(url || '').trim();
  if (!clean || typeof window === 'undefined') return null;

  const tryLoad = (src: string, useCors: boolean) =>
    new Promise<HTMLImageElement | null>((resolve) => {
      const img = new Image();
      if (useCors) img.crossOrigin = 'anonymous';
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = src;
    });

  const thumbUrl = getThumbnailUrl(clean) || clean;
  const direct = await tryLoad(thumbUrl, true);
  if (direct) return direct;

  if (!clean.startsWith('data:')) {
    try {
      const resp = await fetch(clean, { mode: 'cors', cache: 'no-cache' });
      if (resp.ok) {
        const blob = await resp.blob();
        const dataUrl = await new Promise<string | null>((resolve) => {
          const reader = new FileReader();
          reader.onloadend = () =>
            resolve(typeof reader.result === 'string' ? reader.result : null);
          reader.onerror = () => resolve(null);
          reader.readAsDataURL(blob);
        });
        if (dataUrl) return await tryLoad(dataUrl, false);
      }
    } catch {
      // fallback to initials
    }
  }
  return null;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

/**
 * Generate a crisp, high-contrast, print-ready PNG of the Naznet Shop QR Card.
 * Encodes ONLY `NAZNET_SHOP:<shopId>` with generous white quiet zone for instant scanning.
 */
export async function generateShopQrCardPng(input: ShopQrCardInput): Promise<{
  dataUrl: string;
  blob: Blob | null;
  fileName: string;
}> {
  const payload = buildShopQrPayload(input.shopId);
  const W = 840;
  const H = 1080;

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas not available');
  }

  // Pure white background
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, W, H);

  // Outer Naznet purple frame (#4F2EBF)
  ctx.strokeStyle = NAZNET_QR_BRAND_COLOR;
  ctx.lineWidth = 14;
  drawRoundedRect(ctx, 20, 20, W - 40, H - 40, 36);
  ctx.stroke();

  // Top Naznet Brand Header Banner
  const headerGrad = ctx.createLinearGradient(20, 20, W - 20, 175);
  headerGrad.addColorStop(0, '#4F2EBF');
  headerGrad.addColorStop(1, '#7C3AED');
  ctx.fillStyle = headerGrad;
  ctx.save();
  drawRoundedRect(ctx, 20, 20, W - 40, 155, 32);
  ctx.clip();
  ctx.fillRect(20, 20, W - 40, 155);
  ctx.restore();

  ctx.textAlign = 'center';
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '900 40px system-ui, -apple-system, sans-serif';
  ctx.fillText('NAZNET MARKET', W / 2, 92);

  ctx.fillStyle = '#E9D5FF';
  ctx.font = '700 22px system-ui, -apple-system, sans-serif';
  ctx.fillText('SCAN QR TO VISIT SHOP & BUY PRODUCTS', W / 2, 138);

  // Pure White QR Container Box with generous quiet zone for instant Camera + Gallery scanning
  const qrBoxSize = 516;
  const qrBoxX = (W - qrBoxSize) / 2;
  const qrBoxY = 208;

  ctx.fillStyle = '#FFFFFF';
  drawRoundedRect(ctx, qrBoxX, qrBoxY, qrBoxSize, qrBoxSize, 28);
  ctx.fill();
  ctx.strokeStyle = '#DDD6FE';
  ctx.lineWidth = 4;
  ctx.stroke();

  // Render crisp high-contrast QR code onto offscreen canvas
  const qrCanvas = document.createElement('canvas');
  await QRCode.toCanvas(qrCanvas, payload, {
    width: 472,
    margin: 4,
    errorCorrectionLevel: 'M',
    color: {
      dark: NAZNET_QR_MODULE_COLOR,
      light: '#FFFFFF',
    },
  });

  const qrDrawX = (W - 472) / 2;
  const qrDrawY = qrBoxY + 22;
  ctx.drawImage(qrCanvas, qrDrawX, qrDrawY, 472, 472);

  // Shop Logo (Circular with Naznet purple ring) + Shop Name below QR
  const logoCenterY = 795;
  const logoRadius = 46;
  const loadedLogo = await loadCorsSafeImage(input.logoUrl);

  ctx.fillStyle = '#F3E8FF';
  ctx.beginPath();
  ctx.arc(W / 2, logoCenterY, logoRadius, 0, Math.PI * 2);
  ctx.fill();

  let drewLogo = false;
  if (loadedLogo) {
    try {
      ctx.save();
      ctx.beginPath();
      ctx.arc(W / 2, logoCenterY, logoRadius - 3, 0, Math.PI * 2);
      ctx.closePath();
      ctx.clip();
      const iw = loadedLogo.naturalWidth || loadedLogo.width || 100;
      const ih = loadedLogo.naturalHeight || loadedLogo.height || 100;
      const box = (logoRadius - 3) * 2;
      const scale = Math.max(box / iw, box / ih);
      const dw = iw * scale;
      const dh = ih * scale;
      ctx.drawImage(loadedLogo, W / 2 - dw / 2, logoCenterY - dh / 2, dw, dh);
      ctx.restore();
      drewLogo = true;
    } catch {
      ctx.restore();
      drewLogo = false;
    }
  }

  if (!drewLogo) {
    const initials = (input.shopName || 'NZ')
      .trim()
      .split(/\s+/)
      .map((w) => w[0])
      .join('')
      .toUpperCase()
      .slice(0, 2);
    ctx.fillStyle = NAZNET_QR_BRAND_COLOR;
    ctx.font = '900 32px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(initials || 'NZ', W / 2, logoCenterY + 11);
  }

  ctx.strokeStyle = NAZNET_QR_BRAND_COLOR;
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(W / 2, logoCenterY, logoRadius, 0, Math.PI * 2);
  ctx.stroke();

  // Shop Name
  ctx.fillStyle = '#0F172A';
  ctx.font = '900 36px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  const cleanShopName = (input.shopName || 'Naznet Verified Shop').trim();
  ctx.fillText(cleanShopName.slice(0, 32), W / 2, 892);

  // Market / Location line
  const locationLine = [input.marketName, input.state].filter(Boolean).join(', ');
  if (locationLine) {
    ctx.fillStyle = '#475569';
    ctx.font = '700 22px system-ui, -apple-system, sans-serif';
    ctx.fillText(locationLine.slice(0, 48), W / 2, 932);
  }

  // Footer pill
  ctx.fillStyle = '#EDE9FE';
  drawRoundedRect(ctx, 110, 962, W - 220, 56, 28);
  ctx.fill();
  ctx.fillStyle = NAZNET_QR_BRAND_COLOR;
  ctx.font = '800 20px system-ui, -apple-system, sans-serif';
  ctx.fillText('Open Naznet Market → Tap QR Scanner → Shop Safely', W / 2, 997);

  const safeSlug = (input.shopName || 'shop')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 32);
  const fileName = `naznet-qr-${safeSlug || input.shopId}.png`;

  const dataUrl = canvas.toDataURL('image/png');
  const blob = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob((b) => resolve(b), 'image/png', 1);
  });

  return { dataUrl, blob, fileName };
}

/**
 * Trigger direct PNG download of the Shop QR card to the user's phone/device.
 */
export async function downloadShopQrCardPng(input: ShopQrCardInput): Promise<{ success: boolean }> {
  const { dataUrl, fileName } = await generateShopQrCardPng(input);
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  return { success: true };
}

/**
 * Share the Shop QR card PNG image using native share sheet (WhatsApp, etc.),
 * falling back cleanly to downloading the PNG if unsupported.
 */
export async function shareShopQrCardImage(
  input: ShopQrCardInput
): Promise<{ shared: boolean; method: 'native_file' | 'whatsapp_fallback'; message: string }> {
  const { dataUrl, blob, fileName } = await generateShopQrCardPng(input);
  const shareText = `Scan our Naznet Market Shop QR Code to view all products in ${input.shopName} and shop with 100% Escrow Protection! (${buildShopQrPayload(input.shopId)})`;

  if (blob && typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      const file = new File([blob], fileName, { type: 'image/png' });
      const canShareFiles =
        typeof navigator.canShare === 'function' ? navigator.canShare({ files: [file] }) : true;
      if (canShareFiles) {
        await navigator.share({
          title: `${input.shopName} — Naznet Shop QR Code`,
          text: shareText,
          files: [file],
        });
        return { shared: true, method: 'native_file', message: 'QR Code shared ✓' };
      }
    } catch (err: any) {
      if (err?.name === 'AbortError') {
        return { shared: false, method: 'native_file', message: 'Share cancelled' };
      }
    }
  }

  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);

  return {
    shared: true,
    method: 'whatsapp_fallback',
    message: 'QR PNG saved! You can now share it on WhatsApp or print it.',
  };
}
