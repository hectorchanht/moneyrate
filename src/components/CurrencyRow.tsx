import AstryxScope from '@/components/AstryxScope';
import CountryImg from '@/components/CountryImg';
import DragHandle from '@/components/DragHandle';
import { evalMathExpression, formatCompactNumber, getResponsiveCryptoDp, vibrate } from '@/lib/fns';
import { CheckSvg, CopySvg, CrossSvg, EmptySvg, PinFilledSvg, PinSvg } from '@/lib/svgs';
import type { CopyFormat } from '@/lib/types';
import { IconButton } from '@astryxdesign/core';
import { CSSProperties, memo, useState } from 'react';

export interface CurrencyRowProps {
  cur: string;
  val: number;
  currencyValue: number;
  baseCur: string;
  isEditing: boolean;
  windowWidth: number;
  defaultCurrencyValueDp: number;
  name?: string;
  changePct?: number;
  showDivider: boolean;
  style?: CSSProperties;
  // Display prefs (settings tab)
  showChangePct: boolean;
  compact: boolean;
  copyFormat: CopyFormat;
  haptics: boolean;
  showPinButton: boolean;
  showCopyButton: boolean;
  isPinned: boolean;
  onDragStart: (cur: string) => void;
  onSelectBase: (cur: string) => void;
  onRemove: (cur: string) => void;
  onValueChange: (value: number) => void;
  onTogglePin: (cur: string) => void;
}

const CurrencyRow = ({
  cur,
  val,
  currencyValue,
  baseCur,
  isEditing,
  windowWidth,
  defaultCurrencyValueDp,
  name,
  changePct,
  showDivider,
  style,
  showChangePct,
  compact,
  copyFormat,
  haptics,
  showPinButton,
  showCopyButton,
  isPinned,
  onDragStart,
  onSelectBase,
  onRemove,
  onValueChange,
  onTogglePin,
}: CurrencyRowProps) => {
  const isBase = cur === baseCur;
  const valMultiplied = val * currencyValue;
  const cryptoDp = getResponsiveCryptoDp(windowWidth, isEditing);

  const dp2Show = ((currencyValue === 0) || (valMultiplied > 1))
    ? defaultCurrencyValueDp
    : defaultCurrencyValueDp > cryptoDp ? defaultCurrencyValueDp : cryptoDp;

  const val2Show = (valMultiplied).toLocaleString(undefined, { minimumFractionDigits: dp2Show, maximumFractionDigits: dp2Show }) ?? 0;
  // Huge values get compact display (41.43M) so they never overlap the code;
  // valFull keeps full precision for copy.
  const isHuge = Math.abs(valMultiplied) >= 1_000_000;
  const valDisplay = isHuge ? formatCompactNumber(valMultiplied) : val2Show;

  // Base-amount field supports math expressions (e.g. "5+3*2"); null = not editing.
  const [expr, setExpr] = useState<string | null>(null);
  const onBaseChange = (raw: string) => {
    setExpr(raw);
    const result = evalMathExpression(raw);
    if (result !== null) onValueChange(result); // apply live whenever the expression is valid
  };

  const [copied, setCopied] = useState(false);
  const onCopy = async (e: React.MouseEvent) => {
    e.stopPropagation(); // don't also trigger the row's set-as-base click
    vibrate(haptics);
    try {
      const text = copyFormat === 'full'
        ? `${currencyValue} ${baseCur.toUpperCase()} = ${val2Show} ${cur.toUpperCase()}`
        : `${val2Show} ${cur.toUpperCase()}`;
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1200);
    } catch {
      // clipboard unavailable (insecure context / denied)
    }
  };

  const onPin = (e: React.MouseEvent) => {
    e.stopPropagation();
    vibrate(haptics);
    onTogglePin(cur);
  };

  return (
    // The highlight box wraps ONLY the row content — the divider renders
    // after it (outside), so the box never swallows the divider line or
    // leaves dead space inside it (seen live 2026-10-08).
    // The tour anchor lives on the INNER content box, so the tour spotlight
    // circles the row itself — never the divider below it.
    <div
      id='currencyItem'
      style={style}
    >
      <div
        data-tour={isBase ? 'tour-base-row' : undefined}
        // The base row (the amount you're converting FROM) gets a soft highlight
        // so it stands out from the converted rows. The box is full-bleed:
        // -mx-2 cancels the list container's px-2 so it fits edge to edge
        // left and right (square corners — rounding would clip at the edge).
        // h-full: in virtualized mode each row item is a fixed 68px box — the
        // content fills it so items-center below truly centers the row.
        className={`${isBase ? 'bg-primary/10 px-3 -mx-2 ring-1 ring-inset ring-primary/25 ' : ''}h-full`}
      >
      <div className='flex gap-2 items-center h-full'>
        <div className='flex w-full justify-between items-center gap-2'>
          {isEditing && <DragHandle onDragStart={() => onDragStart(cur)} />}
          <a
            href={isBase ? undefined : `/chart?q=${(baseCur + '-' + cur).toUpperCase()}`}
            className={`text-start tooltip flex items-center gap-2 w-[300px] ${compact ? 'h-[34px]' : 'h-[42px]'}`}
            data-tip={name ?? ''}
            // The flag/link is display-only: never start a native drag (the
            // <img> inside is already draggable={false}; links drag by default too).
            draggable={false}
          >
            <CountryImg code={cur} />
            {cur.toUpperCase()}
          </a>

          {isBase ? (
            // Stays NATIVE: data-tour="tour-amount-input" must land on the
            // input element itself (tour anchor contract — TextInput renders
            // label/wrapper/input layers, so the anchor's landing element
            // can't be guaranteed), and the focus/blur expression-editing
            // lifecycle is hand-rolled around the raw input.
            <input
              type="text"
              // Numeric keypad on mobile; desktop keyboards still get the full
              // math-expression support (e.g. "5+3*2") via the text type.
              inputMode="decimal"
              value={expr !== null ? expr : (currencyValue === 0 ? '' : currencyValue.toString())}
              onFocus={() => setExpr(currencyValue === 0 ? '' : currencyValue.toString())}
              onChange={(e) => onBaseChange(e.target.value)}
              onBlur={() => setExpr(null)}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.keyCode !== 229) e.currentTarget.blur(); }}
              placeholder="100"
              aria-label={`${cur.toUpperCase()} amount (supports math, e.g. 5+3)`}
              data-tour="tour-amount-input"
              className={`bg-base-200 h-[2em] w-[inherit] max-w-[240px] text-end tabular-nums`}
            />
          ) : (
            // Click a currency to make it the active (editable) one — the input moves to this row.
            <div
              role="button"
              tabIndex={0}
              onClick={() => onSelectBase(cur)}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelectBase(cur); } }}
              // When the 24h-change line is hidden the value is the only line:
              // stretch to the row height and center it vertically.
              // The dashed line under the value says it can be tapped (conv-676);
              // the 24h change below is an inline-block, which the line skips.
              className={`w-[240px] min-w-0 text-end tabular-nums cursor-pointer underline decoration-dashed decoration-1 underline-offset-4 decoration-base-content/60 focus:outline focus:outline-1 focus:outline-base-content/40 overflow-hidden${(!isEditing && showChangePct) ? '' : ' self-stretch flex flex-col justify-center'}`}
              aria-label={`Set ${cur.toUpperCase()} as base currency`}
              title="Tap to edit this currency"
            >
              {/* truncate is belt-and-braces: compact display keeps values short,
                  but no value may ever overlap the code again. title carries
                  the full precision on hover. */}
              <div className="truncate" title={isHuge ? val2Show : undefined}>{valDisplay}</div>
              {/* Line space is reserved while yesterday's rates load, so their arrival doesn't shift the row (CLS). */}
              {!isEditing && showChangePct && (typeof changePct === 'number' && isFinite(changePct) ? (
                <div className="text-[11px] leading-none"><span className={`inline-block tabular-nums ${changePct >= 0 ? 'text-green-700 [[data-theme=dark]_&]:text-green-500' : 'text-red-600 [[data-theme=dark]_&]:text-red-400'}`}>
                  {changePct >= 0 ? '▲' : '▼'} {Math.abs(changePct).toFixed(2)}%
                </span></div>
              ) : <div className="h-[11px]" aria-hidden="true" />)}
            </div>
          )}

          {isBase
            ? (isEditing ? <EmptySvg /> : null)
            : (isEditing
              ? <AstryxScope className="shrink-0">
                  <IconButton
                    label={`Remove ${cur.toUpperCase()}`}
                    variant="ghost"
                    size="sm"
                    icon={<CrossSvg className="size-6" />}
                    onClick={() => onRemove(cur)}
                  />
                </AstryxScope>
              : (
                <>
                  {/* Pin to top — hidden in editing mode (drag handles own that space). */}
                  {/* Pin button is opt-in (settings → show pin buttons), hidden by default. */}
                  {showPinButton && (
                  <AstryxScope className="shrink-0">
                    <IconButton
                      label={isPinned ? `Unpin ${cur.toUpperCase()}` : `Pin ${cur.toUpperCase()} to top`}
                      tooltip={isPinned ? `Unpin ${cur.toUpperCase()}` : `Pin ${cur.toUpperCase()} to top`}
                      aria-pressed={isPinned}
                      variant="ghost"
                      size="sm"
                      className={isPinned ? 'text-primary' : 'opacity-40 hover:opacity-100'}
                      icon={isPinned ? <PinFilledSvg className="size-5" /> : <PinSvg className="size-5" />}
                      onClick={onPin}
                    />
                  </AstryxScope>
                  )}
                  {/* Copy button is opt-out (settings -> show copy buttons),
                      shown by default. */}
                  {showCopyButton && (
                  <AstryxScope className="shrink-0">
                    <IconButton
                      label={`Copy ${cur.toUpperCase()} value`}
                      tooltip="Copy value"
                      variant="ghost"
                      size="sm"
                      className="opacity-40 hover:opacity-100"
                      icon={copied ? <CheckSvg className="size-5" /> : <CopySvg className="size-5" />}
                      onClick={onCopy} // design-lint: skip T28 — local clipboard write settles in <100 ms; the icon flips to a check as feedback
                    />
                  </AstryxScope>
                  )}
                </>
              ))}
        </div>
      </div>
      </div>
      {showDivider ? <div className={`divider ${compact ? 'my-1' : 'my-2'}`} aria-hidden="true" /> : null}
    </div>
  );
};

export default memo(CurrencyRow);

