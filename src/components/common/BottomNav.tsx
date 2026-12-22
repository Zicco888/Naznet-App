import React, { useMemo } from 'react';
import {
  Home,
  ReceiptText,
  User,
  Gift,
  Store,
  Building2,
  Factory,
  Sprout,
  ShoppingBag,
  Lock,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { ScreenId } from '../../types';
import {
  normalizeBusinessCategory,
  getBusinessCategoryTheme,
  getProfileScreenForCategory,
} from '../../lib/businessCategories';
import { setSingleShopTarget } from '../../lib/nigeriaDirectory';
import { isUserAuthenticated, savePostLoginRedirect } from '../../utils/platform';
import { useWidgetSettings, getWidgetKeyForScreen } from '../../lib/widgetSettings';
import { useShopTheme } from '../../lib/shopTheme';

export const BottomNav: React.FC = () => {
  const { currentScreen, navigateTo, user } = useApp();
  const { isWidgetEnabled } = useWidgetSettings();
  const { isDarkPurple, isMilk } = useShopTheme();
  const isShopThemedPage = currentScreen === 'easybuy' || currentScreen === 'market';
  const useDarkShopNav = isShopThemedPage && isDarkPurple;
  const useMilkShopNav = isShopThemedPage && isMilk;

  // Strictly from Supabase-synced App State (NEVER LocalStorage)
  const hasBusiness = useMemo(() => {
    const role = String(user?.role || '').toLowerCase();
    return (
      user?.isMerchant === true ||
      user?.hasBusiness === true ||
      role === 'merchant' ||
      role === 'merchant_pending' ||
      role === 'admin'
    );
  }, [user?.isMerchant, user?.hasBusiness, user?.role]);

  const userBusinessCategory = useMemo(
    () => normalizeBusinessCategory(user?.businessCategory),
    [user?.businessCategory]
  );

  const businessTheme = useMemo(
    () => getBusinessCategoryTheme(userBusinessCategory),
    [userBusinessCategory]
  );

  const BusinessNavIcon =
    userBusinessCategory === 'Company'
      ? Building2
      : userBusinessCategory === 'Factory'
      ? Factory
      : userBusinessCategory === 'Farm'
      ? Sprout
      : Store;

  const handleOpenMyBusiness = () => {
    // Company / Factory / Farm open their dedicated themed Profile Page directly (with Manage Dashboard button inside)
    if (
      userBusinessCategory === 'Company' ||
      userBusinessCategory === 'Factory' ||
      userBusinessCategory === 'Farm'
    ) {
      setSingleShopTarget({
        shopId: user?.merchantId || undefined,
        shopName: user?.shopName || businessTheme.navLabel,
        ownerId: user?.id ? String(user.id) : null,
        ownerName: user?.fullName || undefined,
        phone: user?.phoneNumber || undefined,
        businessCategory: userBusinessCategory,
        cacRcNumber: user?.cacRcNumber || null,
        returnTo: 'home',
      });
      navigateTo(getProfileScreenForCategory(userBusinessCategory));
      return;
    }

    // Market Shop preserves existing My Shop dashboard flow
    navigateTo('merchant_dashboard');
  };

  const navItems: {
    id: string;
    icon: React.ComponentType<{ className?: string }>;
    route: ScreenId;
    label: string;
    onClick?: () => void;
    isActiveMatch?: boolean;
  }[] = [
    { id: 'home', icon: Home, route: 'home', label: 'Home' },
    hasBusiness
      ? {
          id: 'my_business',
          icon: BusinessNavIcon,
          route:
            userBusinessCategory === 'Market Shop'
              ? 'merchant_dashboard'
              : getProfileScreenForCategory(userBusinessCategory),
          label: businessTheme.navLabel,
          onClick: handleOpenMyBusiness,
          isActiveMatch:
            currentScreen === 'merchant_dashboard' ||
            currentScreen === 'company_profile' ||
            currentScreen === 'factory_profile' ||
            currentScreen === 'farm_profile',
        }
      : {
          id: 'market',
          icon: ShoppingBag,
          route: 'market',
          label: 'Market',
        },
    { id: 'transactions', icon: ReceiptText, route: 'transactions', label: 'Transactions' },
    { id: 'referral', icon: Gift, route: 'referral', label: 'Referral' },
    { id: 'profile', icon: User, route: 'profile', label: 'Profile' },
  ];

  const hasReferralBalance = user.referralBalance > 0;

  const isGuest = !isUserAuthenticated(user);

  const handleNavTap = (item: (typeof navItems)[number]) => {
    if (isGuest && item.route !== 'market') {
      savePostLoginRedirect(item.route, 'Sign in or Register to access your Naznet wallet, transactions, and account.');
      navigateTo('auth');
      return;
    }
    if (item.onClick) {
      item.onClick();
    } else {
      navigateTo(item.route);
    }
  };

  return (
    <div
      className={`sticky bottom-0 left-0 right-0 px-3 py-2 flex items-center justify-around z-30 transition-colors ${
        useDarkShopNav
          ? 'bg-[#130924] border-t border-purple-900/60 shadow-[0_-6px_18px_rgba(8,3,20,0.45)]'
          : useMilkShopNav
          ? 'bg-white border-t border-[#EADAC3] shadow-[0_-4px_16px_rgba(74,48,22,0.08)]'
          : 'bg-white border-t border-slate-200/80 shadow-[0_-4px_16px_rgba(0,0,0,0.04)]'
      }`}
    >
      {navItems.map((item) => {
        const Icon = item.icon;
        const isActive =
          item.isActiveMatch !== undefined
            ? item.isActiveMatch
            : currentScreen === item.route;
        const isReferralTab = item.route === 'referral';
        const widgetKey = item.id === 'my_business' ? 'my_shop' : getWidgetKeyForScreen(item.route);
        const isLockedByAdmin = Boolean(widgetKey && !isWidgetEnabled(widgetKey));

        return (
          <button
            key={item.id}
            onClick={() => handleNavTap(item)}
            className={`relative flex flex-col items-center justify-center gap-1 transition-all py-1 px-2.5 rounded-xl cursor-pointer ${
              isLockedByAdmin
                ? useDarkShopNav
                  ? 'text-purple-400/50 opacity-75'
                  : 'text-slate-400 opacity-75'
                : isActive
                ? useDarkShopNav
                  ? 'text-[#E879F9]'
                  : 'text-[#AF2EBF]'
                : isReferralTab && hasReferralBalance
                ? useDarkShopNav
                  ? 'text-purple-200 hover:text-[#E879F9]'
                  : 'text-purple-700 hover:text-[#AF2EBF]'
                : useDarkShopNav
                ? 'text-purple-300/80 hover:text-white'
                : useMilkShopNav
                ? 'text-[#2B2118] hover:text-[#AF2EBF]'
                : 'text-slate-400 hover:text-slate-600'
            }`}
          >
            <div
              className={`relative p-1 rounded-full transition-all ${
                isLockedByAdmin
                  ? useDarkShopNav
                    ? 'bg-purple-950/80'
                    : 'bg-slate-100'
                  : isActive
                  ? useDarkShopNav
                    ? 'bg-purple-800/60'
                    : 'bg-purple-100/80'
                  : isReferralTab && hasReferralBalance
                  ? useDarkShopNav
                    ? 'bg-purple-900/70 ring-2 ring-purple-500/60 ring-offset-1 ring-offset-[#130924]'
                    : 'bg-purple-50 ring-2 ring-purple-300 ring-offset-1'
                  : ''
              }`}
            >
              <Icon
                className={`w-5 h-5 ${
                  isLockedByAdmin
                    ? useDarkShopNav
                      ? 'stroke-2 text-purple-400/60'
                      : 'stroke-2 text-slate-400'
                    : isActive
                    ? useDarkShopNav
                      ? 'stroke-[2.5px] text-[#E879F9]'
                      : 'stroke-[2.5px] text-[#AF2EBF]'
                    : isReferralTab && hasReferralBalance
                    ? useDarkShopNav
                      ? 'stroke-[2.2px] text-[#E879F9]'
                      : 'stroke-[2.2px] text-[#AF2EBF]'
                    : useMilkShopNav
                    ? 'stroke-2 text-[#2B2118]'
                    : 'stroke-2'
                }`}
              />

              {isLockedByAdmin && (
                <span className="absolute -top-1 -right-1 w-3.5 h-3.5 rounded-full bg-slate-700 text-white flex items-center justify-center shadow-xs">
                  <Lock className="w-2 h-2" />
                </span>
              )}

              {/* Referral badge when referral_balance > 0 */}
              {!isLockedByAdmin && isReferralTab && hasReferralBalance && (
                <span className="absolute -top-1.5 -right-2 bg-gradient-to-r from-[#AF2EBF] to-purple-600 text-white font-extrabold text-[8px] px-1.5 py-0.2 rounded-full shadow-sm animate-pulse">
                  ₦{user.referralBalance}
                </span>
              )}

              {isActive && !isLockedByAdmin && (
                <span
                  className={`absolute -bottom-0.5 left-1/2 -translate-x-1/2 w-1.5 h-1.5 rounded-full ${
                    useDarkShopNav ? 'bg-[#E879F9]' : 'bg-[#AF2EBF]'
                  }`}
                ></span>
              )}
            </div>
            <span
              className={`text-[10.5px] font-medium tracking-tight whitespace-nowrap ${
                isActive
                  ? useDarkShopNav
                    ? 'font-bold text-[#E879F9]'
                    : 'font-bold text-[#AF2EBF]'
                  : isReferralTab && hasReferralBalance
                  ? useDarkShopNav
                    ? 'font-bold text-purple-200'
                    : 'font-bold text-purple-700'
                  : useMilkShopNav
                  ? 'text-[#2B2118]'
                  : ''
              }`}
            >
              {item.label}
            </span>
          </button>
        );
      })}
    </div>
  );
};
