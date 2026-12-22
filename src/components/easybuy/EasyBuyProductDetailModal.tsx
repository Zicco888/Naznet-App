import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  ArrowLeft,
  Share2,
  ShoppingCart,
  ChevronLeft,
  ChevronRight,
  X,
  ZoomIn,
  ZoomOut,
  Plus,
  Minus,
  CheckCircle2,
  AlertTriangle,
  Star,
  Calendar,
  ShieldCheck,
  Package,
  Sparkles,
  Check,
} from 'lucide-react';
import {
  EasyBuyProduct,
  EasyBuySettings,
  EasyBuyDurationOption,
  EasyBuyDurationWeeks,
  EasyBuyLimitUsage,
  getEasyBuyProductImages,
  getMaxDurationForProduct,
  calculateEasyBuyPlan,
  validateUserRemainingLoanAmount,
  getProductStarBadge,
} from '../../utils/easyBuyStorage';
import { getThumbnailUrl } from '../../lib/imageOptimization';
import { ProductStarBadge } from './ProductStarBadge';

interface EasyBuyProductDetailModalProps {
  product: EasyBuyProduct;
  settings: EasyBuySettings;
  isGuest: boolean;
  userStars: number;
  allowedDurations: EasyBuyDurationOption[];
  limitUsage: EasyBuyLimitUsage;
  cartItemCount: number;
  initialShowGallery?: boolean;
  onClose: () => void;
  onOpenCart: () => void;
  onAddToCart: (product: EasyBuyProduct, qty: number) => void;
  onBuyNow: (product: EasyBuyProduct, preferredWeeks: EasyBuyDurationWeeks | null, qty: number) => void;
}

const FALLBACK_IMAGE =
  'https://images.unsplash.com/photo-1558981403-c5f9899a28bc?w=700&auto=format&fit=crop&q=80';

const preventContext = (e: React.SyntheticEvent) => {
  e.preventDefault();
};

export const EasyBuyProductDetailModal: React.FC<EasyBuyProductDetailModalProps> = ({
  product,
  settings,
  isGuest,
  userStars,
  allowedDurations,
  limitUsage,
  cartItemCount,
  initialShowGallery = false,
  onClose,
  onOpenCart,
  onAddToCart,
  onBuyNow,
}) => {
  const images = useMemo(() => {
    const list = getEasyBuyProductImages(product);
    return list.length > 0 ? list : [FALLBACK_IMAGE];
  }, [product]);

  const hasMultipleImages = images.length > 1;
  const [selectedImage, setSelectedImage] = useState(0);
  const [showGallery, setShowGallery] = useState(initialShowGallery);
  const [galleryZoomed, setGalleryZoomed] = useState(false);
  const [qty, setQty] = useState(1);
  const [shareFeedback, setShareFeedback] = useState<string | null>(null);

  // Pick initial duration: prefer product's per-star max duration if allowed for this user
  const defaultWeeks = useMemo<EasyBuyDurationWeeks | null>(() => {
    if (allowedDurations.length === 0) return null;
    const productMax = getMaxDurationForProduct(product.sellPrice, settings);
    if (allowedDurations.some((d) => d.weeks === productMax)) {
      return productMax;
    }
    return allowedDurations[allowedDurations.length - 1].weeks;
  }, [allowedDurations, product.sellPrice, settings]);

  const [selectedWeeks, setSelectedWeeks] = useState<EasyBuyDurationWeeks | null>(defaultWeeks);

  useEffect(() => {
    setSelectedImage(0);
    setQty(1);
    setShowGallery(initialShowGallery);
    setGalleryZoomed(false);
    setSelectedWeeks(defaultWeeks);
  }, [product.id, defaultWeeks, initialShowGallery]);

  // Keyboard navigation for in-app gallery & detail view (never uses browser history)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (showGallery) {
          setShowGallery(false);
          setGalleryZoomed(false);
        } else {
          onClose();
        }
      } else if (hasMultipleImages && e.key === 'ArrowRight') {
        setSelectedImage((prev) => (prev + 1) % images.length);
      } else if (hasMultipleImages && e.key === 'ArrowLeft') {
        setSelectedImage((prev) => (prev - 1 + images.length) % images.length);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showGallery, hasMultipleImages, images.length, onClose]);

  // Touch swipe tracking (inline gallery & in-app fullscreen gallery modal)
  const touchStartX = useRef<number | null>(null);
  const touchDeltaX = useRef<number>(0);
  const didSwipeRef = useRef<boolean>(false);

  const handleTouchStart = (e: React.TouchEvent) => {
    if (galleryZoomed) return;
    touchStartX.current = e.touches[0].clientX;
    touchDeltaX.current = 0;
    didSwipeRef.current = false;
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (touchStartX.current === null || galleryZoomed) return;
    touchDeltaX.current = e.touches[0].clientX - touchStartX.current;
    if (Math.abs(touchDeltaX.current) > 15) {
      didSwipeRef.current = true;
    }
  };

  const handleTouchEnd = () => {
    if (touchStartX.current === null || !hasMultipleImages || galleryZoomed) {
      touchStartX.current = null;
      touchDeltaX.current = 0;
      return;
    }
    const threshold = 40;
    if (touchDeltaX.current <= -threshold) {
      setSelectedImage((prev) => (prev + 1) % images.length);
    } else if (touchDeltaX.current >= threshold) {
      setSelectedImage((prev) => (prev - 1 + images.length) % images.length);
    }
    touchStartX.current = null;
    touchDeltaX.current = 0;
  };

  const goPrev = (e?: React.MouseEvent) => {
    e?.stopPropagation();
    if (!hasMultipleImages) return;
    setSelectedImage((prev) => (prev - 1 + images.length) % images.length);
  };

  const goNext = (e?: React.MouseEvent) => {
    e?.stopPropagation();
    if (!hasMultipleImages) return;
    setSelectedImage((prev) => (prev + 1) % images.length);
  };

  const openInAppGallery = (index: number) => {
    if (didSwipeRef.current) {
      didSwipeRef.current = false;
      return;
    }
    setSelectedImage(index);
    setGalleryZoomed(false);
    setShowGallery(true);
  };

  const closeInAppGallery = () => {
    setShowGallery(false);
    setGalleryZoomed(false);
  };

  const totalPrice = Number(product.sellPrice || 0) * qty;
  const maxStock = Math.max(1, Number(product.stock || 1));
  const isOutOfStock = Number(product.stock || 0) <= 0;

  const displayWeeks: EasyBuyDurationWeeks =
    selectedWeeks || getMaxDurationForProduct(totalPrice, settings);
  const plan = useMemo(
    () => calculateEasyBuyPlan(totalPrice, displayWeeks, settings),
    [totalPrice, displayWeeks, settings]
  );

  const starBadgeInfo = useMemo(
    () => getProductStarBadge(product.sellPrice, settings),
    [product.sellPrice, settings]
  );

  const limitCheck = useMemo(() => {
    if (isGuest) return null;
    return validateUserRemainingLoanAmount(totalPrice, limitUsage);
  }, [isGuest, totalPrice, limitUsage]);

  const isOverLimit = Boolean(limitCheck && !limitCheck.allowed);
  const isOneStarBlocked = !isGuest && userStars < 2;

  const handleShare = async () => {
    const shareText = `${product.name} — ₦${product.sellPrice.toLocaleString('en-NG')} on Naznet EasyBuy (Pay Weekly from ₦${plan.weeklyPayment.toLocaleString('en-NG')}/wk)`;
    try {
      if (typeof navigator !== 'undefined' && navigator.share) {
        await navigator.share({
          title: product.name,
          text: shareText,
        });
        setShareFeedback('Shared');
      } else if (typeof navigator !== 'undefined' && navigator.clipboard) {
        await navigator.clipboard.writeText(shareText);
        setShareFeedback('Copied');
      } else {
        setShareFeedback('Ready');
      }
    } catch {
      try {
        await navigator.clipboard?.writeText(shareText);
        setShareFeedback('Copied');
      } catch {
        setShareFeedback(null);
      }
    } finally {
      setTimeout(() => setShareFeedback(null), 2200);
    }
  };

  return (
    <div className="flex-1 min-h-0 bg-[#130924] text-white flex flex-col relative overflow-hidden animate-in fade-in duration-150">
      {/* ================= TOP IN-APP BAR ================= */}
      <header className="px-3.5 py-2.5 bg-[#130924] border-b border-purple-900/50 flex items-center justify-between gap-2 shrink-0 z-20">
        <button
          type="button"
          onClick={onClose}
          className="w-8 h-8 rounded-full bg-purple-900/50 border border-purple-700/50 flex items-center justify-center text-purple-100 hover:bg-purple-800 active:scale-95 transition shrink-0 cursor-pointer"
          aria-label="Back to EasyBuy"
        >
          <ArrowLeft className="w-4 h-4" />
        </button>

        <div className="flex-1 min-w-0 text-center">
          <p className="text-xs font-black text-white truncate">{product.name}</p>
          <p className="text-[10px] text-purple-300 font-semibold truncate">
            {product.category} • EasyBuy Pay Weekly
          </p>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={handleShare}
            className="h-8 px-2 rounded-full bg-purple-900/50 border border-purple-700/50 flex items-center justify-center gap-1 text-purple-100 hover:bg-purple-800 active:scale-95 transition cursor-pointer"
            aria-label="Share product"
          >
            {shareFeedback ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-400" />
                <span className="text-[10px] font-bold text-emerald-300">{shareFeedback}</span>
              </>
            ) : (
              <Share2 className="w-3.5 h-3.5" />
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenCart();
            }}
            className="relative w-8 h-8 rounded-full bg-purple-900/50 border border-purple-700/50 flex items-center justify-center text-amber-300 hover:bg-purple-800 active:scale-95 transition cursor-pointer"
            aria-label="Open EasyBuy Cart"
          >
            <ShoppingCart className="w-3.5 h-3.5" />
            {cartItemCount > 0 && (
              <span className="absolute -top-1 -right-1 min-w-[16px] h-[16px] px-1 rounded-full bg-rose-500 text-white text-[9px] font-black flex items-center justify-center shadow">
                {cartItemCount}
              </span>
            )}
          </button>
        </div>
      </header>

      {/* ================= SCROLLABLE PRODUCT DETAIL BODY ================= */}
      <div className="flex-1 min-h-0 overflow-y-auto pb-4 scrollbar-none">
        {/* ================= IMAGE GALLERY (IN-APP, ZERO LINKS/WEBVIEW) ================= */}
        <section className="bg-[#0c0518] border-b border-purple-900/50">
          <div
            role="button"
            tabIndex={0}
            aria-label="Open in-app fullscreen gallery"
            className="relative w-full h-[270px] sm:h-[310px] bg-[#090312] overflow-hidden select-none [-webkit-touch-callout:none] cursor-zoom-in"
            onContextMenu={preventContext}
            onTouchStart={handleTouchStart}
            onTouchMove={handleTouchMove}
            onTouchEnd={handleTouchEnd}
            onClick={() => openInAppGallery(selectedImage)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                openInAppGallery(selectedImage);
              }
            }}
          >
            <img
              src={images[selectedImage] || FALLBACK_IMAGE}
              alt={`${product.name} - photo ${selectedImage + 1}`}
              draggable={false}
              onContextMenu={preventContext}
              className="w-full h-full object-contain bg-[#090312] pointer-events-none select-none [-webkit-touch-callout:none] [-webkit-user-drag:none]"
              onError={(e) => {
                (e.target as HTMLImageElement).src = FALLBACK_IMAGE;
              }}
            />

            {/* Top-left Required Star Badge */}
            <div className="absolute top-2.5 left-2.5 pointer-events-none">
              <ProductStarBadge price={product.sellPrice} settings={settings} />
            </div>

            {/* Top-right Counter Badge — ONLY shown when multiple images exist */}
            {hasMultipleImages && (
              <div className="absolute top-2.5 right-2.5 px-2.5 py-1 rounded-full bg-black/75 backdrop-blur-sm border border-white/15 text-[11px] font-black text-white tracking-wide pointer-events-none">
                {selectedImage + 1} / {images.length}
              </div>
            )}

            {/* Tap to view fullscreen in-app gallery hint */}
            <div className="absolute bottom-2.5 right-2.5 px-2 py-1 rounded-lg bg-black/65 backdrop-blur-sm border border-white/10 text-[10px] font-semibold text-purple-100 flex items-center gap-1 pointer-events-none">
              <ZoomIn className="w-3 h-3 text-purple-300" />
              <span>Fullscreen</span>
            </div>

            {/* Prev / Next Navigation Arrows — ONLY when multiple images */}
            {hasMultipleImages && (
              <>
                <button
                  type="button"
                  onClick={goPrev}
                  aria-label="Previous image"
                  className="absolute left-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-black/65 hover:bg-black/85 border border-white/20 text-white flex items-center justify-center transition active:scale-95 cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={goNext}
                  aria-label="Next image"
                  className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-black/65 hover:bg-black/85 border border-white/20 text-white flex items-center justify-center transition active:scale-95 cursor-pointer"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </>
            )}

            {/* Dots Indicator — ONLY when multiple images */}
            {hasMultipleImages && (
              <div
                className="absolute bottom-2.5 left-1/2 -translate-x-1/2 flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-black/65 backdrop-blur-sm"
                onClick={(e) => e.stopPropagation()}
              >
                {images.map((_, idx) => (
                  <button
                    key={idx}
                    type="button"
                    aria-label={`View image ${idx + 1}`}
                    onClick={() => setSelectedImage(idx)}
                    className={`rounded-full transition-all cursor-pointer ${
                      idx === selectedImage
                        ? 'w-5 h-2 bg-amber-400'
                        : 'w-2 h-2 bg-white/45 hover:bg-white/75'
                    }`}
                  />
                ))}
              </div>
            )}
          </div>

          {/* Clickable Thumbnails Row — ONLY shown when product has > 1 image */}
          {hasMultipleImages && (
            <div className="px-3 py-2 flex items-center gap-2 overflow-x-auto scrollbar-none bg-[#120822]">
              {images.map((imgUrl, idx) => {
                const isActive = idx === selectedImage;
                return (
                  <button
                    key={`${idx}-${imgUrl.slice(0, 24)}`}
                    type="button"
                    onContextMenu={preventContext}
                    onClick={() => setSelectedImage(idx)}
                    className={`relative w-12 h-12 rounded-xl overflow-hidden shrink-0 border-2 transition cursor-pointer select-none [-webkit-touch-callout:none] ${
                      isActive
                        ? 'border-amber-400 ring-2 ring-amber-400/40 scale-[1.03]'
                        : 'border-purple-800/60 opacity-70 hover:opacity-100'
                    }`}
                  >
                    <img
                      src={getThumbnailUrl(imgUrl)}
                      alt={`Thumbnail ${idx + 1}`}
                      loading="lazy"
                      decoding="async"
                      draggable={false}
                      onContextMenu={preventContext}
                      className="w-full h-full object-cover pointer-events-none select-none [-webkit-touch-callout:none] [-webkit-user-drag:none]"
                      onError={(e) => {
                        (e.target as HTMLImageElement).src = FALLBACK_IMAGE;
                      }}
                    />
                    {idx === 0 && (
                      <span className="absolute bottom-0 inset-x-0 bg-black/75 text-[8px] font-black text-amber-300 text-center py-0.5 uppercase pointer-events-none">
                        Main
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* ================= PRODUCT DETAILS BELOW GALLERY ================= */}
        <div className="p-3.5 space-y-3.5 max-w-2xl mx-auto">
          {/* Category, Stock & Star Rating Header */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-lg bg-purple-900/60 border border-purple-700/50 text-purple-200">
                  {product.category}
                </span>
                <span
                  className={`text-[10px] font-black px-2.5 py-0.5 rounded-lg border uppercase ${
                    isOutOfStock
                      ? 'bg-rose-950/80 text-rose-300 border-rose-500/50'
                      : 'bg-emerald-950/80 text-emerald-300 border-emerald-500/40'
                  }`}
                >
                  {isOutOfStock ? 'Out of Stock' : `${product.stock} In Stock`}
                </span>
              </div>

              <div className="flex items-center gap-1 text-amber-300 text-[11px] font-bold">
                <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                <span>{starBadgeInfo.requiredStars}★ Tier</span>
              </div>
            </div>

            {/* Full Untruncated Product Name */}
            <h1 className="text-base font-black text-white leading-snug">{product.name}</h1>
          </div>

          {/* Pricing Breakdown Card */}
          <div className="p-3.5 rounded-2xl bg-[#1f1038] border border-purple-700/60 space-y-2.5 shadow-lg">
            <div className="flex items-baseline justify-between gap-2 flex-wrap">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wider text-purple-300">
                  Full Price {qty > 1 ? `(${qty} units)` : ''}
                </p>
                <p className="text-xl font-black text-white font-mono">
                  ₦{totalPrice.toLocaleString('en-NG')}
                </p>
                {qty > 1 && (
                  <p className="text-[10px] text-purple-300">
                    ₦{product.sellPrice.toLocaleString('en-NG')} × {qty} units
                  </p>
                )}
              </div>

              <div className="text-right">
                <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-300">
                  Pay Weekly ({plan.weeks} Weeks)
                </p>
                <p className="text-lg font-black text-emerald-400 font-mono">
                  ₦{plan.weeklyPayment.toLocaleString('en-NG')}/wk
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 pt-2 border-t border-purple-800/60 text-xs">
              <div className="p-2 rounded-xl bg-[#130924] border border-purple-800/50">
                <span className="text-[10px] text-purple-300 block">
                  Pay {settings.downPercent}% Down Payment via Bank Transfer
                </span>
                <span className="text-xs font-black text-amber-300 font-mono">
                  ₦{plan.downPayment.toLocaleString('en-NG')}
                </span>
              </div>
              <div className="p-2 rounded-xl bg-[#130924] border border-purple-800/50">
                <span className="text-[10px] text-purple-300 block">
                  Balance: Pay Small Small Weekly via Bank Transfer
                </span>
                <span className="text-xs font-black text-white font-mono">
                  ₦{plan.totalBalance.toLocaleString('en-NG')}
                </span>
              </div>
            </div>
          </div>

          {/* Duration Options Selector */}
          <div className="p-3 rounded-2xl bg-[#1b0e33] border border-purple-800/50 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Calendar className="w-4 h-4 text-purple-400" />
                <span className="text-xs font-black text-white">Weekly Payment Plan</span>
              </div>
              {!isGuest && (
                <span className="text-[10px] font-bold text-amber-300">
                  Your Rating: {userStars}★
                </span>
              )}
            </div>

            {isOneStarBlocked ? (
              <div className="p-2.5 rounded-xl bg-rose-950/60 border border-rose-500/40 text-rose-200 text-xs flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                <span>
                  Not Eligible — Minimum <strong>2 Stars</strong> required to apply for EasyBuy
                  Goods on Installment. Complete more transactions to unlock 2 Stars.
                </span>
              </div>
            ) : allowedDurations.length > 0 ? (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {allowedDurations.map((opt) => {
                  const optPlan = calculateEasyBuyPlan(totalPrice, opt.weeks, settings);
                  const isPicked = selectedWeeks === opt.weeks;
                  return (
                    <button
                      key={opt.weeks}
                      type="button"
                      onClick={() => setSelectedWeeks(opt.weeks)}
                      className={`p-2 rounded-xl border text-left transition cursor-pointer ${
                        isPicked
                          ? 'bg-gradient-to-br from-[#AF2EBF]/30 to-[#7B57FF]/30 border-purple-400 shadow-sm'
                          : 'bg-[#120822] border-purple-900/60 hover:border-purple-600'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-black text-white">{opt.weeks} Weeks</span>
                        {isPicked && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />}
                      </div>
                      <p className="text-[11px] font-black text-emerald-400 font-mono mt-0.5">
                        ₦{optPlan.weeklyPayment.toLocaleString('en-NG')}/wk
                      </p>
                      {opt.interestPercent > 0 && (
                        <p className="text-[9px] text-purple-300 mt-0.5">
                          +{opt.interestPercent}% fee
                        </p>
                      )}
                    </button>
                  );
                })}
              </div>
            ) : null}
          </div>

          {/* Quantity Selector */}
          <div className="p-3 rounded-2xl bg-[#1b0e33] border border-purple-800/50 flex items-center justify-between gap-3">
            <div>
              <p className="text-xs font-black text-white">Quantity</p>
              <p className="text-[10px] text-purple-300">
                Available stock: {product.stock} {product.stock === 1 ? 'unit' : 'units'}
              </p>
            </div>
            <div className="flex items-center gap-2 bg-[#120822] p-1 rounded-xl border border-purple-800/60">
              <button
                type="button"
                disabled={qty <= 1}
                onClick={() => setQty((q) => Math.max(1, q - 1))}
                className="w-7 h-7 rounded-lg bg-purple-900/60 hover:bg-purple-800 disabled:opacity-40 flex items-center justify-center text-white transition cursor-pointer"
                aria-label="Decrease quantity"
              >
                <Minus className="w-3.5 h-3.5" />
              </button>
              <span className="w-7 text-center text-sm font-black text-white font-mono">
                {qty}
              </span>
              <button
                type="button"
                disabled={qty >= maxStock || isOutOfStock}
                onClick={() => setQty((q) => Math.min(maxStock, q + 1))}
                className="w-7 h-7 rounded-lg bg-purple-900/60 hover:bg-purple-800 disabled:opacity-40 flex items-center justify-center text-white transition cursor-pointer"
                aria-label="Increase quantity"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Limit Status Warning (if over remaining limit) */}
          {!isGuest && isOverLimit && limitCheck?.reason && (
            <div className="p-3 rounded-2xl bg-rose-950/70 border border-rose-500/50 text-rose-200 text-xs flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <div>
                <p className="font-bold text-rose-100">Goods Credit Notice</p>
                <p className="text-[11px] mt-0.5">{limitCheck.reason}</p>
              </div>
            </div>
          )}

          {/* Product Description */}
          <div className="p-3.5 rounded-2xl bg-[#1b0e33] border border-purple-800/50 space-y-1.5">
            <div className="flex items-center gap-1.5">
              <Package className="w-4 h-4 text-purple-400" />
              <h2 className="text-xs font-black text-white uppercase tracking-wider">
                Product Description
              </h2>
            </div>
            <p className="text-xs text-purple-100/90 leading-relaxed whitespace-pre-line">
              {product.description?.trim()
                ? product.description
                : `${product.name} — genuine ${product.category} item available on Naznet EasyBuy flexible weekly installments (Sale Credit).`}
            </p>
          </div>

          {/* EasyBuy Guarantee Info */}
          <div className="p-3 rounded-2xl bg-emerald-950/30 border border-emerald-500/30 flex items-start gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
            <div className="text-[11px] text-emerald-100/90 space-y-0.5">
              <p className="font-bold text-emerald-300 flex items-center gap-1">
                <Sparkles className="w-3 h-3" />
                <span>Pay {settings.downPercent}% Down Payment via Bank Transfer</span>
              </p>
              <p className="text-emerald-200/80">
                Your {settings.downPercent}% Down Payment (₦
                {plan.downPayment.toLocaleString('en-NG')}) is deducted from your EasyBuy Balance
                (Monnify Bank Transfer) ONLY after Admin Approves. EasyBuy is Installment Sale of Goods Only. No Cash Loan. Pay via Bank Transfer Only.
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* ================= STICKY ACTION BAR (SITS ABOVE BOTTOM NAV) ================= */}
      <div className="px-3 py-2.5 bg-[#130924] border-t border-purple-800/60 shrink-0 z-20">
        <div className="max-w-2xl mx-auto grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={isOutOfStock}
            onClick={() => onAddToCart(product, qty)}
            className={`h-10 px-3 rounded-xl text-xs font-black transition active:scale-95 flex items-center justify-center gap-1.5 cursor-pointer ${
              isOutOfStock
                ? 'bg-slate-800 text-slate-500 cursor-not-allowed'
                : 'bg-[#221142] hover:bg-[#2d1757] text-amber-300 border border-amber-400/50'
            }`}
          >
            <ShoppingCart className="w-3.5 h-3.5 shrink-0" />
            <span>Add to Cart</span>
          </button>

          <button
            type="button"
            disabled={isOutOfStock}
            onClick={() => {
              onClose();
              onBuyNow(product, selectedWeeks, qty);
            }}
            className={`h-10 px-3 rounded-xl text-xs font-black transition active:scale-95 flex items-center justify-center gap-1 cursor-pointer ${
              isOutOfStock
                ? 'bg-slate-800 text-slate-500 cursor-not-allowed'
                : isOverLimit
                ? 'bg-rose-950/90 hover:bg-rose-900 text-rose-100 border border-rose-500/60'
                : 'bg-gradient-to-r from-[#AF2EBF] to-[#7B57FF] hover:brightness-110 text-white shadow-lg shadow-purple-900/40'
            }`}
          >
            <span>{isOverLimit ? 'Check Goods Credit' : 'Select Plan & Apply'}</span>
            <ChevronRight className="w-3.5 h-3.5 shrink-0" />
          </button>
        </div>
      </div>

      {/* ================= IN-APP FULLSCREEN GALLERY MODAL (ABSOLUTE INSIDE APP, NEVER BROWSER) ================= */}
      {showGallery && (
        <div
          className="absolute inset-0 z-50 bg-black/95 flex flex-col select-none [-webkit-touch-callout:none] animate-in fade-in duration-150"
          onContextMenu={preventContext}
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
        >
          {/* Gallery Top Controls: Back, Counter, Zoom Toggle, Close [X] */}
          <div className="px-3 py-2.5 flex items-center justify-between gap-2 border-b border-white/10 shrink-0 bg-black/80">
            <div className="flex items-center gap-2 min-w-0">
              <button
                type="button"
                onClick={closeInAppGallery}
                className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition cursor-pointer shrink-0"
                aria-label="Back to Product Detail"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
              <div className="min-w-0">
                <p className="text-xs font-bold text-white truncate">{product.name}</p>
                {hasMultipleImages && (
                  <p className="text-[10px] font-black text-amber-300">
                    {selectedImage + 1} / {images.length} Photos
                  </p>
                )}
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setGalleryZoomed((z) => !z)}
                className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition cursor-pointer"
                aria-label={galleryZoomed ? 'Zoom out' : 'Zoom in'}
              >
                {galleryZoomed ? (
                  <ZoomOut className="w-4 h-4" />
                ) : (
                  <ZoomIn className="w-4 h-4" />
                )}
              </button>
              <button
                type="button"
                onClick={closeInAppGallery}
                className="w-8 h-8 rounded-full bg-rose-600/80 hover:bg-rose-500 text-white flex items-center justify-center transition cursor-pointer"
                aria-label="Close gallery"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Gallery Image Stage */}
          <div
            className="flex-1 min-h-0 relative flex items-center justify-center overflow-auto p-3"
            onContextMenu={preventContext}
            onClick={() => {
              if (didSwipeRef.current) {
                didSwipeRef.current = false;
                return;
              }
              setGalleryZoomed((z) => !z);
            }}
          >
            <img
              src={images[selectedImage] || FALLBACK_IMAGE}
              alt={`${product.name} gallery ${selectedImage + 1}`}
              draggable={false}
              onContextMenu={preventContext}
              className={`transition-transform duration-200 pointer-events-none select-none [-webkit-touch-callout:none] [-webkit-user-drag:none] ${
                galleryZoomed
                  ? 'max-w-none w-[165%] sm:w-[140%]'
                  : 'max-w-full max-h-full object-contain'
              }`}
              onError={(e) => {
                (e.target as HTMLImageElement).src = FALLBACK_IMAGE;
              }}
            />

            {hasMultipleImages && !galleryZoomed && (
              <>
                <button
                  type="button"
                  onClick={goPrev}
                  aria-label="Previous photo"
                  className="absolute left-2.5 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-black/75 hover:bg-black border border-white/25 text-white flex items-center justify-center cursor-pointer"
                >
                  <ChevronLeft className="w-5 h-5" />
                </button>
                <button
                  type="button"
                  onClick={goNext}
                  aria-label="Next photo"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-black/75 hover:bg-black border border-white/25 text-white flex items-center justify-center cursor-pointer"
                >
                  <ChevronRight className="w-5 h-5" />
                </button>
              </>
            )}
          </div>

          {/* Gallery Footer: Dots + Thumbnails (ONLY when product has > 1 image) */}
          {hasMultipleImages && (
            <div className="px-3 py-2.5 border-t border-white/10 bg-black/85 space-y-2 shrink-0">
              {/* Dots + Counter */}
              <div className="flex items-center justify-center gap-1.5">
                {images.map((_, idx) => (
                  <button
                    key={`gdot-${idx}`}
                    type="button"
                    aria-label={`Photo ${idx + 1}`}
                    onClick={() => {
                      setSelectedImage(idx);
                      setGalleryZoomed(false);
                    }}
                    className={`rounded-full transition-all cursor-pointer ${
                      idx === selectedImage
                        ? 'w-5 h-2 bg-amber-400'
                        : 'w-2 h-2 bg-white/40 hover:bg-white/75'
                    }`}
                  />
                ))}
              </div>

              {/* Thumbnails Strip */}
              <div className="flex items-center justify-center gap-2 overflow-x-auto scrollbar-none">
                {images.map((imgUrl, idx) => (
                  <button
                    key={`gthumb-${idx}`}
                    type="button"
                    onContextMenu={preventContext}
                    onClick={() => {
                      setSelectedImage(idx);
                      setGalleryZoomed(false);
                    }}
                    className={`w-11 h-11 rounded-lg overflow-hidden border-2 shrink-0 transition cursor-pointer select-none [-webkit-touch-callout:none] ${
                      idx === selectedImage
                        ? 'border-amber-400 scale-105'
                        : 'border-white/20 opacity-60 hover:opacity-100'
                    }`}
                  >
                    <img
                      src={getThumbnailUrl(imgUrl)}
                      alt={`Preview ${idx + 1}`}
                      draggable={false}
                      onContextMenu={preventContext}
                      className="w-full h-full object-cover pointer-events-none select-none [-webkit-touch-callout:none] [-webkit-user-drag:none]"
                      onError={(e) => {
                        (e.target as HTMLImageElement).src = FALLBACK_IMAGE;
                      }}
                    />
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
