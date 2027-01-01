"use client";

import { Dialog } from '@astryxdesign/core';
import type { ReactNode } from 'react';

/**
 * The one dialog of this app: the Astryx Dialog in the app's own look
 * (.mr-dialog in src/theme/astryx-scope.css). The kit brings the behaviour:
 * focus starts inside, Tab stays inside, Escape and a tap outside close it,
 * and focus returns to the opener. The children stay mounted while it is
 * closed, so a half-typed form survives.
 * It takes the scope's tokens but not [data-astryx-theme], whose reset would
 * restyle the app's own text in the panel.
 */
export default function AppDialog({ id, label, open, onClose, className = '', children }: {
  id: string;
  label: string;
  open: boolean;
  onClose: () => void;
  className?: string;
  children: ReactNode;
}) {
  return (
    <Dialog
      id={id}
      aria-label={label}
      isOpen={open}
      onOpenChange={(next) => { if (!next) onClose(); }}
      padding={0}
      width={460}
      maxHeight="calc(100dvh - 5em)"
      className="astryx-scope mr-dialog"
    >
      <div className={`relative min-h-0 overflow-y-auto overscroll-contain ${className}`}>{children}</div>
    </Dialog>
  );
}
