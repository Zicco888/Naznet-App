import React, { useState, useEffect, useMemo } from 'react';
import { useApp } from '../../context/AppContext';
import { PhoneStatusBar } from '../common/PhoneStatusBar';
import { ArrowLeft, Phone, Clock, Loader2, CheckCircle2, ShieldCheck, AlertTriangle } from 'lucide-react';
import { NetworkType } from '../../types';
import { NETWORKS } from '../../data/mockData';
import { TransactionPinModal } from '../common/TransactionPinModal';
import { hasUserPin } from '../../utils/pinStorage';
import {
  AirtimeDiscountSettings,
  DEFAULT_AIRTIME_DISCOUNT_SETTINGS,
  calculateAirtimePricing,
  fetchAirtimeDiscountSettings,
  fetchVtuServicesStatus,
  generateVtuReference,
} from '../../lib/plusOneData';

export const AirtimeScreen: React.FC = () => {
  const { user, goBack, navigateTo, purchaseAirtime } = useApp();
  const [network, setNetwork] = useState<NetworkType>('MTN');
  const [phone, setPhone] = useState(() => user.phoneNumber || (user as any).phone || '');
  const [amount, setAmount] = useState('500');
  const [isProcessing, setIsProcessing] = useState(false);
  const [showPinModal, setShowPinModal] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [refundNotice, setRefundNotice] = useState<string | null>(null);
  const [isServiceLive, setIsServiceLive] = useState(true);
  const [airtimeSettings, setAirtimeSettings] = useState<AirtimeDiscountSettings>(
    DEFAULT_AIRTIME_DISCOUNT_SETTINGS
  );
  const [pendingTransaction, setPendingTransaction] = useState<{
    network: NetworkType;
    phone: string;
    faceAmount: number;
    youPay: number;
    youSave: number;
    discountPercent: number;
    reference: string;
  } | null>(null);

  useEffect(() => {
    let active = true;
    fetchVtuServicesStatus().then((res) => {
      if (active) {
        setIsServiceLive(res.services.airtime !== false);
      }
    });
    fetchAirtimeDiscountSettings().then((res) => {
      if (active && res.settings) {
        setAirtimeSettings(res.settings);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const activeDiscountPercent = useMemo(() => {
    const map = airtimeSettings.discounts;
    const raw = map[network as keyof typeof map];
    return Number.isFinite(Number(raw)) ? Number(raw) : 2;
  }, [airtimeSettings.discounts, network]);

  const parsedInputAmount = parseFloat(amount);
  const rawFaceAmount = Number.isFinite(parsedInputAmount) && parsedInputAmount > 0 ? Math.round(parsedInputAmount) : 0;

  const pricing = useMemo(
    () => calculateAirtimePricing(rawFaceAmount, activeDiscountPercent),
    [rawFaceAmount, activeDiscountPercent]
  );

  const minAirtime = airtimeSettings.minAmount || 50;
  const maxAirtime = airtimeSettings.maxAmount || 50000;
  const isAmountOutOfRange =
    rawFaceAmount > 0 && (rawFaceAmount < minAirtime || rawFaceAmount > maxAirtime);
  const isAmountValid = rawFaceAmount >= minAirtime && rawFaceAmount <= maxAirtime;

  const walletBalance = Number(user.walletBalance) || 0;
  const isInsufficientBalance = pricing.youPay > 0 && walletBalance < pricing.youPay;
  const balanceAfter = Math.max(0, walletBalance - pricing.youPay);

  const showDiscount = airtimeSettings.showDiscountToCustomer !== false;

  const handlePurchase = async () => {
    setErrorMsg(null);
    setRefundNotice(null);
    if (!isServiceLive) {
      setErrorMsg('Buy Airtime is temporarily turned OFF by Admin. Please try again shortly.');
      return;
    }
    if (!isAmountValid) {
      setErrorMsg(`Airtime top-up must be between ₦${minAirtime.toLocaleString()} and ₦${maxAirtime.toLocaleString()}.`);
      return;
    }
    const digits = phone.replace(/\D/g, '');
    if (digits.length < 10 || digits.length > 13) {
      setErrorMsg('Please enter a valid 11-digit Nigerian phone number.');
      return;
    }
    if (walletBalance < pricing.youPay) {
      setErrorMsg(
        `Insufficient balance - You need ₦${pricing.youPay.toLocaleString()}, you have ₦${Math.floor(walletBalance).toLocaleString()}`
      );
      return;
    }

    const userPhone = user.phoneNumber || user.id || '08160334590';
    if (!user.pin && !hasUserPin(userPhone)) {
      navigateTo('set_pin');
      return;
    }

    setPendingTransaction({
      network,
      phone: digits,
      faceAmount: pricing.faceAmount,
      youPay: pricing.youPay,
      youSave: pricing.youSave,
      discountPercent: pricing.discountPercent,
      reference: generateVtuReference('NAZAIR'),
    });

    setShowPinModal(true);
  };

  const executeAirtimeTopup = async () => {
    setShowPinModal(false);
    if (!pendingTransaction) return;

    setIsProcessing(true);
    setErrorMsg(null);
    setRefundNotice(null);
    try {
      const res = await purchaseAirtime(
        pendingTransaction.network,
        pendingTransaction.phone,
        pendingTransaction.faceAmount,
        pendingTransaction.reference,
        pendingTransaction.youPay
      );
      if (!res.success) {
        if (res.refunded) {
          setRefundNotice(
            res.message ||
              `Purchase Failed - Refunded (₦${pendingTransaction.youPay.toLocaleString()} returned to your Naznet Balance).`
          );
        } else {
          setErrorMsg(res.message || 'Purchase Failed - Refunded');
        }
        setIsProcessing(false);
      }
    } catch (err: any) {
      console.error('Airtime purchase error:', err);
      setErrorMsg(err?.message || 'Airtime purchase failed. Please try again.');
      setIsProcessing(false);
    }
  };

  return (
    <div className="flex flex-col h-full min-h-[640px] bg-[#F8FAFC] text-slate-800">
      <PhoneStatusBar />

      {/* Header */}
      <div className="flex items-center justify-between px-5 py-3 bg-white border-b border-slate-100">
        <button onClick={goBack} className="p-1.5 rounded-xl text-slate-700 hover:bg-slate-100 transition">
          <ArrowLeft className="w-5 h-5" />
        </button>
        <h1 className="text-sm font-black text-slate-900 tracking-tight">Buy Airtime</h1>
        <button onClick={() => navigateTo('transactions')} className="p-1.5 rounded-xl text-slate-700 hover:bg-slate-100 transition">
          <Clock className="w-5 h-5" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
        {!isServiceLive && (
          <div className="p-3 rounded-2xl bg-amber-50 border border-amber-200 flex items-start gap-2.5 text-amber-900">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <p className="text-xs font-bold">
              Buy Airtime is currently turned OFF by Admin for maintenance. Please check back shortly.
            </p>
          </div>
        )}

        {/* Network Selection */}
        <div>
          <label className="block text-xs font-bold text-slate-800 mb-2">Select Network</label>
          <div className="grid grid-cols-4 gap-2.5">
            {NETWORKS.map((net) => {
              const isSelected = network === net.id;
              const netPct = airtimeSettings.discounts[net.id as keyof typeof airtimeSettings.discounts] ?? 2;
              return (
                <button
                  key={net.id}
                  type="button"
                  onClick={() => {
                    setNetwork(net.id);
                    setErrorMsg(null);
                  }}
                  className={`relative flex flex-col items-center justify-center py-3 px-1 rounded-2xl transition shadow-xs cursor-pointer ${
                    isSelected ? 'ring-2 ring-[#4F2EBF] ring-offset-2 scale-[1.03]' : 'opacity-90'
                  }`}
                  style={{ backgroundColor: net.bg }}
                >
                  <span className="text-xs font-black" style={{ color: net.color }}>
                    {net.name}
                  </span>
                  {showDiscount && netPct > 0 && (
                    <span
                      className="mt-0.5 text-[9px] font-black px-1.5 py-0.2 rounded-full bg-black/15"
                      style={{ color: net.color }}
                    >
                      -{netPct}%
                    </span>
                  )}
                  {isSelected && (
                    <div className="absolute -top-1.5 -right-1 bg-[#4F2EBF] text-white rounded-full p-0.5">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Phone number */}
        <div>
          <label className="block text-xs font-bold text-slate-800 mb-1.5">Phone Number</label>
          <div className="relative flex items-center">
            <Phone className="w-4 h-4 text-slate-400 absolute left-3.5" />
            <input
              type="tel"
              placeholder="08012345678"
              value={phone}
              onChange={(e) => {
                setPhone(e.target.value);
                setErrorMsg(null);
              }}
              className="w-full pl-10 pr-4 py-3 bg-white border border-slate-200 rounded-2xl text-xs font-mono font-bold text-slate-900 focus:outline-none focus:border-[#4F2EBF]"
            />
          </div>
        </div>

        {/* Amount */}
        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label className="block text-xs font-bold text-slate-800">Enter Amount</label>
            <span className="text-[10px] font-semibold text-slate-400">
              Min ₦{minAirtime.toLocaleString()} • Max ₦{maxAirtime.toLocaleString()}
            </span>
          </div>
          <div className="relative flex items-center">
            <span className="absolute left-4 font-bold text-slate-400 text-sm">₦</span>
            <input
              type="number"
              min={minAirtime}
              max={maxAirtime}
              step={1}
              placeholder="500"
              value={amount}
              onChange={(e) => {
                setAmount(e.target.value);
                setErrorMsg(null);
              }}
              className="w-full pl-8 pr-4 py-3 bg-white border border-slate-200 rounded-2xl text-sm font-black text-slate-900 focus:outline-none focus:border-[#4F2EBF]"
            />
          </div>

          <div className="flex items-center gap-2 mt-2">
            {[100, 200, 500, 1000, 2000].map((amt) => (
              <button
                key={amt}
                type="button"
                onClick={() => {
                  setAmount(amt.toString());
                  setErrorMsg(null);
                }}
                className={`flex-1 py-1.5 rounded-xl text-[10px] font-bold transition cursor-pointer border ${
                  rawFaceAmount === amt
                    ? 'bg-purple-50 border-[#4F2EBF] text-[#4F2EBF]'
                    : 'bg-white border-slate-200 text-slate-700 hover:border-[#4F2EBF] hover:text-[#4F2EBF]'
                }`}
              >
                ₦{amt}
              </button>
            ))}
          </div>

          {isAmountOutOfRange && (
            <p className="mt-1.5 text-[11px] font-bold text-rose-600">
              Airtime amount must be between ₦{minAirtime.toLocaleString()} and ₦{maxAirtime.toLocaleString()}.
            </p>
          )}
        </div>

        {/* Live Payment Breakdown Card (Updates Instantly as User Types) */}
        <div className="bg-white rounded-2xl p-4 border border-slate-200/90 shadow-xs space-y-2 text-xs">
          <div className="flex justify-between items-center">
            <span className="text-slate-500 font-medium">Network</span>
            <span className="font-bold text-slate-900">{network}</span>
          </div>
          <div className="flex justify-between items-center">
            <span className="text-slate-500 font-medium">Airtime Amount</span>
            <span className="font-bold text-slate-900">
              ₦{pricing.faceAmount.toLocaleString()}
            </span>
          </div>
          {showDiscount && pricing.discountPercent > 0 && (
            <div className="flex justify-between items-center">
              <span className="text-slate-500 font-medium">
                Discount ({pricing.discountPercent}%)
              </span>
              <span className="font-bold text-emerald-600">
                - ₦{pricing.youSave.toLocaleString()}
              </span>
            </div>
          )}

          {/* Highlighted You Will Pay Row */}
          <div className="pt-2.5 mt-1 border-t border-dashed border-slate-200 space-y-1.5">
            <div className="flex justify-between items-baseline">
              <span className="text-xs font-extrabold text-slate-800">You Will Pay</span>
              <span className="text-xl font-black text-emerald-600 tracking-tight">
                ₦{pricing.youPay.toLocaleString()}
              </span>
            </div>
            {showDiscount && pricing.youSave > 0 && (
              <div className="flex justify-between items-center">
                <span className="text-slate-500 font-medium">You Save</span>
                <span className="font-black text-emerald-600">
                  ₦{pricing.youSave.toLocaleString()}
                </span>
              </div>
            )}
          </div>

          <div className="pt-2 border-t border-slate-100 space-y-1.5">
            <div className="flex justify-between items-center">
              <span className="text-slate-500 font-medium">Wallet Balance</span>
              <span className={`font-black ${isInsufficientBalance ? 'text-rose-600' : 'text-[#4F2EBF]'}`}>
                ₦{walletBalance.toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </span>
            </div>
            <div className="flex justify-between items-center">
              <span className="text-slate-500 font-medium">Balance After</span>
              <span className={`font-bold ${isInsufficientBalance ? 'text-rose-600' : 'text-slate-700'}`}>
                {isInsufficientBalance
                  ? 'Insufficient'
                  : `₦${balanceAfter.toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
              </span>
            </div>
          </div>
        </div>

        {/* Live Automated Delivery Badge */}
        <div className="p-2.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-bold flex items-center justify-center gap-1.5">
          <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>Instant Automated Delivery • Auto-Refund Protected</span>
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
              {isInsufficientBalance
                ? `Insufficient balance - You need ₦${pricing.youPay.toLocaleString()}, you have ₦${Math.floor(walletBalance).toLocaleString()}`
                : errorMsg}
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
      </div>

      {/* Sticky Bottom Dynamic Pay Button Container */}
      <div
        className="sticky bottom-0 left-0 right-0 bg-white/95 backdrop-blur-md border-t border-slate-200/80 p-3.5 z-20 shadow-lg mt-auto"
        style={{ paddingBottom: 'max(14px, calc(14px + env(safe-area-inset-bottom)))' }}
      >
        <button
          onClick={handlePurchase}
          disabled={isProcessing || isInsufficientBalance || !isServiceLive || !isAmountValid}
          className="w-full h-[52px] rounded-[12px] bg-[#AF2EBF] hover:bg-purple-700 text-white font-bold text-sm shadow-xl shadow-purple-600/30 active:scale-[0.99] transition flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
        >
          {isProcessing ? (
            <>
              <Loader2 className="w-5 h-5 animate-spin" />
              <span>Recharging Line...</span>
            </>
          ) : !isServiceLive ? (
            <span>Service Temporarily Offline</span>
          ) : isInsufficientBalance ? (
            <span>Insufficient Balance - Fund Wallet</span>
          ) : isAmountValid ? (
            <span>
              Pay ₦{pricing.youPay.toLocaleString()} for ₦{pricing.faceAmount.toLocaleString()} Airtime
            </span>
          ) : (
            <span>Enter Amount (₦{minAirtime} – ₦{maxAirtime.toLocaleString()})</span>
          )}
        </button>
      </div>

      {/* Global Transaction PIN Modal */}
      <TransactionPinModal
        isOpen={showPinModal}
        onClose={() => setShowPinModal(false)}
        onSuccess={executeAirtimeTopup}
        title="Confirm Airtime Top-Up"
        details={`${network} ₦${pricing.faceAmount.toLocaleString()} Airtime${
          pricing.youSave > 0 ? ` (Save ₦${pricing.youSave.toLocaleString()})` : ''
        }`}
        amount={pricing.youPay}
        recipient={phone}
        network={network}
      />
    </div>
  );
};
