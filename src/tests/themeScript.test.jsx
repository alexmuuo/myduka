import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { vi } from "vitest";

// index.html carries a tiny script that sets data-theme before React loads, so
// dark-mode users do not see a light flash. These tests run that exact script.
const html = readFileSync(resolve(process.cwd(), "index.html"), "utf8");
const script = html.match(/<script>([\s\S]*?)<\/script>/)?.[1];

const runScript = () => new Function(script)();

const mockSystemDark = (dark) => {
  window.matchMedia = vi.fn().mockImplementation((query) => ({
    matches: dark && query.includes("dark"),
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
};

beforeEach(() => {
  document.documentElement.removeAttribute("data-theme");
  document.documentElement.removeAttribute("data-theme-preference");
  document.documentElement.style.colorScheme = "";
});

describe("pre-paint theme script", () => {
  it("is present in index.html", () => {
    expect(script).toBeTruthy();
  });

  it("follows the device when nothing is saved", () => {
    mockSystemDark(true);
    runScript();
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
    expect(document.documentElement.getAttribute("data-theme-preference")).toBe("system");
  });

  it("uses the guest preference when signed out", () => {
    mockSystemDark(true);
    localStorage.setItem("myduka_theme_guest", "light");
    runScript();
    expect(document.documentElement.getAttribute("data-theme")).toBe("light");
  });

  it("uses the signed-in user's own preference", () => {
    mockSystemDark(false);
    localStorage.setItem(
      "sb-abc123-auth-token",
      JSON.stringify({ user: { id: "u9" } })
    );
    localStorage.setItem("myduka_theme_u9", "dark");
    localStorage.setItem("myduka_theme_guest", "light");
    runScript();
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
    expect(document.documentElement.getAttribute("data-theme-preference")).toBe("dark");
  });

  it("ignores an invalid saved value and a broken session entry", () => {
    mockSystemDark(false);
    localStorage.setItem("sb-abc123-auth-token", "{not json");
    localStorage.setItem("myduka_theme_guest", "purple");
    runScript();
    expect(document.documentElement.getAttribute("data-theme")).toBe("light");
    expect(document.documentElement.getAttribute("data-theme-preference")).toBe("system");
  });
});
