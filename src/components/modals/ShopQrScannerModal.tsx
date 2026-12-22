import React, { useCallback, useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import {
  X,
  QrCode,
  Camera,
  Upload,
  AlertCircle,
  Loader2,
  RefreshCw,
  Store,
} from 'lucide-react';
import {
  fetchShopByIdFromPocketBase,
  parseNaznetShopQrPayload,
} from '../../lib/shopQrCode';
import { SingleShopTarget } from '../../lib/nigeriaDirectory';

interface ShopQrScannerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onShopScanned: (target: SingleShopTarget) => void;
}

/**
 * Boost contrast & binarize a canvas ImageData so colored (e.g. Naznet purple) QR codes
 * decode reliably with jsQR even inside stylized posters or dim lighting.
 */
function binarizeImageDataForQr(source: ImageData, threshold = 160): ImageData {
  const out = new ImageData(source.width, source.height);
  const src = source.data;
  const dst = out.data;
  for (let i = 0; i < src.length; i += 4) {
    const lum = 0.299 * src[i] + 0.587 * src[i + 1] + 0.114 * src[i + 2];
    const v = lum < threshold ? 0 : 255;
    dst[i] = v;
    dst[i + 1] = v;
    dst[i + 2] = v;
    dst[i + 3] = 255;
  }
  return out;
}

/**
 * Decode a QR code from an uploaded image (including full Naznet QR Poster PNGs)
 * using real BarcodeDetector + multi-pass cropped/binarized jsQR decoding.
 */
async function decodeQrFromImageElement(img: HTMLImageElement): Promise<string | null> {
  const natW = img.naturalWidth || img.width;
  const natH = img.naturalHeight || img.height;
  if (!natW || !natH) return null;

  // Pass 1: Native BarcodeDetector on full image (hardware-accelerated when supported)
  if (typeof (window as any).BarcodeDetector === 'function') {
    try {
      const detector = new (window as any).BarcodeDetector({ formats: ['qr_code'] });
      const codes = await detector.detect(img);
      if (Array.isArray(codes) && codes.length > 0 && codes[0]?.rawValue) {
        return String(codes[0].rawValue);
      }
    } catch {
      // fall through to jsQR
    }
  }

  // Helper to crop a normalized rect (0..1) from the image, render onto a white-padded canvas,
  // and run jsQR on raw + binarized versions.
  const tryCropAndDecode = (
    rx: number,
    ry: number,
    rw: number,
    rh: number,
    maxSide: number,
    tryBinarize: boolean
  ): string | null => {
    const sx = Math.max(0, Math.floor(natW * rx));
    const sy = Math.max(0, Math.floor(natH * ry));
    const sw = Math.max(1, Math.min(natW - sx, Math.floor(natW * rw)));
    const sh = Math.max(1, Math.min(natH - sy, Math.floor(natH * rh)));

    const scale = Math.min(1, maxSide / Math.max(sw, sh));
    const drawW = Math.max(1, Math.round(sw * scale));
    const drawH = Math.max(1, Math.round(sh * scale));
    const pad = 24;

    const canvas = document.createElement('canvas');
    canvas.width = drawW + pad * 2;
    canvas.height = drawH + pad * 2;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, sx, sy, sw, sh, pad, pad, drawW, drawH);

    const rawData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const direct = jsQR(rawData.data, canvas.width, canvas.height, {
      inversionAttempts: 'attemptBoth',
    });
    if (direct?.data) return direct.data;

    if (tryBinarize) {
      for (const thresh of [150, 180, 120]) {
        const bin = binarizeImageDataForQr(rawData, thresh);
        const res = jsQR(bin.data, canvas.width, canvas.height, {
          inversionAttempts: 'dontInvert',
        });
        if (res?.data) return res.data;
      }
    }
    return null;
  };

  // Pass 2: Full image at crisp scale (1000px) and compact scale (600px)
  const full1 = tryCropAndDecode(0, 0, 1, 1, 1000, false);
  if (full1) return full1;

  const full2 = tryCropAndDecode(0, 0, 1, 1, 600, true);
  if (full2) return full2;

  // Pass 3: Naznet Poster QR crop regions (crops out top purple banner & bottom shop name/logo)
  const posterCrops: Array<[number, number, number, number]> = [
    [0.14, 0.16, 0.72, 0.56], // Exact Naznet 840x1080 poster QR zone
    [0.1, 0.12, 0.8, 0.65],   // Wider upper-center poster zone
    [0.15, 0.2, 0.7, 0.6],    // Center square crop
    [0.05, 0.1, 0.9, 0.8],    // Almost-full margin-stripped crop
  ];

  for (const [rx, ry, rw, rh] of posterCrops) {
    const decoded = tryCropAndDecode(rx, ry, rw, rh, 720, true);
    if (decoded) return decoded;
  }

  return null;
}

export const ShopQrScannerModal: React.FC<ShopQrScannerModalProps> = ({
  isOpen,
  onClose,
  onShopScanned,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const isHandlingScanRef = useRef<boolean>(false);
  const lastInvalidRef = useRef<{ text: string; at: number } | null>(null);

  const [cameraState, setCameraState] = useState<'starting' | 'active' | 'error'>('starting');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);
  const [isLookingUpShop, setIsLookingUpShop] = useState(false);
  const [isDecodingGallery, setIsDecodingGallery] = useState(false);

  const stopCamera = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // ignore
        }
      });
      streamRef.current = null;
    }
    if (videoRef.current) {
      try {
        videoRef.current.srcObject = null;
      } catch {
        // ignore
      }
    }
  }, []);

  const handleDecodedValue = useCallback(
    async (rawText: string) => {
      if (isHandlingScanRef.current) return;
      const trimmed = String(rawText || '').trim();
      if (!trimmed) return;

      // Required debug log so decoded QR text is always visible in console
      console.log('Scanned text:', trimmed);

      const shopId = parseNaznetShopQrPayload(trimmed);
      if (!shopId) {
        const now = Date.now();
        if (
          lastInvalidRef.current &&
          lastInvalidRef.current.text === trimmed &&
          now - lastInvalidRef.current.at < 1800
        ) {
          return;
        }
        lastInvalidRef.current = { text: trimmed, at: now };
        setScanError('Invalid Naznet Shop QR');
        return;
      }

      isHandlingScanRef.current = true;
      setScanError(null);
      setIsLookingUpShop(true);
      stopCamera();

      try {
        const res = await fetchShopByIdFromPocketBase(shopId);
        if (!res.found || !res.target) {
          setIsLookingUpShop(false);
          isHandlingScanRef.current = false;
          setScanError('Invalid Naznet Shop QR');
          return;
        }
        setIsLookingUpShop(false);
        onShopScanned(res.target);
      } catch {
        setIsLookingUpShop(false);
        isHandlingScanRef.current = false;
        setScanError('Invalid Naznet Shop QR');
      }
    },
    [onShopScanned, stopCamera]
  );

  const startCamera = useCallback(async () => {
    stopCamera();
    isHandlingScanRef.current = false;
    setScanError(null);
    setCameraError(null);
    setCameraState('starting');

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setCameraState('error');
      setCameraError(
        'Camera is not available on this device/browser. You can upload a Shop QR image below.'
      );
      return;
    }

    try {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: 'environment' },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: false,
        });
      } catch {
        stream = await navigator.mediaDevices.getUserMedia({
          video: true,
          audio: false,
        });
      }

      streamRef.current = stream;
      const videoEl = videoRef.current;
      if (!videoEl) {
        stopCamera();
        return;
      }

      videoEl.srcObject = stream;
      videoEl.setAttribute('playsinline', 'true');
      await videoEl.play();
      setCameraState('active');

      // Use native BarcodeDetector if available, paired with offline jsQR fallback
      let nativeDetector: any = null;
      if (typeof (window as any).BarcodeDetector === 'function') {
        try {
          nativeDetector = new (window as any).BarcodeDetector({ formats: ['qr_code'] });
        } catch {
          nativeDetector = null;
        }
      }

      let lastDecodeTick = 0;
      let frameCounter = 0;

      const scanFrame = async (timestamp: number) => {
        if (!streamRef.current || isHandlingScanRef.current) return;

        // Decode at ~10fps for fast detection + low CPU usage
        if (timestamp - lastDecodeTick >= 95) {
          lastDecodeTick = timestamp;
          frameCounter += 1;
          const v = videoRef.current;
          if (v && v.readyState >= 2 && v.videoWidth > 0 && v.videoHeight > 0) {
            let decoded: string | null = null;

            if (nativeDetector) {
              try {
                const codes = await nativeDetector.detect(v);
                if (Array.isArray(codes) && codes.length > 0 && codes[0]?.rawValue) {
                  decoded = String(codes[0].rawValue);
                }
              } catch {
                nativeDetector = null;
              }
            }

            // Re-check stream & active state after async nativeDetector.detect()
            if (!streamRef.current || isHandlingScanRef.current) return;

            if (!decoded && canvasRef.current && videoRef.current === v) {
              const vw = Math.floor(v.videoWidth || 0);
              const vh = Math.floor(v.videoHeight || 0);
              if (vw > 0 && vh > 0 && Number.isFinite(vw) && Number.isFinite(vh)) {
                const targetW = Math.max(1, Math.min(640, vw));
                const targetH = Math.max(1, Math.round((vh * targetW) / vw));

                if (
                  Number.isInteger(targetW) &&
                  Number.isInteger(targetH) &&
                  targetW > 0 &&
                  targetH > 0
                ) {
                  try {
                    const canvas = canvasRef.current;
                    if (canvas.width !== targetW || canvas.height !== targetH) {
                      canvas.width = targetW;
                      canvas.height = targetH;
                    }
                    const ctx = canvas.getContext('2d', { willReadFrequently: true });
                    if (ctx && canvas.width > 0 && canvas.height > 0) {
                      ctx.drawImage(v, 0, 0, targetW, targetH);
                      const imgData = ctx.getImageData(0, 0, targetW, targetH);
                      const qrResult = jsQR(imgData.data, targetW, targetH, {
                        inversionAttempts: 'dontInvert',
                      });
                      if (qrResult?.data) {
                        decoded = qrResult.data;
                      } else if (frameCounter % 3 === 0) {
                        // Every 3rd tick, try high-contrast binarization for purple QR codes in low light
                        const bin = binarizeImageDataForQr(imgData, 155);
                        const binRes = jsQR(bin.data, targetW, targetH, {
                          inversionAttempts: 'dontInvert',
                        });
                        if (binRes?.data) {
                          decoded = binRes.data;
                        }
                      }
                    }
                  } catch {
                    // Ignore transient frame read errors if camera stream stops mid-frame
                  }
                }
              }
            }

            if (decoded) {
              await handleDecodedValue(decoded);
              if (isHandlingScanRef.current || !streamRef.current) return;
            }
          }
        }

        if (streamRef.current && !isHandlingScanRef.current) {
          rafRef.current = requestAnimationFrame(scanFrame);
        }
      };

      rafRef.current = requestAnimationFrame(scanFrame);
    } catch (err: any) {
      setCameraState('error');
      const msg =
        err?.name === 'NotAllowedError'
          ? 'Camera permission denied. Allow camera access or upload a QR photo from your gallery.'
          : 'Could not open camera. You can upload a Shop QR photo from your gallery instead.';
      setCameraError(msg);
    }
  }, [handleDecodedValue, stopCamera]);

  useEffect(() => {
    if (isOpen) {
      startCamera();
    } else {
      stopCamera();
      setScanError(null);
      setIsLookingUpShop(false);
      setIsDecodingGallery(false);
    }
    return () => {
      stopCamera();
    };
  }, [isOpen, startCamera, stopCamera]);

  const handleUploadQrPhoto = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setScanError(null);
    setIsDecodingGallery(true);

    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = async () => {
      try {
        const decoded = await decodeQrFromImageElement(img);
        URL.revokeObjectURL(objectUrl);
        setIsDecodingGallery(false);
        if (!decoded) {
          console.log('Scanned text: [none detected in gallery image]');
          setScanError('Invalid Naznet Shop QR');
          return;
        }
        await handleDecodedValue(decoded);
      } catch {
        URL.revokeObjectURL(objectUrl);
        setIsDecodingGallery(false);
        setScanError('Invalid Naznet Shop QR');
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      setIsDecodingGallery(false);
      setScanError('Invalid Naznet Shop QR');
    };
    img.src = objectUrl;
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-3">
      <div className="w-full max-w-sm bg-[#130826] border border-purple-700/60 rounded-3xl overflow-hidden shadow-2xl text-white flex flex-col">
        {/* Header */}
        <div className="bg-gradient-to-r from-[#4F2EBF] to-[#7C3AED] px-4 py-3.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
              <QrCode className="w-4 h-4 text-white" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-black leading-tight truncate">Scan Naznet Shop QR</h3>
              <p className="text-[10px] text-purple-100 truncate">
                Point camera at vendor&apos;s QR code
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              stopCamera();
              onClose();
            }}
            className="w-8 h-8 rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center text-white cursor-pointer shrink-0"
            aria-label="Close QR Scanner"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Camera Viewfinder */}
        <div className="p-4 space-y-3">
          <div className="relative aspect-square w-full rounded-2xl overflow-hidden bg-black border-2 border-[#4F2EBF]/70">
            <video
              ref={videoRef}
              muted
              playsInline
              className="w-full h-full object-cover"
            />
            <canvas ref={canvasRef} className="hidden" />

            {/* Scanning Frame Overlay */}
            {cameraState === 'active' && !isLookingUpShop && !isDecodingGallery && (
              <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
                <div className="w-52 h-52 relative">
                  <span className="absolute top-0 left-0 w-7 h-7 border-t-4 border-l-4 border-[#A855F7] rounded-tl-xl" />
                  <span className="absolute top-0 right-0 w-7 h-7 border-t-4 border-r-4 border-[#A855F7] rounded-tr-xl" />
                  <span className="absolute bottom-0 left-0 w-7 h-7 border-b-4 border-l-4 border-[#A855F7] rounded-bl-xl" />
                  <span className="absolute bottom-0 right-0 w-7 h-7 border-b-4 border-r-4 border-[#A855F7] rounded-br-xl" />
                  <div className="absolute left-3 right-3 top-1/2 h-0.5 bg-gradient-to-r from-transparent via-[#A855F7] to-transparent animate-pulse" />
                </div>
              </div>
            )}

            {/* Camera Starting Overlay */}
            {cameraState === 'starting' && !isLookingUpShop && !isDecodingGallery && (
              <div className="absolute inset-0 bg-slate-950/85 flex flex-col items-center justify-center gap-2 p-4 text-center">
                <Loader2 className="w-7 h-7 animate-spin text-[#A855F7]" />
                <p className="text-xs font-bold text-purple-100">Opening camera...</p>
              </div>
            )}

            {/* Decoding Gallery Image Overlay */}
            {isDecodingGallery && !isLookingUpShop && (
              <div className="absolute inset-0 bg-slate-950/90 flex flex-col items-center justify-center gap-2 p-4 text-center">
                <Loader2 className="w-7 h-7 animate-spin text-[#A855F7]" />
                <p className="text-xs font-black text-white">Reading QR Image...</p>
              </div>
            )}

            {/* Looking up shop in PocketBase */}
            {isLookingUpShop && (
              <div className="absolute inset-0 bg-slate-950/90 flex flex-col items-center justify-center gap-2 p-4 text-center">
                <div className="w-12 h-12 rounded-2xl bg-[#4F2EBF]/30 border border-purple-400/50 flex items-center justify-center">
                  <Store className="w-6 h-6 text-purple-200 animate-pulse" />
                </div>
                <p className="text-xs font-black text-white">Opening Shop...</p>
                <p className="text-[10.5px] text-purple-200">Loading shop profile &amp; products</p>
              </div>
            )}

            {/* Camera Error Fallback Overlay */}
            {cameraState === 'error' && !isLookingUpShop && !isDecodingGallery && (
              <div className="absolute inset-0 bg-slate-950/95 flex flex-col items-center justify-center gap-2.5 p-5 text-center">
                <Camera className="w-8 h-8 text-purple-400" />
                <p className="text-xs font-bold text-purple-100 leading-relaxed">
                  {cameraError || 'Camera unavailable.'}
                </p>
                <button
                  type="button"
                  onClick={startCamera}
                  className="px-3.5 py-2 rounded-xl bg-[#4F2EBF] hover:bg-[#5f3cd6] text-white text-xs font-black flex items-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Retry Camera</span>
                </button>
              </div>
            )}
          </div>

          {/* Invalid QR Banner */}
          {scanError && (
            <div className="p-2.5 rounded-xl bg-rose-500/20 border border-rose-500/60 text-rose-200 text-xs font-black flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5">
                <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
                <span>{scanError}</span>
              </span>
              <button
                type="button"
                onClick={() => {
                  setScanError(null);
                  if (cameraState !== 'active') startCamera();
                }}
                className="text-[10px] underline text-white shrink-0 cursor-pointer"
              >
                Try Again
              </button>
            </div>
          )}

          {/* Upload QR Photo from Gallery (real multi-pass decoder, works offline) */}
          <label className="w-full py-2.5 px-3 rounded-xl bg-purple-950/80 hover:bg-purple-900/80 border border-purple-600/50 text-purple-100 text-xs font-bold flex items-center justify-center gap-2 cursor-pointer transition">
            {isDecodingGallery ? (
              <Loader2 className="w-4 h-4 animate-spin text-purple-300" />
            ) : (
              <Upload className="w-4 h-4 text-purple-300" />
            )}
            <span>{isDecodingGallery ? 'Decoding QR Image...' : 'Scan QR Image from Gallery'}</span>
            <input
              type="file"
              accept="image/*"
              disabled={isDecodingGallery || isLookingUpShop}
              onChange={handleUploadQrPhoto}
              className="hidden"
            />
          </label>
        </div>
      </div>
    </div>
  );
};
