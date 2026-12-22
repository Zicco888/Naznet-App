export const UPLOAD_MAX_WIDTH = 1000;
export const UPLOAD_JPEG_QUALITY = 0.8;
export const UPLOAD_MAX_BYTES = 300 * 1024; // 300KB target max per uploaded image

/**
 * Convert any Blob/File to a base64 data URL using ArrayBuffer (memory-safe, avoids mobile FileReader.onerror)
 * with FileReader as secondary fallback.
 */
async function blobToDataUrlSafe(blob: Blob): Promise<string> {
  const mime = blob.type && blob.type.startsWith('image/') ? blob.type : 'image/jpeg';
  if (typeof blob.arrayBuffer === 'function') {
    try {
      const buffer = await blob.arrayBuffer();
      const bytes = new Uint8Array(buffer);
      if (bytes.byteLength === 0) return '';
      const chunkSize = 0x8000;
      let binary = '';
      for (let i = 0; i < bytes.length; i += chunkSize) {
        const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
        binary += String.fromCharCode.apply(null, Array.from(slice));
      }
      return `data:${mime};base64,${btoa(binary)}`;
    } catch {
      // fall through to FileReader
    }
  }

  return new Promise<string>((resolve) => {
    try {
      const reader = new FileReader();
      reader.onerror = () => resolve('');
      reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
      reader.readAsDataURL(blob);
    } catch {
      resolve('');
    }
  });
}

/**
 * Snapshot an input File/Blob into a guaranteed-readable in-memory Blob
 * so Android/mobile content:// file handles never expire mid-upload or on fallback.
 */
export async function cloneFileToMemory(file: File | Blob): Promise<File> {
  const fileName = file instanceof File && file.name ? file.name : `upload_${Date.now()}.jpg`;
  const fileType = file.type || 'image/jpeg';
  try {
    if (typeof file.arrayBuffer === 'function') {
      const buf = await file.arrayBuffer();
      return new File([buf], fileName, { type: fileType, lastModified: Date.now() });
    }
  } catch {
    // keep original file reference if arrayBuffer isn't permitted
  }
  return file instanceof File
    ? file
    : new File([file], fileName, { type: fileType, lastModified: Date.now() });
}

interface DecodedImageSource {
  width: number;
  height: number;
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void;
  cleanup: () => void;
}

async function decodeImageBlob(blob: Blob): Promise<DecodedImageSource | null> {
  // 1. Prefer createImageBitmap (fastest, avoids FileReader & handles EXIF orientation)
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(blob);
      return {
        width: bitmap.width || UPLOAD_MAX_WIDTH,
        height: bitmap.height || UPLOAD_MAX_WIDTH,
        draw: (ctx, w, h) => ctx.drawImage(bitmap, 0, 0, w, h),
        cleanup: () => {
          try {
            bitmap.close();
          } catch {
            // ignore
          }
        },
      };
    } catch {
      // fall through to ObjectURL / Image
    }
  }

  // 2. Fallback to URL.createObjectURL + HTMLImageElement
  if (typeof Image !== 'undefined' && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
    try {
      const objUrl = URL.createObjectURL(blob);
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('ObjectURL decode failed'));
        el.src = objUrl;
      });
      return {
        width: img.naturalWidth || img.width || UPLOAD_MAX_WIDTH,
        height: img.naturalHeight || img.height || UPLOAD_MAX_WIDTH,
        draw: (ctx, w, h) => ctx.drawImage(img, 0, 0, w, h),
        cleanup: () => {
          try {
            URL.revokeObjectURL(objUrl);
          } catch {
            // ignore
          }
        },
      };
    } catch {
      // fall through to data URL decode
    }
  }

  // 3. Final fallback: ArrayBuffer data URL + HTMLImageElement
  if (typeof Image !== 'undefined') {
    const rawDataUrl = await blobToDataUrlSafe(blob);
    if (!rawDataUrl) return null;
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('DataURL decode failed'));
        el.src = rawDataUrl;
      });
      return {
        width: img.naturalWidth || img.width || UPLOAD_MAX_WIDTH,
        height: img.naturalHeight || img.height || UPLOAD_MAX_WIDTH,
        draw: (ctx, w, h) => ctx.drawImage(img, 0, 0, w, h),
        cleanup: () => {},
      };
    } catch {
      return null;
    }
  }

  return null;
}

async function compressImageInternal(
  file: File,
  options?: {
    maxWidth?: number;
    quality?: number;
    maxBytes?: number;
  }
): Promise<{ file: File; dataUrl: string | null }> {
  const maxWidth = options?.maxWidth ?? UPLOAD_MAX_WIDTH;
  const initialQuality = options?.quality ?? UPLOAD_JPEG_QUALITY;
  const maxBytes = options?.maxBytes ?? UPLOAD_MAX_BYTES;

  const safeFile = await cloneFileToMemory(file);

  if (typeof document === 'undefined') {
    return { file: safeFile, dataUrl: null };
  }

  const decoded = await decodeImageBlob(safeFile);
  if (!decoded) {
    return { file: safeFile, dataUrl: null };
  }

  try {
    const natW = decoded.width;
    const natH = decoded.height;

    const renderCandidate = async (
      targetMaxDim: number,
      quality: number,
      mime: 'image/jpeg' | 'image/webp'
    ): Promise<{ blob: Blob | null; dataUrl: string | null; mime: 'image/jpeg' | 'image/webp' }> => {
      const scale = Math.min(1, targetMaxDim / Math.max(natW, natH));
      const w = Math.max(1, Math.round(natW * scale));
      const h = Math.max(1, Math.round(natH * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) return { blob: null, dataUrl: null, mime };
      if (mime === 'image/jpeg') {
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, w, h);
      }
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      decoded.draw(ctx, w, h);

      let dataUrl: string | null = null;
      try {
        const candidateUrl = canvas.toDataURL(mime, quality);
        if (candidateUrl && candidateUrl.startsWith(`data:${mime}`)) {
          dataUrl = candidateUrl;
        }
      } catch {
        dataUrl = null;
      }

      const blob = await new Promise<Blob | null>((resolve) => {
        try {
          canvas.toBlob((b) => resolve(b && b.size > 0 ? b : null), mime, quality);
        } catch {
          resolve(null);
        }
      });

      const actualMime: 'image/jpeg' | 'image/webp' =
        blob?.type === 'image/webp' ? 'image/webp' : 'image/jpeg';

      return { blob, dataUrl, mime: actualMime };
    };

    const attempts: Array<{ dim: number; q: number; mime: 'image/jpeg' | 'image/webp' }> = [
      { dim: maxWidth, q: initialQuality, mime: 'image/jpeg' },
      { dim: maxWidth, q: 0.72, mime: 'image/jpeg' },
      { dim: maxWidth, q: 0.75, mime: 'image/webp' },
      { dim: maxWidth, q: 0.62, mime: 'image/jpeg' },
      { dim: Math.min(maxWidth, 850), q: 0.65, mime: 'image/jpeg' },
      { dim: Math.min(maxWidth, 750), q: 0.58, mime: 'image/jpeg' },
      { dim: Math.min(maxWidth, 640), q: 0.52, mime: 'image/jpeg' },
    ];

    let bestBlob: Blob | null = null;
    let bestDataUrl: string | null = null;
    let bestMime: 'image/jpeg' | 'image/webp' = 'image/jpeg';
    let bestSize = Infinity;

    for (const attempt of attempts) {
      const { blob, dataUrl, mime } = await renderCandidate(attempt.dim, attempt.q, attempt.mime);
      const estSize = blob
        ? blob.size
        : dataUrl
        ? Math.ceil((dataUrl.length * 3) / 4)
        : Infinity;

      if (estSize < bestSize) {
        bestSize = estSize;
        if (blob) {
          bestBlob = blob;
          bestMime = mime;
        }
        if (dataUrl) bestDataUrl = dataUrl;
      }

      if (estSize <= maxBytes) {
        break;
      }
    }

    const baseName = (safeFile.name || 'image').replace(/\.[^/.]+$/, '');
    if (bestBlob && bestBlob.size > 0) {
      const ext = bestMime === 'image/webp' ? 'webp' : 'jpg';
      return {
        file: new File([bestBlob], `${baseName}.${ext}`, {
          type: bestMime,
          lastModified: Date.now(),
        }),
        dataUrl: bestDataUrl,
      };
    }

    return { file: safeFile, dataUrl: bestDataUrl };
  } catch {
    return { file: safeFile, dataUrl: null };
  } finally {
    decoded.cleanup();
  }
}

/**
 * Compress & resize an image File on the client BEFORE uploading to Cloudinary.
 * - Max width/height: 1000px (preserves aspect ratio, never upscales)
 * - Format: JPEG (80% quality) / WebP fallback
 * - Targets under 300KB; falls back safely to original file if compression fails.
 */
export async function compressImageBeforeUpload(
  file: File,
  options?: {
    maxWidth?: number;
    quality?: number;
    maxBytes?: number;
  }
): Promise<File> {
  try {
    const { file: compressed } = await compressImageInternal(file, options);
    return compressed && compressed.size > 0 ? compressed : file;
  } catch {
    return file;
  }
}

/**
 * Compress a File into a small JPEG/WebP Data URL (max 1000px, <= 300KB)
 * used ONLY as an offline fallback if Cloudinary upload is temporarily unreachable.
 */
export async function compressImageToSmallDataUrl(
  file: File,
  maxWidth = UPLOAD_MAX_WIDTH,
  quality = UPLOAD_JPEG_QUALITY,
  maxBytes = UPLOAD_MAX_BYTES
): Promise<string> {
  const { file: compressed, dataUrl } = await compressImageInternal(file, {
    maxWidth,
    quality,
    maxBytes,
  });

  if (dataUrl && dataUrl.startsWith('data:image/')) {
    return dataUrl;
  }

  const fallbackFromCompressed = await blobToDataUrlSafe(compressed);
  if (fallbackFromCompressed && fallbackFromCompressed.startsWith('data:image/')) {
    return fallbackFromCompressed;
  }

  const fallbackFromOriginal = await blobToDataUrlSafe(file);
  if (fallbackFromOriginal && fallbackFromOriginal.startsWith('data:image/')) {
    return fallbackFromOriginal;
  }

  throw new Error('Could not read the selected image. Please choose another image.');
}

function sanitizeImageDisplayUrl(rawUrl?: string | null): string {
  if (!rawUrl || typeof rawUrl !== 'string') return '';
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  if (
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('/') ||
    trimmed.startsWith('data:image/') ||
    trimmed.startsWith('blob:')
  ) {
    return trimmed;
  }
  return '';
}

/**
 * Apply Cloudinary auto-compression transformation (`f_auto,q_auto` or `f_auto,q_auto,w_<width>`)
 * to Cloudinary URLs without double-applying transforms or mutating non-Cloudinary URLs.
 */
export function toCloudinaryOptimizedUrl(rawUrl?: string | null, width?: number): string {
  const safe = sanitizeImageDisplayUrl(rawUrl);
  if (!safe) return '';
  if (!safe.includes('res.cloudinary.com') || !safe.includes('/image/upload/')) {
    return safe;
  }

  const transform =
    typeof width === 'number' && width > 0
      ? `f_auto,q_auto,w_${Math.max(100, Math.min(1200, Math.round(width)))}`
      : 'f_auto,q_auto';
  const marker = '/image/upload/';
  const idx = safe.indexOf(marker);
  if (idx === -1) return safe;

  const prefix = safe.slice(0, idx + marker.length);
  const rest = safe.slice(idx + marker.length);

  // Replace existing f_auto/q_auto/w_ transform segment if present
  const firstSlash = rest.indexOf('/');
  if (firstSlash > 0) {
    const firstSeg = rest.slice(0, firstSlash);
    if (/(^|,)(f_auto|q_auto|w_\d+|c_)/.test(firstSeg)) {
      return `${prefix}${transform}/${rest.slice(firstSlash + 1)}`;
    }
  }

  return `${prefix}${transform}/${rest}`;
}

/**
 * Thumbnail display URL (Cloudinary auto-compressed `f_auto,q_auto,w_400` or requested width).
 */
export function getThumbnailImageUrl(
  rawUrl?: string | null,
  options?: {
    width?: number;
    height?: number;
    resize?: 'cover' | 'contain' | 'fill';
    quality?: number;
  }
): string {
  return toCloudinaryOptimizedUrl(rawUrl, options?.width ?? 400);
}

export function getThumbnailUrl(rawUrl?: string | null): string {
  return toCloudinaryOptimizedUrl(rawUrl, 400);
}

export function getDetailImageUrl(rawUrl?: string | null, width = 1000, _quality = 80): string {
  return toCloudinaryOptimizedUrl(rawUrl, width);
}

export function getFullUrl(rawUrl?: string | null): string {
  return toCloudinaryOptimizedUrl(rawUrl, 1000);
}

/**
 * Safe image onError handler: retries raw URL or falls back to placeholder image.
 */
export function handleOptimizedImageError(
  img: HTMLImageElement,
  originalUrl: string | null | undefined,
  placeholderUrl?: string
): void {
  const currentSrc = img.getAttribute('src') || '';
  const alreadyRetriedOriginal = img.dataset.fallbackOriginal === '1';

  if (!alreadyRetriedOriginal && originalUrl && currentSrc !== originalUrl) {
    img.dataset.fallbackOriginal = '1';
    img.src = sanitizeImageDisplayUrl(originalUrl);
    return;
  }

  if (placeholderUrl && img.dataset.fallbackPlaceholder !== '1') {
    img.dataset.fallbackPlaceholder = '1';
    img.src = placeholderUrl;
  }
}

// ---------------------------------------------------------------------------
// Lightweight In-Memory Session Cache (5-minute default TTL + Request Deduplication)
// ---------------------------------------------------------------------------
export const CACHE_TTL_5_MIN_MS = 5 * 60 * 1000; // 300,000 ms (5 minutes)

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const memoryCache = new Map<string, CacheEntry<any>>();
const inFlightCache = new Map<string, Promise<any>>();

export function getCachedValue<T>(key: string): T | null {
  const entry = memoryCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    memoryCache.delete(key);
    return null;
  }
  return entry.value as T;
}

export function setCachedValue<T>(key: string, value: T, ttlMs = CACHE_TTL_5_MIN_MS): void {
  memoryCache.set(key, {
    value,
    expiresAt: Date.now() + ttlMs,
  });
}

export async function getOrFetchCached<T>(
  key: string,
  fetcher: () => Promise<T>,
  options?: {
    ttlMs?: number;
    forceRefresh?: boolean;
    shouldCache?: (value: T) => boolean;
  }
): Promise<T> {
  const ttlMs = options?.ttlMs ?? CACHE_TTL_5_MIN_MS;
  const forceRefresh = Boolean(options?.forceRefresh);

  if (!forceRefresh) {
    const cached = getCachedValue<T>(key);
    if (cached !== null) {
      return cached;
    }
    const existingFlight = inFlightCache.get(key);
    if (existingFlight) {
      return existingFlight as Promise<T>;
    }
  }

  const flight = fetcher()
    .then((result) => {
      if (!options?.shouldCache || options.shouldCache(result)) {
        setCachedValue(key, result, ttlMs);
      }
      return result;
    })
    .finally(() => {
      if (inFlightCache.get(key) === flight) {
        inFlightCache.delete(key);
      }
    });

  inFlightCache.set(key, flight);
  return flight;
}

export function invalidateCachePrefix(prefix: string): void {
  for (const k of Array.from(memoryCache.keys())) {
    if (k.startsWith(prefix)) {
      memoryCache.delete(k);
    }
  }
  for (const k of Array.from(inFlightCache.keys())) {
    if (k.startsWith(prefix)) {
      inFlightCache.delete(k);
    }
  }
}
