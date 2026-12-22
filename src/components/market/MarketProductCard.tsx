import React from 'react';
import {
  Store,
  Building2,
  Factory,
  Sprout,
  Heart,
  Star,
  Lock,
  Calendar,
  ShoppingCart,
  MapPin,
  Globe,
} from 'lucide-react';
import { MarketProduct } from '../../utils/marketStorage';
import {
  getCategoryPlaceholderImage,
  isServiceCategory,
  normalizeMarketCategory,
} from '../../data/productCategories';
import {
  normalizeBusinessCategory,
  getBusinessCategoryTheme,
} from '../../lib/businessCategories';
import {
  formatSellingLocationBadge,
  isNationwideSellingLocation,
} from '../../lib/sellingLocation';
import {
  getThumbnailUrl,
  handleOptimizedImageError,
} from '../../lib/imageOptimization';
import { ProductStarBadge } from '../easybuy/ProductStarBadge';

export interface MarketProductCardProps {
  prod: MarketProduct;
  isSaved: boolean;
  isOwn: boolean;
  lowStockLimit: number;
  onOpenDetail: (prod: MarketProduct) => void;
  onOpenBusiness: (prod: MarketProduct) => void;
  onToggleWishlist: (prodId: string | number, e: React.MouseEvent) => void;
  onAddToCart: (prod: MarketProduct, qty: number, e: React.MouseEvent) => void;
  onBookService: (prod: MarketProduct) => void;
  onSelfPurchaseBlocked: () => void;
}

const MarketProductCardInner: React.FC<MarketProductCardProps> = ({
  prod,
  isSaved,
  isOwn,
  lowStockLimit,
  onOpenDetail,
  onOpenBusiness,
  onToggleWishlist,
  onAddToCart,
  onBookService,
  onSelfPurchaseBlocked,
}) => {
  const isService = Boolean(prod.isService) || isServiceCategory(prod.category);
  const isUnlimited = Boolean(prod.unlimitedStock) || isService;
  const isLowStock = !isUnlimited && prod.stock > 0 && prod.stock <= Math.max(10, lowStockLimit);
  const isOutOfStock = !isUnlimited && prod.stock <= 0;
  const placeholderImg = getCategoryPlaceholderImage(prod.category);

  const originalImgUrl = prod.images[0] || placeholderImg;
  const thumbImgUrl = getThumbnailUrl(originalImgUrl);

  const prodBizCategory = normalizeBusinessCategory(prod.businessCategory);
  const prodBizTheme = getBusinessCategoryTheme(prodBizCategory);
  const sellingLocValue = prod.sellingLocation || prod.shopState || prod.locationState || '';
  const sellingLocBadge = formatSellingLocationBadge(sellingLocValue);
  const isNationwideLoc = isNationwideSellingLocation(sellingLocValue);
  const ProdBizIcon =
    prodBizCategory === 'Company'
      ? Building2
      : prodBizCategory === 'Factory'
      ? Factory
      : prodBizCategory === 'Farm'
      ? Sprout
      : Store;

  const isNewProduct = React.useMemo(() => {
    if (!prod.createdAt) return false;
    const raw = String(prod.createdAt).trim();
    if (!raw) return false;
    const iso = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(raw) ? raw.replace(' ', 'T') : raw;
    const createdMs = Date.parse(iso);
    if (Number.isNaN(createdMs)) return false;
    const ageMs = Date.now() - createdMs;
    return ageMs <= 48 * 60 * 60 * 1000 && ageMs >= -5 * 60 * 1000;
  }, [prod.createdAt]);

  return (
    <div
      onClick={() => onOpenDetail(prod)}
      className="bg-[#23143f] rounded-2xl border border-purple-800/50 overflow-hidden flex flex-col justify-between hover:border-[#ff6b00]/60 transition shadow-sm cursor-pointer group"
    >
      {/* Image with Badges (400px thumbnail + lazy loading) */}
      <div className="relative w-full h-[170px] bg-purple-950/60 overflow-hidden shrink-0">
        <img
          src={thumbImgUrl || placeholderImg}
          alt={prod.name}
          loading="lazy"
          decoding="async"
          className={`w-full h-full object-cover transition-transform duration-300 group-hover:scale-105 ${
            isOutOfStock ? 'opacity-65 grayscale-[35%]' : ''
          }`}
          onError={(e) => {
            handleOptimizedImageError(e.currentTarget, originalImgUrl, placeholderImg);
          }}
        />

        {/* Out of Stock Prominent Overlay Banner */}
        {isOutOfStock && (
          <div className="absolute inset-0 bg-black/35 flex items-center justify-center pointer-events-none">
            <span className="px-2.5 py-1 rounded-lg bg-rose-600/95 text-white text-[10px] font-black uppercase tracking-wider shadow-md border border-rose-300/40">
              Out of Stock
            </span>
          </div>
        )}

        {/* Product Star Requirement + New (<= 48h) + Business Type + Discount / Condition Badges */}
        <div className="absolute top-1.5 left-1.5 flex flex-col gap-1 max-w-[calc(100%-34px)]">
          {!isService && prod.finalPrice > 0 && (
            <ProductStarBadge price={prod.finalPrice} compact />
          )}
          {isNewProduct && (
            <span className="inline-flex items-center text-[9px] font-black uppercase tracking-wide bg-emerald-500 text-white px-1.5 py-0.5 rounded-md shadow-sm w-fit">
              New
            </span>
          )}
          <span
            className={`inline-flex items-center gap-0.5 text-[8px] font-black px-1.5 py-0.5 rounded-md shadow-xs w-fit ${prodBizTheme.badgePillClass}`}
          >
            <ProdBizIcon className="w-2.5 h-2.5 shrink-0" />
            <span>{prodBizTheme.typeBadgeText}</span>
          </span>
          {prod.discount > 0 && (
            <span className="text-[10px] font-black bg-[#ff6b00] text-white px-1.5 py-0.5 rounded-md shadow-xs w-fit">
              -{prod.discount}%
            </span>
          )}
          {prod.condition && !isService && !(isNewProduct && String(prod.condition).toLowerCase() === 'new') && (
            <span className="text-[8px] font-bold bg-black/75 backdrop-blur-xs text-purple-100 px-1.5 py-0.5 rounded w-fit">
              {prod.condition}
            </span>
          )}
        </div>

        {/* Wishlist Heart Icon */}
        <button
          type="button"
          onClick={(e) => onToggleWishlist(prod.id, e)}
          className="absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-black/60 backdrop-blur-xs flex items-center justify-center text-white hover:text-rose-400 transition cursor-pointer"
        >
          <Heart className={`w-3.5 h-3.5 ${isSaved ? 'text-rose-500 fill-rose-500' : ''}`} />
        </button>

        {/* Stock Status Badge & Category Tag + Photo Counter on Image Corner */}
        <div className="absolute bottom-1.5 left-1.5 right-1.5 flex items-center justify-between gap-1">
          <div className="flex items-center gap-1 min-w-0">
            {!isService && (
              <span
                className={`px-1.5 py-0.5 rounded text-[8px] font-black shrink-0 ${
                  isOutOfStock
                    ? 'bg-rose-600 text-white'
                    : isUnlimited
                    ? 'bg-emerald-600/90 text-white'
                    : prod.stock <= 5
                    ? 'bg-orange-500 text-white'
                    : 'bg-emerald-600/90 text-white'
                }`}
                title={
                  isOutOfStock
                    ? 'Out of Stock'
                    : isUnlimited
                    ? 'Unlimited Stock'
                    : isLowStock
                    ? `Low Stock (${prod.stock} in stock)`
                    : `${prod.stock} in stock`
                }
              >
                {isOutOfStock
                  ? 'Out of Stock'
                  : isUnlimited
                  ? 'In Stock'
                  : `${prod.stock} in stock`}
              </span>
            )}
            <span
              className="text-[8px] bg-black/75 backdrop-blur-xs text-purple-200 px-1.5 py-0.5 rounded font-semibold whitespace-nowrap max-w-[115px] truncate"
              title={normalizeMarketCategory(prod.category, prod.name)}
            >
              {normalizeMarketCategory(prod.category, prod.name)}
            </span>
          </div>
          {prod.images.length > 1 && (
            <span className="text-[8px] bg-black/75 text-white px-1.5 py-0.5 rounded font-bold shrink-0">
              1/{prod.images.length}
            </span>
          )}
        </div>
      </div>

      {/* Compressed Details */}
      <div className="p-2 flex-1 flex flex-col justify-between space-y-1">
        <div className="space-y-0.5">
          {/* Clickable Merchant Business Name -> Opens Exact Profile Page */}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onOpenBusiness(prod);
            }}
            className="w-full flex items-center justify-between gap-1 text-[9px] text-purple-300 hover:text-amber-300 font-semibold cursor-pointer text-left"
            title={`Open ${prod.merchantShopName || 'Business'} profile`}
          >
            <span className="flex items-center gap-1 min-w-0">
              <ProdBizIcon className={`w-2.5 h-2.5 shrink-0 ${prodBizTheme.accentTextClass}`} />
              <span className="truncate underline decoration-purple-500/40 underline-offset-2">
                {prod.merchantShopName || 'Naznet Store'}
              </span>
            </span>
            {prod.vendorVerified === false && (
              <span className="shrink-0 text-[7.5px] font-bold uppercase tracking-tight px-1 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-400/40 leading-none">
                Unverified
              </span>
            )}
          </button>

          {/* Selling Location Availability Badge (near shop name) */}
          {sellingLocBadge && (
            <div
              className={`inline-flex items-center gap-1 max-w-full px-1.5 py-0.5 rounded-md text-[8px] font-bold border leading-tight ${
                isNationwideLoc
                  ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
                  : 'bg-sky-500/15 text-sky-200 border-sky-400/35'
              }`}
              title={sellingLocBadge}
            >
              {isNationwideLoc ? (
                <Globe className="w-2.5 h-2.5 shrink-0 text-emerald-400" />
              ) : (
                <MapPin className="w-2.5 h-2.5 shrink-0 text-sky-300" />
              )}
              <span className="truncate">{sellingLocBadge}</span>
            </div>
          )}

          {/* Title - Single line truncate */}
          <h4
            className="text-xs font-bold text-white truncate group-hover:text-amber-300 transition"
            title={prod.name}
          >
            {prod.name}
          </h4>

          {/* Rating & Negotiable tag */}
          <div className="flex items-center justify-between gap-1 text-[9px] text-amber-400">
            <div className="flex items-center gap-1">
              <Star className="w-2.5 h-2.5 fill-amber-400 text-amber-400 shrink-0" />
              <span className="font-bold">{prod.rating.toFixed(1)}</span>
              <span className="text-purple-400 text-[8px]">({prod.sold})</span>
            </div>
            {prod.negotiable && (
              <span className="text-[8px] font-bold text-amber-300 bg-amber-500/15 px-1.5 py-0.2 rounded">
                Negotiable
              </span>
            )}
          </div>

          {/* Price & Slash Old Price */}
          <div className="flex items-baseline gap-1 pt-0.5">
            <span className="text-[13px] font-black text-amber-300">
              ₦{prod.finalPrice.toLocaleString()}
            </span>
            {prod.price > prod.finalPrice && (
              <span className="text-[9px] text-purple-400 line-through">
                ₦{prod.price.toLocaleString()}
              </span>
            )}
          </div>
        </div>

        {/* Action Button: Disabled if Own Business, else Book Service OR Add to Cart */}
        {isOwn ? (
          <div
            onClick={(e) => {
              e.stopPropagation();
              onSelfPurchaseBlocked();
            }}
            className="w-full"
          >
            <button
              type="button"
              disabled
              className="w-full h-7 py-1 px-2 rounded-xl text-[10px] font-bold flex items-center justify-center gap-1 bg-slate-700/80 text-slate-300 border border-slate-600/60 cursor-not-allowed pointer-events-none"
            >
              <Lock className="w-3 h-3 shrink-0" />
              <span className="truncate">{prodBizTheme.selfBlockLabel}</span>
            </button>
          </div>
        ) : isService ? (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onBookService(prod);
            }}
            className="w-full h-7 py-1 px-2 rounded-xl text-[11px] font-bold transition active:scale-95 flex items-center justify-center gap-1.5 cursor-pointer bg-gradient-to-r from-[#AF2EBF] to-purple-600 text-white shadow-xs hover:brightness-110"
          >
            <Calendar className="w-3 h-3" />
            <span>Book Service</span>
          </button>
        ) : isOutOfStock ? (
          <button
            type="button"
            disabled
            onClick={(e) => e.stopPropagation()}
            className="w-full h-7 py-1 px-2 rounded-xl text-[10.5px] font-black flex items-center justify-center gap-1 bg-rose-950/70 text-rose-300 border border-rose-700/60 cursor-not-allowed"
          >
            <span>Out of Stock</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={(e) => onAddToCart(prod, 1, e)}
            className="w-full h-7 py-1 px-2 rounded-xl text-[11px] font-bold transition active:scale-95 flex items-center justify-center gap-1.5 cursor-pointer bg-gradient-to-r from-[#ff6b00] to-amber-500 text-white shadow-xs hover:brightness-110"
          >
            <ShoppingCart className="w-3 h-3" />
            <span>Add to Cart</span>
          </button>
        )}
      </div>
    </div>
  );
};

export const MarketProductCard = React.memo(MarketProductCardInner);
