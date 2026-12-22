import React, { useState } from 'react';
import { useApp } from '../../context/AppContext';
import { PhoneStatusBar } from '../common/PhoneStatusBar';
import { BottomNav } from '../common/BottomNav';
import {
  ArrowLeft,
  Building2,
  Plus,
  Trash2,
  CheckCircle2,
  Star,
  Loader2,
  Check,
  AlertCircle,
  CreditCard,
} from 'lucide-react';

interface BankAccountsViewProps {
  onBack: () => void;
}

const NIGERIAN_BANKS = [
  'OPay Digital Services',
  'Kuda Microfinance Bank',
  'Moniepoint MFB',
  'Guaranty Trust Bank (GTB)',
  'Zenith Bank',
  'Access Bank',
  'United Bank for Africa (UBA)',
  'First Bank of Nigeria',
  'Wema Bank',
  'Stanbic IBTC Bank',
  'Fidelity Bank',
];

export const BankAccountsView: React.FC<BankAccountsViewProps> = ({ onBack }) => {
  const { savedBankAccounts, addBankAccount, deleteBankAccount, setDefaultBankAccount, user } = useApp();

  const [isAddingNew, setIsAddingNew] = useState(false);
  const [bankName, setBankName] = useState(NIGERIAN_BANKS[0]);
  const [accountNumber, setAccountNumber] = useState('');
  const [accountName, setAccountName] = useState('');
  const [isVerifying, setIsVerifying] = useState(false);
  const [isVerified, setIsVerified] = useState(false);
  const [isDefault, setIsDefault] = useState(false);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Auto-verify account name when 10 digits are typed
  const handleAccountNumberChange = (val: string) => {
    const cleaned = val.replace(/[^0-9]/g, '').slice(0, 10);
    setAccountNumber(cleaned);

    if (cleaned.length === 10) {
      setIsVerifying(true);
      setIsVerified(false);
      setTimeout(() => {
        setIsVerifying(false);
        setIsVerified(true);
        setAccountName(user.fullName ? user.fullName.toUpperCase() : 'AHMAD MUSA');
      }, 600);
    } else {
      setIsVerified(false);
      setAccountName('');
    }
  };

  const handleSaveBank = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    if (accountNumber.length !== 10) {
      setErrorMessage('Account number must be exactly 10 digits');
      return;
    }

    if (!accountName) {
      setErrorMessage('Please verify your account name before saving');
      return;
    }

    addBankAccount({
      bankName,
      accountNumber,
      accountName,
      isDefault,
    });

    setSuccessMessage(`Bank account (${bankName}) saved successfully!`);
    setIsAddingNew(false);
    setAccountNumber('');
    setAccountName('');
    setIsVerified(false);
    setTimeout(() => setSuccessMessage(null), 4000);
  };

  const handleDelete = (id: string, name: string) => {
    if (confirm(`Are you sure you want to delete ${name}?`)) {
      deleteBankAccount(id);
      setSuccessMessage('Bank account deleted');
      setTimeout(() => setSuccessMessage(null), 3000);
    }
  };

  const handleSetDefault = (id: string) => {
    setDefaultBankAccount(id);
    setSuccessMessage('Default bank account updated');
    setTimeout(() => setSuccessMessage(null), 3000);
  };

  return (
    <div className="flex flex-col h-full min-h-[640px] bg-[#F8FAFC] text-slate-800">
      <PhoneStatusBar />

      {/* Header */}
      <div className="flex items-center justify-between px-5 py-3 bg-white border-b border-slate-100">
        <button
          type="button"
          onClick={onBack}
          className="p-1.5 rounded-xl text-slate-700 hover:bg-slate-100 transition"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <h1 className="text-sm font-black text-slate-900 tracking-tight">Bank Accounts</h1>
        <button
          type="button"
          onClick={() => setIsAddingNew(!isAddingNew)}
          className="p-1.5 rounded-xl bg-purple-100 text-[#4F2EBF] hover:bg-purple-200 transition"
          title="Add New Bank"
        >
          <Plus className="w-4 h-4" />
        </button>
      </div>

      {/* Main Content */}
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
        {/* Feedback message */}
        {successMessage && (
          <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-2xl text-xs text-emerald-700 font-semibold flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{successMessage}</span>
          </div>
        )}

        {errorMessage && (
          <div className="p-3 bg-rose-50 border border-rose-200 rounded-2xl text-xs text-rose-600 font-semibold flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-500 shrink-0" />
            <span>{errorMessage}</span>
          </div>
        )}

        {/* Add Bank Form (Inline or collapsible) */}
        {isAddingNew && (
          <form onSubmit={handleSaveBank} className="bg-white rounded-3xl p-4 border border-purple-200 shadow-lg shadow-purple-900/5 space-y-3.5">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100">
              <h3 className="text-xs font-black text-slate-900 flex items-center gap-2">
                <Building2 className="w-4 h-4 text-[#4F2EBF]" />
                Add New Bank Account
              </h3>
              <button
                type="button"
                onClick={() => setIsAddingNew(false)}
                className="text-xs text-slate-400 hover:text-slate-600 font-bold"
              >
                Cancel
              </button>
            </div>

            {/* Bank Name Dropdown */}
            <div>
              <label className="block text-[11px] font-bold text-slate-700 mb-1">Select Bank</label>
              <select
                value={bankName}
                onChange={(e) => setBankName(e.target.value)}
                className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-900 focus:outline-none focus:border-[#4F2EBF]"
              >
                {NIGERIAN_BANKS.map((bank) => (
                  <option key={bank} value={bank}>{bank}</option>
                ))}
              </select>
            </div>

            {/* Account Number */}
            <div>
              <label className="block text-[11px] font-bold text-slate-700 mb-1">
                Account Number (10 Digits)
              </label>
              <div className="relative flex items-center">
                <input
                  type="text"
                  inputMode="numeric"
                  placeholder="0123456789"
                  maxLength={10}
                  value={accountNumber}
                  onChange={(e) => handleAccountNumberChange(e.target.value)}
                  required
                  className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-900 focus:outline-none focus:border-[#4F2EBF] font-mono tracking-wider"
                />
                {isVerifying && (
                  <div className="absolute right-3 flex items-center gap-1 text-[10px] text-purple-600 font-bold">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Verifying...</span>
                  </div>
                )}
              </div>
            </div>

            {/* Verified Account Name */}
            {isVerified && (
              <div className="p-2.5 bg-emerald-50 border border-emerald-200 rounded-xl flex items-center justify-between text-xs">
                <div>
                  <span className="text-[10px] text-emerald-600 font-bold block">Verified Account Name</span>
                  <span className="font-mono font-bold text-emerald-950 text-xs">{accountName}</span>
                </div>
                <div className="w-6 h-6 rounded-full bg-emerald-500 text-white flex items-center justify-center">
                  <Check className="w-3.5 h-3.5" />
                </div>
              </div>
            )}

            {/* Default Checkbox */}
            <div className="flex items-center gap-2 pt-1">
              <input
                type="checkbox"
                id="defaultBankCheck"
                checked={isDefault}
                onChange={(e) => setIsDefault(e.target.checked)}
                className="w-4 h-4 text-[#4F2EBF] rounded-sm focus:ring-[#4F2EBF]"
              />
              <label htmlFor="defaultBankCheck" className="text-xs text-slate-700 font-medium cursor-pointer">
                Set as default withdrawal account
              </label>
            </div>

            <button
              type="submit"
              disabled={!isVerified}
              className="w-full py-3 rounded-2xl bg-[#4F2EBF] hover:bg-[#4323A8] text-white font-black text-xs uppercase tracking-wider shadow-md shadow-purple-600/30 transition disabled:opacity-50 cursor-pointer"
            >
              SAVE BANK ACCOUNT
            </button>
          </form>
        )}

        {/* Saved Bank Accounts List */}
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-700">Saved Accounts ({savedBankAccounts.length})</span>
            {!isAddingNew && (
              <button
                type="button"
                onClick={() => setIsAddingNew(true)}
                className="text-xs font-bold text-[#4F2EBF] hover:underline flex items-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Bank</span>
              </button>
            )}
          </div>

          {savedBankAccounts.map((account) => (
            <div
              key={account.id}
              className={`bg-white rounded-3xl p-4 border transition ${
                account.isDefault ? 'border-[#4F2EBF] shadow-md shadow-purple-900/5' : 'border-slate-200/80 shadow-xs'
              }`}
            >
              <div className="flex items-start justify-between">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-2xl bg-purple-50 text-[#4F2EBF] flex items-center justify-center shrink-0">
                    <Building2 className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <h4 className="text-xs font-bold text-slate-900">{account.bankName}</h4>
                      {account.isDefault && (
                        <span className="text-[10px] font-bold bg-[#4F2EBF] text-white px-2 py-0.5 rounded-full">
                          Default
                        </span>
                      )}
                    </div>
                    <div className="font-mono text-xs font-bold text-slate-700 mt-0.5 tracking-wider">
                      {account.accountNumber}
                    </div>
                    <div className="text-[10px] text-slate-400 font-medium">
                      {account.accountName}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1">
                  {!account.isDefault && (
                    <button
                      type="button"
                      onClick={() => handleSetDefault(account.id)}
                      className="p-1.5 text-xs text-[#4F2EBF] font-bold hover:bg-purple-50 rounded-xl"
                      title="Set Default"
                    >
                      <Star className="w-4 h-4" />
                    </button>
                  )}
                  {savedBankAccounts.length > 1 && (
                    <button
                      type="button"
                      onClick={() => handleDelete(account.id, account.bankName)}
                      className="p-1.5 text-xs text-rose-500 hover:bg-rose-50 rounded-xl"
                      title="Delete Bank"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>

      <BottomNav />
    </div>
  );
};
