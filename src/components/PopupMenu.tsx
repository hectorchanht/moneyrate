"use client";

import { DropdownMenu, type DropdownMenuProps } from '@astryxdesign/core';
import type { ReactNode } from 'react';

/**
 * The one way this app opens a menu on a button: the Astryx DropdownMenu in the
 * app's look (.mr-menu in src/theme/astryx-scope.css). The kit brings the
 * behaviour: it stays on screen, the arrow keys, Home / End and typing move,
 * Enter picks, and Escape, a pick or an outside tap closes it and returns focus.
 * `trigger` renders the button: spread its props. Rows are DropdownMenuItem or
 * DropdownMenuRadioItem.
 */
export default function PopupMenu({ trigger, onOpen, children }: {
  trigger: NonNullable<DropdownMenuProps['renderTrigger']>;
  onOpen?: () => void;
  children: ReactNode;
}) {
  return (
    <div className="astryx-scope relative shrink-0">
      <DropdownMenu
        renderTrigger={trigger}
        onOpenChange={(open) => { if (open) onOpen?.(); }}
        menuWidth="11rem"
        menuMaxHeight={360}
        className="mr-menu"
      >
        {children}
      </DropdownMenu>
    </div>
  );
}
