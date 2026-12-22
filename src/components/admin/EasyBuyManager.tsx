import React, { useState, useEffect, useRef } from 'react';
import {
  ShoppingBag,
  Plus,
  Edit2,
  Trash2,
  Upload,
  Camera,
  Image as ImageIcon,
  CheckCircle2,
  Clock,
  AlertTriangle,
  X,
  Search,
  DollarSign,
  TrendingUp,
  Package,
  Users,
  FileText,
  Calendar,
  Check,
  Percent,
  RotateCcw,
  Eye,
  Phone,
  MapPin,
  ShieldCheck,
  Printer,
  ChevronLeft,
  ChevronRight,
  Receipt,
  Star,
} from 'lucide-react';
import { compressImageToSmallDataUrl, getThumbnailUrl } from '../../lib/imageOptimization';
import { uploadImageToCloudinary } from '../../lib/cloudinary';
import {
  EasyBuyProduct,
  EasyBuyApplication,
  EasyBuyLoan,
  EasyBuyStaff,
  EasyBuyPayment,
  EasyBuySettings,
  EasyBuyReceiptData,
  MAX_EASYBUY_PRODUCT_IMAGES,
  getEasyBuyProductImages,
  getEasyBuyProductMainImage,
  getEasyBuyStaff,
  saveEasyBuyStaff,
  getEasyBuyPayments,
  saveEasyBuyPayments,
  getEasyBuySettings,
  getProductStarBadge,
  calculateEasyBuyPlan,
} from '../../utils/easyBuyStorage';
import {
  fetchEasyBuyProductsFromDb,
  createEasyBuyProductInDb,
  updateEasyBuyProductInDb,
  deleteEasyBuyProductInDb,
  fetchEasyBuySettingsFromServer,
  fetchEasyBuyUnionsFromServer,
  fetchAdminEasyBuyOrdersFromServer,
  adminReviewEasyBuyApplicationOnServer,
  notifyEasyBuyUserToFundWallet,
  adminEasyBuyOrderActionOnServer,
} from '../../lib/easyBuyApi';
import { ProductStarBadge } from '../easybuy/ProductStarBadge';
import {
  EasyBuyReceiptModal,
  buildEasyBuyReceiptFromRecord,
} from '../easybuy/EasyBuyReceiptModal';
import { EasyBuySettingsPanel } from './EasyBuySettingsPanel';
import { EasyBuyUnionApprovalsPanel } from './EasyBuyUnionApprovalsPanel';

const isAppPending = (status?: string) => status === 'pending' || status === 'pending_admin';

interface EasyBuyManagerProps {
  onNotify?: (msg: string) => void;
}

export const EasyBuyManager: React.FC<EasyBuyManagerProps> = ({ onNotify }) => {
  const [activeTab, setActiveTab] = useState<
    | 'Dashboard'
    | 'Inventory'
    | 'Applications'
    | 'Active EasyBuy'
    | 'Group Buy Approvals'
    | 'EasyBuy Settings'
    | 'Staff'
    | 'Reports'
  >('Dashboard');
  const [settings, setSettings] = useState<EasyBuySettings>(() => getEasyBuySettings());
  const [pendingUnionsCount, setPendingUnionsCount] = useState(0);
  const [deletingProduct, setDeletingProduct] = useState<{ id: string | number; name: string } | null>(null);

  // Storage states (Inventory, Applications & Active Orders loaded strictly live from PocketBase — NO dummy data)
  const [inventory, setInventory] = useState<EasyBuyProduct[]>([]);
  const [inventoryLoading, setInventoryLoading] = useState<boolean>(true);
  const [inventoryError, setInventoryError] = useState<string | null>(null);
  const [savingProduct, setSavingProduct] = useState<boolean>(false);
  const [applications, setApplications] = useState<EasyBuyApplication[]>([]);
  const [loans, setLoans] = useState<EasyBuyLoan[]>([]);
  const [staffList, setStaffList] = useState<EasyBuyStaff[]>(() => getEasyBuyStaff());
  const [payments, setPayments] = useState<EasyBuyPayment[]>(() => getEasyBuyPayments());
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);

  // Search & filter states
  const [inventorySearch, setInventorySearch] = useState('');
  const [selectedCategoryFilter, setSelectedCategoryFilter] = useState('All');
  const [appFilter, setAppFilter] = useState<'all' | 'pending' | 'approved' | 'rejected'>('all');
  const [staffCodeFilter, setStaffCodeFilter] = useState('');

  // Product Add / Edit Modal state
  const [isProductModalOpen, setIsProductModalOpen] = useState(false);
  const [editingProductId, setEditingProductId] = useState<string | number | null>(null);
  const [prodName, setProdName] = useState('');
  const [prodCategory, setProdCategory] = useState<
    'Clothes' | 'Vehicles' | 'Phone/Acce' | 'Electronics' | 'Appliances/Solar' | string
  >('Clothes');
  const [prodMyCost, setProdMyCost] = useState<number | ''>('');
  const [prodSellPrice, setProdSellPrice] = useState<number | ''>('');
  const [prodStock, setProdStock] = useState<number | ''>(5);
  const [prodImages, setProdImages] = useState<string[]>(['']);
  const [prodDescription, setProdDescription] = useState('');
  const [prodError, setProdError] = useState<string | null>(null);
  const [uploadingSlotIndex, setUploadingSlotIndex] = useState<number | null>(null);

  // File input ref for camera / image upload (shared across slots 0..4)
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const activeUploadSlotRef = useRef<number>(0);

  // Application detail modal
  const [selectedAppDetail, setSelectedAppDetail] = useState<EasyBuyApplication | null>(null);

  // Repayment modal
  const [repayingLoan, setRepayingLoan] = useState<EasyBuyLoan | null>(null);
  const [repaymentMethod, setRepaymentMethod] = useState<'cash' | 'transfer' | 'wallet'>('cash');
  const [repaymentNotes, setRepaymentNotes] = useState('');

  // Add staff modal
  const [isStaffModalOpen, setIsStaffModalOpen] = useState(false);
  const [newStaffName, setNewStaffName] = useState('');
  const [newStaffPhone, setNewStaffPhone] = useState('');
  const [newStaffRole, setNewStaffRole] = useState<'collector' | 'admin'>('collector');
  const [newStaffArea, setNewStaffArea] = useState('');
  const [newStaffUsername, setNewStaffUsername] = useState('');
  const [newStaffPassword, setNewStaffPassword] = useState('');

  // Selected Loan detail modal state
  const [selectedLoanDetail, setSelectedLoanDetail] = useState<EasyBuyLoan | null>(null);

  // Reject modal state
  const [rejectingApp, setRejectingApp] = useState<EasyBuyApplication | null>(null);
  const [rejectionReasonInput, setRejectionReasonInput] = useState('Verification incomplete / Requirements not met');

  // EasyBuy Receipt viewer modal
  const [receiptModalData, setReceiptModalData] = useState<EasyBuyReceiptData | null>(null);

  // Admin Approve Result Popup (GREEN Success vs RED Insufficient Fund + Notify User button)
  const [approvePopup, setApprovePopup] = useState<
    | {
        type: 'success';
        message: string;
        userName: string;
        deductedAmount: number;
        receiptData?: EasyBuyReceiptData;
      }
    | {
        type: 'insufficient';
        message: string;
        userName: string;
        required: number;
        currentBalance: number;
        appId: string;
        notifying?: boolean;
        notified?: boolean;
      }
    | null
  >(null);

  const toast = (msg: string) => {
    if (onNotify) onNotify(msg);
  };

  const refreshAdminProductsFromDb = async () => {
    setInventoryLoading(true);
    setInventoryError(null);
    const res = await fetchEasyBuyProductsFromDb({ adminAll: true });
    if (res.ok) {
      setInventory(res.products);
      setInventoryError(null);
    } else {
      setInventoryError(res.error || 'Failed to load easybuy_products from PocketBase.');
    }
    setInventoryLoading(false);
  };

  const refreshAdminEasyBuyLive = async () => {
    const [unionsList, ordersRes, productsRes] = await Promise.all([
      fetchEasyBuyUnionsFromServer({ adminAll: true }),
      fetchAdminEasyBuyOrdersFromServer(),
      fetchEasyBuyProductsFromDb({ adminAll: true }),
    ]);
    setPendingUnionsCount(unionsList.filter((u) => u.status === 'pending_admin').length);
    if (ordersRes.ok) {
      setApplications(ordersRes.applications);
      setLoans(ordersRes.orders);
    }
    if (productsRes.ok) {
      setInventory(productsRes.products);
      setInventoryError(null);
    } else {
      setInventoryError(productsRes.error || 'Failed to load easybuy_products from PocketBase.');
    }
    setInventoryLoading(false);
  };

  const reloadData = () => {
    setStaffList(getEasyBuyStaff());
    setPayments(getEasyBuyPayments());
    setSettings(getEasyBuySettings());
    refreshAdminEasyBuyLive();
  };

  useEffect(() => {
    let mounted = true;
    fetchEasyBuySettingsFromServer().then((fresh) => {
      if (mounted) setSettings(fresh);
    });
    refreshAdminEasyBuyLive();
    const handler = () => reloadData();
    window.addEventListener('naznet_easybuy_updated', handler);
    window.addEventListener('storage', handler);
    return () => {
      mounted = false;
      window.removeEventListener('naznet_easybuy_updated', handler);
      window.removeEventListener('storage', handler);
    };
  }, []);

  // Auto-calculated variables for Product Modal (driven by live Admin EasyBuy Settings)
  const enabledDurations = settings.durations.filter((d) => d.enabled);
  const defaultPreviewWeeks =
    enabledDurations.length > 0 ? enabledDurations[enabledDurations.length - 1].weeks : 12;
  const numCost = typeof prodMyCost === 'number' ? prodMyCost : 0;
  const numSell = typeof prodSellPrice === 'number' ? prodSellPrice : 0;
  const autoProfit = Math.max(0, numSell - numCost);
  const autoPlan = calculateEasyBuyPlan(numSell, defaultPreviewWeeks, settings);
  const autoDownPayment = autoPlan.downPayment;
  const autoWeekly = autoPlan.weeklyPayment;

  // Open modal for Adding new product
  const handleOpenAddProduct = () => {
    setEditingProductId(null);
    setProdName('');
    setProdCategory('Clothes');
    setProdMyCost('');
    setProdSellPrice('');
    setProdStock(5);
    setProdImages(['']);
    setProdDescription('');
    setProdError(null);
    setUploadingSlotIndex(null);
    setIsProductModalOpen(true);
  };

  // Open modal for Editing existing product
  const handleOpenEditProduct = (prod: EasyBuyProduct) => {
    setEditingProductId(prod.id);
    setProdName(prod.name);
    setProdCategory(prod.category);
    setProdMyCost(prod.myCost);
    setProdSellPrice(prod.sellPrice);
    setProdStock(prod.stock);
    const existingImages = getEasyBuyProductImages(prod);
    setProdImages(existingImages.length > 0 ? existingImages : ['']);
    setProdDescription(prod.description || '');
    setProdError(null);
    setUploadingSlotIndex(null);
    setIsProductModalOpen(true);
  };

  const handleTriggerSlotUpload = (slotIndex: number) => {
    activeUploadSlotRef.current = slotIndex;
    fileInputRef.current?.click();
  };

  // Handle Image File Upload for a specific slot (Cloudinary + compressed fallback)
  const handleImageFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    const targetIndex = activeUploadSlotRef.current;
    if (file) {
      setProdError(null);
      setUploadingSlotIndex(targetIndex);
      try {
        let uploadedUrl = '';
        try {
          uploadedUrl = await uploadImageToCloudinary(file, { folder: 'naznet/easybuy' });
        } catch {
          uploadedUrl = await compressImageToSmallDataUrl(file);
        }
        setProdImages((prev) => {
          const next = [...prev];
          while (next.length <= targetIndex) next.push('');
          next[targetIndex] = uploadedUrl;
          return next.slice(0, MAX_EASYBUY_PRODUCT_IMAGES);
        });
        setProdError(null);
        toast(`Image ${targetIndex + 1} uploaded successfully`);
      } catch {
        setProdError('Failed to process image. Please try another photo.');
      } finally {
        setUploadingSlotIndex(null);
        e.target.value = '';
      }
    }
  };

  const handleUpdateImageSlot = (index: number, value: string) => {
    setProdImages((prev) => prev.map((img, i) => (i === index ? value : img)));
  };

  const handleAddImageSlot = () => {
    setProdImages((prev) =>
      prev.length >= MAX_EASYBUY_PRODUCT_IMAGES ? prev : [...prev, '']
    );
  };

  const handleRemoveImageSlot = (index: number) => {
    setProdImages((prev) => {
      if (prev.length <= 1) return [''];
      return prev.filter((_, i) => i !== index);
    });
  };

  const handleSetMainImage = (index: number) => {
    if (index <= 0) return;
    setProdImages((prev) => {
      if (index >= prev.length) return prev;
      const chosen = prev[index];
      const rest = prev.filter((_, i) => i !== index);
      return [chosen, ...rest];
    });
    toast('Updated Main Image');
  };

  const handleMoveImageSlot = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    setProdImages((prev) => {
      if (target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      const temp = next[index];
      next[index] = next[target];
      next[target] = temp;
      return next;
    });
  };

  // Save product (Add or Edit) -> Strictly persists to PocketBase `easybuy_products` FIRST
  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingProduct) return;
    setProdError(null);

    if (!prodName.trim()) {
      setProdError('Product Name is required');
      return;
    }
    if (!prodMyCost || Number(prodMyCost) <= 0) {
      setProdError('Please enter a valid Buying Cost');
      return;
    }
    if (!prodSellPrice || Number(prodSellPrice) <= Number(prodMyCost)) {
      setProdError('Selling Price must be higher than Buying Cost to generate profit');
      return;
    }
    if (prodStock === '' || Number(prodStock) < 0) {
      setProdError('Please enter a valid Stock quantity');
      return;
    }

    const cleanedImages = prodImages
      .map((u) => u.trim())
      .filter(Boolean)
      .slice(0, MAX_EASYBUY_PRODUCT_IMAGES);

    if (cleanedImages.length === 0) {
      setProdError('At least 1 product image is required (upload a file or paste a URL)');
      return;
    }

    const computedStar = getProductStarBadge(Number(prodSellPrice), settings).requiredStars;
    setSavingProduct(true);

    if (editingProductId !== null) {
      const res = await updateEasyBuyProductInDb(editingProductId, {
        name: prodName.trim(),
        category: prodCategory,
        buying_cost: Number(prodMyCost),
        selling_price: Number(prodSellPrice),
        stock_quantity: Number(prodStock),
        description: prodDescription.trim(),
        images: cleanedImages,
        star_required: computedStar,
      });
      setSavingProduct(false);
      if (!res.ok || !res.product) {
        const msg = res.error || 'DB Save Failed: Could not update product in PocketBase.';
        console.error('[EasyBuy Admin] Update failed:', msg);
        setProdError(msg);
        return;
      }
      setInventory((prev) =>
        prev.map((item) => (String(item.id) === String(editingProductId) ? res.product! : item))
      );
      toast(`Product updated in PocketBase (${cleanedImages.length} ${cleanedImages.length === 1 ? 'photo' : 'photos'})`);
      setIsProductModalOpen(false);
    } else {
      const res = await createEasyBuyProductInDb({
        name: prodName.trim(),
        category: prodCategory,
        buying_cost: Number(prodMyCost),
        selling_price: Number(prodSellPrice),
        stock_quantity: Number(prodStock),
        description: prodDescription.trim(),
        images: cleanedImages,
        status: 'active',
        is_visible: true,
        star_required: computedStar,
      });
      setSavingProduct(false);
      if (!res.ok || !res.product) {
        const msg = res.error || 'DB Save Failed: Could not create product in PocketBase.';
        console.error('[EasyBuy Admin] Create failed:', msg);
        setProdError(msg);
        return;
      }
      console.log('[EasyBuy Admin] Product saved permanently to PocketBase ID:', res.product.id);
      setInventory((prev) => [res.product!, ...prev.filter((p) => String(p.id) !== String(res.product!.id))]);
      toast(`Saved "${res.product.name}" to PocketBase DB (ID: ${res.product.id})`);
      setIsProductModalOpen(false);
    }
  };

  // Request Delete product (opens inline confirmation modal)
  const handleDeleteProduct = (id: string | number, name: string) => {
    setDeletingProduct({ id, name });
  };

  const confirmDeleteProduct = async () => {
    if (!deletingProduct) return;
    const target = deletingProduct;
    const res = await deleteEasyBuyProductInDb(target.id);
    if (!res.ok) {
      toast(res.error || 'DB Delete Failed');
      return;
    }
    setInventory((prev) => prev.filter((p) => String(p.id) !== String(target.id)));
    toast(`Deleted "${target.name}" from PocketBase`);
    setDeletingProduct(null);
  };

  // Approve Application -> Checks LIVE Main Balance, deducts First Deposit NOW, creates Active Order & decrements stock in DB
  const handleApproveApplication = async (app: EasyBuyApplication) => {
    if (actionBusyId) return;
    setActionBusyId(app.id);
    const res = await adminReviewEasyBuyApplicationOnServer(app.id, 'approve');
    setActionBusyId(null);
    if (res.success) {
      const matchedProd = inventory.find(
        (prod) => String(prod.id) === String(app.productId) || prod.name === app.productName
      );
      if (matchedProd) {
        await updateEasyBuyProductInDb(matchedProd.id, {
          stock_quantity: Math.max(0, (Number(matchedProd.stock) || 0) - 1),
        });
      }
      reloadData();
      const deducted = res.deductedAmount ?? (app.downPaymentAmount ?? app.downAmount);
      const successMessage =
        res.message ||
        `SUCCESSFUL - ₦${deducted.toLocaleString()} First Deposit deducted from ${app.customerName} EasyBuy Balance (Monnify). EasyBuy order is now ACTIVE.`;
      const generatedReceipt =
        res.receiptData ||
        (res.order ? buildEasyBuyReceiptFromRecord(res.order) : buildEasyBuyReceiptFromRecord(res.application || app));
      setApprovePopup({
        type: 'success',
        message: successMessage,
        userName: app.customerName,
        deductedAmount: deducted,
        receiptData: generatedReceipt,
      });
      toast(successMessage);
      if (selectedAppDetail?.id === app.id) {
        setSelectedAppDetail(null);
      }
    } else if (res.code === 'INSUFFICIENT_FUND') {
      const reqAmt = res.required ?? (app.downPaymentAmount ?? app.downAmount);
      const curBal = res.currentBalance ?? 0;
      const uName = res.userName || app.customerName;
      setApprovePopup({
        type: 'insufficient',
        message:
          res.message ||
          `INSUFFICIENT FUND - Cannot Approve. User ${uName} has only ₦${curBal.toLocaleString()} in EasyBuy Balance (Monnify), needs ₦${reqAmt.toLocaleString()} for First Deposit. Ask user to transfer to their Monnify EasyBuy account first.`,
        userName: uName,
        required: reqAmt,
        currentBalance: curBal,
        appId: res.appId || app.id,
      });
    } else {
      toast(res.message || 'Could not approve application.');
    }
  };

  const handleNotifyUserToFund = async () => {
    if (!approvePopup || approvePopup.type !== 'insufficient' || approvePopup.notifying) return;
    setApprovePopup({ ...approvePopup, notifying: true });
    const res = await notifyEasyBuyUserToFundWallet(approvePopup.appId);
    if (res.success) {
      setApprovePopup((prev) =>
        prev && prev.type === 'insufficient'
          ? { ...prev, notifying: false, notified: true }
          : prev
      );
      toast(res.message || 'User notified to Fund Wallet.');
    } else {
      setApprovePopup((prev) =>
        prev && prev.type === 'insufficient' ? { ...prev, notifying: false } : prev
      );
      toast(res.message || 'Failed to notify user.');
    }
  };

  // Open Reject Dialog
  const handleOpenReject = (app: EasyBuyApplication) => {
    setRejectingApp(app);
    setRejectionReasonInput('Verification incomplete / Requirements not met');
  };

  // Confirm Reject Application -> Automatically refunds First Deposit to Customer Main Balance
  const handleConfirmReject = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!rejectingApp || actionBusyId) return;
    setActionBusyId(rejectingApp.id);
    const res = await adminReviewEasyBuyApplicationOnServer(
      rejectingApp.id,
      'reject',
      rejectionReasonInput
    );
    setActionBusyId(null);
    if (res.success) {
      reloadData();
      toast(
        res.message ||
          `Application ${rejectingApp.appCode || rejectingApp.id} rejected & refunded`
      );
      if (selectedAppDetail?.id === rejectingApp.id) {
        setSelectedAppDetail(null);
      }
      setRejectingApp(null);
    } else {
      toast(res.message || 'Could not reject application.');
    }
  };

  // Toggle Overdue status on an active EasyBuy order in PocketBase (+₦1,000 penalty when marked overdue)
  const handleToggleOverdue = async (loan: EasyBuyLoan) => {
    const res = await adminEasyBuyOrderActionOnServer(loan.id, 'toggle_overdue');
    if (res.success) {
      reloadData();
      toast(res.message || 'Updated EasyBuy order status.');
    } else {
      toast(res.message || 'Could not update overdue status.');
    }
  };

  // Submit Admin Payment Recording in PocketBase
  const handleRecordRepaymentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!repayingLoan) return;
    const res = await adminEasyBuyOrderActionOnServer(repayingLoan.id, 'record_payment');
    if (!res.success) {
      toast(res.message || 'Failed to record payment.');
      return;
    }

    const newPaidWeeks = res.order?.paidWeeks ?? repayingLoan.paidWeeks + 1;
    const newPayment: EasyBuyPayment = {
      id: `PMT-${Date.now().toString().slice(-6)}`,
      loanId: repayingLoan.orderCode || repayingLoan.id,
      customerName: repayingLoan.customerName,
      customerPhone: repayingLoan.customerPhone,
      weekNumber: newPaidWeeks,
      amount: repayingLoan.weeklyAmount,
      method: repaymentMethod,
      date: new Date().toISOString().split('T')[0],
      reference: `REF-EB-${Date.now().toString().slice(-8)}`,
      notes: repaymentNotes || `Week ${newPaidWeeks} installment recorded by Admin`,
    };
    const currentPayments = getEasyBuyPayments();
    saveEasyBuyPayments([newPayment, ...currentPayments]);
    setPayments([newPayment, ...currentPayments]);

    reloadData();
    toast(res.message || `Recorded ₦${repayingLoan.weeklyAmount.toLocaleString()} payment!`);
    setRepayingLoan(null);
    setRepaymentNotes('');
  };

  // Add EasyBuy Staff
  const handleAddStaffSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newStaffName.trim() || !newStaffPhone.trim() || !newStaffUsername.trim()) {
      toast('Please fill all required staff fields');
      return;
    }

    const currentStaff = getEasyBuyStaff();
    const newStaff: EasyBuyStaff = {
      id: `STF-${String(currentStaff.length + 1).padStart(2, '0')}`,
      name: newStaffName.trim(),
      phone: newStaffPhone.trim(),
      role: newStaffRole,
      area: newStaffArea.trim() || 'General Field Zone',
      username: newStaffUsername.trim().toLowerCase(),
      password: newStaffPassword,
      active: true,
      createdAt: new Date().toISOString().split('T')[0],
    };

    saveEasyBuyStaff([...currentStaff, newStaff]);
    setStaffList([...currentStaff, newStaff]);
    toast(`Staff member ${newStaff.name} added`);
    setIsStaffModalOpen(false);
    setNewStaffName('');
    setNewStaffPhone('');
    setNewStaffArea('');
    setNewStaffUsername('');
  };

  // Calculations for Dashboard & Reports
  const totalStockCount = inventory.reduce((s, p) => s + Number(p.stock || 0), 0);
  const totalInventoryCost = inventory.reduce((s, p) => s + Number(p.myCost || 0) * Number(p.stock || 0), 0);
  const totalInventorySell = inventory.reduce((s, p) => s + Number(p.sellPrice || 0) * Number(p.stock || 0), 0);
  const totalProjectedProfit = totalInventorySell - totalInventoryCost;
  const activeLoansCount = loans.filter((l) => l.status === 'active' || l.status === 'overdue').length;
  const pendingAppsCount = applications.filter((a) => isAppPending(a.status)).length;
  const totalCollectedMoney = payments.reduce((s, p) => s + Number(p.amount || 0), 0);
  const totalOutstandingMoney = loans.reduce((s, l) => s + Number(l.remainingAmount || 0), 0);

  // Filtered inventory list
  const filteredProducts = inventory.filter((p) => {
    const matchCat = selectedCategoryFilter === 'All' || p.category?.toLowerCase() === selectedCategoryFilter.toLowerCase();
    const matchSearch =
      !inventorySearch.trim() ||
      p.name.toLowerCase().includes(inventorySearch.toLowerCase()) ||
      p.category?.toLowerCase().includes(inventorySearch.toLowerCase());
    return matchCat && matchSearch;
  });

  return (
    <div className="space-y-6">
      {/* Top Banner & Header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 bg-[#140b2b] border border-purple-800/60 p-5 rounded-3xl shadow-xl">
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-2xl bg-gradient-to-tr from-purple-600 to-indigo-600 flex items-center justify-center text-white shadow-lg shadow-purple-900/40">
            <ShoppingBag className="w-6 h-6" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-black text-white tracking-tight">Naznet EasyBuy Manager</h1>
              <span className="text-[10px] bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 font-black px-2 py-0.5 rounded-full uppercase tracking-wider">
                Live Module
              </span>
            </div>
            <p className="text-xs text-purple-300 mt-0.5">
              Personal EasyBuy &amp; Group Buy • {settings.downPercent}% Down •{' '}
              {enabledDurations.map((d) => `${d.weeks}w`).join(' / ')} Plans • Star Goods Credit
            </p>
          </div>
        </div>

        {/* Quick Add Product Button */}
        <button
          onClick={handleOpenAddProduct}
          className="px-4 py-2.5 rounded-2xl bg-gradient-to-r from-[#AF2EBF] to-[#7B57FF] text-white text-xs font-black shadow-lg shadow-purple-900/40 hover:brightness-110 active:scale-95 transition flex items-center gap-2"
        >
          <Plus className="w-4 h-4" />
          <span>Add New Product</span>
        </button>
      </div>

      {/* Top Tabs including Group Buy Approvals & EasyBuy Settings */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1 border-b border-slate-800 scrollbar-none">
        {(
          [
            'Dashboard',
            'Inventory',
            'Applications',
            'Active EasyBuy',
            'Group Buy Approvals',
            'EasyBuy Settings',
            'Staff',
            'Reports',
          ] as const
        ).map((tab) => {
          const isActive = activeTab === tab;
          let badge: number | null = null;
          if (tab === 'Applications') badge = pendingAppsCount;
          if (tab === 'Active EasyBuy') badge = activeLoansCount;
          if (tab === 'Group Buy Approvals') badge = pendingUnionsCount;

          return (
            <button
              key={tab}
              onClick={() => setActiveTab(tab)}
              className={`px-4 py-2.5 rounded-2xl text-xs font-black whitespace-nowrap transition flex items-center gap-2 ${
                isActive
                  ? 'bg-[#AF2EBF] text-white shadow-md shadow-purple-900/30'
                  : 'bg-slate-900/80 text-slate-400 hover:text-white hover:bg-slate-800'
              }`}
            >
              <span>{tab}</span>
              {badge !== null && badge > 0 && (
                <span className="px-1.5 py-0.2 rounded-full text-[10px] font-black bg-rose-500 text-white">
                  {badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* ================= TAB 1: DASHBOARD ================= */}
      {activeTab === 'Dashboard' && (
        <div className="space-y-6">
          {/* Key Metrics Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-5 shadow-sm">
              <span className="text-xs text-slate-400 font-semibold block mb-1">Total Inventory Value (Cost)</span>
              <p className="text-2xl font-black text-white">₦{totalInventoryCost.toLocaleString()}</p>
              <div className="flex items-center justify-between text-[11px] text-purple-400 mt-3 pt-2 border-t border-slate-800">
                <span>{inventory.length} Product Models</span>
                <span>{totalStockCount} Units in Stock</span>
              </div>
            </div>

            <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-5 shadow-sm">
              <span className="text-xs text-slate-400 font-semibold block mb-1">Projected Total Profit</span>
              <p className="text-2xl font-black text-emerald-400">₦{totalProjectedProfit.toLocaleString()}</p>
              <div className="flex items-center justify-between text-[11px] text-emerald-400/80 mt-3 pt-2 border-t border-slate-800">
                <span>Expected Revenue:</span>
                <span className="font-bold text-white">₦{totalInventorySell.toLocaleString()}</span>
              </div>
            </div>

            <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-5 shadow-sm">
              <span className="text-xs text-slate-400 font-semibold block mb-1">Active EasyBuy &amp; Payments</span>
              <p className="text-2xl font-black text-amber-400">{activeLoansCount}</p>
              <div className="flex items-center justify-between text-[11px] text-slate-400 mt-3 pt-2 border-t border-slate-800">
                <span>Total Collected:</span>
                <span className="font-bold text-emerald-400">₦{totalCollectedMoney.toLocaleString()}</span>
              </div>
            </div>

            <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-5 shadow-sm">
              <span className="text-xs text-slate-400 font-semibold block mb-1">Pending KYC Applications</span>
              <p className="text-2xl font-black text-purple-400">{pendingAppsCount}</p>
              <div className="flex items-center justify-between text-[11px] text-purple-300 mt-3 pt-2 border-t border-slate-800">
                <span>Outstanding Balance:</span>
                <span className="font-bold text-white">₦{totalOutstandingMoney.toLocaleString()}</span>
              </div>
            </div>
          </div>

          {/* Quick Actions & Pending Applications */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Pending Applications List */}
            <div className="lg:col-span-2 bg-slate-900/90 border border-slate-800 rounded-3xl p-5">
              <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-2">
                  <FileText className="w-5 h-5 text-purple-400" />
                  <h3 className="text-sm font-black text-white">Pending EasyBuy Applications</h3>
                </div>
                <button
                  onClick={() => setActiveTab('Applications')}
                  className="text-xs font-bold text-purple-400 hover:text-purple-300"
                >
                  View All ({applications.length}) →
                </button>
              </div>

              {applications.filter((a) => isAppPending(a.status)).length === 0 ? (
                <div className="p-8 text-center bg-slate-950/50 rounded-2xl border border-slate-800/80">
                  <CheckCircle2 className="w-8 h-8 text-emerald-400 mx-auto mb-2 opacity-60" />
                  <p className="text-xs font-bold text-slate-300">No pending applications</p>
                  <p className="text-[11px] text-slate-500 mt-0.5">All customer requests have been processed.</p>
                </div>
              ) : (
                <div className="space-y-3">
                  {applications
                    .filter((a) => isAppPending(a.status))
                    .slice(0, 4)
                    .map((app) => (
                      <div
                        key={app.id}
                        className="p-3.5 bg-slate-950/80 rounded-2xl border border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="flex items-center gap-3">
                          {app.face_photo_url ? (
                            <img
                              src={app.face_photo_url}
                              alt={app.customerName}
                              loading="lazy"
                              decoding="async"
                              className="w-12 h-12 rounded-full object-cover border-2 border-emerald-400/70 shrink-0"
                            />
                          ) : (
                            <img
                              src={getThumbnailUrl(app.productImage)}
                              alt={app.productName}
                              loading="lazy"
                              decoding="async"
                              className="w-12 h-12 rounded-xl object-cover border border-purple-500/20 shrink-0"
                            />
                          )}
                          <div>
                            <p className="text-xs font-bold text-white">{app.customerName}</p>
                            <p className="text-[11px] text-slate-400">
                              {app.customerPhone} • {app.productName}
                            </p>
                            <div className="flex items-center gap-2 mt-1 text-[10px] flex-wrap">
                              <span className="text-purple-300 font-bold">
                                {app.downPercent ?? settings.downPercent}% Down: ₦{(app.downPaymentAmount ?? app.downAmount).toLocaleString()}
                              </span>
                              <span className="text-emerald-400 font-bold">
                                Weekly: ₦{app.weeklyAmount.toLocaleString()}
                              </span>
                              {app.staff_code && (
                                <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 font-mono font-bold">
                                  Staff: {app.staff_name || 'Staff'} ({app.staff_code})
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            onClick={() => setSelectedAppDetail(app)}
                            className="px-2.5 py-1.5 rounded-xl bg-slate-800 text-slate-300 hover:text-white text-xs font-bold"
                          >
                            Details
                          </button>
                          <button
                            onClick={() => handleApproveApplication(app)}
                            className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black"
                          >
                            Approve
                          </button>
                          <button
                            onClick={() => handleOpenReject(app)}
                            className="px-2.5 py-1.5 rounded-xl bg-rose-600/20 text-rose-300 hover:bg-rose-600 hover:text-white text-xs font-bold"
                          >
                            Reject
                          </button>
                        </div>
                      </div>
                    ))}
                </div>
              )}
            </div>

            {/* Field Repayments Feed */}
            <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-5">
              <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-2">
                  <DollarSign className="w-5 h-5 text-emerald-400" />
                  <h3 className="text-sm font-black text-white">Recent Collections</h3>
                </div>
                <span className="text-[10px] font-bold text-slate-400">{payments.length} records</span>
              </div>

              {payments.length === 0 ? (
                <div className="p-8 text-center bg-slate-950/50 rounded-2xl border border-slate-800/80">
                  <p className="text-xs text-slate-400">No payment entries recorded yet.</p>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {payments.slice(0, 5).map((pmt) => (
                    <div
                      key={pmt.id}
                      className="p-3 bg-slate-950/80 rounded-2xl border border-slate-800/80 flex items-center justify-between text-xs"
                    >
                      <div>
                        <p className="font-bold text-white">{pmt.customerName}</p>
                        <p className="text-[10px] text-slate-400">
                          Week {pmt.weekNumber} • {pmt.method.toUpperCase()} • {pmt.date}
                        </p>
                      </div>
                      <span className="font-black text-emerald-400">+₦{pmt.amount.toLocaleString()}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ================= TAB 2: INVENTORY (Main User Focus) ================= */}
      {activeTab === 'Inventory' && (
        <div className="space-y-4">
          {/* Controls: Search, Category Filters, and Add Button */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 bg-slate-900/90 border border-slate-800 p-4 rounded-3xl">
            <div className="flex items-center gap-2 flex-1 max-w-md">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={inventorySearch}
                  onChange={(e) => setInventorySearch(e.target.value)}
                  placeholder="Search product name, category..."
                  className="w-full bg-slate-950 border border-slate-800 rounded-2xl pl-10 pr-4 py-2 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-purple-500"
                />
              </div>

              {/* Category selector */}
              <select
                value={selectedCategoryFilter}
                onChange={(e) => setSelectedCategoryFilter(e.target.value)}
                className="bg-slate-950 border border-slate-800 rounded-2xl px-3 py-2 text-xs text-slate-300 focus:outline-none focus:border-purple-500"
              >
                <option value="All">All Categories</option>
                <option value="Clothes">Clothes</option>
                <option value="Vehicles">Vehicles</option>
                <option value="Phone/Acce">Phone/Acce</option>
                <option value="Electronics">Electronics</option>
                <option value="Appliances/Solar">Appliances/Solar</option>
              </select>
            </div>

            <button
              onClick={handleOpenAddProduct}
              className="px-4 py-2 rounded-2xl bg-gradient-to-r from-[#AF2EBF] to-[#7B57FF] text-white text-xs font-black shadow-md hover:brightness-110 active:scale-95 transition flex items-center justify-center gap-1.5 shrink-0"
            >
              <Plus className="w-4 h-4" />
              <span>Add New Product</span>
            </button>
          </div>

          {/* Quick Category Filter Pills */}
          <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none py-1">
            {(['All', 'Clothes', 'Vehicles', 'Phone/Acce', 'Electronics', 'Appliances/Solar'] as const).map((cat) => (
              <button
                key={cat}
                onClick={() => setSelectedCategoryFilter(cat)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition ${
                  selectedCategoryFilter === cat
                    ? 'bg-[#AF2EBF] text-white shadow-xs'
                    : 'bg-slate-900/90 text-slate-400 hover:text-white hover:bg-slate-800 border border-slate-800'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          {/* PocketBase DB Error Banner */}
          {inventoryError && (
            <div className="p-4 rounded-2xl bg-rose-950/80 border border-rose-500/50 text-rose-200 text-xs flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
                <span>{inventoryError}</span>
              </div>
              <button
                type="button"
                onClick={refreshAdminProductsFromDb}
                className="px-3 py-1.5 rounded-xl bg-rose-700 hover:bg-rose-600 text-white text-[11px] font-bold shrink-0 cursor-pointer"
              >
                Retry DB Load
              </button>
            </div>
          )}

          {/* Inventory Table */}
          <div className="bg-slate-900/90 border border-slate-800 rounded-3xl overflow-hidden shadow-xl">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-950/80 border-b border-slate-800 text-slate-400 font-bold uppercase tracking-wider text-[10px]">
                    <th className="p-4">Thumbnail</th>
                    <th className="p-4">Product Name & Category</th>
                    <th className="p-4">My Buying Cost</th>
                    <th className="p-4">Selling Price</th>
                    <th className="p-4">Profit / Unit</th>
                    <th className="p-4">{settings.downPercent}% Down / Wkly</th>
                    <th className="p-4">Stock</th>
                    <th className="p-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {inventoryLoading && inventory.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="p-10 text-center text-slate-400">
                        Loading EasyBuy products from PocketBase...
                      </td>
                    </tr>
                  ) : filteredProducts.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="p-10 text-center space-y-2">
                        <Package className="w-8 h-8 text-slate-600 mx-auto" />
                        <p className="text-xs font-bold text-slate-300">
                          {inventory.length === 0
                            ? 'No products in DB'
                            : 'No products match your search or category filter'}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {inventory.length === 0
                            ? 'Click "Add New Product" to save your first EasyBuy item permanently to PocketBase.'
                            : 'Clear your filter or add a new product.'}
                        </p>
                      </td>
                    </tr>
                  ) : (
                    filteredProducts.map((p) => {
                      const profit = Math.max(0, p.sellPrice - p.myCost);
                      const plan = calculateEasyBuyPlan(p.sellPrice, defaultPreviewWeeks, settings);
                      const isOutOfStock = p.stock <= 0;
                      const isHidden = p.isVisible === false || (p.status && p.status !== 'active');

                      const productImages = getEasyBuyProductImages(p);
                      const mainImg = getEasyBuyProductMainImage(p);

                      return (
                        <tr key={p.id} className="hover:bg-slate-800/40 transition">
                          <td className="p-4">
                            <div className="relative w-12 h-12">
                              <img
                                src={getThumbnailUrl(mainImg)}
                                alt={p.name}
                                loading="lazy"
                                decoding="async"
                                className="w-12 h-12 rounded-xl object-cover bg-slate-950 border border-slate-700"
                                onError={(e) => {
                                  (e.target as HTMLImageElement).src =
                                    'https://images.unsplash.com/photo-1558981403-c5f9899a28bc?w=700&auto=format&fit=crop&q=80';
                                }}
                              />
                              {productImages.length > 1 && (
                                <span className="absolute -bottom-1 -right-1 px-1 py-0.5 rounded bg-purple-700 border border-purple-400/60 text-[8px] font-black text-white leading-none flex items-center gap-0.5 shadow">
                                  <Camera className="w-2.5 h-2.5" />
                                  {productImages.length}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="p-4 space-y-1">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <p className="font-bold text-white text-xs">{p.name}</p>
                              {isHidden && (
                                <span className="text-[9px] font-black uppercase px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/40">
                                  Hidden
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="text-[10px] font-semibold text-purple-400 bg-purple-950/60 px-2 py-0.5 rounded-md border border-purple-800/50">
                                {p.category}
                              </span>
                              <ProductStarBadge price={p.sellPrice} settings={settings} compact />
                            </div>
                          </td>
                          <td className="p-4 font-mono text-slate-300">₦{p.myCost.toLocaleString()}</td>
                          <td className="p-4 font-mono font-bold text-white">₦{p.sellPrice.toLocaleString()}</td>
                          <td className="p-4 font-mono font-bold text-emerald-400">+₦{profit.toLocaleString()}</td>
                          <td className="p-4 text-[11px]">
                            <span className="text-purple-300 font-bold block">
                              Down: ₦{plan.downPayment.toLocaleString()}
                            </span>
                            <span className="text-emerald-400 font-bold">
                              ₦{plan.weeklyPayment.toLocaleString()}/wk ({plan.weeks}w)
                            </span>
                          </td>
                          <td className="p-4">
                            <span
                              className={`px-2.5 py-1 rounded-full text-[10px] font-black uppercase ${
                                isOutOfStock
                                  ? 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
                                  : p.stock <= 3
                                  ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                                  : 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                              }`}
                            >
                              {isOutOfStock ? 'Out of Stock' : `${p.stock} in Stock`}
                            </span>
                          </td>
                          <td className="p-4 text-right">
                            <div className="flex items-center justify-end gap-2">
                              <button
                                onClick={() => handleOpenEditProduct(p)}
                                className="p-1.5 rounded-xl bg-slate-800 text-slate-300 hover:text-white hover:bg-slate-700 transition"
                                title="Edit Product"
                              >
                                <Edit2 className="w-4 h-4" />
                              </button>
                              <button
                                onClick={() => handleDeleteProduct(p.id, p.name)}
                                className="p-1.5 rounded-xl bg-rose-950 text-rose-400 hover:text-rose-200 hover:bg-rose-900 transition"
                                title="Delete Product"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ================= TAB 3: APPLICATIONS ================= */}
      {activeTab === 'Applications' && (
        <div className="space-y-4">
          {/* Status Filters + Staff Code Search */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-900/90 border border-slate-800 p-3 rounded-2xl">
            <div className="flex items-center gap-2 flex-wrap">
              {(['all', 'pending', 'approved', 'rejected'] as const).map((filter) => (
                <button
                  key={filter}
                  onClick={() => setAppFilter(filter)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold uppercase tracking-wider transition ${
                    appFilter === filter
                      ? 'bg-[#AF2EBF] text-white shadow-xs'
                      : 'text-slate-400 hover:text-white hover:bg-slate-800'
                  }`}
                >
                  {filter} (
                  {filter === 'all'
                    ? applications.length
                    : filter === 'pending'
                    ? applications.filter((a) => isAppPending(a.status)).length
                    : applications.filter((a) => a.status === filter).length}
                  )
                </button>
              ))}
            </div>

            <div className="relative w-full sm:w-72">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={staffCodeFilter}
                onChange={(e) => setStaffCodeFilter(e.target.value)}
                placeholder="Filter by Staff Code (e.g. EB-COL-008)..."
                className="w-full bg-slate-950 border border-slate-800 rounded-xl pl-9 pr-8 py-1.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500"
              />
              {staffCodeFilter && (
                <button
                  type="button"
                  onClick={() => setStaffCodeFilter('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
                  aria-label="Clear Staff Code filter"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* Applications Table */}
          <div className="bg-slate-900/90 border border-slate-800 rounded-3xl overflow-hidden shadow-xl">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-950/80 border-b border-slate-800 text-slate-400 font-bold uppercase tracking-wider text-[10px]">
                    <th className="p-4">App ID</th>
                    <th className="p-4">Customer Details</th>
                    <th className="p-4">Handling Staff</th>
                    <th className="p-4">Product Requested</th>
                    <th className="p-4">Financials (First Deposit)</th>
                    <th className="p-4">Guarantor</th>
                    <th className="p-4">Status</th>
                    <th className="p-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {applications
                    .filter((a) =>
                      appFilter === 'all'
                        ? true
                        : appFilter === 'pending'
                        ? isAppPending(a.status)
                        : a.status === appFilter
                    )
                    .filter((a) => {
                      const q = staffCodeFilter.trim().toLowerCase();
                      if (!q) return true;
                      return (
                        String(a.staff_code || '').toLowerCase().includes(q) ||
                        String(a.staff_name || '').toLowerCase().includes(q) ||
                        String(a.staff_role || '').toLowerCase().includes(q) ||
                        String(a.customerName || '').toLowerCase().includes(q)
                      );
                    })
                    .map((app) => (
                      <tr key={app.id} className="hover:bg-slate-800/40 transition">
                        <td className="p-4 font-mono font-bold text-slate-300">
                          {app.appCode || app.id}
                        </td>
                        <td className="p-4">
                          <div className="flex items-center gap-2.5">
                            {app.face_photo_url && (
                              <img
                                src={app.face_photo_url}
                                alt={app.customerName}
                                loading="lazy"
                                decoding="async"
                                onClick={() => setSelectedAppDetail(app)}
                                className="w-10 h-10 rounded-full object-cover border-2 border-emerald-400/70 shrink-0 cursor-pointer"
                                title="View Customer Face Photo & KYC"
                              />
                            )}
                            <div className="min-w-0">
                              <p className="font-bold text-white">
                                {app.customerName}{' '}
                                {(app.userUID || app.customerUid) && (
                                  <span className="text-[10px] font-mono text-amber-300">
                                    ({app.userUID || app.customerUid})
                                  </span>
                                )}
                              </p>
                              <p className="text-[11px] text-slate-400">
                                {app.customerPhone} • NIN: {app.nin}
                              </p>
                              <p className="text-[10px] text-slate-500 truncate max-w-xs">{app.homeAddress}</p>
                            </div>
                          </div>
                        </td>
                        <td className="p-4">
                          {app.staff_code ? (
                            <div className="p-2 rounded-xl bg-emerald-950/50 border border-emerald-500/35 space-y-0.5 max-w-[200px]">
                              <p className="font-bold text-emerald-200 text-[11px] truncate">
                                {app.staff_name || 'EasyBuy Staff'}
                              </p>
                              <p className="font-mono text-[10px] font-black text-amber-300">
                                {app.staff_code}
                              </p>
                              <p className="text-[9.5px] text-slate-300 truncate">
                                {app.staff_role || 'EasyBuy Staff'}
                                {app.staff_phone ? ` • ${app.staff_phone}` : ''}
                              </p>
                            </div>
                          ) : (
                            <span className="text-[10px] text-slate-500 italic">Not assigned</span>
                          )}
                        </td>
                        <td className="p-4">
                          <div className="flex items-center gap-2">
                            <img
                              src={getThumbnailUrl(app.productImage)}
                              alt={app.productName}
                              loading="lazy"
                              decoding="async"
                              className="w-8 h-8 rounded-lg object-cover"
                            />
                            <div>
                              <p className="font-bold text-white text-xs">{app.productName}</p>
                              <div className="flex items-center gap-1.5 flex-wrap mt-0.5">
                                <span className="text-[10px] text-slate-400">
                                  ₦{app.sellPrice.toLocaleString()}
                                </span>
                                {app.loanType === 'union' && (
                                  <span className="text-[9px] font-black px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/40">
                                    Union: {app.unionName || 'Group'}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="p-4">
                          <span className="text-purple-300 font-bold block">
                            First Deposit ({app.downPercent ?? settings.downPercent}%): ₦
                            {(app.downPaymentAmount ?? app.downAmount).toLocaleString()}
                            {app.downPaymentPaid ? (
                              <span className="ml-1 text-[9px] px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-black">
                                PAID
                              </span>
                            ) : isAppPending(app.status) ? (
                              <span className="ml-1 text-[9px] px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 font-black">
                                NOT DEDUCTED
                              </span>
                            ) : null}
                          </span>
                          <span className="text-emerald-400 font-bold">
                            ₦{app.weeklyAmount.toLocaleString()}/wk × {app.weeksDuration || 4} wks
                          </span>
                        </td>
                        <td className="p-4">
                          <p className="font-bold text-slate-300">{app.guarantorName}</p>
                          <p className="text-[10px] text-slate-400">{app.guarantorPhone}</p>
                        </td>
                        <td className="p-4">
                          <span
                            className={`px-2.5 py-1 rounded-full text-[10px] font-black uppercase ${
                              app.status === 'approved'
                                ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                                : app.status === 'rejected'
                                ? 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
                                : 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                            }`}
                          >
                            {isAppPending(app.status) ? 'PENDING ADMIN' : app.status}
                          </span>
                          {app.status === 'rejected' && app.refunded && (
                            <span className="block text-[9px] text-emerald-300 font-bold mt-1">
                              Refunded to EasyBuy Balance
                            </span>
                          )}
                        </td>
                        <td className="p-4 text-right">
                          <div className="flex items-center justify-end gap-2">
                            <button
                              onClick={() => setSelectedAppDetail(app)}
                              className="px-2.5 py-1 rounded-xl bg-slate-800 text-slate-300 hover:text-white text-[11px] font-bold"
                            >
                              Details
                            </button>
                            {app.status === 'approved' && (
                              <button
                                onClick={() => setReceiptModalData(buildEasyBuyReceiptFromRecord(app))}
                                className="px-2.5 py-1 rounded-xl bg-[#2e0a4f] border border-[#FFD700]/60 text-[#FFD700] hover:bg-[#451175] text-[11px] font-black inline-flex items-center gap-1"
                              >
                                <Receipt className="w-3 h-3" />
                                <span>Receipt</span>
                              </button>
                            )}
                            {isAppPending(app.status) && (
                              <>
                                <button
                                  disabled={actionBusyId === app.id}
                                  onClick={() => handleApproveApplication(app)}
                                  className="px-2.5 py-1 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-[11px] font-black"
                                >
                                  Approve
                                </button>
                                <button
                                  disabled={actionBusyId === app.id}
                                  onClick={() => handleOpenReject(app)}
                                  className="px-2.5 py-1 rounded-xl bg-rose-600/30 text-rose-300 hover:bg-rose-600 hover:text-white disabled:opacity-50 text-[11px] font-bold"
                                >
                                  {app.downPaymentPaid ? 'Reject & Refund' : 'Reject'}
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ================= TAB 4: ACTIVE EASYBUY ================= */}
      {activeTab === 'Active EasyBuy' && (
        <div className="space-y-4">
          {/* Staff Code Search Filter for Active EasyBuy */}
          <div className="flex items-center justify-between gap-3 bg-slate-900/90 border border-slate-800 p-3 rounded-2xl flex-wrap">
            <span className="text-xs font-bold text-slate-300">
              Active &amp; Completed EasyBuy Orders ({loans.length})
            </span>
            <div className="relative w-full sm:w-72">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={staffCodeFilter}
                onChange={(e) => setStaffCodeFilter(e.target.value)}
                placeholder="Filter orders by Staff Code (e.g. EB-COL-008)..."
                className="w-full bg-slate-950 border border-slate-800 rounded-xl pl-9 pr-8 py-1.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500"
              />
              {staffCodeFilter && (
                <button
                  type="button"
                  onClick={() => setStaffCodeFilter('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
                  aria-label="Clear Staff Code filter"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          <div className="bg-slate-900/90 border border-slate-800 rounded-3xl overflow-hidden shadow-xl">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-950/80 border-b border-slate-800 text-slate-400 font-bold uppercase tracking-wider text-[10px]">
                    <th className="p-4">Order ID</th>
                    <th className="p-4">Customer</th>
                    <th className="p-4">Handling Staff</th>
                    <th className="p-4">Product</th>
                    <th className="p-4">Payment Progress</th>
                    <th className="p-4">Remaining Balance</th>
                    <th className="p-4">Next Due</th>
                    <th className="p-4">Status</th>
                    <th className="p-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {loans.filter((loan) => {
                    const q = staffCodeFilter.trim().toLowerCase();
                    if (!q) return true;
                    return (
                      String(loan.staff_code || '').toLowerCase().includes(q) ||
                      String(loan.staff_name || '').toLowerCase().includes(q) ||
                      String(loan.staff_role || '').toLowerCase().includes(q) ||
                      String(loan.customerName || '').toLowerCase().includes(q)
                    );
                  }).length === 0 ? (
                    <tr>
                      <td colSpan={9} className="p-8 text-center text-slate-500">
                        {staffCodeFilter
                          ? `No EasyBuy orders found for "${staffCodeFilter}".`
                          : 'No active EasyBuy orders found. Approve an application to activate an order.'}
                      </td>
                    </tr>
                  ) : (
                    loans
                      .filter((loan) => {
                        const q = staffCodeFilter.trim().toLowerCase();
                        if (!q) return true;
                        return (
                          String(loan.staff_code || '').toLowerCase().includes(q) ||
                          String(loan.staff_name || '').toLowerCase().includes(q) ||
                          String(loan.staff_role || '').toLowerCase().includes(q) ||
                          String(loan.customerName || '').toLowerCase().includes(q)
                        );
                      })
                      .map((loan) => (
                      <tr key={loan.id} className="hover:bg-slate-800/40 transition">
                        <td className="p-4 font-mono font-bold text-slate-300">{loan.id}</td>
                        <td className="p-4">
                          <div className="flex items-center gap-2">
                            {loan.face_photo_url && (
                              <img
                                src={loan.face_photo_url}
                                alt={loan.customerName}
                                className="w-8 h-8 rounded-full object-cover border border-emerald-400/70 shrink-0"
                              />
                            )}
                            <div>
                              <p className="font-bold text-white">{loan.customerName}</p>
                              <p className="text-[11px] text-slate-400">{loan.customerPhone}</p>
                            </div>
                          </div>
                        </td>
                        <td className="p-4">
                          {loan.staff_code ? (
                            <div className="space-y-0.5">
                              <p className="font-bold text-emerald-200 text-[11px]">
                                {loan.staff_name || 'EasyBuy Staff'}
                              </p>
                              <p className="font-mono text-[10px] font-black text-amber-300">
                                {loan.staff_code}
                              </p>
                              {loan.staff_role && (
                                <p className="text-[9.5px] text-slate-400">{loan.staff_role}</p>
                              )}
                            </div>
                          ) : (
                            <span className="text-[10px] text-slate-500 italic">—</span>
                          )}
                        </td>
                        <td className="p-4">
                          <p className="font-bold text-white">{loan.productName}</p>
                          <span className="text-[10px] text-purple-300">
                            ₦{loan.weeklyAmount.toLocaleString()}/wk
                          </span>
                        </td>
                        <td className="p-4">
                          <div className="flex items-center gap-2">
                            <div className="w-24 bg-slate-800 rounded-full h-2 overflow-hidden">
                              <div
                                className="bg-emerald-500 h-full rounded-full"
                                style={{ width: `${(loan.paidWeeks / loan.totalWeeks) * 100}%` }}
                              />
                            </div>
                            <span className="font-bold text-white">
                              {loan.paidWeeks}/{loan.totalWeeks} wks
                            </span>
                          </div>
                        </td>
                        <td className="p-4 font-mono font-black text-rose-300">
                          ₦{loan.remainingAmount.toLocaleString()}
                        </td>
                        <td className="p-4 font-bold text-amber-300">{loan.nextDue}</td>
                        <td className="p-4">
                          <span
                            className={`px-2.5 py-1 rounded-full text-[10px] font-black uppercase ${
                              loan.status === 'completed'
                                ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                                : loan.status === 'overdue'
                                ? 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
                                : 'bg-purple-500/20 text-purple-300 border border-purple-500/40'
                            }`}
                          >
                            {loan.status}
                          </span>
                        </td>
                        <td className="p-4 text-right">
                          <div className="flex items-center justify-end gap-1.5 flex-wrap">
                            {loan.status !== 'completed' && (
                              <button
                                onClick={() => setRepayingLoan(loan)}
                                className="px-2.5 py-1 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 text-white font-bold text-[11px] hover:brightness-110 active:scale-95 transition"
                              >
                                Confirm Payment
                              </button>
                            )}
                            <button
                              onClick={() => setSelectedLoanDetail(loan)}
                              className="px-2.5 py-1 rounded-xl bg-slate-800 text-slate-300 hover:text-white text-[11px] font-bold transition"
                            >
                              View Details
                            </button>
                            <button
                              onClick={() => setReceiptModalData(buildEasyBuyReceiptFromRecord(loan))}
                              className="px-2.5 py-1 rounded-xl bg-[#2e0a4f] border border-[#FFD700]/60 text-[#FFD700] hover:bg-[#451175] text-[11px] font-black transition inline-flex items-center gap-1"
                            >
                              <Receipt className="w-3 h-3" />
                              <span>Receipt</span>
                            </button>
                            {loan.status !== 'completed' && (
                              <button
                                onClick={() => handleToggleOverdue(loan)}
                                className={`px-2.5 py-1 rounded-xl text-[11px] font-bold transition ${
                                  loan.status === 'overdue'
                                    ? 'bg-amber-600/30 text-amber-300 hover:bg-amber-600 hover:text-white'
                                    : 'bg-rose-950/70 text-rose-300 hover:bg-rose-900 border border-rose-800/60'
                                }`}
                              >
                                {loan.status === 'overdue' ? 'Clear Overdue' : 'Mark Overdue'}
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ================= TAB: GROUP BUY APPROVALS ================= */}
      {activeTab === 'Group Buy Approvals' && (
        <EasyBuyUnionApprovalsPanel
          onNotify={toast}
          onPendingCountChange={setPendingUnionsCount}
        />
      )}

      {/* ================= TAB: EASYBUY SETTINGS ================= */}
      {activeTab === 'EasyBuy Settings' && <EasyBuySettingsPanel onNotify={toast} />}

      {/* ================= TAB 5: STAFF ================= */}
      {activeTab === 'Staff' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between bg-slate-900/90 border border-slate-800 p-4 rounded-3xl">
            <div>
              <h2 className="text-sm font-black text-white">EasyBuy Field Staff & Collectors</h2>
              <p className="text-xs text-slate-400">Personnel managing product delivery and weekly payment collection</p>
            </div>
            <button
              onClick={() => setIsStaffModalOpen(true)}
              className="px-4 py-2 rounded-2xl bg-[#AF2EBF] text-white text-xs font-black hover:brightness-110 transition flex items-center gap-1.5"
            >
              <Plus className="w-4 h-4" />
              <span>Add Staff / Collector</span>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {staffList.map((stf) => (
              <div
                key={stf.id}
                className="bg-slate-900/90 border border-slate-800 rounded-3xl p-5 flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-center justify-between mb-3">
                    <span className="text-[10px] font-mono text-slate-400 font-bold">{stf.id}</span>
                    <span
                      className={`text-[9px] font-black uppercase px-2 py-0.5 rounded-full ${
                        stf.role === 'admin'
                          ? 'bg-purple-500/20 text-purple-300 border border-purple-500/40'
                          : 'bg-blue-500/20 text-blue-300 border border-blue-500/40'
                      }`}
                    >
                      {stf.role}
                    </span>
                  </div>
                  <h3 className="text-sm font-bold text-white">{stf.name}</h3>
                  <p className="text-xs text-slate-400 mt-0.5 flex items-center gap-1.5">
                    <Phone className="w-3.5 h-3.5 text-purple-400" />
                    <span>{stf.phone}</span>
                  </p>
                  <p className="text-xs text-slate-400 mt-1 flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5 text-emerald-400" />
                    <span>{stf.area}</span>
                  </p>
                </div>

                <div className="mt-4 pt-3 border-t border-slate-800 flex items-center justify-between text-xs">
                  <span className="text-[10px] text-slate-500">User: {stf.username}</span>
                  <span className="text-[10px] font-bold text-emerald-400">• Active</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ================= TAB 6: REPORTS ================= */}
      {activeTab === 'Reports' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-5">
              <span className="text-xs text-slate-400 font-bold block mb-1">Total Collections to Date</span>
              <p className="text-2xl font-black text-emerald-400">₦{totalCollectedMoney.toLocaleString()}</p>
              <p className="text-[11px] text-slate-500 mt-2">Across all active &amp; completed EasyBuy orders</p>
            </div>
            <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-5">
              <span className="text-xs text-slate-400 font-bold block mb-1">Current Capital in Market</span>
              <p className="text-2xl font-black text-amber-400">₦{totalOutstandingMoney.toLocaleString()}</p>
              <p className="text-[11px] text-slate-500 mt-2">Remaining goods payments from users</p>
            </div>
            <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-5">
              <span className="text-xs text-slate-400 font-bold block mb-1">Total Stock Asset Value</span>
              <p className="text-2xl font-black text-purple-400">₦{totalInventoryCost.toLocaleString()}</p>
              <p className="text-[11px] text-slate-500 mt-2">Warehouse & showroom physical inventory</p>
            </div>
          </div>

          <div className="p-6 bg-slate-900/90 border border-slate-800 rounded-3xl flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-white">Export EasyBuy Summary Report</h3>
              <p className="text-xs text-slate-400">Generate full printable financial audit for inventory and EasyBuy orders</p>
            </div>
            <button
              onClick={() => window.print()}
              className="px-4 py-2 rounded-2xl bg-slate-800 hover:bg-slate-700 text-white text-xs font-bold flex items-center gap-2 transition"
            >
              <Printer className="w-4 h-4" />
              <span>Print / Save PDF</span>
            </button>
          </div>
        </div>
      )}

      {/* ================= MODAL: ADD / EDIT PRODUCT ================= */}
      {isProductModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-200">
          <div className="bg-[#120822] border border-purple-700/60 rounded-3xl w-full max-w-xl max-h-[92vh] flex flex-col overflow-hidden shadow-2xl">
            {/* Modal Header */}
            <div className="px-6 py-4 bg-[#190b30] border-b border-purple-800/60 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-purple-600/30 border border-purple-500/40 flex items-center justify-center text-purple-300">
                  <Package className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-black text-white">
                    {editingProductId ? 'Edit EasyBuy Product' : 'Add New EasyBuy Product'}
                  </h3>
                  <p className="text-[10px] text-purple-300">Set cost, selling price and upload product photo</p>
                </div>
              </div>
              <button
                onClick={() => setIsProductModalOpen(false)}
                className="w-8 h-8 rounded-full bg-slate-800 flex items-center justify-center text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Modal Form */}
            <form onSubmit={handleSaveProduct} className="p-6 overflow-y-auto space-y-4 scrollbar-none">
              {/* Product Name */}
              <div className="space-y-1">
                <label className="text-xs font-bold text-slate-300">Product Name *</label>
                <input
                  type="text"
                  value={prodName}
                  onChange={(e) => setProdName(e.target.value)}
                  placeholder="e.g. Keke Napep TVS King Deluxe, Itel P40, Generator 3KVA"
                  className="w-full bg-slate-950 border border-slate-800 rounded-2xl px-3.5 py-2.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-purple-500"
                />
              </div>

              {/* Category & Stock */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-300">Category *</label>
                  <select
                    value={prodCategory}
                    onChange={(e) => setProdCategory(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-800 rounded-2xl px-3.5 py-2.5 text-xs text-white focus:outline-none focus:border-purple-500"
                  >
                    <option value="Clothes">Clothes</option>
                    <option value="Vehicles">Vehicles</option>
                    <option value="Phone/Acce">Phone/Acce</option>
                    <option value="Electronics">Electronics</option>
                    <option value="Appliances/Solar">Appliances/Solar</option>
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-300">Stock Quantity *</label>
                  <input
                    type="number"
                    min="0"
                    value={prodStock}
                    onChange={(e) => setProdStock(e.target.value === '' ? '' : Number(e.target.value))}
                    placeholder="e.g. 5"
                    className="w-full bg-slate-950 border border-slate-800 rounded-2xl px-3.5 py-2.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-purple-500"
                  />
                </div>
              </div>

              {/* Cost & Selling Price */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-300">My Buying Cost (₦) *</label>
                  <input
                    type="number"
                    min="0"
                    value={prodMyCost}
                    onChange={(e) => setProdMyCost(e.target.value === '' ? '' : Number(e.target.value))}
                    placeholder="e.g. 900000"
                    className="w-full bg-slate-950 border border-slate-800 rounded-2xl px-3.5 py-2.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-purple-500"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-300">Selling Price (₦) *</label>
                  <input
                    type="number"
                    min="0"
                    value={prodSellPrice}
                    onChange={(e) => setProdSellPrice(e.target.value === '' ? '' : Number(e.target.value))}
                    placeholder="e.g. 1350000"
                    className="w-full bg-slate-950 border border-slate-800 rounded-2xl px-3.5 py-2.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-purple-500"
                  />
                </div>
              </div>

              {/* LIVE AUTO-CALCULATED BOX (Profit, Down, Weekly, Required Star Badge) */}
              <div className="bg-slate-950 rounded-2xl p-4 border border-purple-800/50 space-y-2.5">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="text-[10px] font-black uppercase text-purple-300 tracking-wider block">
                    ⚡ Auto Calculations (Live Preview)
                  </span>
                  {numSell > 0 && <ProductStarBadge price={numSell} settings={settings} compact />}
                </div>
                <div className="grid grid-cols-3 gap-2 text-xs">
                  <div className="p-2.5 rounded-xl bg-emerald-950/40 border border-emerald-500/30">
                    <span className="text-[10px] text-emerald-400 font-bold block">Profit / Unit</span>
                    <span className="text-sm font-black text-emerald-300">
                      ₦{autoProfit.toLocaleString()}
                    </span>
                  </div>
                  <div className="p-2.5 rounded-xl bg-purple-950/40 border border-purple-500/30">
                    <span className="text-[10px] text-purple-300 font-bold block">
                      {settings.downPercent}% Down Payment
                    </span>
                    <span className="text-sm font-black text-purple-200">
                      ₦{autoDownPayment.toLocaleString()}
                    </span>
                  </div>
                  <div className="p-2.5 rounded-xl bg-blue-950/40 border border-blue-500/30">
                    <span className="text-[10px] text-blue-300 font-bold block">
                      Weekly ({defaultPreviewWeeks} wks)
                    </span>
                    <span className="text-sm font-black text-blue-200">
                      ₦{autoWeekly.toLocaleString()}
                    </span>
                  </div>
                </div>
              </div>

              {/* Multi-Image Uploader: Up to 5 Product Images (Main + 4 Gallery Photos) */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-bold text-slate-300">
                    Product Images (Up to {MAX_EASYBUY_PRODUCT_IMAGES}) *
                  </label>
                  <span className="text-[10px] font-bold text-purple-300 bg-purple-950/70 border border-purple-700/50 px-2 py-0.5 rounded-full">
                    {prodImages.filter((u) => u.trim()).length} / {MAX_EASYBUY_PRODUCT_IMAGES} Added
                  </span>
                </div>

                {/* Single hidden file input triggered per slot */}
                <input
                  type="file"
                  ref={fileInputRef}
                  accept="image/*"
                  onChange={handleImageFileUpload}
                  className="hidden"
                />

                <div className="space-y-2">
                  {prodImages.map((imgUrl, idx) => {
                    const isMain = idx === 0;
                    const isSlotUploading = uploadingSlotIndex === idx;
                    const hasUrl = Boolean(imgUrl.trim());
                    return (
                      <div
                        key={idx}
                        className={`p-2.5 rounded-2xl border space-y-2 ${
                          isMain
                            ? 'bg-purple-950/30 border-purple-600/60'
                            : 'bg-slate-950/90 border-slate-800'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <div className="flex items-center gap-1.5">
                            <span
                              className={`text-[10px] font-black px-2 py-0.5 rounded-lg flex items-center gap-1 ${
                                isMain
                                  ? 'bg-amber-500/20 text-amber-300 border border-amber-400/40'
                                  : 'bg-slate-800 text-slate-300'
                              }`}
                            >
                              {isMain && <Star className="w-2.5 h-2.5 fill-amber-400 text-amber-400" />}
                              <span>
                                {isMain ? 'Image 1 - Main Image *' : `Image ${idx + 1}`}
                              </span>
                            </span>
                          </div>

                          <div className="flex items-center gap-1">
                            {/* Reorder arrows */}
                            {prodImages.length > 1 && (
                              <>
                                <button
                                  type="button"
                                  disabled={idx === 0}
                                  onClick={() => handleMoveImageSlot(idx, -1)}
                                  title="Move left / earlier"
                                  className="w-6 h-6 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-35 text-slate-200 flex items-center justify-center transition cursor-pointer"
                                >
                                  <ChevronLeft className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  disabled={idx === prodImages.length - 1}
                                  onClick={() => handleMoveImageSlot(idx, 1)}
                                  title="Move right / later"
                                  className="w-6 h-6 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-35 text-slate-200 flex items-center justify-center transition cursor-pointer"
                                >
                                  <ChevronRight className="w-3.5 h-3.5" />
                                </button>
                              </>
                            )}

                            {/* Set as Main button (for slots 2..5) */}
                            {!isMain && hasUrl && (
                              <button
                                type="button"
                                onClick={() => handleSetMainImage(idx)}
                                className="px-2 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 text-amber-300 text-[10px] font-bold transition cursor-pointer"
                              >
                                Set as Main
                              </button>
                            )}

                            {/* Remove / Clear button */}
                            <button
                              type="button"
                              onClick={() => handleRemoveImageSlot(idx)}
                              className="px-2 py-1 rounded-lg bg-rose-950/70 hover:bg-rose-900/80 border border-rose-500/40 text-rose-300 text-[10px] font-bold transition cursor-pointer"
                            >
                              {prodImages.length === 1 ? 'Clear' : 'Remove'}
                            </button>
                          </div>
                        </div>

                        <div className="flex items-center gap-2">
                          {/* Mini Thumbnail Preview */}
                          {hasUrl ? (
                            <img
                              src={getThumbnailUrl(imgUrl)}
                              alt={`Slot ${idx + 1}`}
                              loading="lazy"
                              decoding="async"
                              className="w-10 h-10 rounded-xl object-cover bg-slate-900 border border-slate-700 shrink-0"
                            />
                          ) : (
                            <div className="w-10 h-10 rounded-xl bg-slate-900 border border-dashed border-slate-700 flex items-center justify-center text-slate-500 shrink-0">
                              <ImageIcon className="w-4 h-4" />
                            </div>
                          )}

                          <button
                            type="button"
                            disabled={uploadingSlotIndex !== null}
                            onClick={() => handleTriggerSlotUpload(idx)}
                            className="px-3 py-2 bg-purple-900/50 border border-purple-700/60 rounded-xl text-purple-200 hover:text-white hover:bg-purple-800 text-[11px] font-bold flex items-center gap-1.5 shrink-0 transition disabled:opacity-60 cursor-pointer"
                          >
                            <Camera className="w-3.5 h-3.5 text-purple-300" />
                            <span>{isSlotUploading ? 'Uploading...' : 'Upload'}</span>
                          </button>

                          <input
                            type="url"
                            value={imgUrl}
                            onChange={(e) => handleUpdateImageSlot(idx, e.target.value)}
                            placeholder="Or paste image URL (https://...)"
                            className="flex-1 min-w-0 bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-purple-500"
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Add Another Image Button (Max 5) */}
                <button
                  type="button"
                  disabled={prodImages.length >= MAX_EASYBUY_PRODUCT_IMAGES}
                  onClick={handleAddImageSlot}
                  className={`w-full py-2.5 rounded-2xl border text-xs font-bold flex items-center justify-center gap-1.5 transition ${
                    prodImages.length >= MAX_EASYBUY_PRODUCT_IMAGES
                      ? 'bg-slate-900/70 border-slate-800 text-slate-500 cursor-not-allowed'
                      : 'bg-purple-950/50 hover:bg-purple-900/60 border-dashed border-purple-600/70 text-purple-200 cursor-pointer'
                  }`}
                >
                  <Plus className="w-4 h-4" />
                  <span>
                    {prodImages.length >= MAX_EASYBUY_PRODUCT_IMAGES
                      ? 'Max 5 images reached'
                      : `Add Another Image (${prodImages.length}/${MAX_EASYBUY_PRODUCT_IMAGES})`}
                  </span>
                </button>

                {/* Live Preview Thumbnails Row */}
                {prodImages.some((u) => u.trim()) && (
                  <div className="p-3 bg-slate-950 rounded-2xl border border-slate-800 space-y-2">
                    <div className="flex items-center justify-between">
                      <p className="text-[11px] font-bold text-white">
                        Gallery Live Preview ({prodImages.filter((u) => u.trim()).length})
                      </p>
                      <span className="text-[10px] text-slate-400">
                        Photo #1 is shown on EasyBuy cards
                      </span>
                    </div>
                    <div className="flex items-center gap-2 overflow-x-auto pb-0.5 scrollbar-none">
                      {prodImages.map((url, idx) => {
                        if (!url.trim()) return null;
                        return (
                          <div
                            key={`prev-${idx}`}
                            className={`relative w-14 h-14 rounded-xl overflow-hidden shrink-0 border-2 ${
                              idx === 0 ? 'border-amber-400' : 'border-slate-700'
                            }`}
                          >
                            <img
                              src={getThumbnailUrl(url)}
                              alt={`Preview ${idx + 1}`}
                              loading="lazy"
                              decoding="async"
                              className="w-full h-full object-cover"
                            />
                            <span
                              className={`absolute bottom-0 inset-x-0 text-[8px] font-black text-center py-0.5 uppercase ${
                                idx === 0
                                  ? 'bg-amber-500/90 text-black'
                                  : 'bg-black/75 text-white'
                              }`}
                            >
                              {idx === 0 ? 'Main' : `#${idx + 1}`}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              {/* Description */}
              <div className="space-y-1">
                <label className="text-xs font-bold text-slate-300">Description</label>
                <textarea
                  rows={2}
                  value={prodDescription}
                  onChange={(e) => setProdDescription(e.target.value)}
                  placeholder="Key features, engine capacity, battery life, condition..."
                  className="w-full bg-slate-950 border border-slate-800 rounded-2xl px-3.5 py-2 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-purple-500"
                />
              </div>

              {prodError && (
                <div className="p-3 bg-rose-950/80 border border-rose-500/50 rounded-2xl text-rose-300 text-xs flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{prodError}</span>
                </div>
              )}

              {/* Submit Buttons */}
              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setIsProductModalOpen(false)}
                  className="px-4 py-2.5 rounded-2xl bg-slate-800 text-slate-300 hover:text-white text-xs font-bold transition"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingProduct || uploadingSlotIndex !== null}
                  className="px-5 py-2.5 rounded-2xl bg-gradient-to-r from-[#AF2EBF] to-[#7B57FF] text-white text-xs font-black shadow-lg shadow-purple-900/40 hover:brightness-110 active:scale-95 transition disabled:opacity-60 cursor-pointer"
                >
                  {savingProduct
                    ? 'Saving to PocketBase...'
                    : editingProductId
                    ? 'Update Product'
                    : 'Save Product to Inventory'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ================= MODAL: APPLICATION KYC DETAILS ================= */}
      {selectedAppDetail && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[#120822] border border-purple-700/60 rounded-3xl w-full max-w-lg max-h-[90vh] flex flex-col overflow-hidden shadow-2xl">
            <div className="px-6 py-4 bg-[#190b30] border-b border-purple-800/60 flex items-center justify-between">
              <h3 className="text-sm font-black text-white">Application Verification (KYC)</h3>
              <button
                onClick={() => setSelectedAppDetail(null)}
                className="w-7 h-7 rounded-full bg-slate-800 flex items-center justify-center text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-4 text-xs">
              {/* Customer Face Photo (Big Circle) */}
              <div className="flex flex-col items-center justify-center p-4 bg-slate-950 rounded-2xl border border-emerald-500/40 space-y-2">
                {selectedAppDetail.face_photo_url ? (
                  <img
                    src={selectedAppDetail.face_photo_url}
                    alt={selectedAppDetail.customerName}
                    className="w-28 h-28 rounded-full object-cover ring-4 ring-emerald-500/60 border-2 border-emerald-300 shadow-xl"
                  />
                ) : (
                  <div className="w-24 h-24 rounded-full bg-slate-900 border-2 border-dashed border-slate-700 flex items-center justify-center text-slate-500 text-[10px] text-center px-2">
                    No Face Photo
                  </div>
                )}
                <div className="text-center">
                  <p className="text-sm font-black text-white">{selectedAppDetail.customerName}</p>
                  <p className="text-[10px] font-bold text-emerald-300 uppercase tracking-wider">
                    Verified Customer Face Photo
                  </p>
                </div>
              </div>

              {/* Handling Staff Box */}
              <div className="p-3.5 rounded-2xl bg-emerald-950/50 border border-emerald-500/45 space-y-1">
                <span className="text-[10px] font-black uppercase tracking-wider text-emerald-300 block">
                  Handling Staff
                </span>
                {selectedAppDetail.staff_code ? (
                  <p className="text-xs font-black text-white">
                    {selectedAppDetail.staff_name || 'EasyBuy Staff'} -{' '}
                    <span className="font-mono text-amber-300">{selectedAppDetail.staff_code}</span>
                    {selectedAppDetail.staff_role ? ` - ${selectedAppDetail.staff_role}` : ''}
                    {selectedAppDetail.staff_phone ? ` - Phone: ${selectedAppDetail.staff_phone}` : ''}
                  </p>
                ) : (
                  <p className="text-xs text-slate-400">No handling staff recorded (legacy application)</p>
                )}
              </div>

              <div className="flex items-center gap-3 p-3 bg-slate-950 rounded-2xl border border-slate-800">
                <img
                  src={getThumbnailUrl(selectedAppDetail.productImage)}
                  alt={selectedAppDetail.productName}
                  loading="lazy"
                  decoding="async"
                  className="w-14 h-14 rounded-xl object-cover"
                />
                <div>
                  <h4 className="font-bold text-white text-sm">{selectedAppDetail.productName}</h4>
                  <p className="text-slate-400">Total: ₦{selectedAppDetail.sellPrice.toLocaleString()}</p>
                  <p className="text-purple-300 font-bold">
                    {selectedAppDetail.downPercent ?? settings.downPercent}% First Deposit: ₦
                    {(selectedAppDetail.downPaymentAmount ?? selectedAppDetail.downAmount).toLocaleString()} • Weekly ({selectedAppDetail.weeksDuration || 12} wks): ₦
                    {selectedAppDetail.weeklyAmount.toLocaleString()}
                  </p>
                  {selectedAppDetail.loanType === 'union' && (
                    <p className="text-emerald-300 font-bold text-[11px] mt-0.5">
                      Group Buy: {selectedAppDetail.unionName || 'Active Group'}
                    </p>
                  )}
                </div>
              </div>

              <div className="space-y-2 bg-slate-950 p-4 rounded-2xl border border-slate-800">
                <h5 className="font-bold text-purple-300 uppercase tracking-wider text-[10px]">Customer Data</h5>
                <p>
                  <strong className="text-slate-400">Full Name:</strong> {selectedAppDetail.customerName}
                </p>
                <p>
                  <strong className="text-slate-400">Phone:</strong> {selectedAppDetail.customerPhone}
                </p>
                <p>
                  <strong className="text-slate-400">NIN:</strong> {selectedAppDetail.nin}
                </p>
                <p>
                  <strong className="text-slate-400">Home Address:</strong> {selectedAppDetail.homeAddress}
                </p>
                <p>
                  <strong className="text-slate-400">Occupation:</strong> {selectedAppDetail.occupation || 'N/A'}
                </p>
                <p>
                  <strong className="text-slate-400">Transaction History Count:</strong>{' '}
                  {selectedAppDetail.customerTxCount} successful tx
                </p>
              </div>

              <div className="space-y-2 bg-slate-950 p-4 rounded-2xl border border-slate-800">
                <h5 className="font-bold text-amber-400 uppercase tracking-wider text-[10px]">Guarantor Data</h5>
                <p>
                  <strong className="text-slate-400">Guarantor Name:</strong> {selectedAppDetail.guarantorName}
                </p>
                <p>
                  <strong className="text-slate-400">Guarantor Phone:</strong> {selectedAppDetail.guarantorPhone}
                </p>
                <p>
                  <strong className="text-slate-400">Relationship:</strong>{' '}
                  {selectedAppDetail.guarantorRelationship || 'Relative'}
                </p>
              </div>

              {isAppPending(selectedAppDetail.status) && (
                <div className="flex items-center justify-end gap-3 pt-2">
                  <button
                    disabled={actionBusyId === selectedAppDetail.id}
                    onClick={() => handleOpenReject(selectedAppDetail)}
                    className="px-4 py-2 rounded-2xl bg-rose-600/20 text-rose-300 hover:bg-rose-600 hover:text-white disabled:opacity-50 font-bold"
                  >
                    {selectedAppDetail.downPaymentPaid ? 'Reject & Refund' : 'Reject'}
                  </button>
                  <button
                    disabled={actionBusyId === selectedAppDetail.id}
                    onClick={() => handleApproveApplication(selectedAppDetail)}
                    className="px-5 py-2 rounded-2xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-black"
                  >
                    Approve Application
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ================= MODAL: RECORD LOAN REPAYMENT ================= */}
      {repayingLoan && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[#120822] border border-purple-700/60 rounded-3xl w-full max-w-md p-6 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-purple-800/50">
              <h3 className="text-sm font-black text-white">Record Weekly Installment</h3>
              <button onClick={() => setRepayingLoan(null)} className="text-slate-400 hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="bg-slate-950 p-3.5 rounded-2xl border border-slate-800 text-xs space-y-1">
              <p className="font-bold text-white">{repayingLoan.customerName}</p>
              <p className="text-slate-400">{repayingLoan.productName}</p>
              <div className="flex justify-between pt-2 border-t border-slate-800">
                <span className="text-purple-300">Weekly Due:</span>
                <span className="font-black text-emerald-400">₦{repayingLoan.weeklyAmount.toLocaleString()}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Next Installment:</span>
                <span className="font-bold text-white">
                  Week {repayingLoan.paidWeeks + 1} of {repayingLoan.totalWeeks}
                </span>
              </div>
            </div>

            <form onSubmit={handleRecordRepaymentSubmit} className="space-y-3 text-xs">
              <div className="space-y-1">
                <label className="font-bold text-slate-300">Payment Channel</label>
                <select
                  value={repaymentMethod}
                  onChange={(e) => setRepaymentMethod(e.target.value as any)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-2xl px-3 py-2 text-white"
                >
                  <option value="cash">Cash (Collector Collected)</option>
                  <option value="transfer">Monnify Bank Transfer Inflow</option>
                  <option value="wallet">EasyBuy Balance Auto-Deduction</option>
                </select>
              </div>

              <div className="space-y-1">
                <label className="font-bold text-slate-300">Collector / Field Notes</label>
                <input
                  type="text"
                  value={repaymentNotes}
                  onChange={(e) => setRepaymentNotes(e.target.value)}
                  placeholder="Receipt number, branch or collector initials"
                  className="w-full bg-slate-950 border border-slate-800 rounded-2xl px-3 py-2 text-white"
                />
              </div>

              <button
                type="submit"
                className="w-full py-2.5 rounded-2xl bg-gradient-to-r from-emerald-600 to-teal-600 text-white font-black text-xs hover:brightness-110"
              >
                Confirm Payment of ₦{repayingLoan.weeklyAmount.toLocaleString()}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* ================= MODAL: ADD EASYBUY STAFF ================= */}
      {isStaffModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[#120822] border border-purple-700/60 rounded-3xl w-full max-w-md p-6 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-purple-800/50">
              <h3 className="text-sm font-black text-white">Add EasyBuy Staff / Collector</h3>
              <button onClick={() => setIsStaffModalOpen(false)} className="text-slate-400 hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleAddStaffSubmit} className="space-y-3 text-xs">
              <div className="space-y-1">
                <label className="font-bold text-slate-300">Full Name *</label>
                <input
                  type="text"
                  value={newStaffName}
                  onChange={(e) => setNewStaffName(e.target.value)}
                  placeholder="e.g. Usman Bello"
                  className="w-full bg-slate-950 border border-slate-800 rounded-2xl px-3 py-2 text-white"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <label className="font-bold text-slate-300">Phone *</label>
                  <input
                    type="tel"
                    value={newStaffPhone}
                    onChange={(e) => setNewStaffPhone(e.target.value)}
                    placeholder="08130000003"
                    className="w-full bg-slate-950 border border-slate-800 rounded-2xl px-3 py-2 text-white"
                  />
                </div>
                <div className="space-y-1">
                  <label className="font-bold text-slate-300">Role *</label>
                  <select
                    value={newStaffRole}
                    onChange={(e) => setNewStaffRole(e.target.value as any)}
                    className="w-full bg-slate-950 border border-slate-800 rounded-2xl px-3 py-2 text-white"
                  >
                    <option value="collector">Field Collector</option>
                    <option value="admin">EasyBuy Admin</option>
                  </select>
                </div>
              </div>

              <div className="space-y-1">
                <label className="font-bold text-slate-300">Assigned Area / Zone</label>
                <input
                  type="text"
                  value={newStaffArea}
                  onChange={(e) => setNewStaffArea(e.target.value)}
                  placeholder="e.g. Fagge Market Zone / Central Abuja"
                  className="w-full bg-slate-950 border border-slate-800 rounded-2xl px-3 py-2 text-white"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <label className="font-bold text-slate-300">Username *</label>
                  <input
                    type="text"
                    value={newStaffUsername}
                    onChange={(e) => setNewStaffUsername(e.target.value)}
                    placeholder="usman.collector"
                    className="w-full bg-slate-950 border border-slate-800 rounded-2xl px-3 py-2 text-white"
                  />
                </div>
                <div className="space-y-1">
                  <label className="font-bold text-slate-300">Password</label>
                  <input
                    type="text"
                    value={newStaffPassword}
                    onChange={(e) => setNewStaffPassword(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-800 rounded-2xl px-3 py-2 text-white"
                  />
                </div>
              </div>

              <button
                type="submit"
                className="w-full py-2.5 rounded-2xl bg-[#AF2EBF] text-white font-black hover:brightness-110"
              >
                Create Staff Account
              </button>
            </form>
          </div>
        </div>
      )}
      {/* ================= MODAL: REJECT APPLICATION ================= */}
      {rejectingApp && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-200">
          <div className="bg-[#120822] border border-rose-700/60 rounded-3xl w-full max-w-md p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between pb-3 border-b border-rose-900/50">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-400" />
                <h3 className="text-sm font-black text-white">Reject Application</h3>
              </div>
              <button onClick={() => setRejectingApp(null)} className="text-slate-400 hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="bg-slate-950 p-3 rounded-2xl border border-slate-800 text-xs space-y-1">
              <p className="font-bold text-white">{rejectingApp.customerName}</p>
              <p className="text-slate-400">{rejectingApp.productName} • App ID: {rejectingApp.id}</p>
            </div>

            <form onSubmit={handleConfirmReject} className="space-y-3 text-xs">
              <div className="space-y-1">
                <label className="font-bold text-slate-300">Reason for Rejection *</label>
                <textarea
                  rows={3}
                  value={rejectionReasonInput}
                  onChange={(e) => setRejectionReasonInput(e.target.value)}
                  placeholder="e.g. Verification incomplete, guarantor invalid, address not verifiable..."
                  className="w-full bg-slate-950 border border-slate-800 rounded-2xl px-3 py-2 text-white focus:outline-none focus:border-rose-500"
                  required
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setRejectingApp(null)}
                  className="px-4 py-2 rounded-xl bg-slate-800 text-slate-300 hover:text-white font-bold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-black"
                >
                  Confirm Rejection
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ================= MODAL: VIEW LOAN DETAILS ================= */}
      {selectedLoanDetail && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-200">
          <div className="bg-[#120822] border border-purple-700/60 rounded-3xl w-full max-w-lg max-h-[90vh] flex flex-col overflow-hidden shadow-2xl">
            <div className="px-6 py-4 bg-[#190b30] border-b border-purple-800/60 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <FileText className="w-4 h-4 text-purple-400" />
                <h3 className="text-sm font-black text-white">EasyBuy Details: {selectedLoanDetail.id}</h3>
              </div>
              <button
                onClick={() => setSelectedLoanDetail(null)}
                className="w-7 h-7 rounded-full bg-slate-800 flex items-center justify-center text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-4 text-xs">
              {selectedLoanDetail.face_photo_url && (
                <div className="flex items-center gap-3 p-3 bg-slate-950 rounded-2xl border border-emerald-500/40">
                  <img
                    src={selectedLoanDetail.face_photo_url}
                    alt={selectedLoanDetail.customerName}
                    className="w-16 h-16 rounded-full object-cover ring-2 ring-emerald-400 shrink-0"
                  />
                  <div>
                    <p className="text-sm font-black text-white">{selectedLoanDetail.customerName}</p>
                    <p className="text-[10px] font-bold text-emerald-300 uppercase">Verified Customer Face Photo</p>
                  </div>
                </div>
              )}

              {selectedLoanDetail.staff_code && (
                <div className="p-3 rounded-2xl bg-emerald-950/50 border border-emerald-500/45 space-y-0.5">
                  <span className="text-[10px] font-black uppercase tracking-wider text-emerald-300 block">
                    Handling Staff
                  </span>
                  <p className="text-xs font-black text-white">
                    {selectedLoanDetail.staff_name || 'EasyBuy Staff'} -{' '}
                    <span className="font-mono text-amber-300">{selectedLoanDetail.staff_code}</span>
                    {selectedLoanDetail.staff_role ? ` - ${selectedLoanDetail.staff_role}` : ''}
                    {selectedLoanDetail.staff_phone ? ` - Phone: ${selectedLoanDetail.staff_phone}` : ''}
                  </p>
                </div>
              )}

              <div className="flex items-center gap-3 p-3 bg-slate-950 rounded-2xl border border-slate-800">
                <img
                  src={getThumbnailUrl(selectedLoanDetail.productImage)}
                  alt={selectedLoanDetail.productName}
                  loading="lazy"
                  decoding="async"
                  className="w-14 h-14 rounded-xl object-cover"
                />
                <div className="flex-1 min-w-0">
                  <h4 className="font-bold text-white text-sm truncate">{selectedLoanDetail.productName}</h4>
                  <p className="text-slate-400">Total Price: ₦{selectedLoanDetail.sellPrice.toLocaleString()}</p>
                  <p className="text-purple-300 font-bold">
                    Down: ₦{(selectedLoanDetail.downPayment || selectedLoanDetail.downAmount).toLocaleString()} • Weekly: ₦
                    {(selectedLoanDetail.weeklyPayment || selectedLoanDetail.weeklyAmount).toLocaleString()}
                  </p>
                </div>
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase ${
                    selectedLoanDetail.status === 'completed'
                      ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                      : selectedLoanDetail.status === 'overdue'
                      ? 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
                      : 'bg-purple-500/20 text-purple-300 border border-purple-500/40'
                  }`}
                >
                  {selectedLoanDetail.status}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="p-3 bg-slate-950 rounded-2xl border border-slate-800 space-y-1">
                  <span className="text-slate-400 block text-[10px]">Customer Name</span>
                  <span className="font-bold text-white text-xs">{selectedLoanDetail.customerName}</span>
                </div>
                <div className="p-3 bg-slate-950 rounded-2xl border border-slate-800 space-y-1">
                  <span className="text-slate-400 block text-[10px]">Customer Phone</span>
                  <span className="font-bold text-white text-xs">{selectedLoanDetail.customerPhone}</span>
                </div>
                <div className="p-3 bg-slate-950 rounded-2xl border border-slate-800 space-y-1">
                  <span className="text-slate-400 block text-[10px]">Remaining Balance</span>
                  <span className="font-black text-rose-300 text-xs">
                    ₦{(selectedLoanDetail.remainingBalance ?? selectedLoanDetail.remainingAmount).toLocaleString()}
                  </span>
                </div>
                <div className="p-3 bg-slate-950 rounded-2xl border border-slate-800 space-y-1">
                  <span className="text-slate-400 block text-[10px]">Next Due Date</span>
                  <span className="font-bold text-amber-300 text-xs">
                    {selectedLoanDetail.nextDue || selectedLoanDetail.nextDueDate?.split('T')[0]}
                  </span>
                </div>
              </div>

              <div className="p-3 bg-slate-950 rounded-2xl border border-slate-800 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-400">Installment Payment Progress:</span>
                  <span className="font-black text-white">
                    {selectedLoanDetail.paidWeeks} / {selectedLoanDetail.totalWeeks} Weeks
                  </span>
                </div>
                <div className="w-full bg-slate-800 rounded-full h-2.5 overflow-hidden">
                  <div
                    className="bg-emerald-500 h-full rounded-full transition-all"
                    style={{
                      width: `${Math.min(100, (selectedLoanDetail.paidWeeks / selectedLoanDetail.totalWeeks) * 100)}%`,
                    }}
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-800">
                {selectedLoanDetail.status !== 'completed' && (
                  <button
                    onClick={() => {
                      const l = selectedLoanDetail;
                      setSelectedLoanDetail(null);
                      setRepayingLoan(l);
                    }}
                    className="px-4 py-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 text-white font-black"
                  >
                    Confirm Payment
                  </button>
                )}
                <button
                  onClick={() => setSelectedLoanDetail(null)}
                  className="px-4 py-2 rounded-xl bg-slate-800 text-slate-300 hover:text-white font-bold"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      {/* ================= MODAL: CONFIRM DELETE PRODUCT ================= */}
      {deletingProduct && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[#120822] border border-rose-700/60 rounded-3xl w-full max-w-sm p-6 space-y-4 shadow-2xl">
            <div className="flex items-center gap-2 text-rose-400">
              <AlertTriangle className="w-5 h-5 shrink-0" />
              <h3 className="text-sm font-black text-white">Delete Product?</h3>
            </div>
            <p className="text-xs text-slate-300 leading-relaxed">
              Are you sure you want to remove <strong>{deletingProduct.name}</strong> from EasyBuy
              inventory?
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDeletingProduct(null)}
                className="px-4 py-2 rounded-xl bg-slate-800 text-slate-300 hover:text-white text-xs font-bold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmDeleteProduct}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-black"
              >
                Yes, Delete
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= MODAL: ADMIN APPROVE RESULT POPUP (GREEN SUCCESS / RED INSUFFICIENT FUND) ================= */}
      {approvePopup && (
        <div className="fixed inset-0 z-[70] bg-black/80 backdrop-blur-xs flex items-center justify-center p-4">
          {approvePopup.type === 'success' ? (
            <div className="bg-[#082419] border-2 border-emerald-500 rounded-3xl w-full max-w-md p-6 space-y-4 shadow-2xl">
              <div className="flex items-start gap-3">
                <div className="w-11 h-11 rounded-2xl bg-emerald-500/20 border border-emerald-400/50 flex items-center justify-center shrink-0">
                  <CheckCircle2 className="w-6 h-6 text-emerald-400" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm font-black text-emerald-200 uppercase tracking-wide">
                    SUCCESSFUL — EasyBuy Approved
                  </h3>
                  <p className="text-xs text-emerald-100 mt-1.5 leading-relaxed font-semibold">
                    {approvePopup.message}
                  </p>
                </div>
              </div>
              <div className="flex items-center justify-end gap-2 pt-1 flex-wrap">
                {approvePopup.receiptData && (
                  <button
                    type="button"
                    onClick={() => {
                      const r = approvePopup.receiptData!;
                      setApprovePopup(null);
                      setReceiptModalData(r);
                    }}
                    className="px-4 py-2.5 rounded-xl bg-[#2e0a4f] border border-[#FFD700] text-[#FFD700] hover:bg-[#451175] text-xs font-black inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Receipt className="w-4 h-4" />
                    <span>View EasyBuy Receipt</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setApprovePopup(null)}
                  className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black cursor-pointer"
                >
                  Done
                </button>
              </div>
            </div>
          ) : (
            <div className="bg-[#290b16] border-2 border-rose-500 rounded-3xl w-full max-w-md p-6 space-y-4 shadow-2xl">
              <div className="flex items-start gap-3">
                <div className="w-11 h-11 rounded-2xl bg-rose-500/20 border border-rose-400/50 flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-6 h-6 text-rose-400" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm font-black text-rose-200 uppercase tracking-wide">
                    INSUFFICIENT FUND — Cannot Approve
                  </h3>
                  <p className="text-xs text-rose-100 mt-1.5 leading-relaxed font-semibold">
                    {approvePopup.message}
                  </p>
                  <div className="mt-2.5 p-2.5 rounded-xl bg-black/30 border border-rose-500/40 text-[11px] space-y-1">
                    <div className="flex justify-between">
                      <span className="text-rose-200/80">User:</span>
                      <span className="font-bold text-white">{approvePopup.userName}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-rose-200/80">Current EasyBuy Balance:</span>
                      <span className="font-black text-amber-300">
                        ₦{approvePopup.currentBalance.toLocaleString()}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-rose-200/80">Required First Deposit:</span>
                      <span className="font-black text-rose-300">
                        ₦{approvePopup.required.toLocaleString()}
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {approvePopup.notified && (
                <div className="p-2.5 rounded-xl bg-emerald-950/70 border border-emerald-500/50 text-emerald-200 text-xs font-bold flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span>
                    Notification sent to {approvePopup.userName}: &quot;Please transfer ₦
                    {approvePopup.required.toLocaleString()} to your EasyBuy Monnify account for First Deposit&quot;.
                  </span>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-1 flex-wrap">
                <button
                  type="button"
                  disabled={approvePopup.notifying || approvePopup.notified}
                  onClick={handleNotifyUserToFund}
                  className="px-4 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-white text-xs font-black cursor-pointer"
                >
                  {approvePopup.notifying
                    ? 'Sending...'
                    : approvePopup.notified
                    ? 'User Notified ✓'
                    : 'Notify User (Monnify Transfer)'}
                </button>
                <button
                  type="button"
                  onClick={() => setApprovePopup(null)}
                  className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ================= MODAL: NAZNET EASYBUY RECEIPT ================= */}
      {receiptModalData && (
        <EasyBuyReceiptModal
          receipt={receiptModalData}
          onClose={() => setReceiptModalData(null)}
        />
      )}
    </div>
  );
};
