import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  ArrowLeft,
  Camera,
  RotateCcw,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  ShieldCheck,
  Upload,
  UserCheck,
} from 'lucide-react';
import {
  EasyBuyApplication,
  EasyBuyCartItem,
} from '../../utils/easyBuyStorage';
import {
  submitEasyBuyApplicationOnServer,
  VerifiedEasyBuyStaffResult,
} from '../../lib/easyBuyApi';
import { uploadImageToCloudinary, CLOUDINARY_KYC_FOLDER } from '../../lib/cloudinary';
import { compressImageToSmallDataUrl } from '../../lib/imageOptimization';
import { PhoneStatusBar } from '../common/PhoneStatusBar';

export interface EasyBuyPendingApplicationDraft {
  productId: string | number;
  productName: string;
  productImage: string;
  sellPrice: number;
  weeksDuration: number;
  downPercent: number;
  downPayment: number;
  weeklyPayment: number;
  customerName: string;
  customerPhone: string;
  nin: string;
  homeAddress: string;
  occupation: string;
  guarantorName: string;
  guarantorPhone: string;
  guarantorRelationship: string;
  loanType: 'personal' | 'union';
  unionId?: string;
  unionName?: string;
  items?: EasyBuyCartItem[];
  staff: NonNullable<VerifiedEasyBuyStaffResult['staff']>;
}

const DRAFT_STORAGE_KEY = 'naznet_easybuy_face_draft';

export function saveEasyBuyFaceDraft(draft: EasyBuyPendingApplicationDraft): void {
  try {
    sessionStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(draft));
  } catch {
    // ignore storage errors
  }
}

export function loadEasyBuyFaceDraft(): EasyBuyPendingApplicationDraft | null {
  try {
    const raw = sessionStorage.getItem(DRAFT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && parsed.productName && parsed.staff?.personalCode) {
      return parsed as EasyBuyPendingApplicationDraft;
    }
  } catch {
    // ignore
  }
  return null;
}

export function clearEasyBuyFaceDraft(): void {
  try {
    sessionStorage.removeItem(DRAFT_STORAGE_KEY);
  } catch {
    // ignore
  }
}

interface EasyBuyFacePhotoScreenProps {
  draft: EasyBuyPendingApplicationDraft | null;
  onBack: () => void;
  onSubmitted: (application: EasyBuyApplication, newEasyBuyBalance?: number) => void;
  onGoToMyOrders: () => void;
}

export const EasyBuyFacePhotoScreen: React.FC<EasyBuyFacePhotoScreenProps> = ({
  draft,
  onBack,
  onSubmitted,
  onGoToMyOrders,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fallbackInputRef = useRef<HTMLInputElement | null>(null);

  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraStarting, setCameraStarting] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);

  const [capturedPreviewUrl, setCapturedPreviewUrl] = useState<string | null>(null);
  const [capturedBlob, setCapturedBlob] = useState<Blob | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [submitStage, setSubmitStage] = useState<string>('');
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submittedApp, setSubmittedApp] = useState<EasyBuyApplication | null>(null);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // ignore
        }
      });
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraOpen(false);
  }, []);

  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, [stopCamera]);

  // Attach active MediaStream whenever video element mounts
  useEffect(() => {
    if (cameraOpen && streamRef.current && videoRef.current) {
      videoRef.current.srcObject = streamRef.current;
      videoRef.current.play().catch(() => {});
    }
  }, [cameraOpen]);

  const handleOpenCamera = async () => {
    setCameraError(null);
    setSubmitError(null);
    if (!navigator?.mediaDevices?.getUserMedia) {
      setCameraError(
        'Live camera is not supported on this browser. Please use the camera capture button below.'
      );
      return;
    }
    setCameraStarting(true);
    try {
      stopCamera();
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: 'user',
          width: { ideal: 720 },
          height: { ideal: 720 },
        },
        audio: false,
      });
      streamRef.current = stream;
      setCapturedPreviewUrl(null);
      setCapturedBlob(null);
      setCameraOpen(true);
    } catch (err: any) {
      setCameraError(
        err?.name === 'NotAllowedError'
          ? 'Camera permission denied. Allow camera access or use the direct camera upload button below.'
          : 'Could not open live camera. Please use the direct camera capture button below.'
      );
    } finally {
      setCameraStarting(false);
    }
  };

  const handleTakePhoto = () => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas) {
      setCameraError('Please open camera first before taking a photo.');
      return;
    }
    const vw = video.videoWidth || 640;
    const vh = video.videoHeight || 640;
    const size = Math.min(vw, vh);
    const sx = Math.floor((vw - size) / 2);
    const sy = Math.floor((vh - size) / 2);

    canvas.width = 640;
    canvas.height = 640;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Mirror horizontally to match selfie preview
    ctx.save();
    ctx.translate(canvas.width, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(video, sx, sy, size, size, 0, 0, canvas.width, canvas.height);
    ctx.restore();

    const dataUrl = canvas.toDataURL('image/jpeg', 0.88);
    setCapturedPreviewUrl(dataUrl);
    canvas.toBlob(
      (blob) => {
        if (blob) {
          setCapturedBlob(blob);
        }
      },
      'image/jpeg',
      0.88
    );
    setSubmitError(null);
    stopCamera();
  };

  const handleFallbackFileCapture = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setCameraError(null);
    setSubmitError(null);
    stopCamera();
    try {
      const preview = await compressImageToSmallDataUrl(file);
      setCapturedPreviewUrl(preview);
      setCapturedBlob(file);
    } catch {
      setCameraError('Could not read the selected photo. Please try again.');
    } finally {
      e.target.value = '';
    }
  };

  const handleRetake = () => {
    setCapturedPreviewUrl(null);
    setCapturedBlob(null);
    setSubmitError(null);
    handleOpenCamera();
  };

  const handleUsePhotoAndSubmit = async () => {
    if (!draft) {
      setSubmitError('Application details missing. Please go back and complete the form.');
      return;
    }
    if (!capturedPreviewUrl) {
      setSubmitError('You must take your face photo to continue');
      return;
    }

    setSubmitting(true);
    setSubmitError(null);

    try {
      // 1. Upload face photo to Cloudinary
      setSubmitStage('Uploading your face photo...');
      let facePhotoUrl = '';
      try {
        let uploadSource: Blob | File | null = capturedBlob;
        if (!uploadSource && capturedPreviewUrl.startsWith('data:image/')) {
          const blobRes = await fetch(capturedPreviewUrl);
          uploadSource = await blobRes.blob();
        }
        if (uploadSource) {
          const photoFile =
            uploadSource instanceof File
              ? uploadSource
              : new File([uploadSource], `easybuy-face-${Date.now()}.jpg`, {
                  type: 'image/jpeg',
                });
          facePhotoUrl = await uploadImageToCloudinary(photoFile, {
            folder: CLOUDINARY_KYC_FOLDER,
            maxWidth: 720,
            quality: 0.84,
          });
        }
      } catch (cloudErr) {
        console.warn('[EasyBuy Face Photo] Cloudinary upload failed, falling back to compressed image:', cloudErr);
        facePhotoUrl = capturedPreviewUrl;
      }

      if (!facePhotoUrl) {
        throw new Error('Could not upload your face photo. Please retake and try again.');
      }

      // 2. Submit loan application to Pending with staff_code + face_photo_url
      setSubmitStage('Sending application for Admin approval...');
      const res = await submitEasyBuyApplicationOnServer({
        productId: draft.productId,
        productName: draft.productName,
        productImage: draft.productImage,
        sellPrice: draft.sellPrice,
        weeksDuration: draft.weeksDuration,
        customerName: draft.customerName,
        customerPhone: draft.customerPhone,
        nin: draft.nin,
        homeAddress: draft.homeAddress,
        occupation: draft.occupation,
        guarantorName: draft.guarantorName,
        guarantorPhone: draft.guarantorPhone,
        guarantorRelationship: draft.guarantorRelationship,
        loanType: draft.loanType,
        unionId: draft.unionId,
        unionName: draft.unionName,
        items: draft.items,
        staff_code: draft.staff.personalCode,
        staff_name: draft.staff.name,
        staff_id: draft.staff.id,
        staff_role: draft.staff.roleTitle,
        staff_phone: draft.staff.phone,
        face_photo_url: facePhotoUrl,
      });

      if (!res.success || !res.application) {
        setSubmitError(res.message || 'Could not submit application. Please try again.');
        setSubmitting(false);
        setSubmitStage('');
        return;
      }

      clearEasyBuyFaceDraft();
      setSubmittedApp(res.application);
      onSubmitted(res.application, res.easybuyBalance);
    } catch (err: any) {
      setSubmitError(err?.message || 'Submission failed. Please try again.');
    } finally {
      setSubmitting(false);
      setSubmitStage('');
    }
  };

  if (!draft && !submittedApp) {
    return (
      <div className="flex flex-col h-full min-h-[640px] bg-[#1a0f2e] text-white">
        <PhoneStatusBar dark={true} />
        <div className="flex-1 flex flex-col items-center justify-center p-6 text-center space-y-4">
          <div className="w-16 h-16 rounded-full bg-amber-500/15 border border-amber-400/40 flex items-center justify-center text-amber-300">
            <AlertTriangle className="w-8 h-8" />
          </div>
          <div className="space-y-1 max-w-xs">
            <h2 className="text-base font-black text-white">No Pending Application Found</h2>
            <p className="text-xs text-purple-200 leading-relaxed">
              Please fill the EasyBuy Calculator &amp; Apply form first before taking your face photo.
            </p>
          </div>
          <button
            type="button"
            onClick={onBack}
            className="px-5 py-2.5 rounded-2xl bg-[#7B57FF] hover:brightness-110 text-white text-xs font-black cursor-pointer"
          >
            Back to EasyBuy Shop
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full min-h-[640px] bg-[#1a0f2e] text-white font-sans relative overflow-hidden">
      <PhoneStatusBar dark={true} />

      {/* Top Header */}
      <header className="px-4 py-3 bg-[#130924] border-b border-purple-900/50 flex items-center justify-between sticky top-0 z-30">
        <div className="flex items-center gap-2.5 min-w-0">
          {!submittedApp && (
            <button
              type="button"
              disabled={submitting}
              onClick={() => {
                stopCamera();
                onBack();
              }}
              className="w-8 h-8 rounded-full bg-purple-900/50 border border-purple-700/50 flex items-center justify-center text-purple-200 hover:bg-purple-800 transition cursor-pointer shrink-0 disabled:opacity-50"
              aria-label="Back to EasyBuy Form"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
          )}
          <div className="min-w-0">
            <h1 className="text-sm font-black text-white truncate">
              {submittedApp ? 'Application Sent' : 'Take Your Face Photo'}
            </h1>
            <p className="text-[10px] text-purple-300 truncate">
              {submittedApp
                ? 'Waiting for Admin Approval'
                : 'Step 2 of 2 • Face Verification (NIN / BVN Style)'}
            </p>
          </div>
        </div>
        <span className="text-[9px] font-black uppercase px-2 py-1 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/40 shrink-0">
          EasyBuy KYC
        </span>
      </header>

      <main className="flex-1 overflow-y-auto px-4 py-5 pb-24 scrollbar-none">
        {submittedApp ? (
          /* ================= FINAL SUCCESS STATE ================= */
          <div className="max-w-sm mx-auto text-center space-y-4 py-3">
            <div className="relative w-24 h-24 mx-auto">
              {submittedApp.face_photo_url ? (
                <img
                  src={submittedApp.face_photo_url}
                  alt={submittedApp.customerName}
                  className="w-24 h-24 rounded-full object-cover border-4 border-emerald-400 shadow-xl shadow-emerald-950/60"
                />
              ) : (
                <div className="w-24 h-24 rounded-full bg-emerald-500/20 border-2 border-emerald-400 flex items-center justify-center text-emerald-400">
                  <CheckCircle2 className="w-12 h-12" />
                </div>
              )}
              <span className="absolute -bottom-1 -right-1 w-8 h-8 rounded-full bg-emerald-500 border-2 border-[#1a0f2e] flex items-center justify-center text-white shadow-md">
                <CheckCircle2 className="w-4 h-4" />
              </span>
            </div>

            <div className="space-y-1.5">
              <h2 className="text-base font-black text-white">
                Application Sent - Waiting for Admin Approval
              </h2>
              <p className="text-xs text-emerald-200 leading-relaxed font-semibold">
                ₦{(submittedApp.downPaymentAmount ?? submittedApp.downAmount).toLocaleString()} First
                Deposit (20% Down Payment) will be deducted from your EasyBuy Balance{' '}
                <strong>ONLY after Admin Approves</strong>.
              </p>
            </div>

            <div className="p-3.5 rounded-2xl bg-[#251545] border border-purple-700/60 text-left text-xs space-y-1.5">
              <div className="flex justify-between gap-2">
                <span className="text-purple-300">Application ID:</span>
                <span className="font-mono font-bold text-white">
                  {submittedApp.appCode || submittedApp.id}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-purple-300">Product:</span>
                <span className="font-bold text-white truncate max-w-[180px]">
                  {submittedApp.productName}
                </span>
              </div>
              {submittedApp.staff_code && (
                <div className="flex justify-between gap-2">
                  <span className="text-purple-300">Handling Staff:</span>
                  <span className="font-bold text-emerald-300 text-right">
                    {submittedApp.staff_name} ({submittedApp.staff_code})
                  </span>
                </div>
              )}
              <div className="flex justify-between gap-2">
                <span className="text-purple-300">20% Down Payment (On Approve):</span>
                <span className="font-black text-amber-300">
                  ₦{(submittedApp.downPaymentAmount ?? submittedApp.downAmount).toLocaleString()}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-purple-300">Weekly Payment:</span>
                <span className="font-black text-white">
                  ₦{submittedApp.weeklyAmount.toLocaleString()} × {submittedApp.weeksDuration} Wks
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={onGoToMyOrders}
              className="w-full py-3 rounded-2xl bg-gradient-to-r from-[#AF2EBF] to-[#7B57FF] text-white text-xs font-black shadow-lg shadow-purple-900/50 hover:brightness-110 active:scale-95 transition cursor-pointer"
            >
              View My Orders &amp; Payments
            </button>
          </div>
        ) : (
          /* ================= FACE PHOTO CAPTURE STEP ================= */
          <div className="max-w-sm mx-auto space-y-4">
            {/* Title & Instruction */}
            <div className="text-center space-y-1.5">
              <h2 className="text-lg font-black text-white tracking-tight">
                Take Your Face Photo
              </h2>
              <p className="text-xs text-purple-200 leading-relaxed">
                Take a clear photo, make sure your face fills the circle. This photo will verify it is you.
              </p>
            </div>

            {/* Handling Staff & Application Quick Pill */}
            {draft && (
              <div className="p-2.5 rounded-2xl bg-[#251545] border border-purple-700/60 flex items-center justify-between gap-2 text-[11px]">
                <div className="min-w-0">
                  <p className="font-black text-white truncate">{draft.productName}</p>
                  <p className="text-[10px] text-emerald-300 font-bold flex items-center gap-1 mt-0.5 truncate">
                    <UserCheck className="w-3 h-3 shrink-0" />
                    <span className="truncate">
                      Staff: {draft.staff.name} ({draft.staff.personalCode})
                    </span>
                  </p>
                </div>
                <span className="text-xs font-black text-amber-300 shrink-0 font-mono">
                  ₦{draft.sellPrice.toLocaleString()}
                </span>
              </div>
            )}

            {/* BIG CENTER CIRCLE (NIN / BVN Style) */}
            <div className="flex flex-col items-center justify-center py-2">
              <div
                className={`relative w-60 h-60 sm:w-64 sm:h-64 rounded-full overflow-hidden flex items-center justify-center transition-all shadow-2xl ${
                  capturedPreviewUrl
                    ? 'ring-4 ring-emerald-400 border-4 border-emerald-500/40 bg-[#0e071c]'
                    : cameraOpen
                    ? 'ring-4 ring-[#7B57FF] border-4 border-purple-400/40 bg-black'
                    : 'border-4 border-dashed border-purple-400/70 bg-[#120824]'
                }`}
              >
                {capturedPreviewUrl ? (
                  <img
                    src={capturedPreviewUrl}
                    alt="Captured face preview"
                    className="w-full h-full object-cover"
                  />
                ) : cameraOpen ? (
                  <>
                    <video
                      ref={videoRef}
                      autoPlay
                      playsInline
                      muted
                      className="w-full h-full object-cover scale-x-[-1]"
                    />
                    {/* Biometric face alignment overlay inside circle */}
                    <div className="pointer-events-none absolute inset-4 rounded-full border-2 border-dashed border-emerald-400/70" />
                  </>
                ) : (
                  <div className="text-center px-6 space-y-2">
                    <div className="w-16 h-16 rounded-full bg-purple-600/20 border border-purple-500/40 flex items-center justify-center mx-auto text-purple-300">
                      <Camera className="w-8 h-8" />
                    </div>
                    <p className="text-xs font-bold text-purple-200">
                      Center your face inside this circle
                    </p>
                    <p className="text-[10px] text-purple-400">
                      Tap &quot;Open Camera&quot; to start your front camera
                    </p>
                  </div>
                )}

                {capturedPreviewUrl && (
                  <span className="absolute bottom-3 px-2.5 py-1 rounded-full bg-emerald-600/95 text-white text-[10px] font-black shadow-lg flex items-center gap-1">
                    <CheckCircle2 className="w-3 h-3" />
                    <span>Photo Captured - Ready to Submit</span>
                  </span>
                )}
              </div>

              <canvas ref={canvasRef} className="hidden" />
              <input
                ref={fallbackInputRef}
                type="file"
                accept="image/*"
                capture="user"
                onChange={handleFallbackFileCapture}
                className="hidden"
              />
            </div>

            {/* Camera Controls Row */}
            <div className="grid grid-cols-2 gap-2">
              {!cameraOpen && !capturedPreviewUrl && (
                <button
                  type="button"
                  disabled={cameraStarting || submitting}
                  onClick={handleOpenCamera}
                  className="col-span-2 py-3 rounded-2xl bg-[#7B57FF] hover:brightness-110 active:scale-95 text-white text-xs font-black flex items-center justify-center gap-2 shadow-lg shadow-purple-950/60 transition cursor-pointer disabled:opacity-50"
                >
                  {cameraStarting ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Camera className="w-4 h-4" />
                  )}
                  <span>{cameraStarting ? 'Opening Camera...' : 'Open Camera'}</span>
                </button>
              )}

              {cameraOpen && !capturedPreviewUrl && (
                <>
                  <button
                    type="button"
                    onClick={handleTakePhoto}
                    className="col-span-2 py-3 rounded-2xl bg-emerald-600 hover:bg-emerald-500 active:scale-95 text-white text-xs font-black flex items-center justify-center gap-2 shadow-lg shadow-emerald-950/60 transition cursor-pointer"
                  >
                    <Camera className="w-4 h-4" />
                    <span>Take Photo</span>
                  </button>
                </>
              )}

              {capturedPreviewUrl && (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleRetake}
                  className="col-span-2 py-2.5 rounded-2xl bg-[#251545] hover:bg-[#311c59] border border-purple-600/60 text-purple-100 text-xs font-bold flex items-center justify-center gap-2 transition cursor-pointer disabled:opacity-50"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>Retake</span>
                </button>
              )}

              {/* Direct device camera / photo fallback (always accessible if browser blocks getUserMedia) */}
              <button
                type="button"
                disabled={submitting}
                onClick={() => fallbackInputRef.current?.click()}
                className="col-span-2 py-2 rounded-xl bg-purple-950/70 hover:bg-purple-900/70 border border-purple-800/60 text-purple-300 text-[11px] font-bold flex items-center justify-center gap-1.5 transition cursor-pointer disabled:opacity-50"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Use Device Camera App (Alternative)</span>
              </button>
            </div>

            {/* Camera / Validation Errors */}
            {cameraError && (
              <div className="p-2.5 rounded-xl bg-amber-950/70 border border-amber-500/50 text-amber-200 text-[11px] flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                <span>{cameraError}</span>
              </div>
            )}

            {!capturedPreviewUrl ? (
              <div className="p-2.5 rounded-xl bg-rose-950/60 border border-rose-500/40 text-rose-200 text-[11px] font-bold text-center">
                You must take your face photo to continue
              </div>
            ) : (
              <div className="p-2.5 rounded-xl bg-emerald-950/65 border border-emerald-500/45 text-emerald-200 text-[11px] font-bold text-center flex items-center justify-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>Photo Captured - Ready to Submit</span>
              </div>
            )}

            {submitError && (
              <div className="p-2.5 rounded-xl bg-rose-950/85 border border-rose-500/60 text-rose-200 text-[11px] flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                <span>{submitError}</span>
              </div>
            )}

            {/* Final Submit Button — Disabled until photo captured */}
            <button
              type="button"
              disabled={!capturedPreviewUrl || submitting}
              onClick={handleUsePhotoAndSubmit}
              className={`w-full py-3.5 rounded-2xl text-xs font-black flex items-center justify-center gap-2 transition shadow-lg ${
                !capturedPreviewUrl || submitting
                  ? 'bg-slate-800 text-slate-400 border border-slate-700 cursor-not-allowed'
                  : 'bg-gradient-to-r from-emerald-600 to-teal-600 hover:brightness-110 active:scale-95 text-white shadow-emerald-950/60 cursor-pointer'
              }`}
            >
              {submitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>{submitStage || 'Submitting...'}</span>
                </>
              ) : (
                <>
                  <ShieldCheck className="w-4 h-4" />
                  <span>Use This Photo &amp; Submit Application</span>
                </>
              )}
            </button>
          </div>
        )}
      </main>
    </div>
  );
};
