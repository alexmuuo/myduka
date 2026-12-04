import { useEffect, useRef, useState } from "react";

// Camera barcode scanner. It relies on the browser's built-in BarcodeDetector
// (Chrome, Edge and Android browsers). Where that is missing the caller still
// gets a clear message, and a handheld USB or Bluetooth scanner keeps working
// because it simply types into the focused field.

const FORMATS = [
  "ean_13", "ean_8", "upc_a", "upc_e", "code_128", "code_39", "code_93",
  "itf", "codabar", "qr_code", "data_matrix",
];

export const cameraScanSupported = () =>
  typeof window !== "undefined" &&
  "BarcodeDetector" in window &&
  Boolean(navigator.mediaDevices?.getUserMedia);

export default function BarcodeScanner({ onDetected, onClose }) {
  const videoRef = useRef(null);
  const [message, setMessage] = useState("Starting the camera…");
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let stream = null;
    let timer = null;
    let stopped = false;

    const start = async () => {
      if (!cameraScanSupported()) {
        setFailed(true);
        setMessage(
          "This browser cannot scan with the camera. Use Chrome or Edge, or a handheld barcode scanner, or type the number."
        );
        return;
      }
      try {
        let formats = FORMATS;
        if (window.BarcodeDetector.getSupportedFormats) {
          const supported = await window.BarcodeDetector.getSupportedFormats();
          const usable = FORMATS.filter((format) => supported.includes(format));
          if (usable.length) formats = usable;
        }
        const detector = new window.BarcodeDetector({ formats });

        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: "environment" } },
          audio: false,
        });
        if (stopped) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }

        const video = videoRef.current;
        video.srcObject = stream;
        await video.play();
        setMessage("Point the camera at the barcode");

        const scan = async () => {
          if (stopped) return;
          try {
            const found = await detector.detect(video);
            if (found.length && found[0].rawValue) {
              stopped = true;
              onDetected(found[0].rawValue);
              return;
            }
          } catch {
            // A frame that cannot be read is skipped.
          }
          timer = setTimeout(scan, 250);
        };
        scan();
      } catch (error) {
        setFailed(true);
        setMessage(
          error?.name === "NotAllowedError"
            ? "Camera access was blocked. Allow the camera for this site in your browser settings, then try again."
            : "The camera could not be started on this device."
        );
      }
    };

    start();

    return () => {
      stopped = true;
      clearTimeout(timer);
      if (stream) stream.getTracks().forEach((track) => track.stop());
    };
    // The scanner is started once per opening.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="bc-backdrop" role="dialog" aria-modal="true" aria-label="Scan a barcode">
      <div className="bc-card">
        <div className="bc-head">
          <strong>Scan barcode</strong>
          <button type="button" className="bc-close" onClick={onClose} aria-label="Close scanner">
            ×
          </button>
        </div>
        {!failed && (
          <div className="bc-frame">
            <video ref={videoRef} playsInline muted />
            <span className="bc-line" aria-hidden="true" />
          </div>
        )}
        <p className="bc-message" role="status">{message}</p>
        <button type="button" className="bc-done" onClick={onClose}>
          {failed ? "Close" : "Cancel"}
        </button>
      </div>
      <style>{`
        .bc-backdrop { position: fixed; inset: 0; z-index: 2000; display: grid; place-items: center; padding: 16px; background: var(--overlay); }
        .bc-card { width: min(440px, 100%); background: var(--surface); color: var(--text-primary); border: 1px solid var(--border); border-radius: 16px; padding: 16px; box-shadow: var(--shadow-lg, var(--shadow-sm)); }
        .bc-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 12px; }
        .bc-close { border: 0; background: transparent; color: var(--text-secondary); font-size: 26px; line-height: 1; cursor: pointer; min-width: 44px; min-height: 44px; }
        .bc-frame { position: relative; overflow: hidden; border-radius: 12px; background: var(--surface-secondary); aspect-ratio: 4 / 3; }
        .bc-frame video { width: 100%; height: 100%; object-fit: cover; display: block; }
        .bc-line { position: absolute; left: 8%; right: 8%; top: 50%; height: 2px; background: var(--danger); box-shadow: 0 0 8px var(--danger); }
        .bc-message { margin: 12px 0; color: var(--text-secondary); font-size: 14px; }
        .bc-done { width: 100%; min-height: 44px; border-radius: 10px; border: 1px solid var(--border); background: var(--surface-secondary); color: var(--text-primary); font-weight: 600; cursor: pointer; }
      `}</style>
    </div>
  );
}
