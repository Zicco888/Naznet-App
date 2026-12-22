import React from 'react';
import { X, CheckCircle2, FileText, ShieldCheck } from 'lucide-react';

interface EasyBuyTermsModalProps {
  open: boolean;
  onClose: () => void;
  onAgree: () => void;
}

interface BilingualTermsSection {
  num: number;
  enTitle: string;
  enBody: string;
  haTitle: string;
  haBody: string;
}

const EASYBUY_TERMS_SECTIONS: BilingualTermsSection[] = [
  {
    num: 1,
    enTitle: 'What is EasyBuy?',
    enBody:
      'EasyBuy is Installment Sale of Goods Only. You buy physical goods and Pay Small Small weekly via Bank Transfer.',
    haTitle: 'Menene EasyBuy?',
    haBody:
      'EasyBuy tsarin sayen kaya ne kawai ta hanyar biyan kaɗan-kaɗan (Pay Small Small) kowane mako ta Bank Transfer.',
  },
  {
    num: 2,
    enTitle: '20% Down Payment (Monnify Bank Transfer)',
    enBody:
      'Pay 20% Down Payment via Bank Transfer into your Monnify EasyBuy Reserved Account. It is deducted from your EasyBuy Balance ONLY after Admin Approves. Naznet Balance (for Data & Bills) is never touched.',
    haTitle: 'First Deposit (20%) ta Bank Transfer',
    haBody:
      'Ana biyan 20% Down Payment ta Monnify Bank Transfer zuwa EasyBuy Balance. Za a cire shi KAWAI bayan Admin ya Approve. Ba a taɓa Naznet Balance ba.',
  },
  {
    num: 3,
    enTitle: 'Weekly Payment (Pay Small Small)',
    enBody:
      'Balance: Pay Small Small Weekly via Bank Transfer into your Monnify EasyBuy Reserved Account or from your EasyBuy Balance.',
    haTitle: 'Biyan Makomako (Pay Small Small)',
    haBody:
      'Kowane mako zaka biya sauran kuɗin kaya ta Monnify Bank Transfer ko daga EasyBuy Balance ɗinka.',
  },
  {
    num: 4,
    enTitle: 'Talk To Us',
    enBody:
      'If you have a problem or delay, contact the staff handling you (your Staff Code) before the payment date passes. We will listen and help you find a solution.',
    haTitle: 'Ka Yi Magana Da Mu',
    haBody:
      'Idan kana da matsala ko jinkiri, ka tuntuɓi staff da ke kula da kai (Staff Code ɗinka) kafin ranar biya ta wuce. Za mu ji ka, mu taimaka maka ka samu mafita.',
  },
  {
    num: 5,
    enTitle: 'Honesty & Truth',
    enBody:
      'Give true information (Name, NIN, Address, Guarantor). Your face photo is for verification only.',
    haTitle: 'Amana & Gaskiya',
    haBody:
      'Ka bayar da bayanai na gaskiya (Suna, NIN, Adireshi, Guarantor). Hoton fuskarka na tabbatarwa ne kaɗai.',
  },
  {
    num: 6,
    enTitle: 'Stars & Goods Credit',
    enBody:
      'If you pay on time, your Stars will increase and your Goods Credit will increase. Every payment reduces your Remaining Goods Payment and restores your Goods Credit.',
    haTitle: 'Stars & Goods Credit',
    haBody:
      'Idan ka biya a kan lokaci, Stars ɗinka za su ƙaru kuma Goods Credit ɗinka zai ƙaru. Duk biyan da ka yi yana rage sauran kuɗin kaya.',
  },
  {
    num: 7,
    enTitle: 'Privacy',
    enBody:
      'Your details (NIN, Photo, Address) will remain private. Only EasyBuy will see them for verification.',
    haTitle: 'Keɓance Bayanai',
    haBody:
      'Bayananka (NIN, Hoto, Adireshi) za su kasance sirri, EasyBuy kaɗai zai gani don tabbatarwa.',
  },
  {
    num: 8,
    enTitle: 'Cancel Application',
    enBody:
      'Before Admin Approves, you can cancel your application. After Approve, First Deposit will follow the rules.',
    haTitle: 'Soke Application',
    haBody:
      "Kafin Admin ya Approve, kana iya soke application ɗinka. Bayan Approve, First Deposit zai bi ka'ida.",
  },
  {
    num: 9,
    enTitle: 'Help',
    enBody: 'If you have any question, contact EasyBuy Support or your Staff.',
    haTitle: 'Taimako',
    haBody: 'Idan kana da tambaya, tuntuɓi EasyBuy Support ko Staff ɗinka.',
  },
];

export const EasyBuyTermsModal: React.FC<EasyBuyTermsModalProps> = ({
  open,
  onClose,
  onAgree,
}) => {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[85] bg-black/85 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in duration-150">
      <div className="w-full max-w-md bg-[#160b29] border border-purple-700/70 rounded-t-3xl sm:rounded-3xl max-h-[88vh] flex flex-col overflow-hidden shadow-2xl">
        {/* Header */}
        <div className="px-4 py-3.5 bg-[#120722] border-b border-purple-800/60 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-purple-600/25 border border-purple-500/40 flex items-center justify-center text-purple-300 shrink-0">
              <FileText className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-xs font-black text-white truncate">
                EasyBuy Terms &amp; Conditions / Sharuddan EasyBuy
              </h3>
              <p className="text-[10px] text-purple-300 truncate">
                English &amp; Hausa • Read carefully before you agree
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Terms"
            className="w-7 h-7 rounded-full bg-purple-950 border border-purple-800/70 flex items-center justify-center text-purple-300 hover:text-white cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Bilingual Terms Body (English first, Hausa directly underneath) */}
        <div className="p-4 overflow-y-auto space-y-3 scrollbar-none">
          <div className="p-3 rounded-2xl bg-amber-500/10 border border-amber-400/35 text-[11px] text-amber-100 leading-relaxed flex items-start gap-2">
            <ShieldCheck className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="font-semibold text-amber-100">
                These terms are designed to protect both you and EasyBuy with fairness, honesty, and ease.
              </p>
              <p className="text-[10.5px] text-amber-200/85">
                Wadannan sharuɗɗa an tsara su ne don kare haƙƙinka da na EasyBuy cikin adalci, gaskiya, da sauƙi.
              </p>
            </div>
          </div>

          <div className="space-y-2.5">
            {EASYBUY_TERMS_SECTIONS.map((sec) => (
              <div
                key={sec.num}
                className="p-3 rounded-2xl bg-[#22123d] border border-purple-800/50 space-y-2"
              >
                {/* English Section (FIRST) */}
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2">
                    <span className="w-5 h-5 rounded-lg bg-[#7B57FF]/30 border border-purple-500/50 text-[10px] font-black text-purple-200 flex items-center justify-center shrink-0">
                      {sec.num}
                    </span>
                    <h4 className="text-xs font-black text-white">{sec.enTitle}</h4>
                  </div>
                  <p className="text-[11px] text-purple-100 leading-relaxed pl-7">
                    {sec.enBody}
                  </p>
                </div>

                {/* Hausa Translation (SECOND, directly underneath) */}
                <div className="pl-7 pt-1.5 border-t border-purple-800/40 space-y-0.5">
                  <h5 className="text-[11px] font-bold text-amber-300">{sec.haTitle}</h5>
                  <p className="text-[11px] text-purple-200/90 leading-relaxed">
                    {sec.haBody}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Sticky Footer — English Buttons Only */}
        <div className="px-4 py-3 bg-[#120722] border-t border-purple-800/60 flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2.5 rounded-xl bg-purple-950 hover:bg-purple-900 border border-purple-800/70 text-purple-200 text-xs font-bold transition cursor-pointer"
          >
            Close
          </button>
          <button
            type="button"
            onClick={() => {
              onAgree();
              onClose();
            }}
            className="flex-1 py-2.5 px-3 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:brightness-110 active:scale-95 text-white text-xs font-black shadow-lg shadow-emerald-950/50 flex items-center justify-center gap-1.5 transition cursor-pointer"
          >
            <CheckCircle2 className="w-4 h-4" />
            <span>I Agree</span>
          </button>
        </div>
      </div>
    </div>
  );
};
