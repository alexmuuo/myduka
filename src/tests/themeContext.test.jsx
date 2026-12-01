import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { vi } from "vitest";

const getSession = vi.fn();

vi.mock("../supabaseClient", () => ({
  supabase: {
    auth: {
      getSession: (...args) => getSession(...args),
      onAuthStateChange: () => ({
        data: { subscription: { unsubscribe: () => {} } },
      }),
    },
  },
}));

import { ThemeProvider, useTheme } from "../context/ThemeContext";

function Probe() {
  const { themePreference, resolvedTheme, setTheme } = useTheme();
  return (
    <div>
      <span data-testid="pref">{themePreference}</span>
      <span data-testid="resolved">{resolvedTheme}</span>
      <button onClick={() => setTheme("dark")}>dark</button>
      <button onClick={() => setTheme("nonsense")}>bad</button>
    </div>
  );
}

const renderProvider = () =>
  render(
    <ThemeProvider>
      <Probe />
    </ThemeProvider>
  );

afterEach(() => {
  vi.restoreAllMocks();
});

beforeEach(() => {
  getSession.mockResolvedValue({ data: { session: null }, error: null });
  document.documentElement.removeAttribute("data-theme");
  window.matchMedia = vi.fn().mockImplementation((query) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
});

describe("ThemeContext", () => {
  it("defaults to the device setting and applies it to the page", async () => {
    renderProvider();

    await waitFor(() =>
      expect(document.documentElement.getAttribute("data-theme")).toBe("light")
    );
    expect(screen.getByTestId("pref")).toHaveTextContent("system");
  });

  it("restores a saved guest preference", async () => {
    localStorage.setItem("myduka_theme_guest", "dark");

    renderProvider();

    await waitFor(() =>
      expect(document.documentElement.getAttribute("data-theme")).toBe("dark")
    );
    expect(screen.getByTestId("pref")).toHaveTextContent("dark");
  });

  it("saves a new choice and applies it", async () => {
    renderProvider();
    await waitFor(() =>
      expect(document.documentElement.getAttribute("data-theme")).toBe("light")
    );

    act(() => {
      fireEvent.click(screen.getByText("dark"));
    });

    await waitFor(() =>
      expect(document.documentElement.getAttribute("data-theme")).toBe("dark")
    );
    expect(localStorage.getItem("myduka_theme_guest")).toBe("dark");
  });

  it("ignores an invalid theme name", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    renderProvider();
    await waitFor(() =>
      expect(document.documentElement.getAttribute("data-theme")).toBe("light")
    );

    fireEvent.click(screen.getByText("bad"));

    expect(screen.getByTestId("pref")).toHaveTextContent("system");
    expect(localStorage.getItem("myduka_theme_guest")).toBeNull();
  });
});
