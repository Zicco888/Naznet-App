import React, { useState, useRef } from 'react';
import { useApp } from '../../context/AppContext';
import { PhoneStatusBar } from '../common/PhoneStatusBar';
import { BottomNav } from '../common/BottomNav';
import {
  ArrowLeft,
  Filter,
  Smartphone,
  PhoneCall,
  Zap,
  Droplet,
  GraduationCap,
  ArrowDownLeft,
  Search,
  CheckCircle2,
  Building2,
  Send,
  FileText,
  ShoppingBag,
  Tv,
  Loader2,
  RefreshCw,
  Ban,
} from 'lucide-react';
import { Transaction } from '../../types';
import {
  ShopInvoice,
  fetchInvoiceByIdOrNumberFromSupabase,
  fetchShopOrderAsInvoiceFromSupabase,
} from '../../lib/shopInvoices';
import { pbDb as supabase } from '../../lib/pocketbaseClient';
import { CreateInvoiceModal } from '../modals/CreateInvoiceModal';
import { VTReceipt, isVtuTransaction, getVtuDisplayKind } from '../VTReceipt';
import { getThumbnailImageUrl, handleOptimizedImageError } from '../../lib/imageOptimization';
import { triggerAutoRefundDataTx } from '../../lib/plusOneData';

type TxFilterTab =
  | 'All'
  | 'Invoices'
  | 'Shop Orders'
  | 'Data'
  | 'Airtime'
  | 'Bills'
  | 'Exam'
  | 'Transfers';

function isBuyerEscrowRefundTx(tx: Transaction): boolean {
  const txType = String(tx.type || '').toLowerCase();
  const txRef = String(tx.reference || '').toUpperCase();
  if (txType === 'seller_escrow_refund' || txRef.startsWith('REFUND-SELLER-')) return false;
  return (
    txType === 'escrow_refund' ||
    txType.includes('escrow refund') ||
    (txRef.startsWith('REFUND-') && tx.isCredit !== false)
  );
}

function isSellerEscrowRefundTx(tx: Transaction): boolean {
  const txType = String(tx.type || '').toLowerCase();
  const txRef = String(tx.reference || '').toUpperCase();
  return (
    txType === 'seller_escrow_refund' ||
    txRef.startsWith('REFUND-SELLER-') ||
    txRef.startsWith('CANCEL-SELLER-')
  );
}

function isShopOrderTx(tx: Transaction): boolean {
  if (isVtuTransaction(tx)) return false;
  if (isBuyerEscrowRefundTx(tx) || isSellerEscrowRefundTx(tx)) return false;
  const txType = String(tx.type || '').toLowerCase();
  const txCat = String(tx.category || '').toLowerCase();
  const txDetails = String(tx.details || '').toLowerCase();
  const txTitle = String(tx.title || '').toLowerCase();
  const txRef = String(tx.reference || '').toUpperCase();
  const cleanInv = String(tx.invoiceNumber || '').toUpperCase();
  return (
    txType === 'shop_order' ||
    txType === 'market' ||
    txType === 'eazybuy' ||
    txType === 'easybuy' ||
    txCat === 'market' ||
    txCat === 'shop_orders' ||
    Boolean(tx.orderId) ||
    txDetails.startsWith('shop order') ||
    txTitle.startsWith('order #') ||
    txTitle.startsWith('shop order') ||
    /^ORD-/.test(txRef) ||
    /^INV-ORD-/.test(cleanInv) ||
    /^INV-ORD-/.test(txRef)
  );
}

function isInvoiceTx(tx: Transaction): boolean {
  if (isVtuTransaction(tx) || isShopOrderTx(tx) || isBuyerEscrowRefundTx(tx) || isSellerEscrowRefundTx(tx)) return false;
  const txType = String(tx.type || '').toLowerCase();
  const txCat = String(tx.category || '').toLowerCase();
  const txSvc = String(tx.service || '').toLowerCase();
  return (
    txCat === 'invoices' ||
    txType === 'invoice' ||
    txType === 'invoice_sale' ||
    txSvc.includes('invoice') ||
    Boolean(tx.invoiceNumber) ||
    /^INV-/i.test(String(tx.reference || ''))
  );
}

export const TransactionsScreen: React.FC = () => {
  const {
    transactions,
    goBack,
    navigateTo,
    user,
    fetchUserTransactionsFromSupabase,
    hasMoreTransactions,
    isLoadingMoreTransactions,
    loadMoreTransactions,
  } = useApp();
  const [isRefreshing, setIsRefreshing] = useState(false);

  React.useEffect(() => {
    const targetId =
      user?.id || (typeof window !== 'undefined' && (window as any).appState?.currentUserId);
    if (!targetId) return;
    fetchUserTransactionsFromSupabase(targetId, user?.phoneNumber);
    const onInvoiceUpdated = () => {
      fetchUserTransactionsFromSupabase(targetId, user?.phoneNumber, { force: true });
    };
    window.addEventListener('naznet_invoice_updated', onInvoiceUpdated);
    window.addEventListener('naznet_market_orders_updated', onInvoiceUpdated);

    const channel = supabase
      .channel(`transactions-invoices-live-${targetId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'invoices' },
        () => {
          fetchUserTransactionsFromSupabase(targetId, user?.phoneNumber, { force: true });
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'orders' },
        () => {
          fetchUserTransactionsFromSupabase(targetId, user?.phoneNumber, { force: true });
        }
      )
      .subscribe();

    return () => {
      window.removeEventListener('naznet_invoice_updated', onInvoiceUpdated);
      window.removeEventListener('naznet_market_orders_updated', onInvoiceUpdated);
      supabase.removeChannel(channel);
    };
  }, [user?.id, user?.phoneNumber, fetchUserTransactionsFromSupabase]);

  const handleManualRefresh = async () => {
    const targetId =
      user?.id || (typeof window !== 'undefined' && (window as any).appState?.currentUserId);
    if (!targetId || isRefreshing) return;
    setIsRefreshing(true);
    try {
      await fetchUserTransactionsFromSupabase(targetId, user?.phoneNumber, { force: true });
    } finally {
      setIsRefreshing(false);
    }
  };

  const [activeTab, setActiveTab] = useState<TxFilterTab>('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedTx, setSelectedTx] = useState<Transaction | null>(null);
  const [selectedInvoiceReceipt, setSelectedInvoiceReceipt] = useState<ShopInvoice | null>(null);
  const [selectedInvoiceRole, setSelectedInvoiceRole] = useState<'buyer' | 'seller'>('buyer');
  const [isLoadingInvoiceReceipt, setIsLoadingInvoiceReceipt] = useState(false);
  const [isRefundingRef, setIsRefundingRef] = useState<string | null>(null);
  const [refundStatusMsg, setRefundStatusMsg] = useState<string | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const parseFailedTxDetails = (tx: Transaction) => {
    const details = String(tx.details || '');
    const statusLow = String(tx.status || '').toLowerCase();
    const isFailed =
      statusLow.includes('fail') || statusLow.includes('declin') || statusLow.includes('reject');
    const isRefunded = /refund/i.test(details) || statusLow.includes('refund');
    const phoneMatch = details.match(/\bto\s+(0[789][01]\d{8})\b/i);
    const phone = tx.phone || phoneMatch?.[1] || '';
    const typeMatch = details.match(/\((SME2?|Gifting|Corporate|Data Share|Awoof|CG(?:\s*Lite)?|Data Coupon)\)/i);
    const planType = tx.dataType || typeMatch?.[1] || '';
    const netMatch = String(tx.service || tx.title || details).match(/\b(MTN|Airtel|Glo|9mobile)\b/i);
    const network = tx.network || (netMatch?.[1] as any) || '';
    const reasonMatch = details.match(/FAILED(?:\s*&\s*REFUNDED)?:\s*(.+)$/i);
    let providerResponse =
      (tx.metadata?.providerResponse && String(tx.metadata.providerResponse)) ||
      (reasonMatch ? reasonMatch[1].trim() : '') ||
      (isFailed ? details : '');
    if (isFailed && /timeout|timed\s*out|no\s*response/i.test(providerResponse)) {
      providerResponse = 'No response from provider - Timeout after 30s';
    }
    const lowerResp = providerResponse.toLowerCase();
    const isInvalidPlanError =
      /invalid\s*(data\s*)?plan|data\s*plan\s*id.*invalid|invalid\s*variation|plan.*not\s*found/.test(
        lowerResp
      );
    const isInsufficientBalanceError =
      /insufficient\s*balance|fund\s*your\s*wallet|provider\s*balance\s*low/.test(lowerResp) ||
      /provider\s*balance\s*low/i.test(details);
    const isProviderBalanceLow =
      isFailed && (/provider\s*balance\s*low/i.test(details) || isInsufficientBalanceError);
    const isTimeoutError = /timeout|timed\s*out|no\s*response/.test(lowerResp);
    const isDataTx =
      String(tx.category || '').toLowerCase() === 'data' ||
      String(tx.type || '').toLowerCase() === 'data' ||
      /data/i.test(String(tx.service || tx.title || ''));
    return {
      isFailed,
      isRefunded,
      isProviderBalanceLow,
      phone,
      planType,
      network,
      providerResponse,
      isInvalidPlanError,
      isInsufficientBalanceError,
      isTimeoutError,
      isDataTx,
    };
  };

  const handleRetryFailedDataTx = (tx: Transaction) => {
    const info = parseFailedTxDetails(tx);
    try {
      sessionStorage.setItem(
        'naznet_retry_data_tx',
        JSON.stringify({
          network: info.network || 'MTN',
          planType: info.planType || 'SME',
          phone: info.phone || '',
        })
      );
    } catch {
      // ignore
    }
    setSelectedTx(null);
    navigateTo('buy_data');
  };

  const handleAutoRefundTx = async (tx: Transaction) => {
    if (!tx.reference || isRefundingRef) return;
    setIsRefundingRef(tx.reference);
    setRefundStatusMsg(null);
    try {
      const res = await triggerAutoRefundDataTx(tx.reference);
      setRefundStatusMsg(res.message || (res.success ? 'Refunded to wallet.' : 'Could not refund.'));
      const targetId = user?.id;
      if (res.success && targetId) {
        await fetchUserTransactionsFromSupabase(targetId, user?.phoneNumber, { force: true });
      }
    } finally {
      setIsRefundingRef(null);
    }
  };

  const tabs: TxFilterTab[] = [
    'All',
    'Invoices',
    'Shop Orders',
    'Data',
    'Airtime',
    'Bills',
    'Exam',
    'Transfers',
  ];

  const filteredTransactions = transactions.filter((tx) => {
    const txType = String(tx.type || '').toLowerCase();
    const txCat = String(tx.category || '').toLowerCase();
    const invoiceMatch =
      isInvoiceTx(tx) ||
      ((isBuyerEscrowRefundTx(tx) || isSellerEscrowRefundTx(tx)) &&
        Boolean(tx.invoiceNumber) &&
        !/^INV-ORD-/i.test(String(tx.invoiceNumber || '')));
    const shopOrderMatch =
      isShopOrderTx(tx) ||
      ((isBuyerEscrowRefundTx(tx) || isSellerEscrowRefundTx(tx)) &&
        (Boolean(tx.orderId) || Boolean(tx.orderNumber)));

    if (activeTab === 'Invoices' && !invoiceMatch) return false;
    if (activeTab === 'Shop Orders' && !shopOrderMatch) return false;
    if (activeTab === 'Data' && txCat !== 'data' && txType !== 'data' && !txType.includes('data'))
      return false;
    if (
      activeTab === 'Airtime' &&
      txCat !== 'airtime' &&
      txType !== 'airtime' &&
      !txType.includes('airtime')
    )
      return false;
    if (
      activeTab === 'Bills' &&
      txCat !== 'electricity' &&
      txCat !== 'water' &&
      txType !== 'electricity' &&
      txType !== 'water' &&
      !txType.includes('bill') &&
      !txType.includes('electricity') &&
      !txType.includes('water')
    )
      return false;
    if (
      activeTab === 'Exam' &&
      txCat !== 'exam' &&
      txType !== 'exam' &&
      !txType.includes('exam') &&
      !txType.includes('pin')
    )
      return false;
    if (
      activeTab === 'Transfers' &&
      txCat !== 'bank_transfer' &&
      txCat !== 'transfer' &&
      txCat !== 'withdrawal' &&
      txType !== 'bank_transfer' &&
      txType !== 'bank transfer' &&
      txType !== 'withdrawal' &&
      txType !== 'naznet p2p' &&
      !txType.includes('transfer') &&
      !txType.includes('withdraw') &&
      !txType.includes('p2p') &&
      !txType.includes('received')
    ) {
      return false;
    }

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      return (
        (tx.title && tx.title.toLowerCase().includes(q)) ||
        (tx.details && tx.details.toLowerCase().includes(q)) ||
        (tx.reference && tx.reference.toLowerCase().includes(q)) ||
        (tx.invoiceNumber && tx.invoiceNumber.toLowerCase().includes(q)) ||
        (tx.orderNumber && tx.orderNumber.toLowerCase().includes(q)) ||
        (tx.shopName && tx.shopName.toLowerCase().includes(q)) ||
        (tx.buyerName && tx.buyerName.toLowerCase().includes(q)) ||
        (tx.itemsSummary && tx.itemsSummary.toLowerCase().includes(q)) ||
        (tx.service && tx.service.toLowerCase().includes(q)) ||
        (tx.phone && tx.phone.toLowerCase().includes(q)) ||
        String(tx.amount ?? '').includes(q)
      );
    }
    return true;
  });

  const handleOpenTransaction = async (tx: Transaction) => {
    // STRICT ROUTING: VTU transactions ALWAYS open VTReceipt, NEVER MarketInvoice!
    if (isVtuTransaction(tx)) {
      setRefundStatusMsg(null);
      setSelectedTx(tx);
      return;
    }

    if (isBuyerEscrowRefundTx(tx) || isSellerEscrowRefundTx(tx)) {
      const inferredRole: 'buyer' | 'seller' = isSellerEscrowRefundTx(tx) ? 'seller' : 'buyer';
      const cleanRef = String(tx.orderNumber || tx.invoiceNumber || tx.reference || '')
        .replace(/^REFUND-(SELLER-)?/i, '')
        .replace(/^CANCEL-SELLER-/i, '')
        .replace(/-SELLER$/i, '')
        .trim();

      setIsLoadingInvoiceReceipt(true);
      try {
        let receipt: ShopInvoice | null = null;
        if (tx.invoiceId || (tx.invoiceNumber && !/^INV-ORD-/i.test(tx.invoiceNumber))) {
          receipt = await fetchInvoiceByIdOrNumberFromSupabase({
            invoiceId: tx.invoiceId,
            invoiceNumber: tx.invoiceNumber || cleanRef,
          });
        }
        if (!receipt) {
          receipt = await fetchShopOrderAsInvoiceFromSupabase({
            orderId: tx.orderId || null,
            reference: cleanRef,
            shopId: tx.shopId,
            userId: user?.id ? String(user.id) : null,
            fallbackTx: {
              id: tx.id,
              title: tx.title,
              service: tx.shopName || tx.service,
              details: tx.details,
              amount: tx.amount,
              status: 'CANCELLED',
              reference: cleanRef || tx.reference,
              shopId: tx.shopId,
              shopName: tx.shopName || 'Naznet Market Shop',
              shopLogoUrl: tx.shopLogoUrl,
              buyerName: tx.buyerName || user?.fullName || 'Buyer',
              orderRole: inferredRole,
              timestamp: tx.timestamp,
            },
          });
        }

        const cancelledReceipt: ShopInvoice = receipt
          ? {
              ...receipt,
              invoice_number: receipt.invoice_number || cleanRef || String(tx.reference || 'REFUND'),
              status: 'CANCELLED',
              escrow_status: 'refunded',
              escrow_claimed: false,
              escrow_code: null,
              balance_due: 0,
            }
          : {
              id: String(tx.orderId || tx.id),
              invoice_number: cleanRef || String(tx.reference || 'REFUND'),
              shop_id: tx.shopId || null,
              seller_id: null,
              buyer_id: user?.id ? String(user.id) : null,
              created_by: user?.id ? String(user.id) : null,
              shop_name: tx.shopName || 'Naznet Market Shop',
              shop_phone: '',
              shop_logo_url: tx.shopLogoUrl || null,
              shop_location: 'Naznet Verified Market',
              buyer_name: tx.buyerName || user?.fullName || 'Customer',
              buyer_phone: tx.phone || user?.phoneNumber || '',
              buyer_address: '',
              items: [
                {
                  id: 'refund_item_0',
                  name: tx.itemsSummary || tx.details || 'Cancelled Escrow Order',
                  unit: 'Pcs',
                  qty: 1,
                  rate: tx.amount,
                  total: tx.amount,
                },
              ],
              subtotal: tx.amount,
              discount: 0,
              delivery_type: 'pickup',
              delivery_fee: 0,
              grand_total: tx.amount,
              amount_paid: tx.amount,
              balance_due: 0,
              payment_method: 'escrow',
              status: 'CANCELLED',
              escrow_code: null,
              escrow_status: 'refunded',
              escrow_claimed: false,
              escrow_claimed_at: null,
              created_at: tx.timestamp ? new Date(tx.timestamp).toISOString() : new Date().toISOString(),
            };

        setSelectedInvoiceRole(inferredRole);
        setSelectedInvoiceReceipt(cancelledReceipt);
        return;
      } finally {
        setIsLoadingInvoiceReceipt(false);
      }
    }

    if (isShopOrderTx(tx)) {
      const inferredRole: 'buyer' | 'seller' =
        tx.orderRole ||
        tx.invoiceRole ||
        (tx.isCredit || /-SELLER$/i.test(String(tx.reference || '')) ? 'seller' : 'buyer');

      setIsLoadingInvoiceReceipt(true);
      try {
        const orderReceipt = await fetchShopOrderAsInvoiceFromSupabase({
          orderId: tx.orderId || (tx.invoiceId ? null : String(tx.id)),
          reference: tx.orderNumber || String(tx.reference || '').replace(/-SELLER$/i, ''),
          shopId: tx.shopId,
          userId: user?.id ? String(user.id) : null,
          fallbackTx: {
            id: tx.id,
            title: tx.title,
            service: tx.service,
            details: tx.details,
            amount: tx.amount,
            status: tx.status,
            reference: tx.orderNumber || tx.reference,
            shopId: tx.shopId,
            shopName: tx.shopName || tx.service,
            shopLogoUrl: tx.shopLogoUrl,
            buyerName: tx.buyerName,
            orderRole: inferredRole,
            timestamp: tx.timestamp,
          },
        });
        if (orderReceipt) {
          setSelectedInvoiceRole(inferredRole);
          setSelectedInvoiceReceipt(orderReceipt);
          return;
        }
      } finally {
        setIsLoadingInvoiceReceipt(false);
      }
    }

    if (isInvoiceTx(tx)) {
      const cleanInvNo =
        tx.invoiceNumber || String(tx.reference || '').replace(/-SELLER$/i, '');
      const inferredRole: 'buyer' | 'seller' =
        tx.invoiceRole ||
        (String(tx.type || '').toLowerCase() === 'invoice_sale' ||
        /-SELLER$/i.test(String(tx.reference || ''))
          ? 'seller'
          : 'buyer');

      setIsLoadingInvoiceReceipt(true);
      try {
        const inv = await fetchInvoiceByIdOrNumberFromSupabase({
          invoiceId: tx.invoiceId,
          invoiceNumber: cleanInvNo,
        });
        if (inv) {
          setSelectedInvoiceRole(inferredRole);
          setSelectedInvoiceReceipt(inv);
          return;
        }
      } finally {
        setIsLoadingInvoiceReceipt(false);
      }
    }
    setSelectedTx(tx);
  };

  const getTxIcon = (tx: Transaction) => {
    if (isBuyerEscrowRefundTx(tx)) {
      return <ArrowDownLeft className="w-5 h-5 text-emerald-600" />;
    }
    if (isSellerEscrowRefundTx(tx)) {
      return <Ban className="w-5 h-5 text-slate-500" />;
    }
    if (isInvoiceTx(tx) || isShopOrderTx(tx)) {
      if (tx.shopLogoUrl) {
        return (
          <img
            src={getThumbnailImageUrl(tx.shopLogoUrl, { width: 100, height: 100, resize: 'cover', quality: 60 })}
            alt="Shop"
            loading="lazy"
            decoding="async"
            onError={(e) => handleOptimizedImageError(e.currentTarget, tx.shopLogoUrl)}
            className="w-10 h-10 rounded-full object-cover border-2 border-[#FFD700]"
          />
        );
      }
      if (isShopOrderTx(tx)) {
        return <ShoppingBag className="w-5 h-5 text-[#ff6b00]" />;
      }
      return <FileText className="w-5 h-5 text-[#7C3AED]" />;
    }

    if (isVtuTransaction(tx)) {
      const kind = getVtuDisplayKind(tx);
      switch (kind) {
        case 'AIRTIME':
          return <PhoneCall className="w-5 h-5 text-emerald-600" />;
        case 'CABLE':
          return <Tv className="w-5 h-5 text-indigo-600" />;
        case 'ELECTRICITY':
          return <Zap className="w-5 h-5 text-amber-500" />;
        case 'WATER':
          return <Droplet className="w-5 h-5 text-cyan-500" />;
        case 'EXAM':
          return <GraduationCap className="w-5 h-5 text-[#AF2EBF]" />;
        case 'DATA':
        default:
          return <Smartphone className="w-5 h-5 text-[#AF2EBF]" />;
      }
    }

    const normalized = String(tx.type || '').toLowerCase();
    const svc = String(tx.service || '').toLowerCase();
    if (normalized === 'naznet p2p' && svc.includes('received')) {
      return <ArrowDownLeft className="w-5 h-5 text-emerald-500" />;
    }
    switch (normalized) {
      case 'market':
      case 'shop_order':
        return <ShoppingBag className="w-5 h-5 text-[#ff6b00]" />;
      case 'data':
        return <Smartphone className="w-5 h-5 text-[#AF2EBF]" />;
      case 'airtime':
        return <PhoneCall className="w-5 h-5 text-emerald-600" />;
      case 'cable':
        return <Tv className="w-5 h-5 text-indigo-600" />;
      case 'electricity':
        return <Zap className="w-5 h-5 text-amber-500" />;
      case 'water':
        return <Droplet className="w-5 h-5 text-cyan-500" />;
      case 'exam':
        return <GraduationCap className="w-5 h-5 text-[#AF2EBF]" />;
      case 'deposit':
      case 'escrow_refund':
      case 'shop_withdraw_credit':
      case 'referral_bonus':
        return <ArrowDownLeft className="w-5 h-5 text-emerald-600" />;
      case 'bank_transfer':
      case 'bank transfer':
      case 'withdrawal':
        return <Building2 className="w-5 h-5 text-blue-600" />;
      case 'transfer':
      case 'naznet p2p':
      case 'shop_withdraw':
        return <Send className="w-5 h-5 text-[#AF2EBF]" />;
      default:
        return <CheckCircle2 className="w-5 h-5 text-[#AF2EBF]" />;
    }
  };

  const getTxBg = (tx: Transaction) => {
    if (isBuyerEscrowRefundTx(tx)) {
      return 'bg-emerald-100';
    }
    if (isSellerEscrowRefundTx(tx)) {
      return 'bg-slate-100';
    }
    if (isInvoiceTx(tx)) {
      return tx.shopLogoUrl ? 'bg-transparent' : 'bg-purple-100';
    }
    if (isShopOrderTx(tx)) {
      return tx.shopLogoUrl ? 'bg-transparent' : 'bg-orange-100/80';
    }
    const normalized = String(tx.type || '').toLowerCase();
    const svc = String(tx.service || '').toLowerCase();
    if (normalized === 'naznet p2p' && svc.includes('received')) {
      return 'bg-emerald-100/70';
    }
    switch (normalized) {
      case 'market':
      case 'shop_order':
        return 'bg-orange-100/80';
      case 'data':
        return 'bg-purple-100/70';
      case 'airtime':
        return 'bg-emerald-100/70';
      case 'electricity':
        return 'bg-amber-100/70';
      case 'water':
        return 'bg-cyan-100/70';
      case 'exam':
        return 'bg-purple-100/70';
      case 'deposit':
      case 'escrow_refund':
      case 'shop_withdraw_credit':
      case 'referral_bonus':
        return 'bg-emerald-100';
      case 'bank_transfer':
      case 'bank transfer':
      case 'withdrawal':
        return 'bg-blue-100/70';
      case 'transfer':
      case 'naznet p2p':
      case 'shop_withdraw':
        return 'bg-purple-100/70';
      default:
        return 'bg-slate-100';
    }
  };

  const getStatusBadgeClass = (status: string) => {
    const s = String(status || '').toLowerCase();
    if (
      s.includes('fail') ||
      s.includes('declin') ||
      s.includes('cancel') ||
      s.includes('refund') ||
      s.includes('reject')
    ) {
      return 'text-rose-700 bg-rose-50 border border-rose-200';
    }
    if (s.includes('escrow') || s.includes('pending') || s.includes('approved')) {
      return 'text-amber-800 bg-amber-100 border border-amber-200';
    }
    return 'text-emerald-700 bg-emerald-50 border border-emerald-200';
  };

  return (
    <div className="flex flex-col h-full min-h-[640px] bg-[#F8FAFC] text-slate-800 relative">
      <PhoneStatusBar />

      {/* Header */}
      <div className="flex items-center justify-between px-5 py-3 bg-white border-b border-slate-100">
        <button
          type="button"
          onClick={goBack}
          className="p-1.5 rounded-xl text-slate-700 hover:bg-slate-100 transition cursor-pointer"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <h1 className="text-sm font-black text-slate-900 tracking-tight">Transactions</h1>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={handleManualRefresh}
            disabled={isRefreshing}
            className="p-1.5 rounded-xl text-slate-700 hover:bg-slate-100 transition cursor-pointer disabled:opacity-50"
            aria-label="Refresh transactions"
            title="Refresh"
          >
            <RefreshCw className={`w-4 h-4 ${isRefreshing ? 'animate-spin text-[#AF2EBF]' : ''}`} />
          </button>
          <button
            type="button"
            onClick={() => searchInputRef.current?.focus()}
            className="p-1.5 rounded-xl text-slate-700 hover:bg-slate-100 transition cursor-pointer"
            aria-label="Search or filter transactions"
          >
            <Filter className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Search & Tabs */}
      <div className="bg-white px-4 pb-3 pt-1 border-b border-slate-100 space-y-2.5">
        {/* Search */}
        <div className="relative flex items-center">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5" />
          <input
            ref={searchInputRef}
            type="text"
            placeholder="Search transactions or INV-..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium focus:outline-none focus:border-[#AF2EBF]"
          />
        </div>

        {/* Tabs */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none">
          {tabs.map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setActiveTab(t)}
              className={`px-3.5 py-1.5 rounded-full text-xs font-bold transition whitespace-nowrap cursor-pointer ${
                activeTab === t
                  ? 'bg-[#AF2EBF] text-white shadow-xs'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200/70'
              }`}
            >
              {t}
            </button>
          ))}
        </div>
      </div>

      {/* Transactions List */}
      <div className="flex-1 overflow-y-auto px-4 py-3 space-y-2.5">
        {filteredTransactions.length === 0 ? (
          <div className="text-center py-16 px-6 text-slate-400 text-xs space-y-2">
            <div className="w-12 h-12 rounded-2xl bg-slate-100 flex items-center justify-center mx-auto text-slate-400">
              <CheckCircle2 className="w-6 h-6 text-slate-300" />
            </div>
            <p className="font-bold text-slate-700 text-sm">No transactions yet</p>
            <p className="text-[11px] text-slate-400 max-w-xs mx-auto leading-relaxed">
              Your transaction history, invoices, and order receipts will appear here.
            </p>
          </div>
        ) : (
          filteredTransactions.map((tx) => {
            const isBuyerRefund = isBuyerEscrowRefundTx(tx);
            const isSellerRefund = isSellerEscrowRefundTx(tx);
            const shopTradeFlag = isInvoiceTx(tx) || isShopOrderTx(tx);
            const isCreditFlag = isBuyerRefund
              ? true
              : isSellerRefund
              ? false
              : typeof tx.isCredit === 'boolean'
              ? tx.isCredit
              : [
                  'deposit',
                  'escrow_refund',
                  'shop_withdraw_credit',
                  'shop_escrow_released',
                  'referral_bonus',
                  'invoice_sale',
                ].includes(String(tx.type || '').toLowerCase());
            const showSignedColor = shopTradeFlag || isBuyerRefund || isCreditFlag;
            const amountPrefix = isSellerRefund ? '' : showSignedColor ? (isCreditFlag ? '+' : '-') : '';
            const amountColorClass = isSellerRefund
              ? 'text-slate-500'
              : showSignedColor
              ? isCreditFlag
                ? 'text-emerald-600'
                : 'text-rose-600'
              : 'text-slate-900';
            const displayAmount = isSellerRefund ? 0 : Math.abs(Number(tx.amount || 0));

            return (
              <div
                key={tx.id}
                onClick={() => handleOpenTransaction(tx)}
                className="bg-white rounded-2xl p-3.5 border border-slate-200/70 shadow-xs hover:border-purple-200 transition cursor-pointer flex items-center justify-between gap-2"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${getTxBg(
                      tx
                    )}`}
                  >
                    {getTxIcon(tx)}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <h4 className="text-xs font-bold text-slate-900 leading-tight truncate">
                        {isSellerRefund
                          ? 'Order Cancelled - Escrow Released - No funds received'
                          : isVtuTransaction(tx)
                          ? String(tx.service || tx.title || '').replace(/\s*-\s*Shop Order$/i, '').trim()
                          : tx.title}
                      </h4>
                      {(tx.type || isVtuTransaction(tx)) && (() => {
                        const badgeLabel = isVtuTransaction(tx)
                          ? getVtuDisplayKind(tx)
                          : tx.type === 'electricity'
                          ? 'NEPA'
                          : tx.type;
                        const isVtu = isVtuTransaction(tx);
                        const rawProv = String(
                          tx.providerUsed ||
                            tx.metadata?.provider_used ||
                            tx.provider ||
                            tx.metadata?.provider ||
                            tx.details ||
                            ''
                        ).toLowerCase();
                        const showVtugateBadge = isVtu && rawProv.includes('vtugate');
                        const showPlusOneBadge =
                          isVtu && !showVtugateBadge && (rawProv.includes('plusone') || getVtuDisplayKind(tx) === 'DATA');
                        return (
                          <>
                            <span
                              className={`px-1.5 py-0.2 rounded text-[9px] font-bold uppercase shrink-0 ${
                                isVtu
                                  ? 'bg-purple-100 text-[#7C3AED]'
                                  : 'bg-slate-100 text-slate-600'
                              }`}
                            >
                              {badgeLabel}
                            </span>
                            {showVtugateBadge && (
                              <span className="px-1.5 py-0.2 rounded text-[9px] font-bold shrink-0 bg-blue-100 text-blue-800 border border-blue-200">
                                VTUGate
                              </span>
                            )}
                            {showPlusOneBadge && (
                              <span className="px-1.5 py-0.2 rounded text-[9px] font-bold shrink-0 bg-purple-600 text-white">
                                PlusOneData
                              </span>
                            )}
                          </>
                        );
                      })()}
                    </div>
                    {(() => {
                      const rowFail = parseFailedTxDetails(tx);
                      if (rowFail.isFailed && rowFail.providerResponse) {
                        return (
                          <p
                            className={`text-[10px] font-bold mt-0.5 truncate ${
                              rowFail.isInvalidPlanError
                                ? 'text-rose-600'
                                : rowFail.isInsufficientBalanceError
                                ? 'text-amber-700'
                                : 'text-rose-500'
                            }`}
                          >
                            {rowFail.providerResponse}
                          </p>
                        );
                      }
                      return (
                        <p className="text-[10px] text-slate-500 font-medium mt-0.5 truncate">
                          {tx.details}
                        </p>
                      );
                    })()}
                    <p className="text-[9px] text-slate-400 truncate">
                      {tx.date}
                      {tx.reference ? ` • ID: ${tx.reference}` : ''}
                    </p>
                  </div>
                </div>

                <div className="text-right shrink-0">
                  <div className={`text-xs font-black tabular-nums ${amountColorClass}`}>
                    {amountPrefix}₦{displayAmount.toLocaleString('en-NG')}
                  </div>
                  <div className="flex items-center justify-end gap-1 mt-1 flex-wrap">
                    <span
                      className={`text-[10px] font-bold px-2 py-0.5 rounded-full inline-block ${getStatusBadgeClass(
                        isBuyerRefund ? 'Successful' : tx.status
                      )}`}
                    >
                      {isBuyerRefund
                        ? 'Successful'
                        : parseFailedTxDetails(tx).isProviderBalanceLow
                        ? 'Failed - Provider Balance Low'
                        : tx.status}
                    </span>
                    {(() => {
                      const stLow = String(tx.status || '').toLowerCase();
                      const showRefundedBadge =
                        (stLow.includes('fail') || stLow.includes('refund')) &&
                        /refund/i.test(String(tx.details || '')) &&
                        !isBuyerRefund;
                      if (!showRefundedBadge) return null;
                      return (
                        <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-full inline-block bg-emerald-50 text-emerald-700 border border-emerald-200">
                          Refunded
                        </span>
                      );
                    })()}
                  </div>
                </div>
              </div>
            );
          })
        )}

        {hasMoreTransactions && (
          <div className="pt-2 pb-4 flex justify-center">
            <button
              type="button"
              onClick={loadMoreTransactions}
              disabled={isLoadingMoreTransactions}
              className="px-5 py-2.5 rounded-xl bg-white border border-purple-200 text-[#AF2EBF] font-bold text-xs shadow-xs hover:bg-purple-50 transition flex items-center gap-2 cursor-pointer disabled:opacity-60"
            >
              {isLoadingMoreTransactions ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Loading more...</span>
                </>
              ) : (
                <span>Load More Transactions</span>
              )}
            </button>
          </div>
        )}
      </div>

      {/* Loading overlay when opening Receipt */}
      {isLoadingInvoiceReceipt && (
        <div className="fixed inset-0 z-50 bg-black/35 flex items-center justify-center">
          <div className="bg-white rounded-2xl px-4 py-3 shadow-xl flex items-center gap-2 text-xs font-bold text-slate-800">
            <Loader2 className="w-4 h-4 animate-spin text-[#7C3AED]" />
            <span>Loading Receipt...</span>
          </div>
        </div>
      )}

      {/* Full Invoice Receipt Modal (Shows Escrow Code ONLY to Buyer, NEVER to Seller) */}
      {selectedInvoiceReceipt && (
        <CreateInvoiceModal
          isOpen={Boolean(selectedInvoiceReceipt)}
          onClose={() => {
            setSelectedInvoiceReceipt(null);
            const targetId =
              user?.id ||
              (typeof window !== 'undefined' && (window as any).appState?.currentUserId);
            if (targetId) {
              fetchUserTransactionsFromSupabase(targetId, user?.phoneNumber, { force: true });
            }
          }}
          shop={{
            shopId: selectedInvoiceReceipt.shop_id || '',
            name: selectedInvoiceReceipt.shop_name || 'Naznet Market Shop',
            ownerId: selectedInvoiceReceipt.seller_id || null,
            logoUrl: selectedInvoiceReceipt.shop_logo_url || null,
            phone: selectedInvoiceReceipt.shop_phone || '',
            marketName: selectedInvoiceReceipt.shop_location || '',
          }}
          products={[]}
          currentUserId={user?.id ? String(user.id) : null}
          isOwnerViewing={selectedInvoiceRole === 'seller'}
          initialPreviewInvoice={selectedInvoiceReceipt}
          onNavigateFundWallet={() => navigateTo('fund_wallet')}
        />
      )}

      {/* Dedicated Telecom-Style VT Receipt Modal (DATA / AIRTIME / CABLE / ELECTRICITY / EXAM / WATER) */}
      {selectedTx && isVtuTransaction(selectedTx) && (
        <VTReceipt
          transaction={selectedTx}
          onClose={() => {
            setSelectedTx(null);
            setRefundStatusMsg(null);
          }}
          onRetryPurchase={handleRetryFailedDataTx}
          onAutoRefund={handleAutoRefundTx}
          isRefunding={Boolean(selectedTx.reference && isRefundingRef === selectedTx.reference)}
          refundStatusMsg={refundStatusMsg}
        />
      )}

      {/* Standard Transaction Receipt Modal (non-VTU, non-Market: Deposits / Transfers / Withdrawals) */}
      {selectedTx && !isVtuTransaction(selectedTx) && (() => {
        const failInfo = parseFailedTxDetails(selectedTx);
        return (
          <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
            <div className="bg-white rounded-3xl p-5 w-full max-w-sm shadow-2xl space-y-4">
              <div className="text-center pb-2 border-b border-slate-100">
                <span className="text-[10px] font-bold text-[#AF2EBF] uppercase tracking-wider">
                  {failInfo.isFailed ? 'Failed Transaction Details' : 'Transaction Receipt'}
                </span>
                <h3 className="text-base font-black text-slate-900 mt-1">{selectedTx.service}</h3>
                <p className="text-xl font-black text-[#AF2EBF] mt-1">
                  ₦{selectedTx.amount.toLocaleString('en-NG', { minimumFractionDigits: 2 })}
                </p>
                <div className="flex items-center justify-center gap-1.5 mt-1">
                  <span
                    className={`inline-block text-[10px] font-bold px-2 py-0.5 rounded-full ${getStatusBadgeClass(
                      selectedTx.status
                    )}`}
                  >
                    {failInfo.isProviderBalanceLow ? 'Failed - Provider Balance Low' : selectedTx.status}
                  </span>
                  {failInfo.isFailed && failInfo.isRefunded && (
                    <span className="inline-block text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                      Refunded
                    </span>
                  )}
                </div>
              </div>

              <div className="space-y-2 text-xs">
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">Plan / Service</span>
                  <span className="font-bold text-slate-900 text-right">
                    {selectedTx.service}
                    {failInfo.planType ? ` (${failInfo.planType})` : ''}
                  </span>
                </div>
                {failInfo.phone && (
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-500">Phone</span>
                    <span className="font-mono font-bold text-slate-900">{failInfo.phone}</span>
                  </div>
                )}
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">Amount</span>
                  <span className="font-bold text-slate-900 tabular-nums">
                    ₦{selectedTx.amount.toLocaleString('en-NG', { minimumFractionDigits: 2 })}
                  </span>
                </div>
                {failInfo.isFailed && (
                  <div
                    className={`p-3 rounded-xl border-2 space-y-1 ${
                      failInfo.isInvalidPlanError
                        ? 'bg-rose-100 border-rose-500'
                        : failInfo.isInsufficientBalanceError
                        ? 'bg-amber-50 border-amber-400'
                        : 'bg-rose-50 border-rose-300'
                    }`}
                  >
                    <span
                      className={`block text-[10px] font-black uppercase tracking-wider ${
                        failInfo.isInvalidPlanError
                          ? 'text-rose-800'
                          : failInfo.isInsufficientBalanceError
                          ? 'text-amber-800'
                          : 'text-rose-700'
                      }`}
                    >
                      Provider Message
                      {failInfo.isInvalidPlanError
                        ? ' — Invalid Plan ID'
                        : failInfo.isInsufficientBalanceError
                        ? ' — Provider Balance Low'
                        : failInfo.isTimeoutError
                        ? ' — Timeout'
                        : ''}
                    </span>
                    <p
                      className={`text-xs font-extrabold break-words ${
                        failInfo.isInvalidPlanError
                          ? 'text-rose-700'
                          : failInfo.isInsufficientBalanceError
                          ? 'text-amber-900'
                          : 'text-rose-800'
                      }`}
                    >
                      {failInfo.providerResponse || 'No response from provider - Timeout after 30s'}
                    </p>
                  </div>
                )}
                {!failInfo.isFailed && (
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-500">Details</span>
                    <span className="font-bold text-slate-900 text-right">{selectedTx.details}</span>
                  </div>
                )}
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">Reference</span>
                  <span className="font-mono text-slate-700">{selectedTx.reference}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">Date & Time</span>
                  <span className="font-medium text-slate-700 text-right">{selectedTx.date}</span>
                </div>
                {refundStatusMsg && (
                  <div className="p-2 bg-emerald-50 border border-emerald-200 rounded-xl text-[11px] font-bold text-emerald-800 text-center">
                    {refundStatusMsg}
                  </div>
                )}
                {String(selectedTx.type || '').toLowerCase() === 'withdrawal' &&
                  selectedTx.metadata && (
                    <div className="p-2.5 bg-slate-50 rounded-xl border border-slate-200 space-y-1.5">
                      {selectedTx.metadata.bank_name && (
                        <div className="flex justify-between gap-2">
                          <span className="text-slate-500">Bank Account</span>
                          <span className="font-bold text-slate-800 text-right">
                            {String(selectedTx.metadata.bank_name)} •{' '}
                            {String(selectedTx.metadata.account_number || '')}
                          </span>
                        </div>
                      )}
                      {selectedTx.metadata.account_name && (
                        <div className="flex justify-between gap-2">
                          <span className="text-slate-500">Account Name</span>
                          <span className="font-bold text-slate-800 text-right">
                            {String(selectedTx.metadata.account_name)}
                          </span>
                        </div>
                      )}
                      {selectedTx.metadata.fee_amount != null && (
                        <div className="flex justify-between gap-2">
                          <span className="text-slate-500">Withdrawal Fee</span>
                          <span className="font-bold text-rose-600 tabular-nums">
                            ₦{Number(selectedTx.metadata.fee_amount).toLocaleString('en-NG')}
                          </span>
                        </div>
                      )}
                      {selectedTx.metadata.net_amount != null && (
                        <div className="flex justify-between gap-2 border-t border-slate-200 pt-1">
                          <span className="text-slate-700 font-bold">Amount to Receive</span>
                          <span className="font-black text-emerald-700 tabular-nums">
                            ₦{Number(selectedTx.metadata.net_amount).toLocaleString('en-NG')}
                          </span>
                        </div>
                      )}
                    </div>
                  )}
                {selectedTx.token && (
                  <div className="p-2.5 bg-purple-50 rounded-xl text-center border border-purple-100">
                    <span className="text-[10px] text-purple-700 font-bold block">Token / e-PIN</span>
                    <span className="font-mono font-black text-sm text-[#AF2EBF]">{selectedTx.token}</span>
                  </div>
                )}
              </div>

              <div className="flex flex-col gap-2 pt-2">
                {failInfo.isFailed && failInfo.isDataTx && (
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => handleRetryFailedDataTx(selectedTx)}
                      className="flex-1 py-2.5 bg-[#AF2EBF] text-white rounded-xl text-xs font-bold hover:opacity-90 transition shadow-md shadow-purple-600/30 cursor-pointer flex items-center justify-center gap-1.5"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>Retry Purchase</span>
                    </button>
                    {!failInfo.isRefunded && (
                      <button
                        type="button"
                        disabled={isRefundingRef === selectedTx.reference}
                        onClick={() => handleAutoRefundTx(selectedTx)}
                        className="flex-1 py-2.5 bg-emerald-600 text-white rounded-xl text-xs font-bold hover:bg-emerald-700 transition cursor-pointer disabled:opacity-60"
                      >
                        {isRefundingRef === selectedTx.reference ? 'Refunding...' : 'Auto-Refund'}
                      </button>
                    )}
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setSelectedTx(null);
                    setRefundStatusMsg(null);
                  }}
                  className={`w-full py-2.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                    failInfo.isFailed && failInfo.isDataTx
                      ? 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                      : 'bg-[#AF2EBF] text-white hover:opacity-90 shadow-md shadow-purple-600/30'
                  }`}
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      <BottomNav />
    </div>
  );
};

