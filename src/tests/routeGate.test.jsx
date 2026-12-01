import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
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

import AdminProtectedRoute from "../components/AdminProtectedRoute";

const renderGate = () =>
  render(
    <MemoryRouter initialEntries={["/admin"]}>
      <Routes>
        <Route element={<AdminProtectedRoute />}>
          <Route path="/admin" element={<div>Dashboard</div>} />
        </Route>
        <Route path="/admin-login" element={<div>Login page</div>} />
      </Routes>
    </MemoryRouter>
  );

describe("AdminProtectedRoute", () => {
  it("sends a visitor without a session to the login page", async () => {
    getSession.mockResolvedValue({ data: { session: null }, error: null });

    renderGate();

    await waitFor(() =>
      expect(screen.getByText("Login page")).toBeInTheDocument()
    );
    expect(screen.queryByText("Dashboard")).toBeNull();
  });

  it("sends a signed-in user with no business selected to the login page", async () => {
    getSession.mockResolvedValue({
      data: { session: { user: { id: "u1" } } },
      error: null,
    });

    renderGate();

    await waitFor(() =>
      expect(screen.getByText("Login page")).toBeInTheDocument()
    );
  });

  it("shows the page for a signed-in user with a business", async () => {
    localStorage.setItem("mydukaBusinessId", "b1");
    getSession.mockResolvedValue({
      data: { session: { user: { id: "u1" } } },
      error: null,
    });

    renderGate();

    await waitFor(() =>
      expect(screen.getByText("Dashboard")).toBeInTheDocument()
    );
  });
});
