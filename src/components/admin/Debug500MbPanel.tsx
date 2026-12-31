import React from 'react';
import { Server } from 'lucide-react';

interface Debug500MbPanelProps {
  showToast: (msg: string) => void;
}

export const Debug500MbPanel: React.FC<Debug500MbPanelProps> = () => {
  return (
    <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-6 mt-5 space-y-2">
      <div className="flex items-center gap-2.5 text-slate-200">
        <Server className="w-5 h-5 text-purple-400" />
        <h3 className="text-sm font-black">Legacy Debug Tool Removed</h3>
      </div>
      <p className="text-xs text-slate-400">
        The previous provider&apos;s 500MB debug tool has been replaced by Inlomax. Use the{' '}
        <span className="font-bold text-slate-200">Sync Inlomax Services</span> button in Pricing
        Management and the <span className="font-bold text-slate-200">API Logs</span> tab to
        inspect live Inlomax requests and responses.
      </p>
    </div>
  );
};
