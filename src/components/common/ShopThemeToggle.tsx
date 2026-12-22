import React, { useState } from 'react';
import { Moon, Sun, Palette, Check, X } from 'lucide-react';
import { ShopTheme, useShopTheme } from '../../lib/shopTheme';

interface ShopThemeToggleProps {
  compact?: boolean;
}

export const ShopThemeToggle: React.FC<ShopThemeToggleProps> = ({ compact = false }) => {
  const { theme, isMilk, setTheme } = useShopTheme();
  const [open, setOpen] = useState(false);

  const handleSelect = (choice: ShopTheme) => {
    setTheme(choice);
    setOpen(false);
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Change page theme"
        title="Change Theme (Dark Purple / Milk Color)"
        className={`shop-theme-trigger inline-flex items-center gap-1 rounded-full font-black transition active:scale-95 cursor-pointer shrink-0 border ${
          compact ? 'px-2 py-1 text-[10px]' : 'px-2.5 py-1.5 text-[10px]'
        } ${
          isMilk
            ? 'bg-[#FFF3DF] hover:bg-[#FCE8C8] text-[#2D1B0E] border-[#DFC7A5] shadow-xs'
            : 'bg-[#2B174D] hover:bg-[#3A2066] text-amber-200 border-purple-500/60 shadow-xs'
        }`}
      >
        {isMilk ? (
          <Sun className="w-3.5 h-3.5 text-amber-600 shrink-0" />
        ) : (
          <Moon className="w-3.5 h-3.5 text-amber-300 shrink-0" />
        )}
        <span>Theme</span>
      </button>

      {open && (
        <div
          className="shop-theme-modal-backdrop fixed inset-0 z-[120] bg-black/55 backdrop-blur-xs flex items-end sm:items-center justify-center p-3"
          onClick={() => setOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className={`shop-theme-sheet w-full max-w-sm rounded-3xl p-5 shadow-2xl border space-y-4 animate-in fade-in slide-in-from-bottom-4 duration-150 ${
              isMilk
                ? 'bg-[#FFFBF2] border-[#E7D6BE] text-[#1A1A1A]'
                : 'bg-[#1A0B2E] border-purple-700/60 text-white'
            }`}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div
                  className={`w-8 h-8 rounded-xl flex items-center justify-center ${
                    isMilk
                      ? 'bg-[#FDE8F5] text-[#AF2EBF]'
                      : 'bg-purple-800/70 text-purple-200'
                  }`}
                >
                  <Palette className="w-4 h-4" />
                </div>
                <div>
                  <h3 className={`text-sm font-black ${isMilk ? 'text-[#1A1A1A]' : 'text-white'}`}>
                    Choose Page Theme
                  </h3>
                  <p className={`text-[11px] ${isMilk ? 'text-[#5C4D43]' : 'text-purple-300'}`}>
                    Applies to both EasyBuy &amp; Naznet Market
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className={`w-8 h-8 rounded-full flex items-center justify-center transition cursor-pointer ${
                  isMilk
                    ? 'bg-[#F3E6D3] text-[#3B2818] hover:bg-[#E7D4B8]'
                    : 'bg-purple-900/60 text-purple-200 hover:bg-purple-800'
                }`}
                aria-label="Close theme selector"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2.5">
              {/* Option 1: Dark Purple */}
              <button
                type="button"
                onClick={() => handleSelect('dark-purple')}
                className={`w-full p-3.5 rounded-2xl border-2 transition flex items-center justify-between gap-3 text-left cursor-pointer ${
                  theme === 'dark-purple'
                    ? 'border-[#AF2EBF] bg-[#2D1B4E] text-white shadow-md'
                    : isMilk
                    ? 'border-[#E6D5BC] bg-white hover:border-[#AF2EBF]/60 text-[#1A1A1A]'
                    : 'border-purple-800/60 bg-[#251545] hover:border-purple-500 text-white'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-[#1A0B2E] via-[#2D1B4E] to-[#7B57FF] border border-purple-400/50 flex items-center justify-center shrink-0 shadow-sm">
                    <Moon className="w-4 h-4 text-amber-300" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span
                        className={`text-xs font-black ${
                          theme === 'dark-purple' || !isMilk ? 'text-white' : 'text-[#1A1A1A]'
                        }`}
                      >
                        Dark Purple
                      </span>
                      {theme === 'dark-purple' && (
                        <span className="shop-preserve-white px-2 py-0.5 rounded-full text-[9px] font-black bg-[#AF2EBF] text-white uppercase">
                          Current
                        </span>
                      )}
                    </div>
                    <span
                      className={`text-[10.5px] block mt-0.5 ${
                        theme === 'dark-purple' || !isMilk ? 'text-purple-200' : 'text-[#5C4D43]'
                      }`}
                    >
                      Rich royal purple night background
                    </span>
                  </div>
                </div>
                <div
                  className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 border-2 ${
                    theme === 'dark-purple'
                      ? 'bg-[#AF2EBF] border-[#AF2EBF] text-white'
                      : isMilk
                      ? 'border-[#CBB89D]'
                      : 'border-purple-500/60'
                  }`}
                >
                  {theme === 'dark-purple' && <Check className="w-3 h-3 stroke-[3px]" />}
                </div>
              </button>

              {/* Option 2: Milk Color (Light) */}
              <button
                type="button"
                onClick={() => handleSelect('milk')}
                className={`w-full p-3.5 rounded-2xl border-2 transition flex items-center justify-between gap-3 text-left cursor-pointer ${
                  theme === 'milk'
                    ? 'border-[#AF2EBF] bg-white text-[#1A1A1A] shadow-md'
                    : 'border-purple-800/60 bg-[#251545] hover:border-amber-300/70 text-white'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-[#FFF8ED] via-[#FFFBF2] to-[#F4E3C7] border border-[#E0CAA8] flex items-center justify-center shrink-0 shadow-sm">
                    <Sun className="w-4 h-4 text-amber-600" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span
                        className={`text-xs font-black ${
                          theme === 'milk' ? 'text-[#1A1A1A]' : 'text-white'
                        }`}
                      >
                        Milk Color — Light
                      </span>
                      {theme === 'milk' && (
                        <span className="shop-preserve-white px-2 py-0.5 rounded-full text-[9px] font-black bg-[#AF2EBF] text-white uppercase">
                          Current
                        </span>
                      )}
                    </div>
                    <span
                      className={`text-[10.5px] block mt-0.5 ${
                        theme === 'milk' ? 'text-[#5C4D43]' : 'text-purple-200'
                      }`}
                    >
                      Warm soft cream background with dark text
                    </span>
                  </div>
                </div>
                <div
                  className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 border-2 ${
                    theme === 'milk'
                      ? 'bg-[#AF2EBF] border-[#AF2EBF] text-white'
                      : 'border-purple-500/60'
                  }`}
                >
                  {theme === 'milk' && <Check className="w-3 h-3 stroke-[3px]" />}
                </div>
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
