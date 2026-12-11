// The shared Dawn chrome (https://dawnstudio.app/lib/dawn-chrome/v1/dawn-chrome.mjs),
// generated from dawn-chrome.json into src/chrome/dawn-chrome.html
// (node scripts/dawn-chrome.mjs sync). Rendered verbatim with its markers so the
// served HTML is checkable by `dawn-chrome.mjs live`. Never hand-edit the markup.
import chromeHtml from "../chrome/dawn-chrome.html?raw";

export const region = (html: string, name: string): string => {
  const open = `<!--dawn-chrome:${name}-->`;
  const close = `<!--/dawn-chrome:${name}-->`;
  const a = html.indexOf(open);
  const b = html.indexOf(close, a);
  if (a < 0 || b < 0 || !html.slice(a, b).includes(`data-dawn-chrome="${name}"`))
    throw new Error(`dawn-chrome: ${name} region missing from src/chrome/dawn-chrome.html`);
  return html.slice(a, b + close.length);
};

// Module constants: React 19 re-assigns innerHTML whenever the object changes identity.
const CHROME_HTML = { __html: region(chromeHtml, "style") + "\n" + region(chromeHtml, "footer") };

/** Shared style + footer regions (home page only; /embed stays chrome-free). */
export function DawnFooter() {
  return <div style={{ display: "contents" }} dangerouslySetInnerHTML={CHROME_HTML} />;
}
