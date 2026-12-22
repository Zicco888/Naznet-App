import React, { useEffect, useState } from 'react';
import { Star, ShieldAlert } from 'lucide-react';
import {
  EasyBuySettings,
  getEasyBuySettings,
  getProductStarBadge,
} from '../../utils/easyBuyStorage';
import { fetchEasyBuySettingsFromServer } from '../../lib/easyBuyApi';

interface ProductStarBadgeProps {
  price: number;
  settings?: EasyBuySettings;
  compact?: boolean;
}

let settingsHydrationStarted = false;

export const ProductStarBadge: React.FC<ProductStarBadgeProps> = ({
  price,
  settings,
  compact = false,
}) => {
  const [cachedSettings, setCachedSettings] = useState<EasyBuySettings>(() =>
    settings || getEasyBuySettings()
  );

  useEffect(() => {
    if (settings) {
      setCachedSettings(settings);
      return;
    }
    if (!settingsHydrationStarted) {
      settingsHydrationStarted = true;
      fetchEasyBuySettingsFromServer().catch(() => {
        settingsHydrationStarted = false;
      });
    }
    const onUpdate = () => setCachedSettings(getEasyBuySettings());
    window.addEventListener('naznet_easybuy_updated', onUpdate);
    return () => {
      window.removeEventListener('naznet_easybuy_updated', onUpdate);
    };
  }, [settings]);

  const activeSettings = settings || cachedSettings;
  const badge = getProductStarBadge(price, activeSettings);
  const starCount = badge.requiredStars;

  return (
    <div
      className={`inline-flex items-center gap-1 rounded-md shadow-md border backdrop-blur-xs w-fit max-w-full ${
        badge.adminApprovalRequired
          ? 'bg-rose-950/90 border-amber-400/60 text-amber-200'
          : 'bg-[#120726]/90 border-amber-400/50 text-amber-200'
      } px-1.5 py-0.5`}
      title={badge.label}
    >
      <span className="inline-flex items-center gap-0.5 shrink-0" aria-hidden="true">
        {Array.from({ length: starCount }).map((_, idx) => (
          <Star
            key={idx}
            className={`${
              compact ? 'w-2 h-2' : 'w-2.5 h-2.5'
            } text-[#FFD700] fill-[#FFD700]`}
          />
        ))}
      </span>
      {badge.adminApprovalRequired && (
        <ShieldAlert
          className={`${compact ? 'w-2.5 h-2.5' : 'w-3 h-3'} text-amber-300 shrink-0`}
        />
      )}
      <span
        className={`${
          compact ? 'text-[7.5px]' : 'text-[8.5px]'
        } font-black leading-tight whitespace-nowrap truncate`}
      >
        {compact ? badge.shortLabel : badge.label}
      </span>
    </div>
  );
};
