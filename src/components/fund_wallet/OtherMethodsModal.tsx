import React, { useState } from 'react';
import {
  X,
  Layers,
  Copy,
  Check,
  MessageCircle,
  ExternalLink,
  Sparkles,
  Building2,
  Smartphone,
  PhoneCall,
  Loader2,
} from 'lucide-react';

interface OtherMethodsModalProps {
  isOpen: boolean;
  onClose: () => void;
  accountNumber: string;
  accountName: string;
  onOpenSupport: () => void;
  onSimulateSuccess: (amount: number, methodTitle: string) => void;
}

export const OtherMethodsModal: React.FC<OtherMethodsModalProps> = ({
  isOpen,
  onClose,
  accountNumber,
  accountName,
  onOpenSupport,
  onSimulateSuccess,
}) => {
  const [activeTab, setActiveTab] = useState<'opay' | 'ussd_list'>('opay');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [isSimulating, setIsSimulating] = useState(false);

  if (!isOpen) return null;

  const handleCopy = (text: string, key: string) => {
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 2000);
  };

  const handleSimulate = (amount: number, methodTitle: string) => {
    setIsSimulating(true);
    setTimeout(() => {
      setIsSimulating(false);
      onClose();
      onSimulateSuccess(amount, methodTitle);
    }, 800);
  };

  const bankUssdList = [
    { bank: 'GTBank', code: `*737*2*AMOUNT*${accountNumber}#`, dial: `*737*2*1000*${accountNumber}#` },
    { bank: 'FirstBank', code: `*894*AMOUNT*${accountNumber}#`, dial: `*894*1000*${accountNumber}#` },
    { bank: 'Zenith Bank', code: `*966*AMOUNT*${accountNumber}#`, dial: `*966*1000*${accountNumber}#` },
    { bank: 'UBA', code: `*919*3*${accountNumber}*AMOUNT#`, dial: `*919*3*${accountNumber}*1000#` },
    { bank: 'Access Bank', code: `*901*1*AMOUNT*${accountNumber}#`, dial: `*901*1*1000*${accountNumber}#` },
    { bank: 'Wema Bank', code: `*945*${accountNumber}*AMOUNT#`, dial: `*945*${accountNumber}*1000#` },
    { bank: 'FCMB', code: `*329*AMOUNT*${accountNumber}#`, dial: `*329*1000*${accountNumber}#` },
    { bank: 'Sterling', code: `*822*AMOUNT*${accountNumber}#`, dial: `*822*1000*${accountNumber}#` },
  ];

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white rounded-3xl w-full max-w-sm shadow-2xl overflow-hidden border border-slate-100 animate-in fade-in zoom-in-95 duration-200">
        {/* Header */}
        <div className="bg-gradient-to-r from-[#7C3AED] to-[#AF2EBF] text-white p-4 relative">
          <button
            onClick={onClose}
            className="absolute top-3.5 right-3.5 p-1 rounded-full bg-white/20 hover:bg-white/30 text-white transition cursor-pointer"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
          <div className="flex items-center gap-2 mb-1">
            <div className="w-8 h-8 rounded-xl bg-white/20 flex items-center justify-center">
              <Layers className="w-4 h-4 text-white" />
            </div>
            <div>
              <h3 className="text-sm font-black text-white">Other Payment Methods</h3>
              <p className="text-[10px] text-purple-200">OPay & Bank USSD Directory</p>
            </div>
          </div>
        </div>

        {/* Tabs */}
        <div className="flex border-b border-slate-200 bg-slate-50 text-[11px] font-bold">
          <button
            type="button"
            onClick={() => setActiveTab('opay')}
            className={`flex-1 py-2.5 text-center transition cursor-pointer ${
              activeTab === 'opay'
                ? 'text-[#AF2EBF] border-b-2 border-[#AF2EBF] bg-white'
                : 'text-slate-500 hover:text-slate-800'
            }`}
          >
            OPay Transfer
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('ussd_list')}
            className={`flex-1 py-2.5 text-center transition cursor-pointer ${
              activeTab === 'ussd_list'
                ? 'text-[#AF2EBF] border-b-2 border-[#AF2EBF] bg-white'
                : 'text-slate-500 hover:text-slate-800'
            }`}
          >
            USSD Directory
          </button>
        </div>

        {/* Tab Content */}
        <div className="p-4 space-y-3.5 text-xs text-slate-700 max-h-[460px] overflow-y-auto">
          {/* OPAY TAB */}
          {activeTab === 'opay' && (
            <div className="space-y-3 animate-in fade-in duration-150">
              <div className="p-3 bg-emerald-50/60 border border-emerald-200 rounded-2xl">
                <div className="flex items-center gap-2 mb-2">
                  <div className="w-6 h-6 rounded-lg bg-emerald-600 text-white font-black text-xs flex items-center justify-center">
                    O
                  </div>
                  <h4 className="font-black text-slate-900 text-xs">How to Transfer via OPay</h4>
                </div>
                <ol className="text-[11px] text-slate-600 space-y-1 list-decimal list-inside">
                  <li>Open your <strong>OPay</strong> App</li>
                  <li>Tap <strong>Send Money</strong> &gt; <strong>To Bank</strong></li>
                  <li>Select Bank: <strong className="text-slate-900">Wema Bank</strong></li>
                  <li>Paste Account: <strong className="text-slate-900 font-mono">{accountNumber}</strong></li>
                  <li>Confirm Name: <strong className="text-slate-900">{accountName}</strong></li>
                </ol>
              </div>

              {/* Account Quick Card */}
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-2xl space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] text-slate-500">Destination Bank</span>
                  <div className="flex items-center gap-1.5">
                    <span className="font-bold text-slate-900">Wema Bank</span>
                    <button
                      type="button"
                      onClick={() => handleCopy('Wema Bank', 'opay_bank')}
                      className="p-1 text-[#AF2EBF] hover:bg-purple-50 rounded"
                    >
                      {copiedKey === 'opay_bank' ? (
                        <Check className="w-3 h-3 text-emerald-600" />
                      ) : (
                        <Copy className="w-3 h-3" />
                      )}
                    </button>
                  </div>
                </div>

                <div className="flex items-center justify-between">
                  <span className="text-[10px] text-slate-500">Account Number</span>
                  <div className="flex items-center gap-1.5">
                    <span className="font-mono font-black text-sm text-[#AF2EBF]">{accountNumber}</span>
                    <button
                      type="button"
                      onClick={() => handleCopy(accountNumber, 'opay_acct')}
                      className="py-1 px-2 bg-purple-50 hover:bg-purple-100 text-[#AF2EBF] rounded-lg font-bold text-[10px] flex items-center gap-1 transition"
                    >
                      {copiedKey === 'opay_acct' ? (
                        <>
                          <Check className="w-3 h-3 text-emerald-600" />
                          <span>Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3" />
                          <span>Copy</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>

                <div className="flex items-center justify-between border-t border-slate-200/70 pt-1.5">
                  <span className="text-[10px] text-slate-500">Account Name</span>
                  <span className="font-bold text-slate-900 text-[11px] truncate max-w-[180px]">
                    {accountName}
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* USSD DIRECTORY TAB */}
          {activeTab === 'ussd_list' && (
            <div className="space-y-2 animate-in fade-in duration-150">
              <p className="text-[11px] text-slate-600">
                Dial the USSD transfer format for your bank with your dedicated account number:
              </p>
              <div className="space-y-1.5 max-h-52 overflow-y-auto pr-1">
                {bankUssdList.map((item, idx) => (
                  <div
                    key={idx}
                    className="p-2.5 bg-slate-50 border border-slate-200 rounded-xl flex items-center justify-between gap-2"
                  >
                    <div>
                      <span className="font-bold text-slate-900 text-xs block">{item.bank}</span>
                      <span className="font-mono text-[10px] text-slate-600">{item.code}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleCopy(item.code, `ussd_${idx}`)}
                      className="py-1 px-2 bg-white border border-slate-200 hover:border-purple-300 text-slate-700 hover:text-[#AF2EBF] rounded-lg text-[10px] font-bold flex items-center gap-1 transition shadow-2xs"
                    >
                      {copiedKey === `ussd_${idx}` ? (
                        <>
                          <Check className="w-3 h-3 text-emerald-600" />
                          <span>Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3" />
                          <span>Copy</span>
                        </>
                      )}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Chat Support Button */}
          <div className="pt-1">
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenSupport();
              }}
              className="w-full py-2.5 px-3 bg-purple-50 hover:bg-purple-100 text-[#AF2EBF] border border-purple-200 rounded-xl font-bold text-xs transition flex items-center justify-center gap-2 cursor-pointer"
            >
              <MessageCircle className="w-4 h-4" />
              <span>Need help funding? Chat us</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
