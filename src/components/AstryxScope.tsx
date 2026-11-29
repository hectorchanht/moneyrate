import type { ReactNode } from 'react';

/**
 * The one Astryx scope wrapper for MoneyRate (fleet optimization wave,
 * step 4). Wrap ONLY control subtrees — a form's fields/buttons, a lone
 * CTA, an options list — never whole panels or typography: the Dawn
 * theme's reset layer restyles h1–h6/p/small/code/hr inside a scope.
 * Mode + brand mapping live in src/theme/astryx-scope.css.
 */
export default function AstryxScope({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      data-astryx-theme="dawn"
      className={className ? `astryx-scope ${className}` : 'astryx-scope'}
    >
      {children}
    </div>
  );
}
