import { useId } from "react";
import {
  DEFAULT_MAIN_COLOR,
  PRESET_COLORS,
  isHexColor,
  readableTextOn,
} from "../config/brandColors";

// A colour chooser for shop branding: preset swatches, the browser's full
// colour picker, a hex box, and a live preview with readable text.

export default function ColorPicker({ label, value, onChange, fallback = DEFAULT_MAIN_COLOR, hint }) {
  const id = useId();
  const valid = isHexColor(value);
  const shown = valid ? value.toLowerCase() : fallback;

  return (
    <div className="cp" role="group" aria-labelledby={`${id}-label`}>
      <span id={`${id}-label`} className="cp-label">{label}</span>

      <div className="cp-main">
        <label className="cp-well" style={{ background: shown }} title="Open the colour picker">
          <input
            type="color"
            value={shown}
            onChange={(event) => onChange(event.target.value.toLowerCase())}
            aria-label={`${label}: pick a colour`}
          />
        </label>

        <input
          className="cp-hex"
          type="text"
          value={value || ""}
          onChange={(event) => {
            let next = event.target.value.trim();
            if (next && !next.startsWith("#")) next = "#" + next;
            onChange(next.slice(0, 7));
          }}
          placeholder={DEFAULT_MAIN_COLOR}
          maxLength={7}
          spellCheck={false}
          aria-label={`${label}: hex code`}
          aria-invalid={Boolean(value) && !valid}
        />

        <span
          className="cp-preview"
          style={{ background: shown, color: readableTextOn(shown) }}
          aria-hidden="true"
        >
          Aa
        </span>
      </div>

      <div className="cp-swatches" role="listbox" aria-label={`${label}: suggested colours`}>
        {PRESET_COLORS.map((color) => (
          <button
            key={color}
            type="button"
            role="option"
            aria-selected={shown === color}
            aria-label={color}
            className={`cp-swatch${shown === color ? " on" : ""}`}
            style={{ background: color }}
            onClick={() => onChange(color)}
          />
        ))}
      </div>

      {value && !valid && (
        <div className="cp-note" role="alert">Use a six-digit hex code such as {DEFAULT_MAIN_COLOR}.</div>
      )}
      {hint && <div className="cp-hint">{hint}</div>}

      <style>{`
        .cp { margin-bottom: 4px; }
        .cp-label { display: block; font-size: 12px; font-weight: 650; margin-bottom: 7px; color: var(--text-primary); }
        .cp-main { display: flex; align-items: center; gap: 10px; }
        .cp-well { position: relative; width: 44px; height: 44px; border-radius: 12px; border: 2px solid var(--border-strong, var(--border)); cursor: pointer; overflow: hidden; flex: none; margin: 0; }
        .cp-well input { position: absolute; inset: -8px; width: 70px; height: 70px; opacity: 0; cursor: pointer; padding: 0; border: 0; }
        .cp-well:focus-within { outline: 2px solid var(--primary); outline-offset: 2px; }
        .cp .cp-hex { width: 110px; font-family: monospace; text-transform: lowercase; }
        .cp-preview { display: inline-grid; place-items: center; min-width: 52px; height: 44px; border-radius: 12px; font-weight: 800; font-size: 16px; }
        .cp-swatches { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 10px; }
        .cp-swatch { width: 28px; height: 28px; border-radius: 50%; border: 2px solid var(--surface); box-shadow: 0 0 0 1px var(--border-strong, var(--border)); cursor: pointer; padding: 0; }
        .cp-swatch.on { box-shadow: 0 0 0 2px var(--text-primary); }
        .cp-swatch:focus-visible { outline: 2px solid var(--primary); outline-offset: 2px; }
        .cp-note { margin-top: 6px; font-size: 12px; color: var(--danger); }
        .cp-hint { margin-top: 6px; font-size: 11px; color: var(--text-secondary); }
      `}</style>
    </div>
  );
}
