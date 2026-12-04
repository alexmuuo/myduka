// Brand colours a shop owner can choose for the online shop. These are data
// (the owner's choice, stored as #rrggbb), not theme colours, so this file is
// exempt from scripts/check_theme.py.

export const PRESET_COLORS = [
  "#4f46e5", "#2563eb", "#0891b2", "#059669", "#16a34a", "#ca8a04",
  "#ea580c", "#dc2626", "#db2777", "#9333ea", "#475569", "#0f172a",
];

export const DEFAULT_MAIN_COLOR = "#4f46e5";
export const DEFAULT_DARK_COLOR = "#0f172a";

const HEX = /^#[0-9a-fA-F]{6}$/;
export const isHexColor = (value) => HEX.test(String(value || ""));

// Dark text or white text, whichever reads better on the colour.
export const readableTextOn = (hex) => {
  if (!isHexColor(hex)) return "#ffffff";
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const lin = (c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const luminance = 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  return luminance > 0.4 ? "#111827" : "#ffffff";
};
