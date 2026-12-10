/** A font the settings offer. `family` is the CSS font-family list it applies. */
export interface FontChoice {
  id: string;
  name: string;
  family: string;
  /** Ships with the app, so it is always there. */
  bundled?: boolean;
}

const SANS_FALLBACK = "ui-sans-serif, system-ui, sans-serif";
const MONO_FALLBACK = 'ui-monospace, "SF Mono", Menlo, monospace';

const sans = (id: string, name: string, bundled = false): FontChoice => ({
  id,
  name,
  family: `"${name}", ${SANS_FALLBACK}`,
  bundled,
});
const mono = (id: string, name: string, bundled = false): FontChoice => ({
  id,
  name,
  family: `"${name}", ${MONO_FALLBACK}`,
  bundled,
});

export const UI_FONTS: readonly FontChoice[] = [
  { id: "geist", name: "Geist", family: `"Geist Variable", ${SANS_FALLBACK}`, bundled: true },
  { id: "system", name: "System", family: `-apple-system, BlinkMacSystemFont, "Segoe UI", ${SANS_FALLBACK}`, bundled: true },
  sans("inter", "Inter"),
  sans("helvetica-neue", "Helvetica Neue"),
  sans("avenir-next", "Avenir Next"),
  sans("ibm-plex-sans", "IBM Plex Sans"),
  sans("roboto", "Roboto"),
  sans("noto-sans", "Noto Sans"),
  sans("segoe-ui", "Segoe UI"),
];

export const CODE_FONTS: readonly FontChoice[] = [
  { id: "jetbrains-mono", name: "JetBrains Mono", family: `"JetBrains Mono Variable", ${MONO_FALLBACK}`, bundled: true },
  mono("sf-mono", "SF Mono"),
  mono("menlo", "Menlo"),
  mono("monaco", "Monaco"),
  mono("fira-code", "Fira Code"),
  mono("cascadia-code", "Cascadia Code"),
  mono("source-code-pro", "Source Code Pro"),
  mono("ibm-plex-mono", "IBM Plex Mono"),
  mono("hack", "Hack"),
  mono("iosevka", "Iosevka"),
  mono("roboto-mono", "Roboto Mono"),
  mono("geist-mono", "Geist Mono"),
  mono("victor-mono", "Victor Mono"),
  mono("ubuntu-mono", "Ubuntu Mono"),
  mono("consolas", "Consolas"),
];

/** A font the user typed by name, not in the lists above. */
export const customFont = (name: string, kind: "ui" | "code"): FontChoice => {
  const clean = name.replace(/["\\]/g, "").trim();
  return { id: `custom:${clean}`, name: clean, family: `"${clean}", ${kind === "ui" ? SANS_FALLBACK : MONO_FALLBACK}` };
};

export function fontById(id: string, kind: "ui" | "code"): FontChoice {
  const list = kind === "ui" ? UI_FONTS : CODE_FONTS;
  if (id.startsWith("custom:") && id.length > 7) return customFont(id.slice(7), kind);
  return list.find((f) => f.id === id) ?? list[0];
}

const installed = new Map<string, boolean>();

/**
 * Whether the machine has a font, measured: text in the font is compared with
 * text in each generic family. A missing font falls back, so the widths match.
 */
export function isInstalled(font: FontChoice): boolean {
  if (font.bundled) return true;
  const cached = installed.get(font.name);
  if (cached !== undefined) return cached;
  const ctx = document.createElement("canvas").getContext("2d");
  if (!ctx) return true;
  const sample = "mmmmmmmmmlli10OQ@#WwgjÂ";
  const width = (family: string) => {
    ctx.font = `72px ${family}`;
    return ctx.measureText(sample).width;
  };
  const found = ["monospace", "sans-serif", "serif"].some(
    (generic) => width(`"${font.name}", ${generic}`) !== width(generic),
  );
  installed.set(font.name, found);
  return found;
}
