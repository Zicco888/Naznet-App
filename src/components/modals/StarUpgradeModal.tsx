import React from 'react';
import { Star, Sparkles, X } from 'lucide-react';

interface StarUpgradeModalProps {
  isOpen: boolean;
  stars: number;
  level: string;
  totalTransactions: number;
  onClose: () => void;
}

export const StarUpgradeModal: React.FC<StarUpgradeModalProps> = ({
  isOpen,
  stars,
  level,
  totalTransactions,
  onClose,
}) => {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-3xl p-6 max-w-sm w-full text-center shadow-2xl relative overflow-hidden space-y-4">
        <button
          type="button"
          onClick={onClose}
          className="absolute top-3.5 right-3.5 w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-slate-600 transition cursor-pointer"
          aria-label="Close celebration popup"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="w-16 h-16 rounded-full bg-gradient-to-br from-amber-300 to-amber-500 flex items-center justify-center mx-auto shadow-lg shadow-amber-400/40">
          <Sparkles className="w-8 h-8 text-white" />
        </div>

        <div className="space-y-1.5">
          <p className="text-[11px] font-black uppercase tracking-widest text-[#AF2EBF]">
            Level Up!
          </p>
          <h3 className="text-lg font-black text-slate-900 leading-snug">
            Congratulations! You are now {level} - Star {stars}
          </h3>
          <p className="text-xs text-slate-500 font-medium">
            You completed {totalTransactions} successful transaction
            {totalTransactions === 1 ? '' : 's'} on Naznet.
          </p>
        </div>

        <div className="flex items-center justify-center gap-1.5 py-1">
          {[1, 2, 3, 4, 5].map((idx) => (
            <Star
              key={idx}
              className={`w-7 h-7 transition-transform ${
                idx <= stars
                  ? 'text-[#FFD700] fill-[#FFD700] drop-shadow-sm scale-110'
                  : 'text-slate-300 fill-transparent'
              }`}
            />
          ))}
        </div>

        <button
          type="button"
          onClick={onClose}
          className="w-full py-3 rounded-2xl bg-gradient-to-r from-[#AF2EBF] to-[#7C3AED] hover:opacity-95 text-white text-xs font-black transition shadow-md shadow-purple-600/30 cursor-pointer"
        >
          Awesome! Keep Going
        </button>
      </div>
    </div>
  );
};
