import React, { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  X,
  QrCode,
  Share2,
  Download,
  Loader2,
  CheckCircle2,
  Store,
} from 'lucide-react';
import {
  NAZNET_QR_MODULE_COLOR,
  ShopQrCardInput,
  buildShopQrPayload,
  downloadShopQrCardPng,
  shareShopQrCardImage,
} from '../../lib/shopQrCode';
import { getThumbnailUrl } from '../../lib/imageOptimization';

interface MyShopQrModalProps {
  isOpen: boolean;
  onClose: () => void;
  shop: ShopQrCardInput;
  onNotify?: (msg: string) => void;
}

export const MyShopQrModal: React.FC<MyShopQrModalProps> = ({
  isOpen,
  onClose,
  shop,
  onNotify,
}) => {
  const qrCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [isDownloading, setIsDownloading] = useState(false);
  const [isSharing, setIsSharing] = useState(false);
  const [logoError, setLogoError] = useState(false);
  const [actionMsg, setActionMsg] = useState<string | null>(null);

  const qrPayload = buildShopQrPayload(shop.shopId);

  useEffect(() => {
    if (!isOpen || !qrCanvasRef.current || !shop.shopId) return;
    setLogoError(false);
    setActionMsg(null);

    QRCode.toCanvas(
      qrCanvasRef.current,
      qrPayload,
      {
        width: 240,
        margin: 4,
        errorCorrectionLevel: 'M',
        color: {
          dark: NAZNET_QR_MODULE_COLOR,
          light: '#FFFFFF',
        },
      },
      (err) => {
        if (err) console.warn('QR render warning:', err);
      }
    );
  }, [isOpen, qrPayload, shop.shopId]);

  if (!isOpen) return null;

  const shopInitials = (shop.shopName || 'NZ')
    .trim()
    .split(/\s+/)
    .map((w) => w[0])
    .join('')
    .toUpperCase()
    .slice(0, 2);

  const locationLine = [shop.marketName, shop.state].filter(Boolean).join(', ');

  const handleDownload = async () => {
    if (isDownloading) return;
    setIsDownloading(true);
    setActionMsg(null);
    try {
      await downloadShopQrCardPng(shop);
      const msg = 'QR Code PNG downloaded ✓';
      setActionMsg(msg);
      onNotify?.(msg);
    } finally {
      setIsDownloading(false);
    }
  };

  const handleShare = async () => {
    if (isSharing) return;
    setIsSharing(true);
    setActionMsg(null);
    try {
      const res = await shareShopQrCardImage(shop);
      if (res.message && res.message !== 'Share cancelled') {
        setActionMsg(res.message);
        onNotify?.(res.message);
      }
    } finally {
      setIsSharing(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-3">
      <div className="w-[92%] max-w-sm bg-white text-slate-900 rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="bg-gradient-to-r from-[#4F2EBF] to-[#7C3AED] text-white px-4 py-3.5 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
              <QrCode className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-black leading-tight">My Shop QR Code</h3>
              <p className="text-[10px] text-purple-100 truncate">
                Print &amp; paste at your shop front
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center text-white cursor-pointer shrink-0"
            aria-label="Close QR Modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="overflow-y-auto p-4 space-y-4">
          {/* Printable QR Card Preview */}
          <div className="bg-white border-2 border-[#4F2EBF] rounded-3xl p-4 text-center space-y-3 shadow-sm">
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#4F2EBF]/10 text-[#4F2EBF] text-[10px] font-black uppercase tracking-wider">
              <Store className="w-3 h-3" />
              <span>Naznet Market • Scan to Shop</span>
            </div>

            {/* Big Centered QR */}
            <div className="flex justify-center">
              <div className="p-2.5 rounded-2xl bg-[#F9F5FF] border border-purple-200 inline-block">
                <canvas
                  ref={qrCanvasRef}
                  className="rounded-xl block mx-auto"
                />
              </div>
            </div>

            {/* Shop Logo + Shop Name below QR */}
            <div className="flex flex-col items-center gap-1.5 pt-1">
              {shop.logoUrl && !logoError ? (
                <img
                  src={getThumbnailUrl(shop.logoUrl)}
                  alt={shop.shopName}
                  onError={() => setLogoError(true)}
                  className="w-12 h-12 rounded-full object-cover border-2 border-[#4F2EBF] shadow-xs"
                />
              ) : (
                <div className="w-12 h-12 rounded-full bg-[#4F2EBF] text-white font-black text-sm flex items-center justify-center border-2 border-purple-200 shadow-xs">
                  {shopInitials}
                </div>
              )}
              <h4 className="text-base font-black text-slate-900 leading-tight">
                {shop.shopName}
              </h4>
              {locationLine && (
                <p className="text-[11px] font-semibold text-slate-500">{locationLine}</p>
              )}
            </div>
          </div>

          {actionMsg && (
            <div className="px-3 py-2 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-bold flex items-center justify-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
              <span>{actionMsg}</span>
            </div>
          )}

          {/* 2 Action Buttons below QR */}
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              disabled={isSharing}
              onClick={handleShare}
              className="py-2.5 px-3 rounded-xl bg-[#4F2EBF] hover:bg-[#4124a3] disabled:opacity-60 text-white text-xs font-black flex items-center justify-center gap-1.5 shadow-sm cursor-pointer transition"
            >
              {isSharing ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Share2 className="w-3.5 h-3.5" />
              )}
              <span>Share QR Code</span>
            </button>

            <button
              type="button"
              disabled={isDownloading}
              onClick={handleDownload}
              className="py-2.5 px-3 rounded-xl bg-purple-50 hover:bg-purple-100 border border-[#4F2EBF]/40 disabled:opacity-60 text-[#4F2EBF] text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer transition"
            >
              {isDownloading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Download className="w-3.5 h-3.5" />
              )}
              <span>Download QR Code</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
