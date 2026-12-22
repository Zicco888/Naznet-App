import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Phone,
  MessageCircle,
  Truck,
  ShieldCheck,
  Loader2,
  MapPin,
  Store,
  User,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import {
  ActiveShopRidersTarget,
  ShopRider,
  buildRiderWhatsAppUrl,
  fetchShopRidersFromPocketBase,
  formatVehicleTypeLabel,
  getActiveShopRidersTarget,
} from '../../lib/deliverySettings';
import { getThumbnailUrl } from '../../lib/imageOptimization';
import { ScreenId } from '../../types';

export const ShopRidersScreen: React.FC = () => {
  const { navigateTo } = useApp();
  const [target] = useState<ActiveShopRidersTarget | null>(() => getActiveShopRidersTarget());
  const [riders, setRiders] = useState<ShopRider[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    let active = true;
    const loadRiders = async () => {
      if (!target?.shopId) {
        setRiders([]);
        setIsLoading(false);
        return;
      }
      setIsLoading(true);
      const list = await fetchShopRidersFromPocketBase(target.shopId);
      if (!active) return;
      setRiders(list);
      setIsLoading(false);
    };
    loadRiders();
    return () => {
      active = false;
    };
  }, [target?.shopId]);

  const handleBack = () => {
    const dest = (target?.returnScreen as ScreenId) || 'market';
    navigateTo(dest);
  };

  const renderVehicleIcon = () => {
    return <Truck className="w-3.5 h-3.5 shrink-0" />;
  };

  return (
    <div className="flex flex-col h-full bg-slate-50">
      {/* Header */}
      <div className="bg-gradient-to-r from-[#2D0E5C] to-[#5B21B6] text-white px-4 pt-5 pb-4 shrink-0 shadow-md">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={handleBack}
            className="w-9 h-9 rounded-2xl bg-white/15 hover:bg-white/25 flex items-center justify-center transition cursor-pointer shrink-0"
            aria-label="Go back"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div className="min-w-0 flex-1">
            <h1 className="text-base font-black tracking-tight truncate">Shop Riders</h1>
            <p className="text-[11px] text-purple-200 truncate flex items-center gap-1">
              <Store className="w-3 h-3 shrink-0" />
              <span>{target?.shopName || 'Verified Shop'}</span>
            </p>
          </div>
        </div>

        {target?.shopLocation && (
          <p className="mt-2 text-[10.5px] text-purple-200/90 flex items-center gap-1 truncate">
            <MapPin className="w-3 h-3 shrink-0" />
            <span className="truncate">{target.shopLocation}</span>
          </p>
        )}
      </div>

      {/* Main Content */}
      <div className="flex-1 overflow-y-auto p-4 space-y-3">
        {/* Info Banner */}
        <div className="p-3 rounded-2xl bg-purple-50 border border-purple-200 text-xs space-y-1">
          <p className="font-black text-purple-950 flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-[#7C3AED] shrink-0" />
            <span>Contact Shop&apos;s Registered Riders</span>
          </p>
          <p className="text-[11px] text-slate-600 leading-relaxed">
            Negotiate and pay delivery directly with the rider. Only give your Escrow Code to the shop or rider after you confirm your goods.
          </p>
          {target?.escrowCode && (
            <div className="mt-1.5 pt-1.5 border-t border-purple-200/80 flex items-center justify-between text-[11px]">
              <span className="font-bold text-slate-600">
                {target.invoiceNumber ? `Invoice ${target.invoiceNumber}` : 'Your Escrow Code'}:
              </span>
              <span className="font-mono font-black text-amber-900 bg-amber-100 border border-amber-300 px-2 py-0.5 rounded-lg tracking-wider">
                {target.escrowCode}
              </span>
            </div>
          )}
        </div>

        {isLoading ? (
          <div className="bg-white border border-slate-200 rounded-3xl p-8 text-center space-y-2">
            <Loader2 className="w-6 h-6 animate-spin text-[#7C3AED] mx-auto" />
            <p className="text-xs font-bold text-slate-600">Loading shop riders...</p>
          </div>
        ) : riders.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-3xl p-7 text-center space-y-3">
            <div className="w-12 h-12 rounded-2xl bg-purple-50 text-[#7C3AED] flex items-center justify-center mx-auto">
              <Truck className="w-6 h-6" />
            </div>
            <div>
              <h3 className="text-sm font-black text-slate-900">No Riders Added Yet</h3>
              <p className="text-[11.5px] text-slate-500 mt-1 max-w-xs mx-auto">
                {target?.shopName || 'This shop'} has not registered any riders yet. You can contact the shop directly to arrange a rider.
              </p>
            </div>
            {target?.shopPhone && (
              <a
                href={`tel:${target.shopPhone}`}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#7C3AED] text-white text-xs font-black shadow-xs"
              >
                <Phone className="w-3.5 h-3.5" />
                <span>Call Shop ({target.shopPhone})</span>
              </a>
            )}
          </div>
        ) : (
          <div className="space-y-2.5">
            {riders.map((rider) => (
              <div
                key={rider.id}
                className="bg-white border border-slate-200 rounded-2xl p-3.5 shadow-xs space-y-3"
              >
                <div className="flex items-center gap-3">
                  {rider.photo ? (
                    <img
                      src={getThumbnailUrl(rider.photo)}
                      alt={rider.name}
                      className="w-12 h-12 rounded-2xl object-cover border border-purple-200 shrink-0"
                    />
                  ) : (
                    <div className="w-12 h-12 rounded-2xl bg-purple-100 text-[#7C3AED] flex items-center justify-center shrink-0">
                      <User className="w-6 h-6" />
                    </div>
                  )}

                  <div className="min-w-0 flex-1">
                    <h3 className="text-sm font-black text-slate-900 truncate">{rider.name}</h3>
                    <p className="text-xs font-mono font-bold text-slate-600">{rider.phone}</p>
                    <div className="flex items-center flex-wrap gap-1.5 mt-1">
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-purple-50 border border-purple-200 text-[#7C3AED] text-[10px] font-black">
                        {renderVehicleIcon()}
                        <span>{formatVehicleTypeLabel(rider.vehicleType)}</span>
                      </span>
                      {rider.plateNumber && (
                        <span className="px-2 py-0.5 rounded-lg bg-slate-100 border border-slate-200 text-slate-700 text-[10px] font-mono font-bold">
                          {rider.plateNumber}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <a
                    href={`tel:${rider.phone}`}
                    className="py-2.5 px-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-black flex items-center justify-center gap-1.5 transition"
                  >
                    <Phone className="w-3.5 h-3.5 shrink-0" />
                    <span>Call Rider</span>
                  </a>
                  <a
                    href={buildRiderWhatsAppUrl({
                      phone: rider.phone,
                      riderName: rider.name,
                      shopName: target?.shopName,
                      invoiceNumber: target?.invoiceNumber,
                    })}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black flex items-center justify-center gap-1.5 transition"
                  >
                    <MessageCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>WhatsApp Rider</span>
                  </a>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
