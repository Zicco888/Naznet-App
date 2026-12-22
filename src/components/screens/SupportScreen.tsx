import React, { useState, useEffect, useRef } from 'react';
import { useApp } from '../../context/AppContext';
import { PhoneStatusBar } from '../common/PhoneStatusBar';
import {
  ArrowLeft,
  Headphones,
  MessageSquare,
  Mail,
  HelpCircle,
  ChevronRight,
  Send,
  X,
  ExternalLink,
  CheckCircle2,
  Clock,
  Sparkles,
} from 'lucide-react';
import { getCurrentNaznetUser } from '../../utils/userStorage';
import {
  SupportChatMessage,
  getSupportChatMessages,
  sendUserChatMessage,
  markSupportChatAsRead,
  SUPPORT_WHATSAPP_NUMBER,
  SUPPORT_WHATSAPP_INTL,
  SUPPORT_EMAIL,
} from '../../utils/supportChatStorage';

export const SupportScreen: React.FC = () => {
  const { goBack, user, referralSettings } = useApp();
  const [showLiveChat, setShowLiveChat] = useState(false);
  const [showFaqs, setShowFaqs] = useState(false);
  const [expandedFaqIndex, setExpandedFaqIndex] = useState<number | null>(null);

  // User details
  const currentUser = getCurrentNaznetUser();
  const accountNumber = currentUser.accountNumber || user?.virtualAccountWema?.accountNumber || 'Pending';
  const userName = currentUser.name || user?.fullName || 'User';

  // Live Chat state
  const [messages, setMessages] = useState<SupportChatMessage[]>(() =>
    getSupportChatMessages(accountNumber)
  );
  const [inputMsg, setInputMsg] = useState('');
  const chatEndRef = useRef<HTMLDivElement>(null);

  // Sync chat messages via live events (no polling interval)
  useEffect(() => {
    const fetchLatest = () => {
      const latest = getSupportChatMessages(accountNumber);
      setMessages(latest);
      if (showLiveChat) {
        markSupportChatAsRead(accountNumber, 'user');
      }
    };

    fetchLatest();

    const handleChatUpdated = () => {
      fetchLatest();
    };

    window.addEventListener('naznet_support_chat_updated', handleChatUpdated);
    window.addEventListener('storage', handleChatUpdated);

    return () => {
      window.removeEventListener('naznet_support_chat_updated', handleChatUpdated);
      window.removeEventListener('storage', handleChatUpdated);
    };
  }, [accountNumber, showLiveChat]);

  // Scroll to bottom on open or new messages
  useEffect(() => {
    if (showLiveChat) {
      markSupportChatAsRead(accountNumber, 'user');
      setTimeout(() => {
        chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
      }, 100);
    }
  }, [showLiveChat, messages.length]);

  const handleSendChatMessage = (e: React.FormEvent) => {
    e.preventDefault();
    if (!inputMsg.trim()) return;

    try {
      sendUserChatMessage(accountNumber, inputMsg);
      setInputMsg('');
      setMessages(getSupportChatMessages(accountNumber));
      setTimeout(() => {
        chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
      }, 50);
    } catch (err: any) {
      alert(err.message || 'Could not send message');
    }
  };

  // WhatsApp click handler
  const handleOpenWhatsApp = () => {
    const text = `Hello Naznet Support, My account is ${accountNumber} (${userName}) I need help`;
    const url = `https://wa.me/${SUPPORT_WHATSAPP_INTL}?text=${encodeURIComponent(text)}`;
    window.open(url, '_blank');
  };

  // Email click handler
  const handleOpenEmail = () => {
    const subject = `Naznet Support - ${accountNumber}`;
    window.location.href = `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(subject)}`;
  };

  const faqsList = [
    {
      q: 'How does the referral bonus program work?',
      a: referralSettings.is_active
        ? `Share your unique referral code. When a friend registers and makes their first purchase of any service, you automatically receive ₦${referralSettings.amount_per_referral.toLocaleString()} credited to your referral balance. Minimum withdrawal is ₦${referralSettings.min_withdrawal.toLocaleString()} directly to your main wallet balance.`
        : 'Referral paused by Admin. New referral bonuses and withdrawals will resume once re-enabled.',
    },
    {
      q: 'How fast is data and airtime delivery?',
      a: 'Data and airtime top-ups are instant (delivered within 5 to 15 seconds) directly to the destination phone number via telecom direct routes.',
    },
    {
      q: 'How do I fund my wallet with Wema Bank?',
      a: 'Open your banking app, transfer funds to Wema Bank using your dedicated Naznet virtual account number displayed on your Home/Fund Wallet screen. Your wallet balance is automatically credited within seconds.',
    },
    {
      q: 'What if my electricity token does not generate?',
      a: 'In rare cases of DISCO gateway downtime, your token is retried automatically. You can always view past meter tokens in your Transactions history or contact our support team.',
    },
    {
      q: 'What are the official support hours?',
      a: 'Our support team is available 24/7 on WhatsApp at 08166874297 and via our in-app Live Chat desk.',
    },
  ];

  return (
    <div className="flex flex-col h-full min-h-[640px] bg-[#F8FAFC] text-slate-800">
      <PhoneStatusBar />

      {/* Header */}
      <div className="flex items-center justify-between px-5 py-3 bg-white border-b border-slate-100">
        <button
          onClick={goBack}
          className="p-1.5 rounded-xl text-slate-700 hover:bg-slate-100 transition"
          aria-label="Go Back"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <h1 className="text-sm font-black text-slate-900 tracking-tight">Support & Help</h1>
        <div className="w-8"></div>
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
        {/* Headset Illustration Hero */}
        <div className="flex flex-col items-center text-center mt-1">
          <div className="w-16 h-16 rounded-full bg-gradient-to-tr from-purple-100 to-fuchsia-50 flex items-center justify-center text-[#4F2EBF] mb-2 shadow-inner border border-purple-200/50">
            <Headphones className="w-8 h-8 stroke-[1.8]" />
          </div>
          <h2 className="text-sm font-black text-slate-900">How can we help you today?</h2>
          <p className="text-[11px] text-slate-500 mt-0.5">
            We are here for you 24/7 • Fast response guaranteed
          </p>
        </div>

        {/* PRIMARY ACTION: WhatsApp Us (Green #25D366) */}
        <button
          type="button"
          onClick={handleOpenWhatsApp}
          className="w-full p-4 rounded-2xl bg-[#25D366] hover:bg-[#20ba59] active:scale-[0.99] text-white shadow-lg shadow-emerald-500/25 transition flex items-center justify-between group"
        >
          <div className="flex items-center gap-3.5 text-left">
            <div className="w-11 h-11 rounded-xl bg-white/20 flex items-center justify-center shrink-0">
              {/* Custom SVG WhatsApp icon */}
              <svg className="w-6 h-6 fill-white" viewBox="0 0 24 24">
                <path d="M.057 24l1.687-6.163c-1.041-1.804-1.588-3.849-1.587-5.946.003-6.556 5.338-11.891 11.893-11.891 3.181.001 6.167 1.24 8.413 3.488 2.245 2.248 3.481 5.236 3.48 8.414-.003 6.557-5.338 11.892-11.893 11.892-1.99-.001-3.951-.5-5.688-1.448l-6.305 1.654zm6.597-3.807c1.676.995 3.276 1.591 5.392 1.592 5.448 0 9.886-4.434 9.889-9.885.002-5.462-4.415-9.89-9.881-9.892-5.452 0-9.887 4.434-9.889 9.884-.001 2.225.651 3.891 1.746 5.634l-.999 3.648 3.742-.981zm11.387-5.464c-.074-.124-.272-.198-.57-.347-.297-.149-1.758-.868-2.031-.967-.272-.099-.47-.149-.669.149-.198.297-.768.967-.941 1.165-.173.198-.347.223-.644.074-.297-.149-1.255-.462-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.297-.347.446-.521.151-.172.2-.296.3-.495.099-.198.05-.372-.025-.521-.075-.148-.669-1.611-.916-2.206-.242-.579-.487-.501-.669-.51l-.57-.01c-.198 0-.52.074-.792.372s-1.04 1.016-1.04 2.479 1.065 2.876 1.213 3.074c.149.198 2.095 3.2 5.076 4.487.709.306 1.263.489 1.694.626.712.226 1.36.194 1.872.118.571-.085 1.758-.719 2.006-1.413.248-.695.248-1.29.173-1.414z" />
              </svg>
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h4 className="text-xs font-black text-white">Chat on WhatsApp</h4>
                <span className="text-[10px] bg-white/20 text-white px-2 py-0.5 rounded-full font-bold">
                  Online 24/7
                </span>
              </div>
              <p className="text-[11px] text-white/90 font-mono mt-0.5 font-bold">
                {SUPPORT_WHATSAPP_NUMBER}
              </p>
            </div>
          </div>
          <ExternalLink className="w-4 h-4 text-white/80 group-hover:text-white transition" />
        </button>

        {/* SUPPORT OPTIONS LIST */}
        <div className="bg-white rounded-3xl p-2 border border-slate-200/80 shadow-xs divide-y divide-slate-100">
          {/* 1. Live Chat Button */}
          <div
            onClick={() => setShowLiveChat(true)}
            className="flex items-center justify-between p-3.5 hover:bg-purple-50/50 rounded-2xl cursor-pointer transition group"
          >
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-purple-50 text-[#4F2EBF] flex items-center justify-center group-hover:scale-105 transition">
                <MessageSquare className="w-5 h-5" />
              </div>
              <div>
                <div className="flex items-center gap-1.5">
                  <h4 className="text-xs font-bold text-slate-900">In-App Live Chat</h4>
                  <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
                </div>
                <p className="text-[10px] text-slate-500">Fast replies directly with our support team</p>
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="text-[10px] font-bold text-[#4F2EBF] bg-purple-50 px-2 py-0.5 rounded-full">
                ~2 mins
              </span>
              <ChevronRight className="w-4 h-4 text-slate-400 group-hover:text-[#4F2EBF] transition" />
            </div>
          </div>

          {/* 2. Email Us Button */}
          <div
            onClick={handleOpenEmail}
            className="flex items-center justify-between p-3.5 hover:bg-purple-50/50 rounded-2xl cursor-pointer transition group"
          >
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-sky-50 text-sky-600 flex items-center justify-center group-hover:scale-105 transition">
                <Mail className="w-5 h-5" />
              </div>
              <div>
                <h4 className="text-xs font-bold text-slate-900">Email Us</h4>
                <p className="text-[10px] text-slate-500 font-mono">{SUPPORT_EMAIL}</p>
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-slate-400 group-hover:text-sky-600 transition" />
          </div>

          {/* 3. FAQs Accordion Header */}
          <div
            onClick={() => setShowFaqs(!showFaqs)}
            className="flex items-center justify-between p-3.5 hover:bg-purple-50/50 rounded-2xl cursor-pointer transition group"
          >
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center group-hover:scale-105 transition">
                <HelpCircle className="w-5 h-5" />
              </div>
              <div>
                <h4 className="text-xs font-bold text-slate-900">Frequently Asked Questions</h4>
                <p className="text-[10px] text-slate-500">Instant answers to common inquiries</p>
              </div>
            </div>
            <ChevronRight
              className={`w-4 h-4 text-slate-400 transition-transform duration-200 ${
                showFaqs ? 'rotate-90 text-[#4F2EBF]' : ''
              }`}
            />
          </div>
        </div>

        {/* FAQs Collapsible Accordion List */}
        {showFaqs && (
          <div className="space-y-2 pt-1 animate-in fade-in duration-200">
            {faqsList.map((faq, i) => {
              const isExpanded = expandedFaqIndex === i;
              return (
                <div
                  key={i}
                  className="bg-white rounded-2xl border border-slate-200/80 overflow-hidden shadow-2xs"
                >
                  <button
                    type="button"
                    onClick={() => setExpandedFaqIndex(isExpanded ? null : i)}
                    className="w-full p-3.5 text-left flex items-center justify-between gap-2"
                  >
                    <span className="text-xs font-bold text-slate-900 leading-snug">{faq.q}</span>
                    <ChevronRight
                      className={`w-4 h-4 text-slate-400 shrink-0 transition-transform duration-200 ${
                        isExpanded ? 'rotate-90 text-[#4F2EBF]' : ''
                      }`}
                    />
                  </button>
                  {isExpanded && (
                    <div className="px-3.5 pb-3.5 text-[11px] text-slate-600 leading-relaxed border-t border-slate-100 pt-2 bg-slate-50/50">
                      {faq.a}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* Support Guarantee Info Box */}
        <div className="p-3 bg-purple-50/70 border border-purple-200/60 rounded-2xl flex items-start gap-2.5">
          <Sparkles className="w-4 h-4 text-[#4F2EBF] shrink-0 mt-0.5" />
          <div className="text-[11px] text-purple-950 leading-relaxed">
            <span className="font-bold">Prompt Delivery & Safety: </span>
            All service transactions and payments are protected. For fastest assistance, quote your Account Number: <span className="font-mono font-bold text-[#4F2EBF]">{accountNumber}</span>.
          </div>
        </div>
      </div>

      {/* -------------------- IN-APP LIVE CHAT MODAL SHEET -------------------- */}
      {showLiveChat && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white rounded-3xl w-full max-w-sm h-[560px] shadow-2xl flex flex-col overflow-hidden border border-slate-200 animate-in zoom-in-95 duration-200">
            {/* Live Chat Header */}
            <div className="px-4 py-3.5 bg-gradient-to-r from-[#4F2EBF] to-[#AF2EBF] text-white flex items-center justify-between shrink-0 shadow-sm">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-full bg-white/20 flex items-center justify-center">
                  <Headphones className="w-4 h-4 text-white" />
                </div>
                <div>
                  <h4 className="text-xs font-bold leading-none">Chat with Support</h4>
                  <div className="flex items-center gap-1.5 mt-1">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-300"></span>
                    <span className="text-[10px] text-emerald-200 font-medium">We reply in 2 mins</span>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2">
                {/* Header WhatsApp shortcut button */}
                <button
                  type="button"
                  onClick={handleOpenWhatsApp}
                  className="px-2 py-1 bg-[#25D366] hover:bg-[#20ba59] text-white text-[10px] font-bold rounded-lg flex items-center gap-1 shadow-xs transition"
                  title="Switch to WhatsApp"
                >
                  <svg className="w-3 h-3 fill-white" viewBox="0 0 24 24">
                    <path d="M.057 24l1.687-6.163c-1.041-1.804-1.588-3.849-1.587-5.946.003-6.556 5.338-11.891 11.893-11.891 3.181.001 6.167 1.24 8.413 3.488 2.245 2.248 3.481 5.236 3.48 8.414-.003 6.557-5.338 11.892-11.893 11.892-1.99-.001-3.951-.5-5.688-1.448l-6.305 1.654zm6.597-3.807c1.676.995 3.276 1.591 5.392 1.592 5.448 0 9.886-4.434 9.889-9.885.002-5.462-4.415-9.89-9.881-9.892-5.452 0-9.887 4.434-9.889 9.884-.001 2.225.651 3.891 1.746 5.634l-.999 3.648 3.742-.981z" />
                  </svg>
                  <span>WhatsApp</span>
                </button>

                <button
                  onClick={() => setShowLiveChat(false)}
                  className="p-1 rounded-lg text-white/80 hover:text-white hover:bg-white/10 transition"
                  aria-label="Close Chat"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Chat Account Info Bar */}
            <div className="px-4 py-1.5 bg-slate-100 border-b border-slate-200/70 text-[10px] text-slate-500 flex justify-between font-mono">
              <span>Account: {accountNumber}</span>
              <span>Name: {userName}</span>
            </div>

            {/* Chat Messages Body */}
            <div className="flex-1 p-3.5 overflow-y-auto space-y-3 bg-[#F8FAFC]">
              {messages.map((m, i) => {
                const isUser = m.sender === 'user';
                return (
                  <div
                    key={m.id || i}
                    className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
                  >
                    {!isUser && (
                      <span className="text-[10px] font-bold text-slate-600 mb-0.5 ml-1 flex items-center gap-1">
                        <span>{m.staffName || 'Usman Bello'}</span>
                        <span className="text-[8px] bg-purple-100 text-[#4F2EBF] px-1.5 py-0.2 rounded-full font-bold">
                          Support
                        </span>
                      </span>
                    )}

                    <div
                      className={`max-w-[82%] px-3.5 py-2.5 rounded-2xl text-xs leading-relaxed shadow-2xs ${
                        isUser
                          ? 'bg-[#4F2EBF] text-white rounded-br-none'
                          : 'bg-white text-slate-800 border border-slate-200/90 rounded-bl-none'
                      }`}
                    >
                      {m.message}
                    </div>

                    <span className="text-[9px] text-slate-400 mt-1 px-1 font-mono">
                      {new Date(m.time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </span>
                  </div>
                );
              })}
              <div ref={chatEndRef} />
            </div>

            {/* Chat Input Form */}
            <form
              onSubmit={handleSendChatMessage}
              className="p-2.5 bg-white border-t border-slate-100 flex items-center gap-2"
            >
              <input
                type="text"
                placeholder="Type your message..."
                value={inputMsg}
                onChange={(e) => setInputMsg(e.target.value)}
                className="flex-1 px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 focus:outline-none focus:border-[#4F2EBF]"
              />
              <button
                type="submit"
                disabled={!inputMsg.trim()}
                className="p-2.5 bg-[#4F2EBF] hover:bg-[#4323A8] disabled:opacity-40 text-white rounded-xl transition shadow-xs"
                aria-label="Send Message"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
