import React, { useState } from 'react';
import {
  X,
  Download,
  Share2,
  ShoppingBag,
  ShieldCheck,
  CheckCircle2,
  Calendar,
  Award,
  Users,
} from 'lucide-react';
import {
  EasyBuyApplication,
  EasyBuyLoan,
  EasyBuyReceiptData,
  EasyBuyReceiptItem,
  formatEasyBuyDueDateTime,
  getEasyBuySettings,
} from '../../utils/easyBuyStorage';

interface EasyBuyReceiptModalProps {
  receipt: EasyBuyReceiptData;
  onClose: () => void;
  onViewMyOrders?: () => void;
}

/**
 * Builds a canonical EasyBuyReceiptData object from an approved application or active/completed order
 * (works even for older approved loans created before receiptJson existed).
 */
export const buildEasyBuyReceiptFromRecord = (
  record: EasyBuyLoan | EasyBuyApplication
): EasyBuyReceiptData => {
  if (record.receiptData && record.receiptData.receiptNo) {
    return record.receiptData;
  }

  const settings = getEasyBuySettings();
  const sellPrice = Math.max(0, Number(record.sellPrice) || 0);
  const downPercent = Number(record.downPercent ?? settings.downPercent ?? 20);
  const firstDepositPaid = Math.max(
    0,
    Number(
      (record as EasyBuyLoan).downPaymentAmount ??
        (record as EasyBuyLoan).downAmount ??
        (record as EasyBuyLoan).downPayment ??
        Math.round(sellPrice * (downPercent / 100))
    )
  );
  const interestFee = Math.max(0, Number(record.interestFee || 0));
  const remainingBalance = Math.max(
    0,
    Number(
      (record as EasyBuyLoan).remainingBalance ??
        (record as EasyBuyLoan).remainingAmount ??
        (record as EasyBuyApplication).totalRepayableBalance ??
        Math.max(0, sellPrice - firstDepositPaid + interestFee)
    )
  );
  const durationWeeks = Math.max(
    2,
    Number((record as EasyBuyLoan).totalWeeks ?? (record as EasyBuyApplication).weeksDuration ?? 4)
  );
  const weeklyPayment = Math.max(
    0,
    Number(record.weeklyAmount ?? record.weeklyPayment ?? Math.ceil(remainingBalance / durationWeeks))
  );

  const items: EasyBuyReceiptItem[] =
    Array.isArray(record.items) && record.items.length > 0
      ? record.items
      : [
          {
            productId: record.productId || 'ITEM-1',
            name: record.productName || 'EasyBuy Product',
            qty: 1,
            price: sellPrice,
            total: sellPrice,
          },
        ];

  const rawDate =
    (record as EasyBuyLoan).approvedDate ||
    (record as EasyBuyApplication).approvedAt ||
    (record as EasyBuyApplication).createdAt ||
    new Date().toISOString();
  const year = new Date(rawDate).getFullYear() || new Date().getFullYear();
  const idTail = String(
    (record as EasyBuyLoan).orderCode ||
      (record as EasyBuyApplication).appCode ||
      record.id ||
      '1001'
  )
    .replace(/[^A-Z0-9]/gi, '')
    .slice(-4)
    .toUpperCase();

  const rawNextDue =
    (record as EasyBuyLoan).nextDue && (record as EasyBuyLoan).nextDue !== 'Completed'
      ? (record as EasyBuyLoan).nextDue
      : new Date((Date.parse(rawDate) || Date.now()) + 7 * 24 * 60 * 60 * 1000).toISOString();
  const formattedDue = formatEasyBuyDueDateTime(rawNextDue);

  return {
    receiptNo: record.receiptNo || `EB-${year}-${idTail.padStart(4, '0')}`,
    date: rawDate,
    userName: record.userName || record.customerName || 'Naznet Member',
    userUID: record.userUID || record.customerUid || 'NAZ-MEMBER',
    unionName: record.unionName || undefined,
    loanType: record.loanType === 'union' ? 'union' : 'personal',
    items,
    totalAmount: sellPrice,
    downPercent,
    firstDepositPaid,
    remainingBalance,
    interestFee,
    durationWeeks,
    weeklyPayment,
    nextDueLabel: formattedDue,
    nextDueDate: rawNextDue,
    orderCode: (record as EasyBuyLoan).orderCode || record.id,
    appCode:
      (record as EasyBuyApplication).appCode ||
      (record as EasyBuyLoan).applicationId ||
      record.id,
    approvedBy:
      (record as any).receiptData?.approvedBy ||
      (record as any).reviewedBy ||
      undefined,
  };
};

/**
 * Generates a real downloadable single-page PDF file directly from a JPEG canvas image
 * with zero external dependencies and zero window.open calls.
 */
function buildSinglePagePdfFromJpegDataUrl(
  jpegDataUrl: string,
  imgWidth: number,
  imgHeight: number
): Blob {
  const base64 = jpegDataUrl.split(',')[1] || '';
  const binStr = atob(base64);
  const jpegBytes = new Uint8Array(binStr.length);
  for (let i = 0; i < binStr.length; i++) {
    jpegBytes[i] = binStr.charCodeAt(i);
  }

  // Fit on A4-proportioned PDF page (points: 595 x scaled height)
  const pdfW = 595;
  const pdfH = Math.max(700, Math.round((imgHeight / imgWidth) * pdfW));

  const encoder = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [0];
  let byteLen = 0;

  const pushStr = (s: string) => {
    const b = encoder.encode(s);
    chunks.push(b);
    byteLen += b.length;
  };
  const pushBytes = (b: Uint8Array) => {
    chunks.push(b);
    byteLen += b.length;
  };

  pushStr('%PDF-1.4\n%\xFF\xFF\xFF\xFF\n');

  // 1: Catalog
  offsets.push(byteLen);
  pushStr('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');

  // 2: Pages
  offsets.push(byteLen);
  pushStr('2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n');

  // 3: Page
  offsets.push(byteLen);
  pushStr(
    `3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pdfW} ${pdfH}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>\nendobj\n`
  );

  // 4: Image XObject
  offsets.push(byteLen);
  pushStr(
    `4 0 obj\n<< /Type /XObject /Subtype /Image /Width ${imgWidth} /Height ${imgHeight} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBytes.length} >>\nstream\n`
  );
  pushBytes(jpegBytes);
  pushStr('\nendstream\nendobj\n');

  // 5: Content stream
  const contentStream = `q\n${pdfW} 0 0 ${pdfH} 0 0 cm\n/Im0 Do\nQ\n`;
  offsets.push(byteLen);
  pushStr(
    `5 0 obj\n<< /Length ${contentStream.length} >>\nstream\n${contentStream}endstream\nendobj\n`
  );

  const xrefOffset = byteLen;
  pushStr(`xref\n0 ${offsets.length}\n`);
  pushStr('0000000000 65535 f \n');
  for (let i = 1; i < offsets.length; i++) {
    pushStr(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
  }
  pushStr(
    `trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`
  );

  const merged = new Uint8Array(new ArrayBuffer(byteLen));
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.length;
  }
  return new Blob([merged], { type: 'application/pdf' });
}

function renderEasyBuyReceiptToCanvas(receipt: EasyBuyReceiptData): HTMLCanvasElement {
  const width = 920;
  const itemRowHeight = 46;
  const itemsHeight = Math.max(1, receipt.items.length) * itemRowHeight;
  const height = 1015 + itemsHeight;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;

  // White paper background
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);

  // Gold outer border
  ctx.strokeStyle = '#D4AF37';
  ctx.lineWidth = 6;
  ctx.strokeRect(14, 14, width - 28, height - 28);

  // Dark Purple Gradient Header
  const grad = ctx.createLinearGradient(0, 14, width, 210);
  grad.addColorStop(0, '#2E0A4F');
  grad.addColorStop(0.55, '#581C87');
  grad.addColorStop(1, '#3B0764');
  ctx.fillStyle = grad;
  ctx.fillRect(17, 17, width - 34, 195);

  // Gold accent strip under header
  ctx.fillStyle = '#FFD700';
  ctx.fillRect(17, 212, width - 34, 7);

  // Header Typography
  ctx.fillStyle = '#FFD700';
  ctx.font = '900 16px sans-serif';
  ctx.fillText('OFFICIAL EASYBUY APPROVAL RECEIPT', 52, 66);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = '900 36px sans-serif';
  ctx.fillText('NAZNET EASYBUY RECEIPT', 52, 118);

  ctx.fillStyle = '#E9D5FF';
  ctx.font = '600 18px sans-serif';
  ctx.fillText(
    `Receipt No: ${receipt.receiptNo}   •   Date: ${new Date(receipt.date).toLocaleDateString('en-GB')}`,
    52,
    158
  );

  ctx.fillStyle = '#FFD700';
  ctx.font = '800 16px sans-serif';
  ctx.fillText(
    receipt.loanType === 'union' && receipt.unionName
      ? `GROUP BUY • ${receipt.unionName.toUpperCase()}`
      : 'PERSONAL EASYBUY',
    52,
    190
  );

  // Subtle diagonal watermark across white body
  ctx.save();
  ctx.translate(width / 2, height / 2 + 60);
  ctx.rotate(-Math.PI / 7);
  ctx.fillStyle = 'rgba(107, 33, 168, 0.055)';
  ctx.font = '900 68px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('NAZNET EASYBUY', 0, 0);
  ctx.restore();
  ctx.textAlign = 'left';

  // Customer Details Card
  let y = 250;
  ctx.fillStyle = '#FAF5FF';
  ctx.strokeStyle = '#DDD6FE';
  ctx.lineWidth = 2;
  ctx.fillRect(46, y, width - 92, 118);
  ctx.strokeRect(46, y, width - 92, 118);

  ctx.fillStyle = '#6B21A8';
  ctx.font = '800 14px sans-serif';
  ctx.fillText('BUYER INFORMATION', 68, y + 30);

  ctx.fillStyle = '#111827';
  ctx.font = '800 22px sans-serif';
  ctx.fillText(receipt.userName, 68, y + 64);

  ctx.fillStyle = '#4B5563';
  ctx.font = '700 17px monospace';
  ctx.fillText(`UID: ${receipt.userUID}`, 68, y + 96);

  if (receipt.unionName) {
    ctx.fillStyle = '#6B21A8';
    ctx.font = '800 17px sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(`Union: ${receipt.unionName}`, width - 68, y + 64);
    ctx.fillStyle = '#059669';
    ctx.font = '800 16px sans-serif';
    ctx.fillText('STATUS: ACTIVE & APPROVED', width - 68, y + 96);
    ctx.textAlign = 'left';
  } else {
    ctx.fillStyle = '#059669';
    ctx.font = '800 17px sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText('STATUS: ACTIVE & APPROVED', width - 68, y + 72);
    ctx.textAlign = 'left';
  }

  // Items Table
  y += 148;
  ctx.fillStyle = '#3B0764';
  ctx.fillRect(46, y, width - 92, 42);
  ctx.fillStyle = '#FFD700';
  ctx.font = '800 14px sans-serif';
  ctx.fillText('#', 62, y + 27);
  ctx.fillText('ITEM NAME', 108, y + 27);
  ctx.fillText('QTY', 540, y + 27);
  ctx.fillText('PRICE', 625, y + 27);
  ctx.textAlign = 'right';
  ctx.fillText('TOTAL', width - 64, y + 27);
  ctx.textAlign = 'left';

  y += 42;
  receipt.items.forEach((it, idx) => {
    ctx.fillStyle = idx % 2 === 0 ? '#FFFFFF' : '#F9FAFB';
    ctx.fillRect(46, y, width - 92, itemRowHeight);
    ctx.strokeStyle = '#E5E7EB';
    ctx.lineWidth = 1;
    ctx.strokeRect(46, y, width - 92, itemRowHeight);

    ctx.fillStyle = '#6B7280';
    ctx.font = '700 16px sans-serif';
    ctx.fillText(String(idx + 1), 62, y + 29);

    ctx.fillStyle = '#111827';
    ctx.font = '700 16px sans-serif';
    const label = it.name.length > 38 ? `${it.name.slice(0, 37)}...` : it.name;
    ctx.fillText(label, 108, y + 29);

    ctx.fillStyle = '#374151';
    ctx.font = '700 16px monospace';
    ctx.fillText(String(it.qty), 548, y + 29);
    ctx.fillText(`₦${it.price.toLocaleString('en-NG')}`, 625, y + 29);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#111827';
    ctx.font = '800 16px monospace';
    ctx.fillText(`₦${it.total.toLocaleString('en-NG')}`, width - 64, y + 29);
    ctx.textAlign = 'left';

    y += itemRowHeight;
  });

  // Dedicated EasyBuy Installment Box (Purple + Gold Accent)
  y += 28;
  ctx.fillStyle = '#2E0A4F';
  ctx.fillRect(46, y, width - 92, 268);
  ctx.strokeStyle = '#FFD700';
  ctx.lineWidth = 3;
  ctx.strokeRect(46, y, width - 92, 268);

  ctx.fillStyle = '#FFD700';
  ctx.font = '900 16px sans-serif';
  ctx.fillText('EASYBUY SALE CREDIT & INSTALLMENT SCHEDULE', 70, y + 36);

  const rows: Array<[string, string, string]> = [
    ['Total Goods Value', `₦${receipt.totalAmount.toLocaleString('en-NG')}`, '#FFFFFF'],
    [
      `Down Payment Paid (${receipt.downPercent}%)`,
      `₦${receipt.firstDepositPaid.toLocaleString('en-NG')} (PAID)`,
      '#34D399',
    ],
    ['Remaining Goods Payment', `₦${receipt.remainingBalance.toLocaleString('en-NG')}`, '#FDE047'],
    ['Installment Duration', `${receipt.durationWeeks} Weeks`, '#FFFFFF'],
    ['Weekly Payment (Pay Small Small)', `₦${receipt.weeklyPayment.toLocaleString('en-NG')} / week`, '#C4B5FD'],
    ['Next Due Date & Time', receipt.nextDueLabel || formatEasyBuyDueDateTime(receipt.nextDueDate), '#FBBF24'],
  ];

  let ry = y + 72;
  rows.forEach(([k, v, color]) => {
    ctx.fillStyle = '#D8B4FE';
    ctx.font = '700 17px sans-serif';
    ctx.fillText(k, 70, ry);
    ctx.textAlign = 'right';
    ctx.fillStyle = color;
    ctx.font = '900 18px monospace';
    ctx.fillText(v, width - 70, ry);
    ctx.textAlign = 'left';
    ry += 34;
  });

  // Footer
  y += 304;
  if (receipt.approvedBy) {
    ctx.fillStyle = '#047857';
    ctx.font = '800 15px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(`APPROVED BY: ${receipt.approvedBy}`, width / 2, y);
    y += 28;
  }
  ctx.fillStyle = '#6B7280';
  ctx.font = '600 14px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(
    'Verified Digital Receipt • Naznet EasyBuy Financing • Keep this receipt for your records',
    width / 2,
    y
  );
  ctx.fillStyle = '#6B21A8';
  ctx.font = '800 14px monospace';
  ctx.fillText(`ORDER REF: ${receipt.orderCode}  |  APP REF: ${receipt.appCode}`, width / 2, y + 26);
  ctx.textAlign = 'left';

  return canvas;
}

export const EasyBuyReceiptModal: React.FC<EasyBuyReceiptModalProps> = ({
  receipt,
  onClose,
  onViewMyOrders,
}) => {
  const [feedback, setFeedback] = useState<string | null>(null);
  const [downloading, setDownloading] = useState(false);

  const showTempFeedback = (msg: string) => {
    setFeedback(msg);
    setTimeout(() => setFeedback(null), 3000);
  };

  const handleDownloadPdf = () => {
    setDownloading(true);
    try {
      const canvas = renderEasyBuyReceiptToCanvas(receipt);
      const jpegDataUrl = canvas.toDataURL('image/jpeg', 0.94);
      const pdfBlob = buildSinglePagePdfFromJpegDataUrl(jpegDataUrl, canvas.width, canvas.height);
      const url = URL.createObjectURL(pdfBlob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `Naznet-EasyBuy-Receipt-${receipt.receiptNo}.pdf`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      showTempFeedback(`Downloaded ${receipt.receiptNo}.pdf`);
    } catch {
      showTempFeedback('Unable to generate PDF on this device.');
    } finally {
      setDownloading(false);
    }
  };

  const handleShareReceipt = async () => {
    const itemLines = receipt.items
      .map(
        (it, idx) =>
          `${idx + 1}. ${it.name} x${it.qty} = ₦${it.total.toLocaleString('en-NG')}`
      )
      .join('\n');

    const summaryText = [
      `NAZNET EASYBUY RECEIPT`,
      `Receipt No: ${receipt.receiptNo}`,
      `Date: ${new Date(receipt.date).toLocaleDateString('en-GB')}`,
      `Member: ${receipt.userName} (${receipt.userUID})`,
      receipt.unionName ? `Union: ${receipt.unionName}` : null,
      ``,
      `ITEMS:`,
      itemLines,
      ``,
      `Total Goods Value: ₦${receipt.totalAmount.toLocaleString('en-NG')}`,
      `Down Payment Paid (${receipt.downPercent}%): ₦${receipt.firstDepositPaid.toLocaleString('en-NG')}`,
      `Remaining Goods Payment: ₦${receipt.remainingBalance.toLocaleString('en-NG')}`,
      `Installment Duration: ${receipt.durationWeeks} Weeks`,
      `Weekly Payment: ₦${receipt.weeklyPayment.toLocaleString('en-NG')}/wk (Monnify Bank Transfer)`,
      `Next Due: ${receipt.nextDueLabel || formatEasyBuyDueDateTime(receipt.nextDueDate)}`,
      receipt.approvedBy ? `Approved By: ${receipt.approvedBy}` : null,
    ]
      .filter(Boolean)
      .join('\n');

    try {
      if (typeof navigator !== 'undefined' && navigator.share) {
        await navigator.share({
          title: `Naznet EasyBuy Receipt ${receipt.receiptNo}`,
          text: summaryText,
        });
        showTempFeedback('Receipt shared successfully!');
        return;
      }
      if (typeof navigator !== 'undefined' && navigator.clipboard) {
        await navigator.clipboard.writeText(summaryText);
        showTempFeedback('Receipt summary copied to clipboard!');
        return;
      }
      showTempFeedback('Sharing is not supported in this browser.');
    } catch {
      // user cancelled share dialog
    }
  };

  return (
    <div className="fixed inset-0 z-[95] bg-black/85 backdrop-blur-md flex items-center justify-center p-3 sm:p-5 overflow-y-auto">
      <div className="w-full max-w-lg my-auto rounded-3xl overflow-hidden shadow-2xl border-2 border-[#FFD700]/80 bg-white text-slate-900 relative">
        {/* DARK PURPLE HEADER WITH GOLD ACCENT */}
        <div className="bg-gradient-to-br from-[#2E0A4F] via-[#581C87] to-[#3B0764] text-white p-5 relative border-b-4 border-[#FFD700]">
          <button
            type="button"
            onClick={onClose}
            aria-label="Close receipt"
            className="absolute top-4 right-4 p-1.5 rounded-full bg-white/15 hover:bg-white/25 text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>

          <div className="flex items-center gap-2 text-[#FFD700] text-[10px] font-black uppercase tracking-[0.18em]">
            <Award className="w-4 h-4" />
            <span>Official EasyBuy Approval Receipt</span>
          </div>

          <h2 className="text-xl sm:text-2xl font-black tracking-tight text-white mt-1">
            NAZNET EASYBUY RECEIPT
          </h2>

          <div className="mt-2.5 flex flex-wrap items-center gap-2 text-[11px]">
            <span className="px-2.5 py-1 rounded-lg bg-black/35 border border-[#FFD700]/40 font-mono font-black text-[#FFD700]">
              {receipt.receiptNo}
            </span>
            <span className="px-2.5 py-1 rounded-lg bg-white/10 font-bold text-purple-100">
              {new Date(receipt.date).toLocaleDateString('en-GB', {
                day: '2-digit',
                month: 'short',
                year: 'numeric',
              })}
            </span>
            <span className="px-2.5 py-1 rounded-lg bg-emerald-500/25 border border-emerald-400/40 font-black text-emerald-200 inline-flex items-center gap-1">
              <CheckCircle2 className="w-3.5 h-3.5" />
              APPROVED
            </span>
          </div>
        </div>

        {/* WHITE CARD BODY WITH SUBTLE NAZNET EASYBUY WATERMARK */}
        <div className="p-5 space-y-4 relative overflow-hidden bg-white max-h-[72vh] overflow-y-auto">
          <div
            aria-hidden="true"
            className="pointer-events-none select-none absolute inset-0 flex items-center justify-center opacity-[0.045] -rotate-12"
          >
            <span className="text-5xl sm:text-6xl font-black tracking-widest text-purple-950 whitespace-nowrap">
              NAZNET EASYBUY
            </span>
          </div>

          {/* Buyer Info Box */}
          <div className="relative z-10 p-3.5 rounded-2xl bg-purple-50/90 border border-purple-200 flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-[10px] font-black uppercase tracking-wider text-purple-700">
                Buyer Details
              </p>
              <p className="text-sm font-black text-slate-900 mt-0.5">{receipt.userName}</p>
              <p className="text-xs font-mono font-bold text-purple-800">{receipt.userUID}</p>
            </div>
            <div className="text-right">
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-purple-900 text-[#FFD700] text-[10px] font-black uppercase">
                {receipt.loanType === 'union' ? (
                  <>
                    <Users className="w-3 h-3" />
                    <span>Group Buy</span>
                  </>
                ) : (
                  <>
                    <ShieldCheck className="w-3 h-3" />
                    <span>Personal EasyBuy</span>
                  </>
                )}
              </span>
              {receipt.unionName && (
                <p className="text-[11px] font-black text-purple-900 mt-1">
                  Group: {receipt.unionName}
                </p>
              )}
            </div>
          </div>

          {/* Items Table */}
          <div className="relative z-10 rounded-2xl border border-slate-200 overflow-hidden">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="bg-[#3B0764] text-[#FFD700] text-[10px] uppercase font-black">
                  <th className="py-2.5 px-2.5">#</th>
                  <th className="py-2.5 px-2">Item Name</th>
                  <th className="py-2.5 px-2 text-center">Qty</th>
                  <th className="py-2.5 px-2 text-right">Price</th>
                  <th className="py-2.5 px-2.5 text-right">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {receipt.items.map((it, idx) => (
                  <tr key={`${it.productId}-${idx}`} className={idx % 2 === 0 ? 'bg-white' : 'bg-slate-50'}>
                    <td className="py-2.5 px-2.5 font-bold text-slate-500">{idx + 1}</td>
                    <td className="py-2.5 px-2 font-bold text-slate-900 leading-snug">{it.name}</td>
                    <td className="py-2.5 px-2 text-center font-mono font-bold text-slate-700">
                      {it.qty}
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono text-slate-700">
                      ₦{it.price.toLocaleString('en-NG')}
                    </td>
                    <td className="py-2.5 px-2.5 text-right font-mono font-black text-slate-900">
                      ₦{it.total.toLocaleString('en-NG')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Dedicated EasyBuy Sale Credit Details Box (Dark Purple + Gold Border) */}
          <div className="relative z-10 p-4 rounded-2xl bg-gradient-to-br from-[#2E0A4F] to-[#4C1D95] text-white border-2 border-[#FFD700] space-y-2 text-xs">
            <p className="text-[10px] font-black uppercase tracking-wider text-[#FFD700] flex items-center gap-1.5">
              <Calendar className="w-3.5 h-3.5" />
              <span>EasyBuy Sale Credit &amp; Installment Terms</span>
            </p>
            <div className="flex justify-between border-b border-purple-400/25 pb-1.5">
              <span className="text-purple-200">Total Goods Value</span>
              <span className="font-mono font-black text-white">
                ₦{receipt.totalAmount.toLocaleString('en-NG')}
              </span>
            </div>
            <div className="flex justify-between border-b border-purple-400/25 pb-1.5">
              <span className="text-purple-200">Down Payment Paid ({receipt.downPercent}%)</span>
              <span className="font-mono font-black text-emerald-300">
                ₦{receipt.firstDepositPaid.toLocaleString('en-NG')} ✅
              </span>
            </div>
            {receipt.interestFee > 0 && (
              <div className="flex justify-between border-b border-purple-400/25 pb-1.5">
                <span className="text-purple-200">Service Fee</span>
                <span className="font-mono font-bold text-amber-200">
                  +₦{receipt.interestFee.toLocaleString('en-NG')}
                </span>
              </div>
            )}
            <div className="flex justify-between border-b border-purple-400/25 pb-1.5">
              <span className="text-purple-200">Remaining Goods Payment</span>
              <span className="font-mono font-black text-[#FFD700] text-sm">
                ₦{receipt.remainingBalance.toLocaleString('en-NG')}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-purple-200">Duration</span>
              <span className="font-black text-white">{receipt.durationWeeks} Weeks</span>
            </div>
            <div className="flex justify-between">
              <span className="text-purple-200">Weekly Payment</span>
              <span className="font-mono font-black text-purple-100">
                ₦{receipt.weeklyPayment.toLocaleString('en-NG')}/wk
              </span>
            </div>
            <div className="flex justify-between pt-1">
              <span className="text-purple-200">Next Due</span>
              <span className="font-black text-amber-300">
                {receipt.nextDueLabel || formatEasyBuyDueDateTime(receipt.nextDueDate)}
              </span>
            </div>
            {receipt.approvedBy && (
              <div className="flex justify-between pt-2 mt-1 border-t border-purple-400/25">
                <span className="text-purple-200">Approved By</span>
                <span className="font-mono font-black text-emerald-300 text-right">
                  {receipt.approvedBy}
                </span>
              </div>
            )}
          </div>

          {feedback && (
            <div className="relative z-10 p-2.5 rounded-xl bg-emerald-50 border border-emerald-300 text-emerald-800 text-xs font-bold text-center">
              {feedback}
            </div>
          )}

          {/* Action Buttons */}
          <div className="relative z-10 grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
            <button
              type="button"
              disabled={downloading}
              onClick={handleDownloadPdf}
              className="py-3 px-4 rounded-xl bg-gradient-to-r from-[#581C87] to-[#7E22CE] hover:brightness-110 text-white text-xs font-black flex items-center justify-center gap-2 cursor-pointer shadow-md"
            >
              <Download className="w-4 h-4 text-[#FFD700]" />
              <span>{downloading ? 'Generating PDF...' : 'Download Receipt PDF'}</span>
            </button>

            <button
              type="button"
              onClick={handleShareReceipt}
              className="py-3 px-4 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-black flex items-center justify-center gap-2 cursor-pointer shadow-md"
            >
              <Share2 className="w-4 h-4" />
              <span>Share Receipt</span>
            </button>
          </div>

          {onViewMyOrders && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onViewMyOrders();
              }}
              className="relative z-10 w-full py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-purple-950 text-xs font-black flex items-center justify-center gap-2 cursor-pointer"
            >
              <ShoppingBag className="w-4 h-4 text-purple-700" />
              <span>View in My Orders</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
