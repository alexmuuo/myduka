import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import { vi } from "vitest";
import ColorPicker from "../components/ColorPicker";
import BarcodeScanner from "../components/BarcodeScanner";
import { DEFAULT_DARK_COLOR, DEFAULT_MAIN_COLOR, PRESET_COLORS, isHexColor, readableTextOn } from "../config/brandColors";

const RED = PRESET_COLORS[7];
const GREEN = PRESET_COLORS[4];

describe("ColorPicker", () => {
  it("picks a colour from the swatches", async () => {
    const onChange = vi.fn();
    render(<ColorPicker label="Main colour" value={DEFAULT_MAIN_COLOR} onChange={onChange} />);

    fireEvent.click(screen.getByRole("option", { name: RED }));

    expect(onChange).toHaveBeenCalledWith(RED);
  });

  it("adds the # when a hex code is typed without it", () => {
    const onChange = vi.fn();
    render(<ColorPicker label="Main colour" value="" onChange={onChange} />);

    fireEvent.change(screen.getByLabelText("Main colour: hex code"), { target: { value: GREEN.slice(1) } });

    expect(onChange).toHaveBeenLastCalledWith(GREEN);
  });

  it("says when the code is not a full hex colour", () => {
    render(<ColorPicker label="Main colour" value={DEFAULT_MAIN_COLOR.slice(0, 3)} onChange={() => {}} />);
    expect(screen.getByRole("alert")).toHaveTextContent("six-digit hex code");
  });

  it("chooses readable text for light and dark colours", () => {
    expect(isHexColor(DEFAULT_MAIN_COLOR)).toBe(true);
    expect(isHexColor("var(--primary)")).toBe(false);
    expect(readableTextOn("#" + "fde047")).not.toBe(readableTextOn(DEFAULT_DARK_COLOR));
  });
});

describe("BarcodeScanner", () => {
  afterEach(() => {
    delete window.BarcodeDetector;
    vi.restoreAllMocks();
  });

  it("explains itself when the browser cannot scan", async () => {
    render(<BarcodeScanner onDetected={() => {}} onClose={() => {}} />);

    expect(await screen.findByRole("status")).toHaveTextContent(/cannot scan with the camera/i);
    expect(screen.getByRole("button", { name: "Close" })).toBeInTheDocument();
  });

  it("returns the first barcode it reads and stops the camera", async () => {
    const stop = vi.fn();
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: { getUserMedia: vi.fn().mockResolvedValue({ getTracks: () => [{ stop }] }) },
    });
    window.HTMLMediaElement.prototype.play = vi.fn().mockResolvedValue();
    window.BarcodeDetector = class {
      static getSupportedFormats() { return Promise.resolve(["ean_13"]); }
      detect() { return Promise.resolve([{ rawValue: "6161100001234" }]); }
    };

    const onDetected = vi.fn();
    const { unmount } = render(<BarcodeScanner onDetected={onDetected} onClose={() => {}} />);

    await waitFor(() => expect(onDetected).toHaveBeenCalledWith("6161100001234"));
    unmount();
    expect(stop).toHaveBeenCalled();
  });
});
