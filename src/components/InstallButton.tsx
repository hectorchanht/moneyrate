'use client';

import AstryxScope from '@/components/AstryxScope';
import { DownloadSvg } from '@/lib/svgs';
import { IconButton } from '@astryxdesign/core';
import { useEffect, useState } from 'react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

// Shows an "Install app" button when the browser offers the PWA install prompt.
// Renders nothing when the app isn't installable (unsupported browser, already installed).
export default function InstallButton() {
  const [deferred, setDeferred] = useState<BeforeInstallPromptEvent | null>(null);
  // T28: pending while the native install prompt is open. isLoading makes
  // Astryx show a spinner in the icon's place, set aria-busy and keep the
  // button busy-disabled — prompt() may only be called once per event, so a
  // second click must not reach it.
  const [installing, setInstalling] = useState(false);

  useEffect(() => {
    const onBeforeInstall = (e: Event) => {
      e.preventDefault(); // stop the default mini-infobar; we show our own button
      setDeferred(e as BeforeInstallPromptEvent);
    };
    const onInstalled = () => setDeferred(null);

    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  return (
    <div data-tour="tour-install" className="w-full flex justify-center my-2 min-h-0">
      {deferred && (
        <AstryxScope>
          <IconButton
            label="Install app"
            tooltip="Install app"
            variant="primary"
            size="sm"
            icon={<DownloadSvg className="size-5" />}
            isLoading={installing}
            onClick={async () => {
              if (installing) return;
              setInstalling(true);
              try {
                await deferred.prompt();
                await deferred.userChoice;
                setDeferred(null);
              } finally {
                setInstalling(false);
              }
            }}
          />
        </AstryxScope>
      )}
    </div>
  );
}
