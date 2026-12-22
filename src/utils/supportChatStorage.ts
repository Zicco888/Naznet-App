import { getUsersV3, getCurrentNaznetUser, NaznetUserV3 } from './userStorage';

export interface SupportChatMessage {
  id: number | string;
  sender: 'user' | 'support';
  message: string;
  time: string; // ISO string or formatted time
  read: boolean;
  staffName?: string; // 'Usman Bello' etc.
}

export interface SupportChatThread {
  accountNumber: string;
  userName: string;
  userPhone: string;
  userAvatar?: string;
  userBalance: number;
  messages: SupportChatMessage[];
  lastMessage: SupportChatMessage | null;
  unreadCount: number;
}

export const SUPPORT_WHATSAPP_NUMBER = '08166874297';
export const SUPPORT_WHATSAPP_INTL = '2348166874297';
export const SUPPORT_EMAIL = 'naznetdatasub@gmail.com';

const DEFAULT_WELCOME_MESSAGE: SupportChatMessage = {
  id: 1,
  sender: 'support',
  staffName: 'Usman Bello',
  message: 'Hello! How can we help? Our support team is here. You can also chat us on WhatsApp: 08166874297',
  time: new Date().toISOString(),
  read: true,
};

/**
 * Get chat messages for a specific account number
 */
export function getSupportChatMessages(accountNumber: string): SupportChatMessage[] {
  if (!accountNumber || accountNumber === 'Pending') {
    const current = getCurrentNaznetUser();
    accountNumber = current.accountNumber || 'guest';
  }

  const key = `naznet_support_chat_${accountNumber}`;
  try {
    const raw = localStorage.getItem(key);
    if (!raw) {
      // Auto bot message on first open
      const initial = [DEFAULT_WELCOME_MESSAGE];
      localStorage.setItem(key, JSON.stringify(initial));
      return initial;
    }
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) {
      return parsed;
    }
    const initial = [DEFAULT_WELCOME_MESSAGE];
    localStorage.setItem(key, JSON.stringify(initial));
    return initial;
  } catch {
    return [DEFAULT_WELCOME_MESSAGE];
  }
}

/**
 * Send a chat message from user
 */
export function sendUserChatMessage(accountNumber: string, messageText: string): SupportChatMessage {
  const cleanMsg = messageText.trim();
  if (!cleanMsg) {
    throw new Error('Message cannot be empty');
  }

  if (!accountNumber || accountNumber === 'Pending') {
    const current = getCurrentNaznetUser();
    accountNumber = current.accountNumber || 'guest';
  }

  const key = `naznet_support_chat_${accountNumber}`;
  const msgs = getSupportChatMessages(accountNumber);

  const newMsg: SupportChatMessage = {
    id: Date.now(),
    sender: 'user',
    message: cleanMsg,
    time: new Date().toISOString(),
    read: false,
  };

  msgs.push(newMsg);

  try {
    localStorage.setItem(key, JSON.stringify(msgs));
    window.dispatchEvent(new CustomEvent('naznet_support_chat_updated', { detail: { accountNumber, message: newMsg } }));
    window.dispatchEvent(new StorageEvent('storage', { key }));
  } catch (err) {
    console.error('Failed to save user chat message:', err);
  }

  return newMsg;
}

/**
 * Send a reply from Support Admin / Staff (Usman Bello)
 */
export function sendSupportReply(
  accountNumber: string,
  messageText: string,
  staffName: string = 'Usman Bello'
): SupportChatMessage {
  const cleanMsg = messageText.trim();
  if (!cleanMsg) {
    throw new Error('Reply cannot be empty');
  }

  const key = `naznet_support_chat_${accountNumber}`;
  const msgs = getSupportChatMessages(accountNumber);

  const newMsg: SupportChatMessage = {
    id: Date.now(),
    sender: 'support',
    staffName: staffName || 'Usman Bello',
    message: cleanMsg,
    time: new Date().toISOString(),
    read: false,
  };

  msgs.push(newMsg);

  try {
    localStorage.setItem(key, JSON.stringify(msgs));

    // Update notifications for this user account: "Support replied to your chat"
    const notifKey = `naznet_notifications_${accountNumber}`;
    const userNotifs = JSON.parse(localStorage.getItem(notifKey) || '[]');
    userNotifs.unshift({
      id: `notif_${Date.now()}`,
      title: 'Support Team Reply',
      message: `${staffName} replied: "${cleanMsg.slice(0, 60)}${cleanMsg.length > 60 ? '...' : ''}"`,
      time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      read: false,
    });
    localStorage.setItem(notifKey, JSON.stringify(userNotifs));

    window.dispatchEvent(new CustomEvent('naznet_support_chat_updated', { detail: { accountNumber, message: newMsg } }));
    window.dispatchEvent(new StorageEvent('storage', { key }));
  } catch (err) {
    console.error('Failed to save support reply:', err);
  }

  return newMsg;
}

/**
 * Mark messages in a chat thread as read
 */
export function markSupportChatAsRead(accountNumber: string, reader: 'user' | 'support'): void {
  const key = `naznet_support_chat_${accountNumber}`;
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return;
    const msgs: SupportChatMessage[] = JSON.parse(raw);
    let changed = false;

    msgs.forEach((m) => {
      if (reader === 'support' && m.sender === 'user' && !m.read) {
        m.read = true;
        changed = true;
      } else if (reader === 'user' && m.sender === 'support' && !m.read) {
        m.read = true;
        changed = true;
      }
    });

    if (changed) {
      localStorage.setItem(key, JSON.stringify(msgs));
      window.dispatchEvent(new CustomEvent('naznet_support_chat_updated', { detail: { accountNumber } }));
    }
  } catch (err) {
    console.error('Failed to mark support chat as read:', err);
  }
}

/**
 * Get all support chat threads for Admin Dashboard
 */
export function getAllSupportChatThreads(): SupportChatThread[] {
  const threads: SupportChatThread[] = [];
  const users = getUsersV3();

  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith('naznet_support_chat_')) {
        const accountNumber = key.replace('naznet_support_chat_', '');
        try {
          const raw = localStorage.getItem(key);
          if (!raw) continue;
          const msgs: SupportChatMessage[] = JSON.parse(raw);
          if (!Array.isArray(msgs)) continue;

          // Find user info
          const matchedUser: NaznetUserV3 | undefined = users.find(
            (u) =>
              u.accountNumber === accountNumber ||
              u.phone === accountNumber ||
              u.phone.endsWith(accountNumber.slice(-10))
          );

          const unreadCount = msgs.filter((m) => m.sender === 'user' && !m.read).length;
          const lastMessage = msgs.length > 0 ? msgs[msgs.length - 1] : null;

          threads.push({
            accountNumber,
            userName: matchedUser?.name || `Customer (${accountNumber})`,
            userPhone: matchedUser?.phone || accountNumber,
            userAvatar: matchedUser?.avatar,
            userBalance: typeof matchedUser?.balance === 'number' ? matchedUser.balance : 0,
            messages: msgs,
            lastMessage,
            unreadCount,
          });
        } catch {}
      }
    }
  } catch (err) {
    console.error('Error scanning support chats:', err);
  }

  // Sort: Unread first, then newest message time
  threads.sort((a, b) => {
    if (a.unreadCount > 0 && b.unreadCount === 0) return -1;
    if (b.unreadCount > 0 && a.unreadCount === 0) return 1;

    const timeA = a.lastMessage ? new Date(a.lastMessage.time).getTime() : 0;
    const timeB = b.lastMessage ? new Date(b.lastMessage.time).getTime() : 0;
    return timeB - timeA;
  });

  return threads;
}

/**
 * Get total unread support chats count across all users
 */
export function getTotalUnreadSupportChatsCount(): number {
  const threads = getAllSupportChatThreads();
  return threads.reduce((sum, t) => sum + (t.unreadCount > 0 ? 1 : 0), 0);
}
