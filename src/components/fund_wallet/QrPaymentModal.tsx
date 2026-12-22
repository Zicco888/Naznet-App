import React, { useState } from 'react';
import {
  X,
  QrCode,
  Copy,
  Check,
  Download,
  Share2,
  Sparkles,
  Loader2,
  Building2,
  CheckCircle2,
} from 'lucide-react';

interface QrPaymentModalProps {
  isOpen: boolean;
  onClose: () => void;
  accountNumber: string;
  accountName: string;
  onSimulateSuccess: (amount: number) => void;
}

export const QrPaymentModal: React.FC<QrPaymentModalProps> = ({
  isOpen,
  onClose,
  accountNumber,
  accountName,
  onSimulateSuccess,
}) => {
  const [amount, setAmount] = useState('2000');
  const [copiedAcc, setCopiedAcc] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [isSimulating, setIsSimulating] = useState(false);

  if (!isOpen) return null;

  const numericAmount = Math.max(100, parseFloat(amount) || 1000);

  // Dynamic QR code API endpoint
  const qrData = `WEMA-${accountNumber}-NAZNET-${accountName.replace(/[^a-zA-Z0-9]/g, '')}-AMT-${numericAmount}`;
  const qrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=220x220&data=${encodeURIComponent(
    qrData
  )}`;

  const handleCopyAccount = () => {
    navigator.clipboard.writeText(accountNumber);
    setCopiedAcc(true);
    setTimeout(() => setCopiedAcc(false), 2000);
  };

  const handleDownload = () => {
    const link = document.createElement('a');
    link.href = qrUrl;
    link.download = `naznet-qr-${accountNumber}.png`;
    link.target = '_blank';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleShare = async () => {
    if (navigator.share) {
      try {
        await navigator.share({
          title: 'Pay Naznet Wallet via QR',
          text: `Pay ₦${numericAmount.toLocaleString()} to Wema Bank Acct: ${accountNumber} (${accountName})`,
          url: qrUrl,
        });
        return;
      } catch {
        // Fallback to copy
      }
    }
    navigator.clipboard.writeText(
      `Pay ₦${numericAmount.toLocaleString()} to Wema Bank Acct: ${accountNumber} (${accountName})`
    );
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
  };

  const handleSimulate = () => {
    setIsSimulating(true);
    setTimeout(() => {
      setIsSimulating(false);
      onClose();
      onSimulateSuccess(numericAmount);
    }, 900);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white rounded-3xl w-full max-w-sm shadow-2xl overflow-hidden border border-slate-100 animate-in fade-in zoom-in-95 duration-200">
        {/* Header */}
        <div className="bg-gradient-to-r from-[#10B981] to-[#AF2EBF] text-white p-4 relative">
          <button
            onClick={onClose}
            className="absolute top-3.5 right-3.5 p-1 rounded-full bg-white/20 hover:bg-white/30 text-white transition cursor-pointer"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
          <div className="flex items-center gap-2 mb-1">
            <div className="w-8 h-8 rounded-xl bg-white/20 flex items-center justify-center">
              <QrCode className="w-4 h-4 text-white" />
            </div>
            <div>
              <h3 className="text-sm font-black text-white">Scan to Pay</h3>
              <p className="text-[10px] text-emerald-100">Scan with any mobile banking app</p>
            </div>
          </div>
        </div>

        {/* Content */}
        <div className="p-4 space-y-3.5 text-xs text-slate-700">
          {/* Amount Input */}
          <div>
            <label className="block text-[11px] font-bold text-slate-800 mb-1">
              Set Amount for QR Code (₦)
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

          {/* QR Code Card Display */}
          <div className="p-4 bg-slate-50 rounded-2xl border border-slate-200 text-center flex flex-col items-center">
            <div className="p-2 bg-white rounded-2xl border-2 border-purple-200 shadow-sm mb-3">
              <img
                src={qrUrl}
                alt="Scan to pay QR Code"
                className="w-40 h-40 object-contain rounded-lg"
                loading="eager"
              />
            </div>

            {/* Account Info */}
            <div className="w-full bg-white p-2.5 rounded-xl border border-slate-200/80 text-left space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-[10px] text-slate-500 font-medium">Bank</span>
                <span className="text-[11px] font-bold text-slate-900">Wema Bank (Paystack)</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[10px] text-slate-500 font-medium">Account</span>
                <button
                  type="button"
                  onClick={handleCopyAccount}
                  className="flex items-center gap-1 font-mono font-black text-slate-900 text-xs text-[#AF2EBF] hover:underline"
                >
                  <span>{accountNumber}</span>
                  {copiedAcc ? (
                    <Check className="w-3 h-3 text-emerald-600" />
                  ) : (
                    <Copy className="w-3 h-3 text-slate-400" />
                  )}
                </button>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[10px] text-slate-500 font-medium">Name</span>
                <span className="text-[11px] font-bold text-slate-900 truncate max-w-[170px]">
                  {accountName}
                </span>
              </div>
              <div className="flex items-center justify-between border-t border-slate-100 pt-1">
                <span className="text-[10px] text-slate-500 font-medium">Amount</span>
                <span className="text-[11px] font-black text-[#AF2EBF]">
                  ₦{numericAmount.toLocaleString()}
                </span>
              </div>
            </div>

            {/* Download / Share Buttons */}
            <div className="flex gap-2 w-full mt-3">
              <button
                type="button"
                onClick={handleDownload}
                className="flex-1 py-1.5 px-3 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 rounded-xl font-bold text-[11px] transition flex items-center justify-center gap-1.5 shadow-2xs"
              >
                <Download className="w-3.5 h-3.5 text-[#AF2EBF]" />
                <span>Download QR</span>
              </button>
              <button
                type="button"
                onClick={handleShare}
                className="flex-1 py-1.5 px-3 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 rounded-xl font-bold text-[11px] transition flex items-center justify-center gap-1.5 shadow-2xs"
              >
                {copiedLink ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                    <span>Details Copied!</span>
                  </>
                ) : (
                  <>
                    <Share2 className="w-3.5 h-3.5 text-[#AF2EBF]" />
                    <span>Share QR</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Instructions */}
          <div className="p-2.5 bg-emerald-50/70 border border-emerald-200 rounded-xl text-[10px] text-emerald-900 space-y-0.5">
            <span className="font-bold block">Instructions:</span>
            <p>1. Open your mobile bank app (Kuda, OPay, GTBank, etc.).</p>
            <p>2. Select <strong>Scan QR / NIBSS QR Pay</strong>.</p>
            <p>3. Scan this QR code and confirm the transaction.</p>
          </div>

          {/* Done Button */}
          <div className="pt-1">
            <button
              type="button"
              onClick={onClose}
              className="w-full h-[46px] rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition flex items-center justify-center gap-2 cursor-pointer shadow-sm"
            >
              <CheckCircle2 className="w-4 h-4 text-emerald-400" />
              <span>Done</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
