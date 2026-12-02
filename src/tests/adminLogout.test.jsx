import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { vi } from "vitest";

const signOut = vi.fn();

vi.mock("../supabaseClient", () => ({
  supabase: {
    auth: {
      signOut: (...args) => signOut(...args),
      getSession: () =>
        Promise.resolve({ data: { session: { user: { id: "u1" } } } }),
    },
  },
}));

vi.mock("../api/api", () => ({
  default: {
    get: vi.fn((url) =>
      Promise.resolve(
        url === "/businesses"
          ? { data: { businesses: [] } }
          : { data: { summary: { pending: 0 } } }
      )
    ),
  },
}));

vi.mock("../context/ThemeContext", () => ({
  useTheme: () => ({
    themePreference: "light",
    resolvedTheme: "light",
    setTheme: () => {},
  }),
}));

import AdminNavbar from "../components/AdminNavbar";

describe("Admin navbar logout", () => {
  it("signs out of Supabase, clears the workspace and returns to the login page", async () => {
    signOut.mockResolvedValue({ error: null });
    localStorage.setItem("mydukaBusinessId", "b1");
    localStorage.setItem("mydukaBranchId", "br1");

    render(
      <MemoryRouter initialEntries={["/admin"]}>
        <Routes>
          <Route path="/admin" element={<AdminNavbar />} />
          <Route path="/admin-login" element={<div>Login page</div>} />
        </Routes>
      </MemoryRouter>
    );

    fireEvent.click(screen.getByRole("button", { name: /logout/i }));

    await waitFor(() =>
      expect(screen.getByText("Login page")).toBeInTheDocument()
    );
    expect(signOut).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem("mydukaBusinessId")).toBeNull();
    expect(localStorage.getItem("mydukaBranchId")).toBeNull();
  });

  it("still clears the workspace if the sign-out call fails", async () => {
    signOut.mockRejectedValue(new Error("network"));
    localStorage.setItem("mydukaBusinessId", "b1");

    render(
      <MemoryRouter initialEntries={["/admin"]}>
        <Routes>
          <Route path="/admin" element={<AdminNavbar />} />
          <Route path="/admin-login" element={<div>Login page</div>} />
        </Routes>
      </MemoryRouter>
    );

    fireEvent.click(screen.getByRole("button", { name: /logout/i }));

    await waitFor(() =>
      expect(screen.getByText("Login page")).toBeInTheDocument()
    );
    expect(localStorage.getItem("mydukaBusinessId")).toBeNull();
  });
});
