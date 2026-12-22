import React, { useState } from 'react';
import {
  X,
  Hash,
  Copy,
  Check,
  PhoneCall,
  Sparkles,
  Info,
  Loader2,
  Building2,
} from 'lucide-react';

interface UssdPaymentModalProps {
  isOpen: boolean;
  onClose: () => void;
  accountNumber: string;
  onSimulateSuccess: (amount: number, bankName: string) => void;
}

export const UssdPaymentModal: React.FC<UssdPaymentModalProps> = ({
  isOpen,
  onClose,
  accountNumber,
  onSimulateSuccess,
}) => {
  const [amount, setAmount] = useState('2000');
  const [selectedBankId, setSelectedBankId] = useState('fidelity_any');
  const [copiedCode, setCopiedCode] = useState(false);
  const [isSimulating, setIsSimulating] = useState(false);

  if (!isOpen) return null;

  const numericAmount = Math.max(100, parseFloat(amount) || 1000);

  const ussdBanks = [
    {
      id: 'fidelity_any',
      name: 'Any Bank / Fidelity',
      template: (acct: string, amt: number) => `*770*${acct}*${amt}#`,
      prefix: '*770*',
    },
    {
      id: 'gtb',
      name: 'GTBank',
      template: (acct: string, amt: number) => `*737*2*${amt}*${acct}#`,
      prefix: '*737*',
    },
    {
      id: 'firstbank',
      name: 'First Bank',
      template: (acct: string, amt: number) => `*894*${amt}*${acct}#`,
      prefix: '*894*',
    },
    {
      id: 'zenith',
      name: 'Zenith Bank',
      template: (acct: string, amt: number) => `*966*${amt}*${acct}#`,
      prefix: '*966*',
    },
    {
      id: 'uba',
      name: 'UBA',
      template: (acct: string, amt: number) => `*919*3*${acct}*${amt}#`,
      prefix: '*919*',
    },
    {
      id: 'access',
      name: 'Access Bank',
      template: (acct: string, amt: number) => `*901*1*${amt}*${acct}#`,
      prefix: '*901*',
    },
    {
      id: 'wema',
      name: 'Wema Bank',
      template: (acct: string, amt: number) => `*945*${acct}*${amt}#`,
      prefix: '*945*',
    },
  ];

  const currentBank = ussdBanks.find((b) => b.id === selectedBankId) || ussdBanks[0];
  const dynamicCode = currentBank.template(accountNumber, numericAmount);

  const handleCopyCode = () => {
    navigator.clipboard.writeText(dynamicCode);
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 2000);
  };

  const handleSimulate = () => {
    setIsSimulating(true);
    setTimeout(() => {
      setIsSimulating(false);
      onClose();
      onSimulateSuccess(numericAmount, currentBank.name);
    }, 900);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white rounded-3xl w-full max-w-sm shadow-2xl overflow-hidden border border-slate-100 animate-in fade-in zoom-in-95 duration-200">
        {/* Header */}
        <div className="bg-gradient-to-r from-[#EA580C] to-[#AF2EBF] text-white p-4 relative">
          <button
            onClick={onClose}
            className="absolute top-3.5 right-3.5 p-1 rounded-full bg-white/20 hover:bg-white/30 text-white transition cursor-pointer"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
          <div className="flex items-center gap-2 mb-1">
            <div className="w-8 h-8 rounded-xl bg-white/20 flex items-center justify-center">
              <Hash className="w-4 h-4 text-white" />
            </div>
            <div>
              <h3 className="text-sm font-black text-white">Pay with USSD</h3>
              <p className="text-[10px] text-orange-100">
                Dial *770*{accountNumber}*{numericAmount}#
              </p>
            </div>
          </div>
        </div>

        {/* Content */}
        <div className="p-4 space-y-3.5 text-xs text-slate-700">
          {/* Amount Selector */}
          <div>
            <label className="block text-[11px] font-bold text-slate-800 mb-1">
              Transfer Amount (₦)
            </label>
            <div className="relative">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 font-black text-slate-400">
                ₦
              </span>
              <input
                type="number"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="2000"
                className="w-full pl-8 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-bold text-slate-900 focus:outline-none focus:border-[#AF2EBF] focus:bg-white"
              />
            </div>
            <div className="flex gap-1.5 mt-2">
              {[1000, 2000, 5000, 10000].map((amt) => (
                <button
                  key={amt}
                  type="button"
                  onClick={() => setAmount(String(amt))}
                  className={`flex-1 py-1 rounded-lg text-[10px] font-bold border transition ${
                    Number(amount) === amt
                      ? 'bg-[#AF2EBF] text-white border-[#AF2EBF]'
                      : 'bg-slate-50 hover:bg-purple-50 text-slate-600 border-slate-200'
                  }`}
                >
                  ₦{amt >= 1000 ? `${amt / 1000}k` : amt}
                </button>
              ))}
            </div>
          </div>

          {/* Bank Selector Chips */}
          <div>
            <label className="block text-[11px] font-bold text-slate-800 mb-1.5">
              Select Bank Code
            </label>
            <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto p-1 bg-slate-50 rounded-xl border border-slate-100">
              {ussdBanks.map((b) => (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => setSelectedBankId(b.id)}
                  className={`px-2.5 py-1 rounded-lg text-[10px] font-bold border transition cursor-pointer ${
                    selectedBankId === b.id
                      ? 'bg-[#AF2EBF] text-white border-[#AF2EBF] shadow-2xs'
                      : 'bg-white text-slate-700 border-slate-200 hover:border-purple-200'
                  }`}
                >
                  {b.name}
                </button>
              ))}
            </div>
          </div>

          {/* Dynamic Code Display Box */}
          <div className="p-3.5 bg-purple-50/70 border-2 border-dashed border-[#AF2EBF]/50 rounded-2xl text-center space-y-2">
            <span className="text-[10px] font-bold text-purple-700 uppercase tracking-wider block">
              Dial this dynamic USSD code:
            </span>
            <div className="p-2.5 bg-white rounded-xl border border-purple-200 font-mono font-black text-sm tracking-wider text-slate-900 select-all shadow-inner">
              {dynamicCode}
            </div>

            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={handleCopyCode}
                className="flex-1 py-2 px-3 bg-[#AF2EBF] hover:bg-purple-700 text-white rounded-xl font-bold text-xs transition flex items-center justify-center gap-1.5 cursor-pointer shadow-sm"
              >
                {copiedCode ? (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    <span>Copied!</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copy USSD Code</span>
                  </>
                )}
              </button>

              <a
                href={`tel:${dynamicCode.replace(/#/g, '%23')}`}
                className="py-2 px-3 bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 rounded-xl font-bold text-xs transition flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <PhoneCall className="w-3.5 h-3.5 text-emerald-600" />
                <span>Dial</span>
              </a>
            </div>
          </div>

          {/* Instructions & Note */}
          <div className="p-2.5 bg-amber-50 border border-amber-200 rounded-xl text-[10px] text-amber-900 space-y-1">
            <div className="flex items-center gap-1 font-bold text-amber-800">
              <Info className="w-3 h-3 text-amber-700 shrink-0" />
              <span>Instructions:</span>
            </div>
            <p>1. Dial code from the mobile number registered with your bank.</p>
            <p>2. Enter your 4-digit bank transfer PIN to authorize.</p>
            <p className="font-semibold text-amber-950">
              Note: Funds will be credited within 2 minutes after dialing.
            </p>
          </div>

          {/* Done Button */}
          <div className="pt-1">
            <button
              type="button"
              onClick={onClose}
              className="w-full h-[46px] rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition flex items-center justify-center gap-2 cursor-pointer shadow-sm"
            >
              <Building2 className="w-4 h-4 text-purple-400" />
              <span>Done</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
