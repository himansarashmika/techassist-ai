import React, { useState } from 'react';
import { Download, Share, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  showManualGuide?: boolean;
  variant?: 'dark' | 'light';
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  showManualGuide = false,
  variant = 'dark',
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [guideOpen, setGuideOpen] = useState(false);

  if (isInstalled) {
    return null;
  }

  const buttonClass =
    variant === 'dark'
      ? 'inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3 text-xs font-medium bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0'
      : 'inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3.5 text-xs font-medium border border-slate-300 bg-white text-slate-800 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0';

  if (isInstallable) {
    return (
      <button type="button" onClick={install} className={buttonClass}>
        <Download className="w-4 h-4 shrink-0" />
        Install App
      </button>
    );
  }

  if (!isIOS && !showManualGuide) {
    return null;
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setGuideOpen(true)}
        className={buttonClass}
      >
        <Smartphone className="w-4 h-4 shrink-0" />
        {isIOS ? 'Install on iOS' : 'Install App'}
      </button>

      {guideOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white border border-slate-200 p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-base font-semibold text-slate-900">
                Install TechAssist Technician App
              </h3>
              <button
                type="button"
                onClick={() => setGuideOpen(false)}
                className="min-h-[44px] min-w-[44px] flex items-center justify-center -mr-2 text-slate-500 hover:text-slate-900 rounded-lg"
                aria-label="Close install instructions"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {isIOS ? (
              <ol className="space-y-2.5 text-sm text-slate-700">
                <li className="flex items-start gap-2.5">
                  <span className="font-mono text-xs font-semibold text-blue-700 mt-0.5">
                    01
                  </span>
                  <span>
                    Open <span className="font-mono text-xs">/technician</span> in{' '}
                    <span className="font-semibold">Safari</span> on your iPhone or iPad.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="font-mono text-xs font-semibold text-blue-700 mt-0.5">
                    02
                  </span>
                  <span className="inline-flex items-center gap-1 flex-wrap">
                    Tap the <Share className="w-3.5 h-3.5 inline text-blue-600" />{' '}
                    <span className="font-semibold">Share</span> button in Safari.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="font-mono text-xs font-semibold text-blue-700 mt-0.5">
                    03
                  </span>
                  <span>
                    Tap <span className="font-semibold">Add to Home Screen</span> to launch TechAssist as a standalone app.
                  </span>
                </li>
              </ol>
            ) : (
              <ol className="space-y-2.5 text-sm text-slate-700">
                <li className="flex items-start gap-2.5">
                  <span className="font-mono text-xs font-semibold text-blue-700 mt-0.5">
                    01
                  </span>
                  <span>
                    Open the shared <span className="font-mono text-xs">/technician</span> URL directly in{' '}
                    <span className="font-semibold">Chrome</span> (Android) or{' '}
                    <span className="font-semibold">Safari</span> (iPhone) outside the preview frame.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="font-mono text-xs font-semibold text-blue-700 mt-0.5">
                    02
                  </span>
                  <span>
                    On Android Chrome, tap <span className="font-semibold">Install App</span> (or menu →{' '}
                    <span className="font-semibold">Add to Home screen</span>).
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="font-mono text-xs font-semibold text-blue-700 mt-0.5">
                    03
                  </span>
                  <span>
                    On iPhone Safari, tap <span className="font-semibold">Share → Add to Home Screen</span>.
                  </span>
                </li>
              </ol>
            )}

            <button
              type="button"
              onClick={() => setGuideOpen(false)}
              className="w-full min-h-[44px] rounded-xl bg-slate-900 text-white text-sm font-medium hover:bg-slate-800 transition-colors"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </>
  );
};
