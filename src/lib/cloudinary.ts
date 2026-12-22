import {
  cloneFileToMemory,
  compressImageBeforeUpload,
  toCloudinaryOptimizedUrl,
  UPLOAD_MAX_WIDTH,
  UPLOAD_JPEG_QUALITY,
  UPLOAD_MAX_BYTES,
} from './imageOptimization';

export const CLOUDINARY_CLOUD_NAME =
  (typeof import.meta !== 'undefined' && (import.meta as any).env?.VITE_CLOUDINARY_CLOUD_NAME) ||
  'hzdgdand';

export const CLOUDINARY_UPLOAD_PRESET =
  (typeof import.meta !== 'undefined' && (import.meta as any).env?.VITE_CLOUDINARY_UPLOAD_PRESET) ||
  'naznet_products';

export const CLOUDINARY_UPLOAD_URL = `https://api.cloudinary.com/v1_1/${CLOUDINARY_CLOUD_NAME}/image/upload`;

export const CLOUDINARY_PRODUCTS_FOLDER = 'naznet/products';
export const CLOUDINARY_SHOPS_FOLDER = 'naznet/shops';
export const CLOUDINARY_AVATARS_FOLDER = 'naznet/avatars';
export const CLOUDINARY_KYC_FOLDER = 'naznet/kyc';
export const CLOUDINARY_EASYBUY_FOLDER = 'naznet/easybuy';
export const CLOUDINARY_DEFAULT_FOLDER = 'naznet/products';

export interface CloudinaryUploadResult {
  url: string;
  rawUrl: string;
  publicId: string;
  bytes?: number;
  format?: string;
}

/**
 * Validate an image URL before rendering so untrusted schemes (e.g. javascript:) can never execute.
 */
export function getSafeImageUrl(rawUrl?: string | null): string {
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

async function postFileToCloudinary(file: File | Blob, folder: string) {
  const formData = new FormData();
  formData.append('file', file);
  formData.append('upload_preset', CLOUDINARY_UPLOAD_PRESET);
  formData.append('folder', folder);

  const response = await fetch(CLOUDINARY_UPLOAD_URL, {
    method: 'POST',
    body: formData,
  });

  const payload = await response.json().catch(() => null);
  return { response, payload };
}

/**
 * Automatically compress any size image in the browser (max 1000px width/height, JPEG/WebP 80%, target <300KB)
 * and upload directly to Cloudinary.
 * - Never blocks on file size.
 * - If compression fails or produces an unusable blob, automatically falls back to uploading the original file.
 * - Returns the Cloudinary secure_url with `f_auto,q_auto`.
 */
export async function uploadImageToCloudinaryDetailed(
  file: File | Blob,
  options?: {
    folder?: string;
    maxWidth?: number;
    quality?: number;
    maxBytes?: number;
  }
): Promise<CloudinaryUploadResult> {
  if (!file) {
    throw new Error('No image file provided.');
  }

  const folder = options?.folder || CLOUDINARY_DEFAULT_FOLDER;
  const inputFile = await cloneFileToMemory(file);

  let fileToUpload: File = inputFile;
  try {
    const compressed = await compressImageBeforeUpload(inputFile, {
      maxWidth: options?.maxWidth ?? UPLOAD_MAX_WIDTH,
      quality: options?.quality ?? UPLOAD_JPEG_QUALITY,
      maxBytes: options?.maxBytes ?? UPLOAD_MAX_BYTES,
    });
    if (compressed && compressed.size > 0) {
      fileToUpload = compressed;
    }
  } catch (compErr) {
    console.warn('[ImageOptimization] Compression failed, falling back to original file:', compErr);
    fileToUpload = inputFile;
  }

  let { response, payload } = await postFileToCloudinary(fileToUpload, folder);

  // If Cloudinary rejected the compressed file, retry once with the original file as fallback
  if ((!response.ok || !payload?.secure_url) && fileToUpload !== inputFile) {
    console.warn('[Cloudinary] Compressed upload failed, retrying with original file...');
    const retry = await postFileToCloudinary(inputFile, folder);
    response = retry.response;
    payload = retry.payload;
    if (response.ok && payload?.secure_url) {
      fileToUpload = inputFile;
    }
  }

  if (!response.ok || !payload?.secure_url) {
    const errMsg =
      payload?.error?.message ||
      `Cloudinary upload failed (HTTP ${response.status}).`;
    throw new Error(errMsg);
  }

  const rawSecureUrl = String(payload.secure_url);
  const optimizedUrl = toCloudinaryOptimizedUrl(rawSecureUrl);

  return {
    url: optimizedUrl,
    rawUrl: rawSecureUrl,
    publicId: String(payload.public_id || ''),
    bytes: typeof payload.bytes === 'number' ? payload.bytes : fileToUpload.size,
    format: typeof payload.format === 'string' ? payload.format : 'jpg',
  };
}

/**
 * Compress image (max 1000px, JPEG/WebP 80%, <300KB) and upload to Cloudinary,
 * returning the `f_auto,q_auto` Cloudinary HTTPS URL.
 */
export async function uploadImageToCloudinary(
  file: File | Blob,
  options?: {
    folder?: string;
    maxWidth?: number;
    quality?: number;
    maxBytes?: number;
  }
): Promise<string> {
  const result = await uploadImageToCloudinaryDetailed(file, options);
  return result.url;
}
