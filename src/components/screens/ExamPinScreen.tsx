import React, { useState, useEffect } from 'react';
import { useApp } from '../../context/AppContext';
import { PhoneStatusBar } from '../common/PhoneStatusBar';
import {
  ArrowLeft,
  Info,
  Minus,
  Plus,
  Copy,
  Check,
  Loader2,
  ShieldCheck,
  AlertTriangle,
  Receipt,
} from 'lucide-react';
import { EXAM_PROVIDERS } from '../../data/mockData';
import { TransactionPinModal } from '../common/TransactionPinModal';
import { hasUserPin } from '../../utils/pinStorage';
import {
  ExamPlanItem,
  fetchServerExamPlans,
  fetchVtuServicesStatus,
  generateVtuReference,
} from '../../lib/inlomax';

export const ExamPinScreen: React.FC = () => {
  const { user, goBack, navigateTo, purchaseExamPin } = useApp();

  const [examPlans, setExamPlans] = useState<ExamPlanItem[]>(() =>
    EXAM_PROVIDERS.map((p) => ({
      id: p.id,
      serviceID: p.id,
      code: p.name.split(' ')[0].toUpperCase(),
      name: p.name,
      exam: p.name,
      description: p.description,
      amount: p.fee,
      price: p.fee,
      providerCost: p.fee,
    }))
  );
  const [selectedExamId, setSelectedExamId] = useState<string>('waec');
  const [quantity, setQuantity] = useState(1);
  const [isProcessing, setIsProcessing] = useState(false);
  const [purchasedPins, setPurchasedPins] = useState<Array<{ pin: string; serial: string }>>([]);
  const [lastRef, setLastRef] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [showPinModal, setShowPinModal] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [refundNotice, setRefundNotice] = useState<string | null>(null);
  const [isServiceLive, setIsServiceLive] = useState(true);
  const [pendingTransaction, setPendingTransaction] = useState<{
    examKey: string;
    examLabel: string;
    quantity: number;
    amount: number;
    reference: string;
  } | null>(null);

  useEffect(() => {
    let active = true;
    fetchVtuServicesStatus().then((res) => {
      if (active) setIsServiceLive(res.services.exam !== false);
    });
    fetchServerExamPlans().then((res) => {
      if (active && res.success && res.plans.length > 0) {
        setExamPlans(res.plans);
        setSelectedExamId(res.plans[0].id);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const selectedPlan =
    examPlans.find(
      (p) => p.id === selectedExamId || p.code === selectedExamId || p.name === selectedExamId
    ) || examPlans[0];

  const unitFee = selectedPlan?.price || 0;
  const totalAmount = unitFee * quantity;
  const isInsufficientBalance =
    totalAmount > 0 && (user.walletBalance <= 0 || user.walletBalance < totalAmount);

  const handlePurchase = async () => {
    setErrorMsg(null);
    setRefundNotice(null);
    if (!isServiceLive) {
      setErrorMsg('Exam PIN service is temporarily turned OFF by Admin.');
      return;
    }
    if (!selectedPlan || unitFee <= 0) {
      setErrorMsg('Please select a valid Exam PIN type.');
      return;
    }
    if (user.walletBalance <= 0 || user.walletBalance < totalAmount) {
      setErrorMsg('Insufficient balance - Fund Wallet');
      return;
    }

    const userPhone = user.phoneNumber || user.id || '08160334590';
    if (!user.pin && !hasUserPin(userPhone)) {
      navigateTo('set_pin');
      return;
    }

    setPendingTransaction({
      examKey: selectedPlan.id || selectedPlan.code || selectedPlan.name,
      examLabel: selectedPlan.name,
      quantity,
      amount: totalAmount,
      reference: generateVtuReference('NAZEXAM'),
    });

    setShowPinModal(true);
  };

  const executePurchaseExamPin = async () => {
    setShowPinModal(false);
    if (!pendingTransaction) return;

    setIsProcessing(true);
    setErrorMsg(null);
    setRefundNotice(null);
    try {
      const res = await purchaseExamPin(
        pendingTransaction.examKey,
        pendingTransaction.quantity,
        pendingTransaction.amount,
        {
          reference: pendingTransaction.reference,
          navigateOnSuccess: false,
        }
      );

      if (res.success) {
        const pinsList =
          res.pins && res.pins.length > 0
            ? res.pins.map((p) => ({ pin: p.pin, serial: p.serial || p.serialNo || '' }))
            : res.token
            ? [{ pin: res.token, serial: '' }]
            : [];
        setPurchasedPins(pinsList);
        setLastRef(res.reference || pendingTransaction.reference);
        setIsProcessing(false);
      } else {
        if (res.refunded) {
          setRefundNotice(
            res.message ||
              `Purchase Failed - Refunded (₦${pendingTransaction.amount.toLocaleString()} returned to your Naznet Balance).`
          );
        } else {
          setErrorMsg(res.message || 'Purchase Failed - Refunded');
        }
        setIsProcessing(false);
      }
    } catch (err: any) {
      console.error('Exam PIN purchase error:', err);
      setErrorMsg(err?.message || 'Exam PIN purchase failed. Please try again.');
      setIsProcessing(false);
    }
  };

  const copyValue = (text: string, key: string) => {
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 2000);
  };

  return (
    <div className="flex flex-col h-full min-h-[640px] bg-[#F8FAFC] text-slate-800">
      <PhoneStatusBar />

      {/* Header */}
      <div className="flex items-center justify-between px-5 py-3 bg-white border-b border-slate-100">
        <button
          onClick={goBack}
          className="p-1.5 rounded-xl text-slate-700 hover:bg-slate-100 transition"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <h1 className="text-sm font-black text-slate-900 tracking-tight">Exam PIN</h1>
        <div className="w-8"></div>
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
        {!isServiceLive && (
          <div className="p-3 rounded-2xl bg-amber-50 border border-amber-200 flex items-start gap-2.5 text-amber-900">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <p className="text-xs font-bold">
              Exam PIN service is currently turned OFF by Admin. Please check back shortly.
            </p>
          </div>
        )}

        {/* Select Exam Type Dropdown */}
        <div>
          <label className="block text-xs font-bold text-slate-800 mb-1.5">Select Exam Type</label>
          <div className="relative">
            <select
              value={selectedPlan?.id || selectedExamId}
              onChange={(e) => setSelectedExamId(e.target.value)}
              className="w-full px-4 py-3 bg-white border border-slate-200 rounded-2xl text-xs font-bold text-slate-900 focus:outline-none focus:border-[#4F2EBF] focus:ring-1 focus:ring-[#4F2EBF] shadow-xs appearance-none cursor-pointer"
            >
              {examPlans.map((ep) => (
                <option key={ep.id} value={ep.id}>
                  {ep.name} (₦{ep.price.toLocaleString()})
                </option>
              ))}
            </select>
            <div className="absolute right-4 top-1/2 -translate-y-1/2 pointer-events-none text-slate-400 text-xs">
              ▼
            </div>
          </div>
        </div>

        {/* Number of PIN selector */}
        <div>
          <label className="block text-xs font-bold text-slate-800 mb-1.5">Number of PINs</label>
          <div className="flex items-center justify-between bg-white border border-slate-200 rounded-2xl px-4 py-2 shadow-xs">
            <button
              type="button"
              onClick={() => setQuantity((q) => Math.max(1, q - 1))}
              className="w-8 h-8 rounded-xl bg-slate-100 hover:bg-purple-50 text-slate-700 hover:text-[#4F2EBF] flex items-center justify-center transition"
            >
              <Minus className="w-4 h-4" />
            </button>

            <span className="text-base font-black text-slate-900">{quantity}</span>

            <button
              type="button"
              onClick={() => setQuantity((q) => Math.min(10, q + 1))}
              className="w-8 h-8 rounded-xl bg-slate-100 hover:bg-purple-50 text-slate-700 hover:text-[#4F2EBF] flex items-center justify-center transition"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Pricing Card */}
        <div className="bg-white rounded-2xl p-4 border border-slate-200/80 shadow-xs space-y-2 text-xs">
          <div className="flex items-center justify-between">
            <span className="text-slate-500 font-medium">Unit Price</span>
            <span className="font-bold text-slate-900">₦{unitFee.toLocaleString()}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-slate-500 font-medium">Total Amount</span>
            <span className="font-black text-slate-900 text-sm">
              ₦{totalAmount.toLocaleString('en-NG', { minimumFractionDigits: 2 })}
            </span>
          </div>
          <div className="flex items-center justify-between pt-2 border-t border-slate-100">
            <span className="text-slate-500 font-medium">Wallet Balance</span>
            <span className={`font-black ${isInsufficientBalance ? 'text-rose-600' : 'text-[#4F2EBF]'}`}>
              ₦{user.walletBalance.toLocaleString('en-NG', { minimumFractionDigits: 2 })}
            </span>
          </div>
        </div>

        {/* Live Automated Delivery Badge */}
        <div className="p-2.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-bold flex items-center justify-center gap-1.5">
          <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>Instant Live e-PIN & Serial • Auto-Refund Protected</span>
        </div>

        {refundNotice && (
          <div className="p-3 rounded-2xl bg-amber-50 border border-amber-300 space-y-1">
            <p className="text-xs font-black text-amber-900">Purchase Failed - Refunded</p>
            <p className="text-[11px] font-medium text-amber-800">{refundNotice}</p>
          </div>
        )}

        {(isInsufficientBalance || errorMsg) && (
          <div className="p-3 rounded-2xl bg-rose-50 border border-rose-200 space-y-2">
            <p className="text-xs font-bold text-rose-700">
              {isInsufficientBalance ? 'Insufficient balance - Fund Wallet' : errorMsg}
            </p>
            {isInsufficientBalance && (
              <button
                type="button"
                onClick={() => navigateTo('fund_wallet')}
                className="w-full py-2 rounded-xl bg-[#AF2EBF] text-white font-bold text-xs cursor-pointer"
              >
                Fund Wallet Now
              </button>
            )}
          </div>
        )}

        {/* Purchase PIN Button */}
        <div>
          <button
            onClick={handlePurchase}
            disabled={isProcessing || isInsufficientBalance || !isServiceLive}
            className="w-full py-3.5 rounded-2xl bg-[#4F2EBF] hover:bg-[#4323A8] text-white font-black text-sm shadow-xl shadow-purple-600/30 active:scale-[0.99] transition flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
          >
            {isProcessing ? (
              <>
                <Loader2 className="w-5 h-5 animate-spin" />
                <span>Vending Live PIN...</span>
              </>
            ) : !isServiceLive ? (
              <span>Service Temporarily Offline</span>
            ) : isInsufficientBalance ? (
              <span>Insufficient Balance - Fund Wallet</span>
            ) : (
              <span>Purchase PIN</span>
            )}
          </button>
        </div>

        {/* Info callout */}
        <div className="p-3 rounded-2xl bg-purple-50/70 border border-purple-100 flex items-start gap-2.5">
          <Info className="w-4 h-4 text-[#4F2EBF] shrink-0 mt-0.5" />
          <p className="text-[11px] text-purple-900 font-medium leading-relaxed">
            After purchase, your live PIN and Serial Number will be displayed below immediately and saved under your Transactions history.
          </p>
        </div>

        {/* Live Delivered PINs & Serials */}
        {purchasedPins.length > 0 && (
          <div className="space-y-2.5 pt-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-black text-emerald-700">
                Live Exam PIN & Serial Delivered:
              </span>
              <button
                type="button"
                onClick={() => navigateTo('success')}
                className="text-[11px] font-bold text-[#4F2EBF] hover:underline flex items-center gap-1 cursor-pointer"
              >
                <Receipt className="w-3.5 h-3.5" />
                <span>Full Receipt</span>
              </button>
            </div>
            {lastRef && (
              <p className="text-[10px] font-mono text-slate-500">Ref: {lastRef}</p>
            )}
            {purchasedPins.map((entry, idx) => (
              <div
                key={idx}
                className="p-3.5 bg-white rounded-2xl border border-emerald-200 shadow-xs space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <span className="text-[10px] text-slate-400 block font-bold uppercase">
                      PIN #{idx + 1}
                    </span>
                    <span className="font-mono font-black text-sm text-[#4F2EBF] break-all">
                      {entry.pin || '—'}
                    </span>
                  </div>
                  {entry.pin && (
                    <button
                      type="button"
                      onClick={() => copyValue(entry.pin, `pin-${idx}`)}
                      className="py-1 px-2.5 bg-purple-50 text-[#4F2EBF] hover:bg-purple-100 rounded-lg text-xs font-bold transition flex items-center gap-1 shrink-0 cursor-pointer"
                    >
                      {copiedKey === `pin-${idx}` ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                          <span>Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          <span>Copy PIN</span>
                        </>
                      )}
                    </button>
                  )}
                </div>

                {entry.serial && (
                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100">
                    <div className="min-w-0">
                      <span className="text-[10px] text-slate-400 block font-bold uppercase">
                        Serial Number
                      </span>
                      <span className="font-mono font-bold text-xs text-slate-800 break-all">
                        {entry.serial}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => copyValue(entry.serial, `serial-${idx}`)}
                      className="py-1 px-2.5 bg-slate-100 text-slate-700 hover:bg-slate-200 rounded-lg text-xs font-bold transition flex items-center gap-1 shrink-0 cursor-pointer"
                    >
                      {copiedKey === `serial-${idx}` ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                          <span>Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          <span>Copy S/N</span>
                        </>
                      )}
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Global Transaction PIN Modal */}
      <TransactionPinModal
        isOpen={showPinModal}
        onClose={() => setShowPinModal(false)}
        onSuccess={executePurchaseExamPin}
        title="Confirm Exam PIN Purchase"
        details={`${selectedPlan?.name || 'Exam PIN'} (${quantity} ${quantity === 1 ? 'Unit' : 'Units'})`}
        amount={totalAmount}
      />
    </div>
  );
};
