import React, { useState, useEffect } from 'react';
import { useApp } from '../../context/AppContext';
import { PhoneStatusBar } from '../common/PhoneStatusBar';
import { ArrowLeft, Info, CheckCircle2, Loader2, ShieldCheck, AlertTriangle } from 'lucide-react';
import { ELECTRICITY_PROVIDERS } from '../../data/mockData';
import { TransactionPinModal } from '../common/TransactionPinModal';
import { hasUserPin } from '../../utils/pinStorage';
import {
  ElectricityProviderItem,
  fetchServerElectricityProviders,
  verifyServerElectricityMeter,
  fetchVtuServicesStatus,
  generateVtuReference,
} from '../../lib/inlomax';

export const ElectricityScreen: React.FC = () => {
  const { user, goBack, navigateTo, purchaseElectricity } = useApp();

  const [providers, setProviders] = useState<ElectricityProviderItem[]>(() =>
    ELECTRICITY_PROVIDERS.map((p) => {
      const code = p.id.toUpperCase();
      return {
        id: code,
        serviceID: code,
        code,
        name: p.name,
        shortName: code,
        minAmount: 500,
      };
    })
  );
  const [provider, setProvider] = useState('AEDC');
  const [meterType, setMeterType] = useState<'prepaid' | 'postpaid'>('prepaid');
  const [meterNumber, setMeterNumber] = useState('');
  const [amount, setAmount] = useState('2000');
  const [showHelpTip, setShowHelpTip] = useState(false);

  // Live meter verification state
  const [isValidating, setIsValidating] = useState(false);
  const [validatedCustomer, setValidatedCustomer] = useState<{
    name: string;
    address?: string;
    meterNumber: string;
  } | null>(null);
  const [verifyError, setVerifyError] = useState<string | null>(null);

  const [isProcessing, setIsProcessing] = useState(false);
  const [showPinModal, setShowPinModal] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [refundNotice, setRefundNotice] = useState<string | null>(null);
  const [isServiceLive, setIsServiceLive] = useState(true);
  const [pendingTransaction, setPendingTransaction] = useState<{
    provider: string;
    providerLabel: string;
    meterType: 'prepaid' | 'postpaid';
    meterNumber: string;
    amount: number;
    customerName?: string;
    reference: string;
  } | null>(null);

  useEffect(() => {
    let active = true;
    fetchVtuServicesStatus().then((res) => {
      if (active) setIsServiceLive(res.services.electricity !== false);
    });
    fetchServerElectricityProviders().then((res) => {
      if (active && res.success && res.providers.length > 0) {
        setProviders(res.providers);
        setProvider((prev) => {
          const exists = res.providers.some(
            (p) => p.id === prev || p.code === prev || p.name === prev
          );
          return exists ? prev : res.providers[0].id;
        });
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const selectedDisco =
    providers.find((p) => p.id === provider || p.code === provider || p.name === provider) ||
    providers[0];

  const numericAmount = parseFloat(amount) || 0;
  const isInsufficientBalance =
    numericAmount > 0 && (user.walletBalance <= 0 || user.walletBalance < numericAmount);

  const effectiveMeterType: 'prepaid' | 'postpaid' =
    meterType === 'postpaid' ? 'postpaid' : 'prepaid';
  const meterTypeLabel = effectiveMeterType === 'postpaid' ? 'Postpaid' : 'Prepaid';

  const discoSlug = (selectedDisco?.name || provider)
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

  const handleVerifyMeter = async () => {
    setErrorMsg(null);
    setVerifyError(null);
    setValidatedCustomer(null);
    const cleanMeter = meterNumber.replace(/\s+/g, '');
    if (!/^\d{6,20}$/.test(cleanMeter)) {
      setVerifyError('Please enter a valid meter number (6–20 digits).');
      return;
    }

    // Ensure meterType is never empty (auto-default to prepaid)
    const activeType: 'prepaid' | 'postpaid' =
      meterType === 'postpaid' ? 'postpaid' : 'prepaid';
    if (meterType !== activeType) {
      setMeterType(activeType);
    }

    setIsValidating(true);
    try {
      const res = await verifyServerElectricityMeter({
        provider: selectedDisco?.id || provider,
        disco: discoSlug,
        meterType: activeType,
        meterNumber: cleanMeter,
      });
      if (res.verified && res.customerName) {
        setValidatedCustomer({
          name: res.customerName,
          address: res.address,
          meterNumber: res.meterNumber || cleanMeter,
        });
      } else {
        setVerifyError(
          res.message || 'Meter verification failed. Check the meter number, meter type, and DISCO.'
        );
      }
    } catch (err: any) {
      setVerifyError(err?.message || 'Unable to verify meter right now.');
    } finally {
      setIsValidating(false);
    }
  };

  const handlePayNow = async () => {
    setErrorMsg(null);
    setRefundNotice(null);
    if (!isServiceLive) {
      setErrorMsg('Electricity Bill payment is temporarily turned OFF by Admin.');
      return;
    }
    const cleanMeter = meterNumber.replace(/\s+/g, '');
    if (!/^\d{6,20}$/.test(cleanMeter)) {
      setErrorMsg('Please enter a valid meter number (6–20 digits).');
      return;
    }
    if (!validatedCustomer) {
      setErrorMsg('Please click Verify Meter to confirm customer details before paying.');
      return;
    }
    const numAmount = parseFloat(amount);
    const minAmt = selectedDisco?.minAmount || 500;
    if (isNaN(numAmount) || numAmount < minAmt) {
      setErrorMsg(`Minimum electricity purchase is ₦${minAmt.toLocaleString()}.`);
      return;
    }
    if (user.walletBalance <= 0 || user.walletBalance < numAmount) {
      setErrorMsg('Insufficient balance - Fund Wallet');
      return;
    }

    const userPhone = user.phoneNumber || user.id || '08160334590';
    if (!user.pin && !hasUserPin(userPhone)) {
      navigateTo('set_pin');
      return;
    }

    setPendingTransaction({
      provider: selectedDisco?.id || provider,
      providerLabel: selectedDisco?.name || provider,
      meterType: effectiveMeterType,
      meterNumber: cleanMeter,
      amount: numAmount,
      customerName: validatedCustomer.name,
      reference: generateVtuReference('NAZELEC'),
    });

    setShowPinModal(true);
  };

  const executePayElectricity = async () => {
    setShowPinModal(false);
    if (!pendingTransaction) return;

    setIsProcessing(true);
    setErrorMsg(null);
    setRefundNotice(null);
    try {
      const res = await purchaseElectricity(
        pendingTransaction.provider,
        pendingTransaction.meterType,
        pendingTransaction.meterNumber,
        pendingTransaction.amount,
        {
          phone: user.phoneNumber,
          customerName: pendingTransaction.customerName,
          reference: pendingTransaction.reference,
        }
      );
      if (!res.success) {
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
      console.error('Electricity payment error:', err);
      setErrorMsg(err?.message || 'Electricity payment failed. Please try again.');
      setIsProcessing(false);
    }
  };

  const formattedAmount = parseFloat(amount || '0').toLocaleString('en-NG', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

  return (
    <div className="flex flex-col h-full min-h-[640px] bg-[#F8FAFC] text-slate-800">
      <PhoneStatusBar />

      {/* Header Bar */}
      <div className="flex items-center justify-between px-5 py-3 bg-white border-b border-slate-100">
        <button
          onClick={goBack}
          className="p-1.5 rounded-xl text-slate-700 hover:bg-slate-100 transition"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <h1 className="text-sm font-black text-slate-900 tracking-tight">Electricity</h1>
        <button
          type="button"
          onClick={() => setShowHelpTip((v) => !v)}
          className="p-1.5 rounded-xl text-slate-700 hover:bg-slate-100 transition"
          title="Help"
        >
          <Info className="w-5 h-5" />
        </button>
      </div>

      {/* Main Content */}
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
        {showHelpTip && (
          <div className="p-3 rounded-2xl bg-purple-50 border border-purple-200 text-purple-900 text-[11px] font-medium">
            Select your DISCO, choose Prepaid or Postpaid, enter your meter number, and tap <strong>Verify Meter</strong> to confirm customer details before paying. Your live meter token is delivered instantly after payment.
          </div>
        )}

        {!isServiceLive && (
          <div className="p-3 rounded-2xl bg-amber-50 border border-amber-200 flex items-start gap-2.5 text-amber-900">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <p className="text-xs font-bold">
              Electricity Bill payment is currently turned OFF by Admin. Please check back shortly.
            </p>
          </div>
        )}

        {/* Select Provider */}
        <div>
          <label className="block text-xs font-bold text-slate-800 mb-1.5">Select Provider (DISCO)</label>
          <div className="relative">
            <select
              value={selectedDisco?.id || provider}
              onChange={(e) => {
                setProvider(e.target.value);
                setValidatedCustomer(null);
                setVerifyError(null);
              }}
              className="w-full px-4 py-3 bg-white border border-slate-200 rounded-2xl text-xs font-bold text-slate-900 focus:outline-none focus:border-[#4F2EBF] focus:ring-1 focus:ring-[#4F2EBF] shadow-xs appearance-none cursor-pointer"
            >
              {providers.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            <div className="absolute right-4 top-1/2 -translate-y-1/2 pointer-events-none text-slate-400 text-xs">
              ▼
            </div>
          </div>
        </div>

        {/* Meter Type Toggle: [ Prepaid | Postpaid ] */}
        <div>
          <label className="block text-xs font-bold text-slate-800 mb-1.5">Meter Type</label>
          <div className="flex items-center gap-2 bg-slate-200/60 p-1 rounded-2xl">
            <button
              type="button"
              onClick={() => {
                setMeterType('prepaid');
                setValidatedCustomer(null);
                setVerifyError(null);
              }}
              aria-pressed={effectiveMeterType === 'prepaid'}
              className={`flex-1 py-2 text-xs font-bold rounded-xl transition-all cursor-pointer ${
                effectiveMeterType === 'prepaid'
                  ? 'bg-blue-600 text-white shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Prepaid
            </button>
            <button
              type="button"
              onClick={() => {
                setMeterType('postpaid');
                setValidatedCustomer(null);
                setVerifyError(null);
              }}
              aria-pressed={effectiveMeterType === 'postpaid'}
              className={`flex-1 py-2 text-xs font-bold rounded-xl transition-all cursor-pointer ${
                effectiveMeterType === 'postpaid'
                  ? 'bg-blue-600 text-white shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Postpaid
            </button>
          </div>
        </div>

        {/* Meter Number Field */}
        <div>
          <label className="block text-xs font-bold text-slate-800 mb-1.5">Meter Number</label>
          <input
            type="text"
            inputMode="numeric"
            placeholder="Enter your meter number"
            value={meterNumber}
            onChange={(e) => {
              setMeterNumber(e.target.value);
              setValidatedCustomer(null);
              setVerifyError(null);
            }}
            className="w-full px-4 py-3 bg-white border border-slate-200 rounded-2xl text-xs font-mono font-bold text-slate-900 focus:outline-none focus:border-[#4F2EBF] focus:ring-1 focus:ring-[#4F2EBF] shadow-xs"
          />

          {/* Live Verify Meter Button */}
          <div className="mt-2">
            <button
              type="button"
              onClick={handleVerifyMeter}
              disabled={isValidating || !meterNumber.trim()}
              className="w-full py-2.5 rounded-xl border border-[#4F2EBF] text-[#4F2EBF] hover:bg-purple-50 font-bold text-xs transition flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer"
            >
              {isValidating ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Verifying Meter...</span>
                </>
              ) : (
                <span>Verify Meter</span>
              )}
            </button>
          </div>

          {verifyError && (
            <div className="mt-2 p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-[11px] font-bold">
              {verifyError}
            </div>
          )}

          {/* Validated Customer Details Callout */}
          {validatedCustomer && (
            <div className="mt-2 p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-[11px] flex items-start gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              <div className="space-y-0.5 min-w-0">
                <span className="font-black text-emerald-900 block">
                  {validatedCustomer.name}
                </span>
                {validatedCustomer.address && (
                  <span className="text-emerald-800/90 text-[10px] block">
                    {validatedCustomer.address}
                  </span>
                )}
                <span className="text-emerald-700 font-mono font-bold text-[10px] block">
                  Meter: {validatedCustomer.meterNumber} ({meterTypeLabel})
                </span>
              </div>
            </div>
          )}
        </div>

        {/* Enter Amount Field */}
        <div>
          <label className="block text-xs font-bold text-slate-800 mb-1.5">Enter Amount</label>
          <div className="relative flex items-center">
            <span className="absolute left-4 font-bold text-slate-400 text-sm">₦</span>
            <input
              type="number"
              min={500}
              placeholder="2000"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className="w-full pl-8 pr-4 py-3 bg-white border border-slate-200 rounded-2xl text-xs font-bold text-slate-900 focus:outline-none focus:border-[#4F2EBF] focus:ring-1 focus:ring-[#4F2EBF] shadow-xs"
            />
          </div>

          {/* Amount Quick Pills */}
          <div className="flex items-center gap-2 mt-2">
            {[1000, 2000, 3000, 5000].map((quickAmt) => (
              <button
                key={quickAmt}
                type="button"
                onClick={() => setAmount(quickAmt.toString())}
                className="flex-1 py-1 bg-white border border-slate-200 rounded-lg text-[10px] font-bold text-slate-700 hover:border-[#4F2EBF] hover:text-[#4F2EBF] transition"
              >
                ₦{quickAmt.toLocaleString()}
              </button>
            ))}
          </div>
        </div>

        {/* Preview Card */}
        <div className="bg-white rounded-2xl p-4 border border-slate-200/80 shadow-xs space-y-2 text-xs">
          <div className="flex items-center justify-between">
            <span className="text-slate-500 font-medium">Provider</span>
            <span className="font-bold text-slate-900 text-right max-w-[65%] truncate">
              {selectedDisco?.name || provider}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-slate-500 font-medium">Meter Type</span>
            <span className="font-bold text-blue-700">{meterTypeLabel}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-slate-500 font-medium">Meter Number</span>
            <span className="font-mono font-bold text-slate-900">{meterNumber || '—'}</span>
          </div>
          {validatedCustomer && (
            <div className="flex items-center justify-between">
              <span className="text-slate-500 font-medium">Customer</span>
              <span className="font-bold text-emerald-700 text-right max-w-[65%] truncate">
                {validatedCustomer.name}
              </span>
            </div>
          )}
          <div className="flex items-center justify-between pt-2 border-t border-slate-100">
            <span className="text-slate-500 font-medium">Amount</span>
            <span className="font-black text-slate-900">₦{formattedAmount}</span>
          </div>
          <div className="flex items-center justify-between pt-2 border-t border-slate-100">
            <span className="text-slate-500 font-medium">Wallet Balance</span>
            <span className={`font-black ${isInsufficientBalance ? 'text-rose-600' : 'text-[#4F2EBF]'}`}>
              ₦{user.walletBalance.toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </span>
          </div>
        </div>

        {/* Live Automated Delivery Badge */}
        <div className="p-2.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-bold flex items-center justify-center gap-1.5">
          <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>Instant Live Token Vending • Auto-Refund Protected</span>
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
      </div>

      {/* Sticky Bottom Pay Button Container */}
      <div
        className="sticky bottom-0 left-0 right-0 bg-white/95 backdrop-blur-md border-t border-slate-200/80 p-3.5 z-20 shadow-lg mt-auto"
        style={{ paddingBottom: 'max(14px, calc(14px + env(safe-area-inset-bottom)))' }}
      >
        <button
          onClick={handlePayNow}
          disabled={isProcessing || isInsufficientBalance || !isServiceLive || !validatedCustomer}
          className="w-full h-[52px] rounded-[12px] bg-[#AF2EBF] hover:bg-purple-700 text-white font-bold text-sm shadow-xl shadow-purple-600/30 active:scale-[0.99] transition flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
        >
          {isProcessing ? (
            <>
              <Loader2 className="w-5 h-5 animate-spin" />
              <span>Vending Live Token...</span>
            </>
          ) : !isServiceLive ? (
            <span>Service Temporarily Offline</span>
          ) : isInsufficientBalance ? (
            <span>Insufficient Balance - Fund Wallet</span>
          ) : !validatedCustomer ? (
            <span>Verify Meter to Pay Now</span>
          ) : (
            <span>Pay Now</span>
          )}
        </button>
      </div>

      {/* Global Transaction PIN Modal */}
      <TransactionPinModal
        isOpen={showPinModal}
        onClose={() => setShowPinModal(false)}
        onSuccess={executePayElectricity}
        title="Confirm Electricity Payment"
        details={`${selectedDisco?.name || provider} (${meterTypeLabel})`}
        amount={parseFloat(amount || '0')}
        recipient={meterNumber}
      />
    </div>
  );
};
