import React, { useRef, useState } from 'react';
import {
  X,
  CheckCircle2,
  XCircle,
  Clock,
  Share2,
  Download,
  Printer,
  Copy,
  Check,
  RefreshCw,
  Zap,
  Tv,
  GraduationCap,
  Droplet,
  Smartphone,
  PhoneCall,
} from 'lucide-react';
import { Transaction } from '../types';

export type VtuKind = 'DATA' | 'AIRTIME' | 'CABLE' | 'ELECTRICITY' | 'EXAM' | 'WATER';

export function isVtuTransaction(tx: Partial<Transaction> | null | undefined): boolean {
  if (!tx) return false;
  const receiptType = String(tx.receiptType || tx.metadata?.receipt_type || '').trim().toLowerCase();
  if (receiptType === 'vtu') return true;
  if (receiptType === 'market') return false;

  const ref = String(tx.reference || '').trim().toUpperCase();
  if (ref.startsWith('NZ-VTU-')) return true;
  if (
    ref.startsWith('NZ-TRF-') ||
    ref.startsWith('NZ-SWP-') ||
    ref.startsWith('TRF-') ||
    ref.startsWith('EB-')
  ) {
    return false;
  }

  const txType = String(tx.type || '').trim().toLowerCase();
  const txCat = String(tx.category || '').trim().toLowerCase();
  const svc = String(tx.service || tx.title || '').trim().toLowerCase();
  const details = String(tx.details || '').trim().toLowerCase();

  // Never misclassify escrow refunds, deposits, transfers, swaps, or EasyBuy as VTU
  if (
    txType.includes('refund') ||
    txType.includes('transfer') ||
    txType.includes('swap') ||
    txType.includes('easybuy') ||
    txType === 'deposit' ||
    txType === 'wallet_funding' ||
    txType === 'referral_bonus' ||
    txType === 'withdrawal' ||
    txType === 'naznet p2p' ||
    txCat === 'transfer' ||
    txCat === 'swap' ||
    txCat === 'wallet_swap' ||
    txCat === 'easybuy'
  ) {
    return false;
  }

  const vtuTokens = ['data', 'airtime', 'cable', 'electricity', 'nepa', 'exam', 'water'];
  if (vtuTokens.includes(txCat) || vtuTokens.includes(txType)) return true;

  if (
    /\b(mtn|airtel|glo|9mobile)\b/.test(svc) &&
    /(data|airtime|\d+\s*(mb|gb|tb)|sme|gifting|corporate|vtu)/i.test(`${svc} ${details}`)
  ) {
    return true;
  }

  if (/\b(dstv|gotv|startimes|waec|neco|nabteb|disco|ikeja|ekedc|aedc|kedco|ibedc|phedc)\b/.test(svc)) {
    return true;
  }

  return false;
}

export function getVtuDisplayKind(tx: Partial<Transaction>): VtuKind {
  const txType = String(tx.type || '').trim().toLowerCase();
  const txCat = String(tx.category || '').trim().toLowerCase();
  const combined = `${txType} ${txCat} ${String(tx.service || '')} ${String(tx.title || '')} ${String(tx.details || '')}`.toLowerCase();

  if (txType === 'airtime' || txCat === 'airtime' || /\bairtime\b|\bvtu\s*recharge\b/.test(combined)) {
    if (!/\b(mb|gb|tb)\b/.test(String(tx.service || '').toLowerCase()) || txCat === 'airtime' || txType === 'airtime') {
      return 'AIRTIME';
    }
  }
  if (
    txType === 'cable' ||
    txCat === 'cable' ||
    /\b(dstv|gotv|startimes|cable)\b/.test(combined)
  ) {
    return 'CABLE';
  }
  if (
    txType === 'electricity' ||
    txCat === 'electricity' ||
    /\b(electric|nepa|disco|ikeja|ekedc|aedc|kedco|ibedc|phedc|prepaid|postpaid|meter)\b/.test(combined)
  ) {
    return 'ELECTRICITY';
  }
  if (
    txType === 'exam' ||
    txCat === 'exam' ||
    /\b(waec|neco|nabteb|jamb|exam\s*pin)\b/.test(combined)
  ) {
    return 'EXAM';
  }
  if (txType === 'water' || txCat === 'water' || /\bwater\s*bill\b/.test(combined)) {
    return 'WATER';
  }
  return 'DATA';
}

export function isMarketTransaction(tx: Partial<Transaction> | null | undefined): boolean {
  if (!tx) return false;
  if (isVtuTransaction(tx)) return false;
  const receiptType = String(tx.receiptType || tx.metadata?.receipt_type || '').trim().toLowerCase();
  if (receiptType === 'market') return true;
  const txType = String(tx.type || '').trim().toLowerCase();
  const txCat = String(tx.category || '').trim().toLowerCase();
  const ref = String(tx.reference || '').trim().toUpperCase();
  if (
    ref.startsWith('NZ-TRF-') ||
    ref.startsWith('NZ-SWP-') ||
    ref.startsWith('TRF-') ||
    ref.startsWith('EB-') ||
    txType.includes('transfer') ||
    txType.includes('swap') ||
    txType.includes('easybuy') ||
    txCat === 'transfer' ||
    txCat === 'swap' ||
    txCat === 'wallet_swap' ||
    txCat === 'easybuy'
  ) {
    return false;
  }
  return (
    txType === 'shop_order' ||
    txType === 'market' ||
    txCat === 'market' ||
    txCat === 'shop_orders' ||
    Boolean(tx.orderId) ||
    /^ORD-/i.test(ref) ||
    /^INV-ORD-/i.test(ref)
  );
}

interface ParsedVtReceiptData {
  kind: VtuKind;
  statusKind: 'success' | 'failed' | 'pending';
  statusLabel: string;
  amount: number;
  network: string;
  planName: string;
  shortPlan: string;
  recipient: string;
  reference: string;
  dateTime: string;
  paymentMethod: string;
  balanceBefore: number | null;
  balanceAfter: number | null;
  provider: string;
  statusMessage: string;
  token: string;
  isRefunded: boolean;
  isProviderBalanceLow: boolean;
  isInvalidPlanError: boolean;
}

function formatReceiptDateTime(tx: Transaction): string {
  const ts =
    typeof tx.timestamp === 'number' && Number.isFinite(tx.timestamp)
      ? tx.timestamp
      : tx.createdAt
      ? new Date(tx.createdAt).getTime()
      : tx.timestamp
      ? new Date(tx.timestamp).getTime()
      : NaN;

  if (Number.isFinite(ts) && ts > 0) {
    const d = new Date(ts);
    const dd = String(d.getDate()).padStart(2, '0');
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const yyyy = d.getFullYear();
    let hours = d.getHours();
    const ampm = hours >= 12 ? 'pm' : 'am';
    hours = hours % 12 || 12;
    const mins = String(d.getMinutes()).padStart(2, '0');
    return `${dd}/${mm}/${yyyy}, ${String(hours).padStart(2, '0')}:${mins} ${ampm}`;
  }
  return String(tx.date || new Date().toLocaleString('en-GB'));
}

export function parseVtReceiptData(tx: Transaction): ParsedVtReceiptData {
  const kind = getVtuDisplayKind(tx);
  const rawDetails = String(tx.details || '');
  const rawService = String(tx.service || tx.title || '');
  const cleanedService = rawService.replace(/\s*-\s*Shop Order$/i, '').trim();
  const meta = tx.metadata && typeof tx.metadata === 'object' ? tx.metadata : {};

  const statusLow = String(tx.status || '').trim().toLowerCase();
  const isFailed =
    statusLow.includes('fail') || statusLow.includes('declin') || statusLow.includes('reject');
  const isPending =
    !isFailed && (statusLow.includes('pending') || statusLow.includes('processing'));
  const statusKind: 'success' | 'failed' | 'pending' = isFailed
    ? 'failed'
    : isPending
    ? 'pending'
    : 'success';

  const isRefunded = /refund/i.test(rawDetails) || statusLow.includes('refund');

  // Network detection
  const netMatch = `${tx.network || ''} ${meta.network || ''} ${cleanedService} ${rawDetails}`.match(
    /\b(MTN|Airtel|Glo|9mobile|DSTV|GOTV|Startimes|WAEC|NECO|NABTEB|JAMB)\b/i
  );
  const networkRaw = String(tx.network || meta.network || netMatch?.[1] || (kind === 'ELECTRICITY' ? 'NEPA' : 'Naznet VTU'));
  const network =
    networkRaw.toLowerCase() === 'mtn'
      ? 'MTN'
      : networkRaw.toLowerCase() === 'airtel'
      ? 'Airtel'
      : networkRaw.toLowerCase() === 'glo'
      ? 'Glo'
      : networkRaw.toLowerCase() === '9mobile'
      ? '9mobile'
      : networkRaw;

  // Recipient detection (phone / meter / smartcard)
  const phoneMatch = rawDetails.match(/\bto\s+([0-9]{7,15})\b/i);
  const anyPhoneMatch = rawDetails.match(/\b(0[789][01]\d{8})\b/);
  const recipient = String(
    meta.phone ||
      meta.recipient ||
      meta.meter_number ||
      meta.smartcard_number ||
      phoneMatch?.[1] ||
      anyPhoneMatch?.[1] ||
      tx.recipient ||
      tx.phone ||
      '—'
  );

  // Plan type & size extraction
  const typeMatch = rawDetails.match(
    /\((SME2?|Gifting|Corporate|Data Share|Awoof|CG(?:\s*Lite)?|Data Coupon)\)/i
  );
  const planType = String(tx.dataType || meta.plan_type || typeMatch?.[1] || '').trim();
  const sizeMatch = `${cleanedService} ${rawDetails}`.match(/\b(\d+(?:\.\d+)?\s*(?:MB|GB|TB))\b/i);
  const planSize = String(tx.planSize || meta.plan_size || sizeMatch?.[1] || '').replace(/\s+/g, '').toUpperCase();
  const validity = String(meta.validity || (kind === 'DATA' && /\b30\s*days?\b/i.test(rawDetails) ? '30 Days' : '')).trim();

  let planName = cleanedService;
  if (kind === 'DATA') {
    const core = `${network} ${planSize || ''} DATA${planType ? ` (${planType})` : ''}`.replace(/\s+/g, ' ').trim();
    planName = validity ? `${core} - ${validity}` : `${core}`;
    if (!planSize && cleanedService) {
      planName = cleanedService;
    }
  } else if (kind === 'AIRTIME') {
    planName = `${network} Airtime Recharge`;
  } else if (kind === 'ELECTRICITY') {
    planName = cleanedService || 'Electricity Bill Payment';
  } else if (kind === 'CABLE') {
    planName = cleanedService || `${network} Cable Subscription`;
  } else if (kind === 'EXAM') {
    planName = cleanedService || 'Exam PIN Purchase';
  }

  const shortPlan =
    kind === 'DATA'
      ? [planSize, planType].filter(Boolean).join(' ') || cleanedService
      : kind === 'AIRTIME'
      ? `${network} VTU`
      : String(meta.plan || cleanedService || kind);

  // Provider detection
  const providerRaw = String(
    tx.providerUsed || meta.provider_used || tx.provider || meta.provider || ''
  ).trim();
  let provider = 'Inlomax';
  if (/maskawa/i.test(providerRaw) || /maskawa/i.test(rawDetails)) {
    provider = 'Maskawa';
  } else if (/inlomax/i.test(providerRaw) || /INL\|/i.test(rawDetails) || /inlomax/i.test(rawDetails)) {
    provider = 'Inlomax';
  } else if (/plusone/i.test(providerRaw) || /P1#/i.test(rawDetails) || /plusone/i.test(rawDetails)) {
    provider = 'PlusOneData';
  } else if (providerRaw) {
    provider = providerRaw;
  }

  // Status message
  const detailParts = rawDetails
    .split('|')
    .map((p) => p.trim())
    .filter(Boolean);
  const failedMatch = rawDetails.match(/FAILED(?:\s*&\s*REFUNDED)?:\s*(.+)$/i);
  let statusMessage = String(meta.providerResponse || meta.status_message || '');
  if (!statusMessage) {
    if (isFailed) {
      statusMessage = failedMatch?.[1]?.trim() || 'Transaction failed.';
    } else if (isPending) {
      statusMessage = 'Transaction is being processed by provider.';
    } else {
      const msgPart = detailParts.find(
        (p) =>
          !/^Ref:/i.test(p) &&
          !/^P1#/i.test(p) &&
          !/^INL\|/i.test(p) &&
          !/\bto\s+\d{7,15}\b/i.test(p) &&
          !/\[PENDING\]/i.test(p)
      );
      statusMessage =
        msgPart ||
        (kind === 'DATA'
          ? 'Data delivered successfully.'
          : kind === 'AIRTIME'
          ? 'Airtime delivered successfully.'
          : kind === 'ELECTRICITY'
          ? 'Electricity token generated successfully.'
          : kind === 'CABLE'
          ? 'Cable subscription renewed successfully.'
          : kind === 'EXAM'
          ? 'Exam PIN delivered successfully.'
          : 'Transaction completed successfully.');
    }
  }
  if (isFailed && /timeout|timed\s*out|no\s*response/i.test(statusMessage)) {
    statusMessage = 'Request timed out. Your wallet is protected.';
  }
  statusMessage = statusMessage
    .replace(/\b(inlomax|plusonedata|plusone|maskawasub|maskawa)\b/gi, 'Naznet')
    .trim();

  const lowerMsg = statusMessage.toLowerCase();
  const isInvalidPlanError =
    isFailed && /invalid\s*(data\s*)?plan|data\s*plan\s*id.*invalid|invalid\s*variation|plan.*not\s*found/.test(lowerMsg);
  const isProviderBalanceLow =
    isFailed &&
    (/insufficient\s*balance|fund\s*your\s*wallet|provider\s*balance\s*low/.test(lowerMsg) ||
      /provider\s*balance\s*low/i.test(rawDetails));

  const balBeforeRaw =
    tx.previousBalance ?? meta.wallet_balance_before ?? meta.previousBalance ?? null;
  const balAfterRaw =
    tx.newBalance ?? meta.wallet_balance_after ?? meta.newBalance ?? null;

  const balanceBefore =
    balBeforeRaw != null && Number.isFinite(Number(balBeforeRaw))
      ? Number(balBeforeRaw)
      : null;
  const balanceAfter =
    balAfterRaw != null && Number.isFinite(Number(balAfterRaw))
      ? Number(balAfterRaw)
      : null;

  const statusLabel = isProviderBalanceLow
    ? 'FAILED - PROVIDER BALANCE LOW'
    : statusKind === 'success'
    ? 'SUCCESSFUL'
    : statusKind === 'failed'
    ? 'FAILED'
    : 'PENDING';

  return {
    kind,
    statusKind,
    statusLabel,
    amount: Math.abs(Number(tx.amount || 0)),
    network,
    planName,
    shortPlan,
    recipient,
    reference: String(tx.reference || tx.id || '—'),
    dateTime: formatReceiptDateTime(tx),
    paymentMethod: 'Wallet Balance',
    balanceBefore,
    balanceAfter,
    provider,
    statusMessage,
    token: String(tx.token || meta.token || ''),
    isRefunded,
    isProviderBalanceLow,
    isInvalidPlanError,
  };
}

function getNetworkBadge(network: string, kind: VtuKind) {
  const n = network.toLowerCase();
  if (n.includes('mtn')) {
    return (
      <div className="w-14 h-14 rounded-full bg-[#FFCC00] border-4 border-amber-200 flex items-center justify-center shadow-md mx-auto">
        <span className="font-black text-slate-950 text-sm tracking-tight">MTN</span>
      </div>
    );
  }
  if (n.includes('airtel')) {
    return (
      <div className="w-14 h-14 rounded-full bg-[#E60000] border-4 border-red-200 flex items-center justify-center shadow-md mx-auto">
        <span className="font-black text-white text-xs tracking-tight">airtel</span>
      </div>
    );
  }
  if (n.includes('glo')) {
    return (
      <div className="w-14 h-14 rounded-full bg-[#00843D] border-4 border-emerald-200 flex items-center justify-center shadow-md mx-auto">
        <span className="font-black text-white text-sm tracking-tight">glo</span>
      </div>
    );
  }
  if (n.includes('9mobile')) {
    return (
      <div className="w-14 h-14 rounded-full bg-[#006B3F] border-4 border-lime-200 flex items-center justify-center shadow-md mx-auto">
        <span className="font-black text-lime-200 text-[10px] tracking-tight">9mobile</span>
      </div>
    );
  }
  if (kind === 'ELECTRICITY') {
    return (
      <div className="w-14 h-14 rounded-full bg-amber-500 border-4 border-amber-200 flex items-center justify-center shadow-md mx-auto text-white">
        <Zap className="w-7 h-7" />
      </div>
    );
  }
  if (kind === 'CABLE') {
    return (
      <div className="w-14 h-14 rounded-full bg-indigo-600 border-4 border-indigo-200 flex items-center justify-center shadow-md mx-auto text-white">
        <Tv className="w-7 h-7" />
      </div>
    );
  }
  if (kind === 'EXAM') {
    return (
      <div className="w-14 h-14 rounded-full bg-purple-600 border-4 border-purple-200 flex items-center justify-center shadow-md mx-auto text-white">
        <GraduationCap className="w-7 h-7" />
      </div>
    );
  }
  if (kind === 'WATER') {
    return (
      <div className="w-14 h-14 rounded-full bg-cyan-600 border-4 border-cyan-200 flex items-center justify-center shadow-md mx-auto text-white">
        <Droplet className="w-7 h-7" />
      </div>
    );
  }
  if (kind === 'AIRTIME') {
    return (
      <div className="w-14 h-14 rounded-full bg-emerald-600 border-4 border-emerald-200 flex items-center justify-center shadow-md mx-auto text-white">
        <PhoneCall className="w-6 h-6" />
      </div>
    );
  }
  return (
    <div className="w-14 h-14 rounded-full bg-[#AF2EBF] border-4 border-purple-200 flex items-center justify-center shadow-md mx-auto text-white">
      <Smartphone className="w-6 h-6" />
    </div>
  );
}

function getNetworkCanvasColors(network: string): { bg: string; fg: string; label: string } {
  const n = network.toLowerCase();
  if (n.includes('mtn')) return { bg: '#FFCC00', fg: '#0f172a', label: 'MTN' };
  if (n.includes('airtel')) return { bg: '#E60000', fg: '#ffffff', label: 'airtel' };
  if (n.includes('glo')) return { bg: '#00843D', fg: '#ffffff', label: 'glo' };
  if (n.includes('9mobile')) return { bg: '#006B3F', fg: '#d9f99d', label: '9mobile' };
  return { bg: '#AF2EBF', fg: '#ffffff', label: network.slice(0, 7).toUpperCase() || 'VTU' };
}

function downloadVtReceiptCanvas(data: ParsedVtReceiptData): void {
  const rows: Array<[string, string]> = [
    ['Transaction ID', data.reference],
    ['Date & Time', data.dateTime],
    ['Network', data.network],
    [
      data.kind === 'ELECTRICITY'
        ? 'Meter Number'
        : data.kind === 'CABLE'
        ? 'Smartcard / IUC'
        : 'Phone Number',
      data.recipient,
    ],
    ['Plan', data.shortPlan],
    ['Amount Paid', `₦${data.amount.toLocaleString('en-NG')}`],
    ['Payment Method', data.paymentMethod],
  ];
  if (data.balanceBefore !== null) {
    rows.push(['Wallet Balance Before', `₦${data.balanceBefore.toLocaleString('en-NG')}`]);
  }
  if (data.balanceAfter !== null) {
    rows.push(['Wallet Balance After', `₦${data.balanceAfter.toLocaleString('en-NG')}`]);
  }
  rows.push(['Status Message', data.statusMessage.slice(0, 56)]);
  if (data.token) {
    rows.push(['Token / e-PIN', data.token]);
  }

  const width = 820;
  const height = 470 + rows.length * 48;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  // Clean white background
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);

  // Purple gradient header
  const grad = ctx.createLinearGradient(0, 0, width, 150);
  grad.addColorStop(0, '#7C3AED');
  grad.addColorStop(1, '#AF2EBF');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, 150);

  ctx.fillStyle = '#ffffff';
  ctx.font = '900 32px Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('NAZNET VTU', width / 2, 70);
  ctx.font = '600 19px Arial, sans-serif';
  ctx.fillStyle = '#f3e8ff';
  ctx.fillText('Transaction Receipt', width / 2, 106);

  // Status badge
  const isOk = data.statusKind === 'success';
  const isErr = data.statusKind === 'failed';
  const badgeBg = isOk ? '#dcfce7' : isErr ? '#fee2e2' : '#fef3c7';
  const badgeFg = isOk ? '#15803d' : isErr ? '#b91c1c' : '#b45309';
  const badgeText = isOk ? 'SUCCESSFUL ✓' : isErr ? data.statusLabel : 'PENDING';
  ctx.fillStyle = badgeBg;
  ctx.beginPath();
  ctx.roundRect(width / 2 - 150, 172, 300, 44, 22);
  ctx.fill();
  ctx.fillStyle = badgeFg;
  ctx.font = '900 18px Arial, sans-serif';
  ctx.fillText(badgeText, width / 2, 200);

  // Network circle
  const net = getNetworkCanvasColors(data.network);
  ctx.fillStyle = net.bg;
  ctx.beginPath();
  ctx.arc(width / 2, 266, 34, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = net.fg;
  ctx.font = '900 16px Arial, sans-serif';
  ctx.fillText(net.label, width / 2, 272);

  // Amount & plan
  ctx.fillStyle = '#0f172a';
  ctx.font = '900 44px Arial, sans-serif';
  ctx.fillText(`₦${data.amount.toLocaleString('en-NG')}`, width / 2, 348);

  ctx.fillStyle = '#334155';
  ctx.font = '700 19px Arial, sans-serif';
  ctx.fillText(data.planName.slice(0, 56), width / 2, 382);

  ctx.fillStyle = '#64748b';
  ctx.font = '600 18px monospace';
  ctx.fillText(data.recipient, width / 2, 412);

  // Table rows
  let y = 446;
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 1;
  for (let i = 0; i < rows.length; i++) {
    const [label, value] = rows[i];
    if (i % 2 === 0) {
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(48, y - 28, width - 96, 44);
    }
    ctx.textAlign = 'left';
    ctx.fillStyle = '#64748b';
    ctx.font = '600 17px Arial, sans-serif';
    ctx.fillText(label, 68, y);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#0f172a';
    ctx.font = '700 17px Arial, sans-serif';
    ctx.fillText(value, width - 68, y);
    y += 48;
  }

  ctx.textAlign = 'center';
  ctx.fillStyle = '#94a3b8';
  ctx.font = '600 14px Arial, sans-serif';
  ctx.fillText('Instant Digital Delivery • Thank you for using Naznet Datasub', width / 2, height - 18);

  const link = document.createElement('a');
  const safeRef = data.reference.replace(/[^a-zA-Z0-9_-]/g, '_');
  link.download = `Naznet-VTU-Receipt-${safeRef}.png`;
  link.href = canvas.toDataURL('image/png');
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

export interface VTReceiptProps {
  transaction: Transaction;
  onClose: () => void;
  onRetryPurchase?: (tx: Transaction) => void;
  onAutoRefund?: (tx: Transaction) => void;
  isRefunding?: boolean;
  refundStatusMsg?: string | null;
}

export const VTReceipt: React.FC<VTReceiptProps> = ({
  transaction,
  onClose,
  onRetryPurchase,
  onAutoRefund,
  isRefunding = false,
  refundStatusMsg,
}) => {
  const [copiedRef, setCopiedRef] = useState(false);
  const [shareFeedback, setShareFeedback] = useState<string | null>(null);
  const receiptRef = useRef<HTMLDivElement | null>(null);

  const data = parseVtReceiptData(transaction);

  const recipientLabel =
    data.kind === 'ELECTRICITY'
      ? 'Meter Number'
      : data.kind === 'CABLE'
      ? 'Smartcard / IUC'
      : 'Phone Number';

  const shareText = `Naznet VTU Receipt - ${data.network} ${data.shortPlan} to ${data.recipient} - ₦${data.amount.toLocaleString('en-NG')} - ${
    data.statusKind === 'success' ? 'Successful' : data.statusKind === 'failed' ? 'Failed' : 'Pending'
  } - Ref: ${data.reference} - Date: ${data.dateTime}`;

  const handleCopyRef = () => {
    try {
      navigator.clipboard?.writeText(data.reference);
      setCopiedRef(true);
      setTimeout(() => setCopiedRef(false), 1600);
    } catch {
      // ignore
    }
  };

  const handleShare = async () => {
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        await navigator.share({
          title: 'Naznet VTU Receipt',
          text: shareText,
        });
        return;
      }
      await navigator.clipboard?.writeText(shareText);
      setShareFeedback('Receipt text copied to clipboard!');
      setTimeout(() => setShareFeedback(null), 2200);
    } catch {
      try {
        await navigator.clipboard?.writeText(shareText);
        setShareFeedback('Receipt text copied!');
        setTimeout(() => setShareFeedback(null), 2200);
      } catch {
        // ignore
      }
    }
  };

  const handleDownload = () => {
    downloadVtReceiptCanvas(data);
    setShareFeedback('Receipt downloaded!');
    setTimeout(() => setShareFeedback(null), 2000);
  };

  const handlePrint = () => {
    if (typeof window !== 'undefined' && typeof window.print === 'function') {
      window.print();
    }
  };

  const rows: Array<{ label: string; value: string; mono?: boolean; highlight?: 'green' | 'red' | 'amber' }> = [
    { label: 'Transaction ID', value: data.reference, mono: true },
    { label: 'Date & Time', value: data.dateTime },
    { label: 'Network', value: data.network },
    { label: recipientLabel, value: data.recipient, mono: true },
    { label: 'Plan', value: data.shortPlan },
    { label: 'Amount Paid', value: `-₦${data.amount.toLocaleString('en-NG')}`, mono: true, highlight: 'red' },
    { label: 'Payment Method', value: data.paymentMethod },
  ];

  if (data.balanceBefore !== null) {
    rows.push({
      label: 'Wallet Balance Before',
      value: `₦${data.balanceBefore.toLocaleString('en-NG')}`,
      mono: true,
    });
  }
  if (data.balanceAfter !== null) {
    rows.push({
      label: 'Wallet Balance After',
      value: `₦${data.balanceAfter.toLocaleString('en-NG')}`,
      mono: true,
    });
  }

  rows.push({
    label: 'Status Message',
    value: data.statusMessage,
    highlight:
      data.statusKind === 'success'
        ? 'green'
        : data.isProviderBalanceLow
        ? 'amber'
        : data.statusKind === 'failed'
        ? 'red'
        : 'amber',
  });

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto print:static print:bg-white print:p-0">
      <div
        ref={receiptRef}
        className="vt-receipt-printable bg-white rounded-3xl w-full max-w-sm shadow-2xl overflow-hidden flex flex-col max-h-[92vh] print:shadow-none print:max-h-none print:rounded-none"
      >
        {/* Purple Gradient Header */}
        <div className="bg-gradient-to-br from-[#6D28D9] via-[#9333EA] to-[#AF2EBF] text-white px-5 pt-4 pb-5 relative text-center">
          <button
            type="button"
            onClick={onClose}
            aria-label="Close receipt"
            className="absolute right-3.5 top-3.5 p-1.5 rounded-full bg-white/15 hover:bg-white/25 transition cursor-pointer print:hidden"
          >
            <X className="w-4 h-4 text-white" />
          </button>

          <div className="w-11 h-11 rounded-xl bg-white p-1 mx-auto shadow-md flex items-center justify-center">
            <img
              src="/naznet-nn-icon.png"
              alt="Naznet"
              className="w-full h-full object-contain rounded-lg"
            />
          </div>
          <h2 className="text-base font-black tracking-wide mt-2 leading-none">NAZNET VTU</h2>
          <p className="text-[11px] font-semibold text-purple-100 mt-1">Transaction Receipt</p>
        </div>

        {/* Scrollable Body */}
        <div className="overflow-y-auto flex-1 px-5 py-4 space-y-4">
          {/* Status Badge */}
          <div className="flex flex-col items-center gap-1.5">
            {data.statusKind === 'success' ? (
              <div className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-black tracking-wide">
                <CheckCircle2 className="w-4 h-4" />
                <span>SUCCESSFUL ✓</span>
              </div>
            ) : data.statusKind === 'failed' ? (
              <div className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-rose-50 border border-rose-300 text-rose-700 text-xs font-black tracking-wide">
                <XCircle className="w-4 h-4" />
                <span>{data.statusLabel}</span>
              </div>
            ) : (
              <div className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-amber-50 border border-amber-200 text-amber-800 text-xs font-black tracking-wide">
                <Clock className="w-4 h-4" />
                <span>PENDING</span>
              </div>
            )}

            {data.statusKind === 'failed' && data.isRefunded && (
              <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                Amount Refunded to Wallet
              </span>
            )}
          </div>

          {/* Center Hero Card */}
          <div className="text-center space-y-1.5 pb-3 border-b border-dashed border-slate-200">
            {getNetworkBadge(data.network, data.kind)}
            <div className="text-3xl font-black text-rose-600 tabular-nums tracking-tight pt-1">
              -₦{data.amount.toLocaleString('en-NG')}
            </div>
            <div className="text-xs font-extrabold text-slate-800 leading-snug">
              {data.planName}
            </div>
            <div className="text-xs font-mono font-bold text-[#7C3AED] tracking-wide">
              {data.recipient}
            </div>
          </div>

          {/* Failed Provider Warning Box */}
          {data.statusKind === 'failed' && (
            <div
              className={`p-3 rounded-2xl border-2 text-xs space-y-1 ${
                data.isInvalidPlanError
                  ? 'bg-rose-100 border-rose-500 text-rose-800'
                  : data.isProviderBalanceLow
                  ? 'bg-amber-50 border-amber-400 text-amber-900'
                  : 'bg-rose-50 border-rose-300 text-rose-800'
              }`}
            >
              <span className="block text-[10px] font-black uppercase tracking-wider">
                Provider Response
              </span>
              <p className="font-extrabold break-words">{data.statusMessage}</p>
            </div>
          )}

          {/* Token / e-PIN (Electricity / Exam PIN only) */}
          {data.token && (
            <div className="p-3 bg-purple-50 rounded-2xl border border-purple-200 text-center">
              <span className="block text-[10px] font-bold text-purple-700 uppercase tracking-wider">
                Token / e-PIN
              </span>
              <span className="font-mono font-black text-sm text-[#6D28D9] select-all">
                {data.token}
              </span>
            </div>
          )}

          {/* Clean 2-Column Telecom Details Table */}
          <div className="rounded-2xl border border-slate-200 overflow-hidden divide-y divide-slate-100 text-xs">
            {rows.map((row, idx) => (
              <div
                key={row.label}
                className={`flex items-start justify-between gap-3 px-3 py-2.5 ${
                  idx % 2 === 0 ? 'bg-slate-50/70' : 'bg-white'
                }`}
              >
                <span className="text-slate-500 font-semibold shrink-0">{row.label}</span>
                <span
                  className={`font-bold text-right break-all flex items-center gap-1 justify-end ${
                    row.mono ? 'font-mono text-[11px]' : ''
                  } ${
                    row.highlight === 'green'
                      ? 'text-emerald-700'
                      : row.highlight === 'red'
                      ? 'text-rose-700'
                      : row.highlight === 'amber'
                      ? 'text-amber-700'
                      : 'text-slate-900'
                  }`}
                >
                  <span>{row.value}</span>
                  {row.label === 'Transaction ID' && (
                    <button
                      type="button"
                      onClick={handleCopyRef}
                      className="text-slate-400 hover:text-[#7C3AED] p-0.5 cursor-pointer print:hidden"
                      title="Copy Transaction ID"
                    >
                      {copiedRef ? (
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>
                  )}
                </span>
              </div>
            ))}
          </div>

          {refundStatusMsg && (
            <div className="p-2.5 bg-emerald-50 border border-emerald-200 rounded-xl text-[11px] font-bold text-emerald-800 text-center">
              {refundStatusMsg}
            </div>
          )}

          {shareFeedback && (
            <div className="text-[11px] font-bold text-emerald-700 text-center print:hidden">
              {shareFeedback}
            </div>
          )}

          <p className="text-[10px] text-slate-400 font-semibold text-center">
            Instant Digital Delivery • Naznet Datasub
          </p>
        </div>

        {/* Actions Footer */}
        <div className="px-4 py-3.5 bg-slate-50 border-t border-slate-100 space-y-2 print:hidden">
          {data.statusKind === 'failed' && data.kind === 'DATA' && (onRetryPurchase || onAutoRefund) && (
            <div className="flex gap-2">
              {onRetryPurchase && (
                <button
                  type="button"
                  onClick={() => onRetryPurchase(transaction)}
                  className="flex-1 py-2.5 bg-[#7C3AED] hover:bg-[#6D28D9] text-white rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Retry Purchase</span>
                </button>
              )}
              {onAutoRefund && !data.isRefunded && (
                <button
                  type="button"
                  disabled={isRefunding}
                  onClick={() => onAutoRefund(transaction)}
                  className="flex-1 py-2.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white rounded-xl text-xs font-bold transition cursor-pointer"
                >
                  {isRefunding ? 'Refunding...' : 'Auto-Refund'}
                </button>
              )}
            </div>
          )}

          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={handleShare}
              className="py-2.5 px-2 rounded-xl bg-gradient-to-r from-[#7C3AED] to-[#AF2EBF] text-white text-[11px] font-bold flex items-center justify-center gap-1 hover:opacity-95 transition cursor-pointer"
            >
              <Share2 className="w-3.5 h-3.5 shrink-0" />
              <span>Share</span>
            </button>
            <button
              type="button"
              onClick={handleDownload}
              className="py-2.5 px-2 rounded-xl bg-white border border-purple-200 text-[#7C3AED] text-[11px] font-bold flex items-center justify-center gap-1 hover:bg-purple-50 transition cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 shrink-0" />
              <span>Download</span>
            </button>
            <button
              type="button"
              onClick={handlePrint}
              className="py-2.5 px-2 rounded-xl bg-white border border-slate-200 text-slate-700 text-[11px] font-bold flex items-center justify-center gap-1 hover:bg-slate-100 transition cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5 shrink-0" />
              <span>Print</span>
            </button>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="w-full py-2 rounded-xl bg-slate-200/80 hover:bg-slate-300/70 text-slate-700 text-xs font-bold transition cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
