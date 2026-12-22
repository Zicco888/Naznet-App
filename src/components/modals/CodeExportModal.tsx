import React, { useState } from 'react';
import { X, Copy, Check, Download, Code2, Database } from 'lucide-react';

export const POCKETBASE_COLLECTIONS_EXPORT = [
  {
    name: 'data_plans',
    type: 'base',
    listRule: '',
    viewRule: '',
    createRule: '',
    updateRule: '',
    deleteRule: '',
    fields: [
      { name: 'network', type: 'text', required: false },
      { name: 'size', type: 'text', required: false },
      { name: 'size_mb', type: 'number', required: false },
      {
        name: 'type',
        type: 'select',
        required: false,
        maxSelect: 1,
        values: ['SME', 'Gifting', 'Corporate'],
      },
      { name: 'validity', type: 'text', required: false },
      { name: 'provider_cost', type: 'number', required: false },
      { name: 'selling_price', type: 'number', required: false },
      { name: 'is_active', type: 'bool', required: false },
      { name: 'created_at', type: 'text', required: false },
      { name: 'updated_at', type: 'text', required: false },
    ],
  },
  {
    name: 'referral_settings',
    type: 'base',
    listRule: '',
    viewRule: '',
    createRule: '',
    updateRule: '',
    deleteRule: '',
    fields: [
      { name: 'amount_per_referral', type: 'number', required: false },
      { name: 'min_withdrawal', type: 'number', required: false },
      { name: 'is_active', type: 'bool', required: false },
      { name: 'updated_at', type: 'text', required: false },
      { name: 'updated_by', type: 'text', required: false },
    ],
  },
  {
    name: 'referrals',
    type: 'base',
    listRule: '',
    viewRule: '',
    createRule: '',
    updateRule: '',
    deleteRule: '',
    fields: [
      { name: 'referrer_code', type: 'text', required: false },
      { name: 'referrer_id', type: 'text', required: false },
      { name: 'referred_user_id', type: 'text', required: false },
      { name: 'referred_user_name', type: 'text', required: false },
      { name: 'referred_user_phone', type: 'text', required: false },
      {
        name: 'status',
        type: 'select',
        required: false,
        maxSelect: 1,
        values: ['pending', 'qualified', 'paid'],
      },
      { name: 'amount', type: 'number', required: false },
      { name: 'created_at', type: 'text', required: false },
      { name: 'qualified_at', type: 'text', required: false },
    ],
  },
  {
    name: 'transactions',
    type: 'base',
    listRule: '',
    viewRule: '',
    createRule: '',
    updateRule: '',
    deleteRule: '',
    fields: [
      { name: 'user_id', type: 'text', required: false },
      { name: 'user_phone', type: 'text', required: false },
      { name: 'type', type: 'text', required: false },
      { name: 'service', type: 'text', required: false },
      { name: 'details', type: 'text', required: false },
      { name: 'title', type: 'text', required: false },
      { name: 'category', type: 'text', required: false },
      { name: 'amount', type: 'number', required: false },
      { name: 'profit', type: 'number', required: false },
      { name: 'provider_cost', type: 'number', required: false },
      { name: 'status', type: 'text', required: false },
      { name: 'reference', type: 'text', required: false },
      { name: 'network', type: 'text', required: false },
      { name: 'plan', type: 'text', required: false },
      { name: 'phone', type: 'text', required: false },
      { name: 'token', type: 'text', required: false },
      { name: 'shop_id', type: 'text', required: false },
      { name: 'order_id', type: 'text', required: false },
      { name: 'metadata', type: 'json', required: false },
    ],
  },
];

export function downloadPocketBaseCollectionsJson(): void {
  try {
    const jsonStr = JSON.stringify(POCKETBASE_COLLECTIONS_EXPORT, null, 2);
    const blob = new Blob([jsonStr], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'pocketbase-collections.json';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  } catch {
    // ignore download failure in restricted frames
  }
}

interface CodeExportModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const CodeExportModal: React.FC<CodeExportModalProps> = ({ isOpen, onClose }) => {
  const [copied, setCopied] = useState(false);

  if (!isOpen) return null;

  const jsonContent = JSON.stringify(POCKETBASE_COLLECTIONS_EXPORT, null, 2);

  const handleCopy = () => {
    navigator.clipboard.writeText(jsonContent).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-2xl max-h-[85vh] flex flex-col overflow-hidden shadow-2xl text-slate-100">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-800 bg-slate-900">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-purple-600/20 text-purple-300 flex items-center justify-center">
              <Code2 className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-black text-white">PocketBase Collections Schema</h2>
              <p className="text-[11px] text-slate-400">
                Builder-only schema export for PocketBase Admin Import
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-5 py-3 bg-slate-950/60 border-b border-slate-800 flex items-center justify-between gap-2 flex-wrap">
          <span className="inline-flex items-center gap-1.5 text-xs text-slate-300 font-semibold">
            <Database className="w-3.5 h-3.5 text-purple-400" />
            <span>data_plans, referral_settings, referrals, transactions</span>
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCopy}
              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-bold flex items-center gap-1.5 transition"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? 'Copied!' : 'Copy JSON'}</span>
            </button>
            <button
              type="button"
              onClick={downloadPocketBaseCollectionsJson}
              className="px-3 py-1.5 rounded-lg bg-[#AF2EBF] hover:bg-[#9421A5] text-white text-xs font-bold flex items-center gap-1.5 transition"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download JSON</span>
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-auto p-4 bg-slate-950">
          <pre className="text-xs font-mono text-emerald-300 whitespace-pre overflow-x-auto leading-relaxed">
            {jsonContent}
          </pre>
        </div>
      </div>
    </div>
  );
};
