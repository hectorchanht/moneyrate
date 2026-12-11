// Seam: moneyrate's home wears the ONE shared Dawn footer (lib/dawn-chrome v1).
// `node scripts/dawn-chrome.mjs check` covers drift from the component; these fail
// if the home stops rendering the regions or a hand-rolled <footer> returns.
import { describe, expect, it } from "vitest";
import { region } from "./DawnChrome";
import chromeHtml from "../chrome/dawn-chrome.html?raw";
import home from "../app/page.tsx?raw";
import embed from "../app/embed/page.tsx?raw";
import dawnChrome from "./DawnChrome.tsx?raw";

describe("dawn chrome", () => {
  it("ships the style + footer regions with markers and the fleet band", () => {
    expect(region(chromeHtml, "style")).toContain('data-dawn-chrome="style"');
    const f = region(chromeHtml, "footer");
    expect(f.startsWith("<!--dawn-chrome:footer-->")).toBe(true);
    for (const href of ["https://dawnstudio.app/", "https://dawnstudio.app/apps", "https://dawnstudio.app/privacy"]) expect(f).toContain(`href="${href}"`);
  });
  it("a missing region fails loudly", () => {
    expect(() => region("<!--dawn-chrome:footer--><!--/dawn-chrome:footer-->", "footer")).toThrow(/footer region missing/);
  });
  it("home mounts DawnFooter with no hand-rolled <footer>; /embed stays chrome-free; __html stays a module constant", () => {
    expect(home).toMatch(/<DawnFooter \/>/);
    expect(home).not.toMatch(/<footer\b/);
    expect(embed).not.toMatch(/DawnFooter|DawnChrome/);
    expect(dawnChrome).not.toMatch(/\{\{\s*__html:/);
  });
});
