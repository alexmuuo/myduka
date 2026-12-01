import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { vi } from "vitest";

const getSession = vi.fn();
const apiGet = vi.fn();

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

vi.mock("../api/api", () => ({
  default: { get: (...args) => apiGet(...args) },
}));

import CashierProtectedRoute from "../components/CashierProtectedRoute";
import SuperAdminProtectedRoute from "../components/SuperAdminProtectedRoute";

const renderCashier = () =>
  render(
    <MemoryRouter initialEntries={["/cashier/pos"]}>
      <Routes>
        <Route element={<CashierProtectedRoute />}>
          <Route path="/cashier/pos" element={<div>Cashier POS</div>} />
        </Route>
        <Route path="/cashier-login" element={<div>Cashier login</div>} />
      </Routes>
    </MemoryRouter>
  );

const renderSuperAdmin = () =>
  render(
    <MemoryRouter initialEntries={["/superadmin/dashboard"]}>
      <Routes>
        <Route element={<SuperAdminProtectedRoute />}>
          <Route
            path="/superadmin/dashboard"
            element={<div>Platform overview</div>}
          />
        </Route>
        <Route path="/superadmin-login" element={<div>Super admin login</div>} />
      </Routes>
    </MemoryRouter>
  );

const cashier = {
  user_id: "u1",
  business_id: "b1",
  branch_id: "br1",
};

const signedIn = { data: { session: { user: { id: "u1" }, access_token: "t" } } };

afterEach(() => {
  vi.restoreAllMocks();
});

beforeEach(() => {
  getSession.mockReset();
  apiGet.mockReset();
});

describe("CashierProtectedRoute", () => {
  it("sends a visitor without a session to the cashier login", async () => {
    getSession.mockResolvedValue({ data: { session: null } });

    renderCashier();

    await waitFor(() =>
      expect(screen.getByText("Cashier login")).toBeInTheDocument()
    );
    expect(screen.queryByText("Cashier POS")).toBeNull();
  });

  it("refuses a workspace that belongs to a different user", async () => {
    getSession.mockResolvedValue({
      data: { session: { user: { id: "someone-else" } } },
    });
    localStorage.setItem("cashier", JSON.stringify(cashier));
    localStorage.setItem("mydukaBusinessId", "b1");
    localStorage.setItem("mydukaBranchId", "br1");

    renderCashier();

    await waitFor(() =>
      expect(screen.getByText("Cashier login")).toBeInTheDocument()
    );
  });

  it("refuses a cashier whose branch is no longer active", async () => {
    getSession.mockResolvedValue(signedIn);
    localStorage.setItem("cashier", JSON.stringify(cashier));
    localStorage.setItem("mydukaBusinessId", "b1");
    localStorage.setItem("mydukaBranchId", "br1");
    apiGet.mockImplementation((url) =>
      Promise.resolve(
        url === "/businesses"
          ? { data: { businesses: [{ id: "b1", role: "cashier" }] } }
          : { data: { branches: [{ id: "br1", is_active: false }] } }
      )
    );

    renderCashier();

    await waitFor(() =>
      expect(screen.getByText("Cashier login")).toBeInTheDocument()
    );
  });

  it("lets a cashier with an active branch in", async () => {
    getSession.mockResolvedValue(signedIn);
    localStorage.setItem("cashier", JSON.stringify(cashier));
    localStorage.setItem("mydukaBusinessId", "b1");
    localStorage.setItem("mydukaBranchId", "br1");
    apiGet.mockImplementation((url) =>
      Promise.resolve(
        url === "/businesses"
          ? { data: { businesses: [{ id: "b1", role: "cashier" }] } }
          : { data: { branches: [{ id: "br1", is_active: true }] } }
      )
    );

    renderCashier();

    await waitFor(() =>
      expect(screen.getByText("Cashier POS")).toBeInTheDocument()
    );
  });
});

describe("SuperAdminProtectedRoute", () => {
  it("sends a visitor without a session to the super admin login", async () => {
    getSession.mockResolvedValue({ data: { session: null }, error: null });

    renderSuperAdmin();

    await waitFor(() =>
      expect(screen.getByText("Super admin login")).toBeInTheDocument()
    );
    expect(screen.queryByText("Platform overview")).toBeNull();
  });

  it("refuses a signed-in user who is not a platform admin", async () => {
    getSession.mockResolvedValue({ ...signedIn, error: null });
    apiGet.mockRejectedValue({ response: { status: 403, data: {} } });
    vi.spyOn(console, "error").mockImplementation(() => {});

    renderSuperAdmin();

    await waitFor(() =>
      expect(screen.getByText("Super admin login")).toBeInTheDocument()
    );
    expect(screen.queryByText("Platform overview")).toBeNull();
  });

  it("lets a verified platform admin in", async () => {
    getSession.mockResolvedValue({ ...signedIn, error: null });
    apiGet.mockResolvedValue({ data: { admin: { user_id: "u1" } } });

    renderSuperAdmin();

    await waitFor(() =>
      expect(screen.getByText("Platform overview")).toBeInTheDocument()
    );
  });
});
