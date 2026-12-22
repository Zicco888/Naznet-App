import React, { useState, useRef } from 'react';
import {
  Package,
  Plus,
  Camera,
  Eye,
  EyeOff,
  Trash2,
  Edit2,
  AlertTriangle,
  ArrowDownToLine,
  ArrowUpFromLine,
  CheckCircle2,
  Star,
} from 'lucide-react';
import {
  EasyBuyWorkspaceResponse,
  ebCreateProduct,
  ebUpdateProduct,
  ebDeleteProduct,
  ebRecordWarehouseStock,
} from '../../../lib/easyBuyStaffApi';
import {
  EasyBuyProduct,
  MAX_EASYBUY_PRODUCT_IMAGES,
  getEasyBuyProductImages,
  getEasyBuyProductMainImage,
} from '../../../utils/easyBuyStorage';
import { uploadImageToCloudinary } from '../../../lib/cloudinary';
import { compressImageToSmallDataUrl, getThumbnailUrl } from '../../../lib/imageOptimization';

interface PanelProps {
  workspace: EasyBuyWorkspaceResponse;
  onRefresh: () => Promise<void>;
  onToast: (msg: string, isErr?: boolean) => void;
}

export const ProductManagerDashboardPanel: React.FC<PanelProps> = ({
  workspace,
  onRefresh,
  onToast,
}) => {
  const [editingId, setEditingId] = useState<string | number | null>(null);
  const [name, setName] = useState('');
  const [category, setCategory] = useState('Clothes');
  const [myCost, setMyCost] = useState('');
  const [sellPrice, setSellPrice] = useState('');
  const [stock, setStock] = useState('10');
  const [starReq, setStarReq] = useState<'2' | '3' | '4' | '5'>('2');
  const [duration, setDuration] = useState<'4' | '6' | '8' | '12'>('4');
  const [downPercent, setDownPercent] = useState('30');
  const [description, setDescription] = useState('');
  const [isVisible, setIsVisible] = useState(true);
  const [images, setImages] = useState<string[]>(['']);
  const [uploadingSlot, setUploadingSlot] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const slotRef = useRef<number>(0);

  const products = workspace.products || [];
  const lowStock = products.filter((p) => Number(p.stock || 0) < 5);

  const resetForm = () => {
    setEditingId(null);
    setName('');
    setCategory('Clothes');
    setMyCost('');
    setSellPrice('');
    setStock('10');
    setStarReq('2');
    setDuration('4');
    setDownPercent('30');
    setDescription('');
    setIsVisible(true);
    setImages(['']);
  };

  const handleLoadEdit = (p: EasyBuyProduct) => {
    setEditingId(p.id);
    setName(p.name);
    setCategory(p.category);
    setMyCost(String(p.myCost));
    setSellPrice(String(p.sellPrice));
    setStock(String(p.stock));
    setStarReq(String(p.requiredStarsOverride || 2) as '2' | '3' | '4' | '5');
    setDuration(String(p.defaultDurationWeeks || 4) as '4' | '6' | '8' | '12');
    setDownPercent(String(p.downPercentOverride || workspace.settings.downPercent || 30));
    setDescription(p.description || '');
    setIsVisible(p.isVisible !== false);
    const imgs = getEasyBuyProductImages(p);
    setImages(imgs.length > 0 ? imgs : ['']);
  };

  const handleSlotUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    const idx = slotRef.current;
    if (!file) return;
    setUploadingSlot(idx);
    try {
      let url = '';
      try {
        url = await uploadImageToCloudinary(file, { folder: 'naznet/easybuy' });
      } catch {
        url = await compressImageToSmallDataUrl(file);
      }
      setImages((prev) => {
        const next = [...prev];
        while (next.length <= idx) next.push('');
        next[idx] = url;
        return next.slice(0, MAX_EASYBUY_PRODUCT_IMAGES);
      });
      onToast(`Image ${idx + 1} uploaded.`);
    } catch {
      onToast('Image upload failed.', true);
    } finally {
      setUploadingSlot(null);
      e.target.value = '';
    }
  };

  const handleSubmitProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = images.map((u) => u.trim()).filter(Boolean).slice(0, 5);
    if (cleaned.length === 0) {
      onToast('Please upload or paste at least 1 product image.', true);
      return;
    }
    setBusy(true);
    const payload: Partial<EasyBuyProduct> = {
      name: name.trim(),
      category,
      myCost: Number(myCost) || Math.round((Number(sellPrice) || 0) * 0.7),
      sellPrice: Number(sellPrice) || 0,
      stock: Number(stock) || 0,
      description: description.trim(),
      isVisible,
      images: cleaned,
      mainImage: cleaned[0],
      image: cleaned[0],
      imageCount: cleaned.length,
      requiredStarsOverride: Number(starReq) as 2 | 3 | 4 | 5,
      defaultDurationWeeks: Number(duration) as 4 | 6 | 8 | 12,
      downPercentOverride: Number(downPercent) || 30,
    };

    const res = editingId
      ? await ebUpdateProduct(editingId, payload)
      : await ebCreateProduct(payload);
    setBusy(false);
    onToast(res.message || 'Product saved.', !res.success);
    if (res.success) {
      resetForm();
      await onRefresh();
    }
  };

  return (
    <div className="space-y-6">
      {/* Low Stock Alert Banner */}
      {lowStock.length > 0 && (
        <div className="p-4 rounded-2xl bg-rose-950/50 border border-rose-500/60 flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2 text-xs text-rose-200">
            <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
            <span>
              <strong>Low Stock Alert ({lowStock.length} products &lt; 5 units):</strong>{' '}
              {lowStock.map((p) => `${p.name} (${p.stock})`).join(', ')} — Warehouse notified.
            </span>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Add / Edit EasyBuy Product Form */}
        <form
          onSubmit={handleSubmitProduct}
          className="lg:col-span-5 p-5 rounded-3xl bg-slate-900/90 border border-fuchsia-700/50 space-y-3"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-black text-white flex items-center gap-2">
              <Plus className="w-4 h-4 text-fuchsia-400" />
              <span>{editingId ? 'Edit EasyBuy Product' : 'Add New EasyBuy Product'}</span>
            </h3>
            {editingId && (
              <button
                type="button"
                onClick={resetForm}
                className="text-[11px] text-slate-400 hover:text-white cursor-pointer"
              >
                Cancel Edit
              </button>
            )}
          </div>

          <input
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Product Name *"
            className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white"
          />

          <div className="grid grid-cols-2 gap-2">
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white"
            >
              <option value="Clothes">Clothes</option>
              <option value="Phone/Acce">Phone/Acce</option>
              <option value="Vehicles">Vehicles</option>
              <option value="Electronics">Electronics</option>
              <option value="Appliances/Solar">Appliances/Solar</option>
            </select>
            <input
              type="number"
              min="0"
              required
              value={stock}
              onChange={(e) => setStock(e.target.value)}
              placeholder="Stock Qty *"
              className="bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white"
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <input
              type="number"
              min="1"
              value={myCost}
              onChange={(e) => setMyCost(e.target.value)}
              placeholder="Buying Cost (₦)"
              className="bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white"
            />
            <input
              type="number"
              min="1"
              required
              value={sellPrice}
              onChange={(e) => setSellPrice(e.target.value)}
              placeholder="Selling Price (₦) *"
              className="bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white"
            />
          </div>

          <div className="grid grid-cols-3 gap-2">
            <select
              value={starReq}
              onChange={(e) => setStarReq(e.target.value as '2' | '3' | '4' | '5')}
              className="bg-slate-950 border border-slate-800 rounded-xl px-2 py-2 text-xs text-white"
            >
              <option value="2">2★ Req</option>
              <option value="3">3★ Req</option>
              <option value="4">4★ Req</option>
              <option value="5">5★ Req</option>
            </select>
            <select
              value={duration}
              onChange={(e) => setDuration(e.target.value as '4' | '6' | '8' | '12')}
              className="bg-slate-950 border border-slate-800 rounded-xl px-2 py-2 text-xs text-white"
            >
              <option value="4">4 Weeks</option>
              <option value="6">6 Weeks</option>
              <option value="8">8 Weeks</option>
              <option value="12">12 Weeks</option>
            </select>
            <input
              type="number"
              min="10"
              max="80"
              value={downPercent}
              onChange={(e) => setDownPercent(e.target.value)}
              placeholder="Down %"
              className="bg-slate-950 border border-slate-800 rounded-xl px-2 py-2 text-xs text-white"
            />
          </div>

          {/* Up to 5 Product Images */}
          <input type="file" ref={fileRef} accept="image/*" onChange={handleSlotUpload} className="hidden" />
          <div className="space-y-2">
            <label className="text-[11px] font-bold text-slate-300">
              Product Images (Up to 5) *
            </label>
            {images.map((url, idx) => (
              <div key={idx} className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={uploadingSlot !== null}
                  onClick={() => {
                    slotRef.current = idx;
                    fileRef.current?.click();
                  }}
                  className="px-2.5 py-1.5 rounded-lg bg-purple-900/60 border border-purple-700/60 text-purple-200 text-[11px] font-bold flex items-center gap-1 shrink-0 cursor-pointer"
                >
                  <Camera className="w-3 h-3" />
                  <span>{uploadingSlot === idx ? '...' : idx === 0 ? 'Main' : `#${idx + 1}`}</span>
                </button>
                <input
                  type="url"
                  value={url}
                  onChange={(e) =>
                    setImages((prev) => prev.map((v, i) => (i === idx ? e.target.value : v)))
                  }
                  placeholder={`Image ${idx + 1} URL`}
                  className="flex-1 min-w-0 bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-white"
                />
                {idx > 0 && url.trim() && (
                  <button
                    type="button"
                    onClick={() =>
                      setImages((prev) => [prev[idx], ...prev.filter((_, i) => i !== idx)])
                    }
                    title="Set as Main"
                    className="p-1.5 rounded-lg bg-amber-950 text-amber-300 cursor-pointer"
                  >
                    <Star className="w-3 h-3" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() =>
                    setImages((prev) => (prev.length <= 1 ? [''] : prev.filter((_, i) => i !== idx)))
                  }
                  className="px-2 py-1.5 rounded-lg bg-rose-950 text-rose-300 text-[10px] font-bold cursor-pointer"
                >
                  ×
                </button>
              </div>
            ))}
            <button
              type="button"
              disabled={images.length >= 5}
              onClick={() => setImages((prev) => (prev.length >= 5 ? prev : [...prev, '']))}
              className="w-full py-1.5 rounded-xl border border-dashed border-purple-600/60 text-[11px] font-bold text-purple-200 disabled:opacity-40 cursor-pointer"
            >
              {images.length >= 5 ? 'Max 5 images reached' : `+ Add Another Image (${images.length}/5)`}
            </button>
          </div>

          <textarea
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Product description..."
            className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white"
          />

          <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={isVisible}
              onChange={(e) => setIsVisible(e.target.checked)}
            />
            <span>Show in EasyBuy App (Uncheck to Hide from users)</span>
          </label>

          <button
            type="submit"
            disabled={busy}
            className="w-full py-2.5 rounded-xl bg-gradient-to-r from-fuchsia-600 to-purple-600 text-white text-xs font-black cursor-pointer"
          >
            {editingId ? 'Save Product Changes' : 'Publish EasyBuy Product'}
          </button>
        </form>

        {/* Products Catalog Table */}
        <div className="lg:col-span-7 p-5 rounded-3xl bg-slate-900/90 border border-slate-800 space-y-3">
          <h3 className="text-sm font-black text-white flex items-center gap-2">
            <Package className="w-4 h-4 text-fuchsia-400" />
            <span>EasyBuy Product Catalog ({products.length})</span>
          </h3>
          <div className="space-y-2.5 max-h-[600px] overflow-y-auto scrollbar-none">
            {products.map((p) => {
              const isLow = Number(p.stock || 0) < 5;
              const hidden = p.isVisible === false;
              const photoCount = getEasyBuyProductImages(p).length;
              return (
                <div
                  key={p.id}
                  className={`p-3 rounded-2xl border flex items-center justify-between gap-3 flex-wrap ${
                    isLow ? 'bg-rose-950/30 border-rose-500/50' : 'bg-slate-950 border-slate-800'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <img
                      src={getThumbnailUrl(getEasyBuyProductMainImage(p))}
                      alt={p.name}
                      className="w-12 h-12 rounded-xl object-cover bg-slate-900 border border-slate-700 shrink-0"
                    />
                    <div className="min-w-0">
                      <p className="text-xs font-black text-white truncate">{p.name}</p>
                      <p className="text-[11px] text-slate-400">
                        ₦{p.sellPrice.toLocaleString('en-NG')} • Stock:{' '}
                        <strong className={isLow ? 'text-rose-400' : 'text-emerald-400'}>
                          {p.stock}
                        </strong>{' '}
                        • {photoCount} {photoCount === 1 ? 'photo' : 'photos'}
                        {hidden && <span className="ml-2 text-amber-300 font-bold">HIDDEN</span>}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleLoadEdit(p)}
                      className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-bold text-white flex items-center gap-1 cursor-pointer"
                    >
                      <Edit2 className="w-3 h-3" /> Edit
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={async () => {
                        setBusy(true);
                        const r = await ebUpdateProduct(p.id, { isVisible: hidden });
                        setBusy(false);
                        onToast(r.message || 'Visibility updated', !r.success);
                        if (r.success) await onRefresh();
                      }}
                      className={`px-2.5 py-1 rounded-lg text-xs font-bold flex items-center gap-1 cursor-pointer ${
                        hidden
                          ? 'bg-emerald-900/60 text-emerald-300'
                          : 'bg-amber-900/50 text-amber-200'
                      }`}
                    >
                      {hidden ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                      <span>{hidden ? 'Show' : 'Hide'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={async () => {
                        setBusy(true);
                        const r = await ebUpdateProduct(p.id, { stock: 0 });
                        setBusy(false);
                        onToast(r.message || 'Marked Out of Stock', !r.success);
                        if (r.success) await onRefresh();
                      }}
                      className="px-2 py-1 rounded-lg bg-rose-950/70 text-rose-300 text-[10px] font-bold cursor-pointer"
                    >
                      Out
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={async () => {
                        setBusy(true);
                        const r = await ebDeleteProduct(p.id);
                        setBusy(false);
                        onToast(r.message || 'Deleted', !r.success);
                        if (r.success) await onRefresh();
                      }}
                      className="p-1.5 rounded-lg bg-rose-950 text-rose-300 hover:bg-rose-700 hover:text-white cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};

export const WarehouseDashboardPanel: React.FC<PanelProps> = ({
  workspace,
  onRefresh,
  onToast,
}) => {
  const [selectedProdId, setSelectedProdId] = useState<string>('');
  const [moveType, setMoveType] = useState<'stock_in' | 'stock_out' | 'audit_adjust'>('stock_in');
  const [qty, setQty] = useState('5');
  const [physicalMatch, setPhysicalMatch] = useState(true);
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);

  const { products, stockMovements } = workspace;

  const handleStockSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProdId) return;
    setBusy(true);
    const res = await ebRecordWarehouseStock({
      productId: selectedProdId,
      type: moveType,
      quantity: Number(qty) || 0,
      physicalMatchesApp: physicalMatch,
      notes: notes.trim(),
    });
    setBusy(false);
    onToast(res.message || 'Warehouse stock updated.', !res.success);
    if (res.success) {
      setNotes('');
      await onRefresh();
    }
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <form
          onSubmit={handleStockSubmit}
          className="lg:col-span-5 p-5 rounded-3xl bg-slate-900/90 border border-indigo-700/50 space-y-3"
        >
          <h3 className="text-sm font-black text-white flex items-center gap-2">
            <ArrowDownToLine className="w-4 h-4 text-emerald-400" />
            <span>EasyBuy Stock In / Stock Out &amp; Physical Audit</span>
          </h3>
          <select
            required
            value={selectedProdId}
            onChange={(e) => setSelectedProdId(e.target.value)}
            className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white"
          >
            <option value="">Select EasyBuy Product...</option>
            {products.map((p) => (
              <option key={p.id} value={String(p.id)}>
                {p.name} (App Stock: {p.stock})
              </option>
            ))}
          </select>
          <div className="grid grid-cols-2 gap-2">
            <select
              value={moveType}
              onChange={(e) => setMoveType(e.target.value as any)}
              className="bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white"
            >
              <option value="stock_in">Stock In (New Arrival)</option>
              <option value="stock_out">Stock Out (Dispatched)</option>
              <option value="audit_adjust">Audit Set Exact Qty</option>
            </select>
            <input
              type="number"
              min="0"
              required
              value={qty}
              onChange={(e) => setQty(e.target.value)}
              placeholder="Quantity"
              className="bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white"
            />
          </div>
          <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={physicalMatch}
              onChange={(e) => setPhysicalMatch(e.target.checked)}
            />
            <span>Confirmed: Physical warehouse stock matches App stock</span>
          </label>
          <input
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Supplier / batch / audit note..."
            className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white"
          />
          <button
            type="submit"
            disabled={busy}
            className="w-full py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-black cursor-pointer"
          >
            Record Movement &amp; Notify Product Manager
          </button>
        </form>

        {/* Warehouse Inventory Table */}
        <div className="lg:col-span-7 p-5 rounded-3xl bg-slate-900/90 border border-slate-800 space-y-3">
          <h3 className="text-sm font-black text-white">EasyBuy Warehouse Inventory</h3>
          <div className="overflow-x-auto max-h-96 overflow-y-auto scrollbar-none">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="text-[10px] text-slate-400 uppercase border-b border-slate-800">
                  <th className="py-2 pr-2">Product</th>
                  <th className="py-2 pr-2">Category</th>
                  <th className="py-2 pr-2">Current Stock</th>
                  <th className="py-2">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {products.map((p) => {
                  const low = Number(p.stock || 0) < 5;
                  return (
                    <tr key={p.id} className={low ? 'bg-rose-950/30' : ''}>
                      <td className="py-2 pr-2 font-bold text-white">{p.name}</td>
                      <td className="py-2 pr-2 text-slate-400">{p.category}</td>
                      <td className={`py-2 pr-2 font-mono font-black ${low ? 'text-rose-400' : 'text-emerald-400'}`}>
                        {p.stock}
                      </td>
                      <td className="py-2">
                        {low ? (
                          <span className="px-2 py-0.5 rounded bg-rose-600 text-white text-[10px] font-black">
                            LOW STOCK
                          </span>
                        ) : (
                          <span className="text-emerald-400 inline-flex items-center gap-1 text-[10px] font-bold">
                            <CheckCircle2 className="w-3 h-3" /> Healthy
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Stock Movement Log */}
      <div className="p-5 rounded-3xl bg-slate-900/90 border border-slate-800 space-y-2">
        <h3 className="text-sm font-black text-white flex items-center gap-2">
          <ArrowUpFromLine className="w-4 h-4 text-amber-400" />
          <span>Recent Stock In / Auto Stock Out Movements</span>
        </h3>
        {stockMovements.length === 0 ? (
          <p className="text-xs text-slate-400">No stock movements recorded yet.</p>
        ) : (
          stockMovements.slice(0, 15).map((m) => (
            <div
              key={m.id}
              className="p-2.5 rounded-xl bg-slate-950 border border-slate-800 text-xs flex justify-between gap-2 flex-wrap"
            >
              <div>
                <span className="font-bold text-white">{m.productName}</span>{' '}
                <span className="text-[10px] uppercase text-amber-300 font-bold">{m.type}</span>
                <p className="text-[11px] text-slate-400">
                  {m.previousStock} → {m.newStock} ({m.notes || 'Recorded'})
                </p>
              </div>
              <span className="text-[10px] text-slate-500">
                {m.recordedBy} • {new Date(m.createdAt).toLocaleTimeString()}
              </span>
            </div>
          ))
        )}
      </div>
    </div>
  );
};
