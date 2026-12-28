"use client";

import { autoUpdate, flip, offset, shift, useFloating } from '@floating-ui/react';
import type { ReactNode } from 'react';

/**
 * The one way this app opens a menu on a button. Floating UI places it: 5px
 * below the trigger, slid sideways to stay on screen, above it when there is
 * no room below. Never pin a popup with `absolute top-full` instead: at 320px
 * the language menu ran 49px off the right edge.
 * The caller owns `open`; the transparent backdrop closes on an outside click.
 */
export default function PopupMenu({ open, onClose, trigger, className = '', children }: {
  open: boolean;
  onClose: () => void;
  trigger: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  const { refs, floatingStyles } = useFloating({
    open,
    placement: 'bottom-start',
    middleware: [offset(5), flip({ crossAxis: false }), shift({ padding: 8 })],
    whileElementsMounted: autoUpdate,
  });

  return (
    <div className="relative shrink-0" ref={refs.setReference}>
      {trigger}
      {open && (
        <>
          <button type="button" aria-hidden tabIndex={-1} className="fixed inset-0 z-40 cursor-default" onClick={onClose} />
          <div
            ref={refs.setFloating}
            style={floatingStyles}
            className={`z-50 w-44 rounded-box bg-base-200 shadow-lg p-1 flex flex-col ${className}`}
            role="menu"
          >
            {children}
          </div>
        </>
      )}
    </div>
  );
}
