import React, { useState, useEffect, useRef } from 'react';
import {
  MessageCircle,
  Search,
  Send,
  User,
  Clock,
  CheckCircle2,
  Phone,
  Wallet,
  Sparkles,
  ArrowLeft,
  RefreshCw,
  ExternalLink,
} from 'lucide-react';
import {
  SupportChatThread,
  SupportChatMessage,
  getAllSupportChatThreads,
  sendSupportReply,
  markSupportChatAsRead,
  SUPPORT_WHATSAPP_INTL,
} from '../../utils/supportChatStorage';
import { StaffMember } from '../../utils/staffStorage';

interface SupportChatsProps {
  currentStaff: StaffMember;
  onShowToast?: (msg: string) => void;
}

export const SupportChats: React.FC<SupportChatsProps> = ({ currentStaff, onShowToast }) => {
  const [threads, setThreads] = useState<SupportChatThread[]>(() => getAllSupportChatThreads());
  const [selectedAccount, setSelectedAccount] = useState<string | null>(null);
  const [replyText, setReplyText] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const chatBottomRef = useRef<HTMLDivElement>(null);

  // Load and refresh threads
  const refreshThreads = () => {
    const list = getAllSupportChatThreads();
    setThreads(list);
  };

  useEffect(() => {
    refreshThreads();

    const handleUpdate = () => {
      refreshThreads();
    };

    window.addEventListener('naznet_support_chat_updated', handleUpdate);
    window.addEventListener('storage', handleUpdate);

    return () => {
      window.removeEventListener('naznet_support_chat_updated', handleUpdate);
      window.removeEventListener('storage', handleUpdate);
    };
  }, []);

  // When selected account changes or threads update, scroll to bottom and mark read
  useEffect(() => {
    if (selectedAccount) {
      markSupportChatAsRead(selectedAccount, 'support');
      setTimeout(() => {
        chatBottomRef.current?.scrollIntoView({ behavior: 'smooth' });
      }, 100);
    }
  }, [selectedAccount, threads]);

  const activeThread = threads.find((t) => t.accountNumber === selectedAccount) || null;

  const handleSelectThread = (accountNum: string) => {
    setSelectedAccount(accountNum);
    markSupportChatAsRead(accountNum, 'support');
    refreshThreads();
  };

  const handleSendReply = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedAccount || !replyText.trim()) return;

    try {
      const staffName = currentStaff.name || 'Usman Bello';
      sendSupportReply(selectedAccount, replyText, staffName);
      setReplyText('');
      refreshThreads();
      if (onShowToast) {
        onShowToast(`Replied to ${activeThread?.userName || selectedAccount}`);
      }
    } catch (err: any) {
      alert(err.message || 'Failed to send reply');
    }
  };

  // Quick reply pills
  const quickReplies = [
    'Hello! We are currently checking your transaction.',
    'Your data top-up has been successfully delivered.',
    'Your wallet has been funded successfully.',
    'Please confirm your recipient phone number.',
  ];

  const filteredThreads = threads.filter((t) => {
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    return (
      t.userName.toLowerCase().includes(q) ||
      t.accountNumber.includes(q) ||
      t.userPhone.includes(q) ||
      (t.lastMessage && t.lastMessage.message.toLowerCase().includes(q))
    );
  });

  const formatTimeAgo = (isoString?: string) => {
    if (!isoString) return '';
    try {
      const d = new Date(isoString);
      const diffSec = Math.floor((Date.now() - d.getTime()) / 1000);
      if (diffSec < 60) return 'Just now';
      if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
      if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
      return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
    } catch {
      return '';
    }
  };

  return (
    <div className="space-y-4">
      {/* Top Banner */}
      <div className="bg-gradient-to-r from-purple-950 via-slate-900 to-slate-900 rounded-3xl p-5 border border-purple-500/20 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-purple-600/30 text-purple-300 flex items-center justify-center">
              <MessageCircle className="w-4 h-4" />
            </div>
            <h2 className="text-lg font-black text-white">Live Customer Support Desk</h2>
          </div>
          <p className="text-xs text-slate-400 mt-1">
            Logged in as <span className="text-purple-300 font-bold">{currentStaff.name}</span> (Support Staff).
            Replies sync in real-time to user app & dispatch in-app notifications.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={refreshThreads}
            className="flex items-center gap-2 px-3 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl text-xs font-bold transition"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Refresh Inbox</span>
          </button>
        </div>
      </div>

      {/* Main Support Interface - Split Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 bg-slate-900 rounded-3xl border border-slate-800 overflow-hidden min-h-[620px]">
        {/* Left Side: Conversations List (5 cols on lg) */}
        <div
          className={`lg:col-span-5 flex flex-col border-r border-slate-800 bg-[#0B061A] ${
            selectedAccount ? 'hidden lg:flex' : 'flex'
          }`}
        >
          {/* Search Header */}
          <div className="p-3.5 border-b border-slate-800 space-y-2.5">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
              <input
                type="text"
                placeholder="Search user, account, phone..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-9 pr-3 py-2 bg-slate-900/90 border border-slate-700/80 rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none focus:border-[#AF2EBF]"
              />
            </div>
            <div className="flex items-center justify-between text-[11px] font-semibold text-slate-400 px-1">
              <span>Conversations ({filteredThreads.length})</span>
              <span className="text-purple-400">
                {threads.filter((t) => t.unreadCount > 0).length} unread
              </span>
            </div>
          </div>

          {/* Threads Scroll List */}
          <div className="flex-1 overflow-y-auto divide-y divide-slate-800/60">
            {filteredThreads.length === 0 ? (
              <div className="p-8 text-center text-slate-500 text-xs">
                <MessageCircle className="w-8 h-8 mx-auto mb-2 opacity-30 text-purple-400" />
                <p className="font-semibold text-slate-400">No support chats yet</p>
                <p className="text-[11px] mt-1 text-slate-600">
                  When users message from their app, conversations appear here immediately.
                </p>
              </div>
            ) : (
              filteredThreads.map((thread) => {
                const isSelected = selectedAccount === thread.accountNumber;
                return (
                  <div
                    key={thread.accountNumber}
                    onClick={() => handleSelectThread(thread.accountNumber)}
                    className={`p-3.5 cursor-pointer transition flex items-start gap-3 hover:bg-white/5 ${
                      isSelected ? 'bg-purple-950/40 border-l-4 border-[#AF2EBF]' : ''
                    }`}
                  >
                    {/* User Avatar */}
                    <div className="relative shrink-0">
                      <div className="w-10 h-10 rounded-2xl bg-gradient-to-tr from-[#4F2EBF] to-purple-500 text-white flex items-center justify-center font-black text-xs shadow-md">
                        {thread.userName.charAt(0).toUpperCase()}
                      </div>
                      {thread.unreadCount > 0 && (
                        <span className="absolute -top-1 -right-1 w-5 h-5 bg-rose-500 text-white rounded-full flex items-center justify-center text-[10px] font-black border-2 border-slate-900 animate-pulse">
                          {thread.unreadCount}
                        </span>
                      )}
                    </div>

                    {/* Chat Item Details */}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between mb-0.5">
                        <h4 className="text-xs font-black text-white truncate">{thread.userName}</h4>
                        <span className="text-[10px] text-slate-400 font-mono">
                          {formatTimeAgo(thread.lastMessage?.time)}
                        </span>
                      </div>

                      <div className="flex items-center gap-2 text-[10px] text-slate-400 font-mono mb-1">
                        <span>ACC: {thread.accountNumber}</span>
                        <span>•</span>
                        <span className="text-emerald-400 font-bold">
                          ₦{thread.userBalance.toLocaleString()}
                        </span>
                      </div>

                      <p
                        className={`text-xs truncate leading-snug ${
                          thread.unreadCount > 0
                            ? 'text-purple-200 font-bold'
                            : 'text-slate-400 font-normal'
                        }`}
                      >
                        {thread.lastMessage?.sender === 'support' ? (
                          <span className="text-purple-400 font-medium">You: </span>
                        ) : null}
                        {thread.lastMessage?.message || 'Started conversation'}
                      </p>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Right Side: Chat Details & Messaging Canvas (7 cols on lg) */}
        <div
          className={`lg:col-span-7 flex flex-col bg-slate-950 ${
            selectedAccount ? 'flex' : 'hidden lg:flex'
          }`}
        >
          {activeThread ? (
            <>
              {/* Chat Header */}
              <div className="p-3.5 border-b border-slate-800 bg-[#0F0826] flex items-center justify-between">
                <div className="flex items-center gap-3 min-w-0">
                  <button
                    onClick={() => setSelectedAccount(null)}
                    className="p-1.5 rounded-xl text-slate-400 hover:text-white lg:hidden"
                  >
                    <ArrowLeft className="w-5 h-5" />
                  </button>

                  <div className="w-9 h-9 rounded-xl bg-[#AF2EBF] text-white flex items-center justify-center font-black text-xs shrink-0">
                    {activeThread.userName.charAt(0).toUpperCase()}
                  </div>

                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <h3 className="text-xs font-black text-white truncate">{activeThread.userName}</h3>
                      <span className="text-[9px] bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 px-1.5 py-0.2 rounded font-bold">
                        Online
                      </span>
                    </div>
                    <div className="flex items-center gap-2 text-[10px] text-slate-400 font-mono">
                      <span>Acc: {activeThread.accountNumber}</span>
                      <span>•</span>
                      <span>{activeThread.userPhone}</span>
                      <span>•</span>
                      <span className="text-emerald-400 font-bold">
                        Bal: ₦{activeThread.userBalance.toLocaleString()}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  {/* WhatsApp shortcut button */}
                  <a
                    href={`https://wa.me/${SUPPORT_WHATSAPP_INTL}?text=${encodeURIComponent(
                      `Hello Naznet Support, customer ${activeThread.userName} (${activeThread.accountNumber}) inquiry`
                    )}`}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-center gap-1.5 px-3 py-1.5 bg-[#25D366]/20 hover:bg-[#25D366]/30 text-[#25D366] border border-[#25D366]/40 rounded-xl text-xs font-bold transition"
                  >
                    <span className="w-2 h-2 rounded-full bg-[#25D366]"></span>
                    <span>WhatsApp</span>
                  </a>
                </div>
              </div>

              {/* Chat Messages Flow */}
              <div className="flex-1 p-4 overflow-y-auto space-y-3 bg-slate-950/70">
                {activeThread.messages.map((msg, idx) => {
                  const isSupport = msg.sender === 'support';
                  return (
                    <div
                      key={msg.id || idx}
                      className={`flex flex-col ${isSupport ? 'items-end' : 'items-start'}`}
                    >
                      <div className="flex items-center gap-1.5 mb-1 px-1">
                        <span className="text-[10px] font-bold text-slate-400">
                          {isSupport ? `${msg.staffName || 'Support Staff'}` : activeThread.userName}
                        </span>
                        <span className="text-[9px] text-slate-600 font-mono">
                          {new Date(msg.time).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </div>

                      <div
                        className={`max-w-[85%] rounded-2xl px-4 py-2.5 text-xs leading-relaxed shadow-sm ${
                          isSupport
                            ? 'bg-[#AF2EBF] text-white rounded-tr-none'
                            : 'bg-slate-800 text-slate-100 border border-slate-700 rounded-tl-none'
                        }`}
                      >
                        {msg.message}
                      </div>
                    </div>
                  );
                })}
                <div ref={chatBottomRef} />
              </div>

              {/* Quick Reply Pills */}
              <div className="px-3.5 py-2 bg-slate-900/60 border-t border-slate-800 flex items-center gap-1.5 overflow-x-auto text-[11px]">
                <span className="text-slate-500 font-bold shrink-0 text-[10px]">⚡ Quick:</span>
                {quickReplies.map((qr, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => setReplyText(qr)}
                    className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-lg whitespace-nowrap text-[10px] font-medium transition shrink-0"
                  >
                    {qr.slice(0, 30)}...
                  </button>
                ))}
              </div>

              {/* Reply Input Form */}
              <form
                onSubmit={handleSendReply}
                className="p-3 bg-[#0F0826] border-t border-slate-800 flex items-center gap-2"
              >
                <input
                  type="text"
                  placeholder={`Reply as ${currentStaff.name} (Support)...`}
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                  className="flex-1 px-4 py-2.5 bg-slate-900 border border-slate-700/80 rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none focus:border-[#AF2EBF]"
                />
                <button
                  type="submit"
                  disabled={!replyText.trim()}
                  className="px-4 py-2.5 bg-[#AF2EBF] hover:bg-purple-600 disabled:opacity-50 text-white rounded-xl font-bold text-xs flex items-center gap-1.5 transition shadow-md shadow-purple-900/40"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>Send</span>
                </button>
              </form>
            </>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-slate-500">
              <div className="w-16 h-16 rounded-3xl bg-purple-900/20 text-[#AF2EBF] flex items-center justify-center mb-3 border border-purple-500/20">
                <MessageCircle className="w-8 h-8" />
              </div>
              <h3 className="text-sm font-black text-white">Select a conversation to reply</h3>
              <p className="text-xs text-slate-400 mt-1 max-w-sm">
                Choose an active user from the left pane to view conversation history and reply directly as Support Staff.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
