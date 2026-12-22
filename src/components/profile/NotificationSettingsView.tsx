import React, { useState } from 'react';
import { useApp } from '../../context/AppContext';
import { PhoneStatusBar } from '../common/PhoneStatusBar';
import { BottomNav } from '../common/BottomNav';
import {
  ArrowLeft,
  Bell,
  Mail,
  MessageSquare,
  Zap,
  Tag,
  CheckCircle2,
} from 'lucide-react';

interface NotificationSettingsViewProps {
  onBack: () => void;
}

export const NotificationSettingsView: React.FC<NotificationSettingsViewProps> = ({ onBack }) => {
  const { notificationSettings, updateNotificationSettings } = useApp();

  const [pushNotifications, setPushNotifications] = useState(notificationSettings.pushNotifications);
  const [emailAlerts, setEmailAlerts] = useState(notificationSettings.emailAlerts);
  const [smsAlerts, setSmsAlerts] = useState(notificationSettings.smsAlerts);
  const [transactionAlerts, setTransactionAlerts] = useState(notificationSettings.transactionAlerts);
  const [marketingOffers, setMarketingOffers] = useState(notificationSettings.marketingOffers);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const handleToggle = (key: string, value: boolean) => {
    switch (key) {
      case 'push':
        setPushNotifications(value);
        updateNotificationSettings({ pushNotifications: value });
        break;
      case 'email':
        setEmailAlerts(value);
        updateNotificationSettings({ emailAlerts: value });
        break;
      case 'sms':
        setSmsAlerts(value);
        updateNotificationSettings({ smsAlerts: value });
        break;
      case 'transaction':
        setTransactionAlerts(value);
        updateNotificationSettings({ transactionAlerts: value });
        break;
      case 'marketing':
        setMarketingOffers(value);
        updateNotificationSettings({ marketingOffers: value });
        break;
    }

    setSuccessMessage('Notification preferences updated');
    setTimeout(() => setSuccessMessage(null), 3000);
  };

  const handleSaveAll = () => {
    updateNotificationSettings({
      pushNotifications,
      emailAlerts,
      smsAlerts,
      transactionAlerts,
      marketingOffers,
    });
    setSuccessMessage('All notification preferences saved!');
    setTimeout(() => setSuccessMessage(null), 3500);
  };

  const options = [
    {
      id: 'push',
      title: 'Push Notifications',
      description: 'Instant popup alerts on payments and status updates',
      icon: Bell,
      checked: pushNotifications,
    },
    {
      id: 'email',
      title: 'Email Alerts',
      description: 'Transaction receipts and security OTP updates to your inbox',
      icon: Mail,
      checked: emailAlerts,
    },
    {
      id: 'sms',
      title: 'SMS Alerts',
      description: 'Direct SMS notifications for wallet funding & balance top-ups',
      icon: MessageSquare,
      checked: smsAlerts,
    },
    {
      id: 'transaction',
      title: 'Transaction Delivery Alerts',
      description: 'Instant delivery confirmation for Data bundles & Airtime',
      icon: Zap,
      checked: transactionAlerts,
    },
    {
      id: 'marketing',
      title: 'Promotions & Discounts',
      description: 'Special weekend price drops for MTN SME & Glo data bundles',
      icon: Tag,
      checked: marketingOffers,
    },
  ];

  return (
    <div className="flex flex-col h-full min-h-[640px] bg-[#F8FAFC] text-slate-800">
      <PhoneStatusBar />

      {/* Header */}
      <div className="flex items-center justify-between px-5 py-3 bg-white border-b border-slate-100">
        <button
          type="button"
          onClick={onBack}
          className="p-1.5 rounded-xl text-slate-700 hover:bg-slate-100 transition"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <h1 className="text-sm font-black text-slate-900 tracking-tight">Notification Settings</h1>
        <div className="w-8"></div>
      </div>

      {/* Main Content */}
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
        {/* Banner */}
        <div className="bg-gradient-to-tr from-[#4F2EBF] to-indigo-600 rounded-3xl p-4 text-white shadow-md flex items-center gap-3">
          <div className="w-10 h-10 rounded-2xl bg-white/20 flex items-center justify-center shrink-0">
            <Bell className="w-5 h-5 text-white" />
          </div>
          <div>
            <h2 className="text-xs font-black">Stay in the Loop</h2>
            <p className="text-[10px] text-purple-200 mt-0.5">
              Control how Naznet delivers receipts, security alerts, and offers.
            </p>
          </div>
        </div>

        {/* Feedback Alert */}
        {successMessage && (
          <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-2xl text-xs text-emerald-700 font-semibold flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{successMessage}</span>
          </div>
        )}

        {/* Options List */}
        <div className="bg-white rounded-3xl p-2 border border-slate-200/80 shadow-xs divide-y divide-slate-100">
          {options.map((opt) => {
            const Icon = opt.icon;
            return (
              <div key={opt.id} className="p-3.5 flex items-center justify-between">
                <div className="flex items-start gap-3 pr-2">
                  <div className="w-9 h-9 rounded-xl bg-purple-50 text-[#4F2EBF] flex items-center justify-center shrink-0 mt-0.5">
                    <Icon className="w-4 h-4" />
                  </div>
                  <div>
                    <h4 className="text-xs font-bold text-slate-900">{opt.title}</h4>
                    <p className="text-[10px] text-slate-500 leading-snug">{opt.description}</p>
                  </div>
                </div>

                <label className="relative inline-flex items-center cursor-pointer shrink-0">
                  <input
                    type="checkbox"
                    checked={opt.checked}
                    onChange={(e) => handleToggle(opt.id, e.target.checked)}
                    className="sr-only peer"
                  />
                  <div className="w-11 h-6 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-[#4F2EBF]"></div>
                </label>
              </div>
            );
          })}
        </div>

        {/* Save button */}
        <button
          type="button"
          onClick={handleSaveAll}
          className="w-full py-3.5 rounded-2xl bg-[#4F2EBF] hover:bg-[#4323A8] active:scale-[0.99] text-white font-black text-xs uppercase tracking-wider shadow-lg shadow-purple-600/30 transition cursor-pointer"
        >
          SAVE NOTIFICATION PREFERENCES
        </button>
      </div>

      <BottomNav />
    </div>
  );
};
