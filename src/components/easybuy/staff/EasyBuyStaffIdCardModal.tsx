import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  X,
  Printer,
  Download,
  ShieldCheck,
  Building2,
  Phone,
  Copy,
  Check,
  QrCode,
  ArrowUpRight,
  Loader2,
} from 'lucide-react';
import {
  EasyBuyStaffMember,
  EASYBUY_ROLE_META,
} from '../../../lib/easyBuyStaffTypes';

interface EasyBuyStaffIdCardModalProps {
  staff: EasyBuyStaffMember;
  onClose: () => void;
  onOpenDemoAccount?: (staff: EasyBuyStaffMember) => void;
  openingDemo?: boolean;
}

function loadImageElement(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    if (!src) {
      resolve(null);
      return;
    }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

export const EasyBuyStaffIdCardModal: React.FC<EasyBuyStaffIdCardModalProps> = ({
  staff,
  onClose,
  onOpenDemoAccount,
  openingDemo = false,
}) => {
  const isDemoAccount = staff.is_demo === true && staff.staff_type === 'demo';
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [downloading, setDownloading] = useState(false);
  const [copied, setCopied] = useState(false);

  const meta = EASYBUY_ROLE_META[staff.role];
  const roleShort = meta?.shortTitle || staff.role;
  const roleTitle = meta?.title || staff.role;
  const personalCode = staff.personalCode || staff.staffCode;
  const qrPayload = JSON.stringify({
    brand: 'NAZNET EASYBUY OFFICIAL STAFF',
    code: personalCode,
    uid: staff.staffCode,
    name: staff.name,
    role: roleTitle,
    branch: staff.branch || 'Jos Main',
    status: staff.status.toUpperCase(),
  });

  useEffect(() => {
    let active = true;
    QRCode.toDataURL(qrPayload, {
      width: 240,
      margin: 1,
      color: { dark: '#1e0638', light: '#ffffff' },
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [qrPayload]);

  const handleCopyCode = async () => {
    try {
      await navigator.clipboard.writeText(personalCode);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleDownloadId = async () => {
    setDownloading(true);
    try {
      const w = 900;
      const h = 560;
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d')!;

      // Card background gradient
      const bg = ctx.createLinearGradient(0, 0, w, h);
      bg.addColorStop(0, '#140526');
      bg.addColorStop(0.55, '#2b0b52');
      bg.addColorStop(1, '#120621');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      // Gold outer frame
      ctx.strokeStyle = '#F59E0B';
      ctx.lineWidth = 6;
      ctx.strokeRect(14, 14, w - 28, h - 28);

      // Header band
      const headerGrad = ctx.createLinearGradient(17, 17, w - 17, 125);
      headerGrad.addColorStop(0, '#6D28D9');
      headerGrad.addColorStop(1, '#9333EA');
      ctx.fillStyle = headerGrad;
      ctx.fillRect(17, 17, w - 34, 108);

      // Gold underline
      ctx.fillStyle = '#FACC15';
      ctx.fillRect(17, 125, w - 34, 6);

      // Header text
      ctx.fillStyle = '#FDE047';
      ctx.font = '900 15px sans-serif';
      ctx.fillText('OFFICIAL VERIFIED STAFF IDENTITY CARD', 46, 56);

      ctx.fillStyle = '#FFFFFF';
      ctx.font = '900 32px sans-serif';
      ctx.fillText('NAZNET EASYBUY', 46, 98);

      // Status pill top right
      ctx.fillStyle = staff.status === 'active' ? '#10B981' : '#EF4444';
      ctx.fillRect(w - 190, 44, 142, 38);
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '900 15px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(staff.status === 'active' ? 'VERIFIED ACTIVE' : 'SUSPENDED', w - 119, 69);
      ctx.textAlign = 'left';

      // Photo or Initials Box
      const photoX = 48;
      const photoY = 160;
      const photoSize = 158;
      const photoImg = staff.photo ? await loadImageElement(staff.photo) : null;
      ctx.save();
      ctx.fillStyle = '#3B0764';
      ctx.fillRect(photoX, photoY, photoSize, photoSize);
      if (photoImg) {
        ctx.drawImage(photoImg, photoX, photoY, photoSize, photoSize);
      } else {
        ctx.fillStyle = '#E9D5FF';
        ctx.font = '900 56px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(
          staff.name.slice(0, 2).toUpperCase(),
          photoX + photoSize / 2,
          photoY + photoSize / 2 + 20
        );
        ctx.textAlign = 'left';
      }
      ctx.strokeStyle = '#FACC15';
      ctx.lineWidth = 4;
      ctx.strokeRect(photoX, photoY, photoSize, photoSize);
      ctx.restore();

      // Staff details center
      const infoX = 232;
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '900 30px sans-serif';
      ctx.fillText(staff.name, infoX, 196);

      ctx.fillStyle = '#FCD34D';
      ctx.font = '800 19px sans-serif';
      ctx.fillText(roleTitle, infoX, 228);

      // Big Bold Staff Code Box
      ctx.fillStyle = '#090314';
      ctx.fillRect(infoX, 246, 396, 66);
      ctx.strokeStyle = '#A855F7';
      ctx.lineWidth = 2.5;
      ctx.strokeRect(infoX, 246, 396, 66);

      ctx.fillStyle = '#C084FC';
      ctx.font = '800 12px sans-serif';
      ctx.fillText('PERSONAL STAFF CODE', infoX + 14, 267);

      ctx.fillStyle = '#34D399';
      ctx.font = '900 26px monospace';
      ctx.fillText(personalCode, infoX + 14, 299);

      // Meta lines
      ctx.fillStyle = '#CBD5E1';
      ctx.font = '700 16px sans-serif';
      ctx.fillText(`UID: ${staff.staffCode}   •   Branch: ${staff.branch || 'Jos Main'}`, infoX, 344);
      ctx.fillText(`Phone: ${staff.phone || 'N/A'}`, infoX, 372);
      ctx.fillText(`Email: ${staff.email}`, infoX, 400);

      // QR Code on right
      const qrImg = qrDataUrl ? await loadImageElement(qrDataUrl) : null;
      const qrBoxX = w - 232;
      const qrBoxY = 160;
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(qrBoxX, qrBoxY, 184, 212);
      if (qrImg) {
        ctx.drawImage(qrImg, qrBoxX + 12, qrBoxY + 12, 160, 160);
      }
      ctx.fillStyle = '#1E0638';
      ctx.font = '900 12px monospace';
      ctx.textAlign = 'center';
      ctx.fillText('SCAN TO VERIFY', qrBoxX + 92, qrBoxY + 196);
      ctx.textAlign = 'left';

      // Bottom Hausa/English customer verification banner
      ctx.fillStyle = 'rgba(168, 85, 247, 0.22)';
      ctx.fillRect(46, 434, w - 92, 84);
      ctx.strokeStyle = 'rgba(250, 204, 21, 0.55)';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(46, 434, w - 92, 84);

      ctx.fillStyle = '#FDE047';
      ctx.font = '800 16px sans-serif';
      ctx.fillText(
        `Customer Verification: "Ni ne ${personalCode} — EasyBuy ${roleShort}"`,
        64,
        468
      );
      ctx.fillStyle = '#E2E8F0';
      ctx.font = '600 14px sans-serif';
      ctx.fillText(
        'Always verify this Staff Code with Naznet EasyBuy before handing over cash or goods.',
        64,
        498
      );

      const pngUrl = canvas.toDataURL('image/png');
      const link = document.createElement('a');
      link.href = pngUrl;
      link.download = `EasyBuy-Staff-ID-${personalCode}.png`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[95] bg-black/80 backdrop-blur-md flex items-center justify-center p-4 overflow-y-auto">
      <div className="w-full max-w-xl my-auto rounded-3xl bg-slate-950 border-2 border-amber-400/70 shadow-2xl overflow-hidden">
        {/* Top Modal Controls */}
        <div className="px-5 py-3.5 bg-gradient-to-r from-[#2E0A4F] via-[#581C87] to-[#3B0764] border-b-2 border-amber-400 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-amber-300" />
            <div>
              <p className="text-[10px] font-black uppercase tracking-widest text-amber-300">
                Official EasyBuy Staff ID Card
              </p>
              <h3 className="text-sm font-black text-white">NAZNET EASYBUY VERIFIED STAFF</h3>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Staff ID Card"
            className="p-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Printable ID Card Body */}
        <div className="p-5 bg-gradient-to-br from-[#130624] via-[#21093d] to-[#0f051d] space-y-4">
          <div className="flex flex-col sm:flex-row items-center sm:items-start gap-4">
            {/* Avatar / Photo */}
            <div className="shrink-0 flex flex-col items-center gap-2">
              {staff.photo ? (
                <img
                  src={staff.photo}
                  alt={staff.name}
                  className="w-24 h-24 rounded-2xl object-cover border-2 border-amber-400 shadow-lg"
                />
              ) : (
                <div className="w-24 h-24 rounded-2xl bg-purple-900/70 border-2 border-amber-400 flex items-center justify-center text-2xl font-black text-amber-200 shadow-lg">
                  {staff.name.slice(0, 2).toUpperCase()}
                </div>
              )}
              <span
                className={`px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase ${
                  staff.status === 'active'
                    ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/50'
                    : 'bg-rose-500/20 text-rose-300 border border-rose-500/50'
                }`}
              >
                {staff.status === 'active' ? 'Verified Active' : 'Suspended'}
              </span>
            </div>

            {/* Identity Details */}
            <div className="flex-1 text-center sm:text-left space-y-2 min-w-0">
              <div>
                <div className="flex items-center justify-center sm:justify-start gap-2 flex-wrap">
                  <h4 className="text-lg font-black text-white leading-tight">{staff.name}</h4>
                  {isDemoAccount && (
                    <span className="px-2 py-0.5 rounded-md bg-amber-500/20 text-amber-300 border border-amber-400/50 text-[10px] font-black uppercase tracking-wider">
                      DEMO
                    </span>
                  )}
                </div>
                <p className="text-xs font-bold text-amber-300 mt-0.5">{roleTitle}</p>
              </div>

              {/* Big Bold Personal Staff Code */}
              <div className="p-3 rounded-2xl bg-slate-950/90 border border-purple-500/60 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-[9px] font-black uppercase tracking-wider text-purple-300">
                    Unique Staff Code
                  </p>
                  <p className="text-lg sm:text-xl font-mono font-black text-emerald-300 tracking-wide truncate">
                    {personalCode}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleCopyCode}
                  className="px-2.5 py-1.5 rounded-xl bg-purple-700/70 hover:bg-purple-600 text-white text-[10px] font-black inline-flex items-center gap-1 shrink-0 cursor-pointer"
                >
                  {copied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                  <span>{copied ? 'Copied' : 'Copy'}</span>
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11px] text-slate-300 pt-1">
                <div className="flex items-center justify-center sm:justify-start gap-1.5">
                  <Building2 className="w-3.5 h-3.5 text-purple-400 shrink-0" />
                  <span>
                    Branch: <strong className="text-white">{staff.branch || 'Jos Main'}</strong>
                  </span>
                </div>
                <div className="flex items-center justify-center sm:justify-start gap-1.5">
                  <Phone className="w-3.5 h-3.5 text-purple-400 shrink-0" />
                  <span className="font-mono">{staff.phone || 'N/A'}</span>
                </div>
                <div className="sm:col-span-2 text-[10px] text-slate-400 font-mono">
                  UID: {staff.staffCode} • {staff.email}
                </div>
              </div>
            </div>

            {/* Scannable QR Code */}
            <div className="shrink-0 p-2.5 rounded-2xl bg-white text-center shadow-lg border-2 border-purple-400/50">
              {qrDataUrl ? (
                <img src={qrDataUrl} alt={`QR ${personalCode}`} className="w-28 h-28" />
              ) : (
                <div className="w-28 h-28 flex items-center justify-center text-purple-900">
                  <QrCode className="w-12 h-12" />
                </div>
              )}
              <p className="text-[9px] font-mono font-black text-purple-950 mt-1">
                SCAN TO VERIFY
              </p>
            </div>
          </div>

          {/* Field Verification Banner */}
          <div className="p-3 rounded-2xl bg-purple-950/60 border border-amber-400/40 text-xs space-y-0.5">
            <p className="font-black text-amber-300">
              Field ID Verification: &ldquo;Ni ne {personalCode} — EasyBuy {roleShort}&rdquo;
            </p>
            <p className="text-[11px] text-slate-300">
              Show this card and QR code to customers during cash recovery, delivery, or KYC
              onboarding so they can verify your identity.
            </p>
          </div>
        </div>

        {/* Action Footer */}
        <div className="px-5 py-4 bg-slate-950 border-t border-slate-800 flex items-center justify-between gap-2.5 flex-wrap">
          <div>
            {isDemoAccount && typeof onOpenDemoAccount === 'function' && (
              <button
                type="button"
                disabled={openingDemo || staff.status === 'suspended'}
                onClick={() => onOpenDemoAccount(staff)}
                className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-black inline-flex items-center gap-1.5 cursor-pointer shadow-lg shadow-emerald-950/50"
              >
                {openingDemo ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <ArrowUpRight className="w-4 h-4" />
                )}
                <span>{openingDemo ? 'Opening...' : 'Open Account'}</span>
              </button>
            )}
          </div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <button
              type="button"
              onClick={() => window.print()}
              className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-xs font-black inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Printer className="w-4 h-4" />
              <span>Print ID</span>
            </button>
            <button
              type="button"
              disabled={downloading}
              onClick={handleDownloadId}
              className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-[#AF2EBF] to-[#7B57FF] hover:brightness-110 text-white text-xs font-black inline-flex items-center gap-1.5 cursor-pointer shadow-lg"
            >
              <Download className="w-4 h-4" />
              <span>{downloading ? 'Generating PNG...' : 'Download ID'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
