import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { vi } from "vitest";

const getSession = vi.fn();
const apiGet = vi.fn();

vi.mock("../supabaseClient", () => ({
  supabase: { auth: { getSession: (...args) => getSession(...args) } },
}));

vi.mock("../api/api", () => ({
  default: { get: (...args) => apiGet(...args) },
}));

import RequirePermission from "../components/RequirePermission";
import { clearBusinessAccessCache } from "../access/businessAccess";

const membership = (role, permissions) => ({
  data: { businesses: [{ id: "b1", name: "Shop", role, permissions }] },
});

const renderGate = (permission = "reports.view") =>
  render(
    <MemoryRouter>
      <RequirePermission permission={permission}>
        <div>Reports page</div>
      </RequirePermission>
    </MemoryRouter>
  );

beforeEach(() => {
  clearBusinessAccessCache();
  getSession.mockReset();
  apiGet.mockReset();
  getSession.mockResolvedValue({
    data: { session: { user: { id: "u1", email: "a@example.com" } } },
  });
  localStorage.setItem("mydukaBusinessId", "b1");
});

describe("RequirePermission", () => {
  it("shows the page to a role that holds the permission", async () => {
    apiGet.mockResolvedValue(membership("manager", ["reports.view"]));
    renderGate();

    expect(await screen.findByText("Reports page")).toBeInTheDocument();
  });

  it("explains the refusal to a role that lacks it", async () => {
    apiGet.mockResolvedValue(membership("manager", ["products.view"]));
    renderGate();

    expect(
      await screen.findByText("You do not have access to this page")
    ).toBeInTheDocument();
    expect(screen.queryByText("Reports page")).toBeNull();
    expect(screen.getByRole("link", { name: "Back to dashboard" })).toHaveAttribute(
      "href",
      "/admin"
    );
  });

  it("sends a cashier back to the cashier workspace", async () => {
    apiGet.mockResolvedValue(membership("cashier", ["sales.create"]));
    renderGate();

    expect(
      await screen.findByRole("link", { name: "Open the cashier workspace" })
    ).toHaveAttribute("href", "/cashier/pos");
  });

  it("requires every permission when several are listed", async () => {
    apiGet.mockResolvedValue(membership("manager", ["reports.view"]));
    renderGate(["reports.view", "reports.export"]);

    expect(
      await screen.findByText("You do not have access to this page")
    ).toBeInTheDocument();
  });

  it("does not block when the permission list is unknown (older backend)", async () => {
    apiGet.mockResolvedValue(membership("manager", undefined));
    renderGate();

    expect(await screen.findByText("Reports page")).toBeInTheDocument();
  });

  it("does not block when access cannot be read", async () => {
    apiGet.mockRejectedValue(new Error("offline"));
    renderGate();

    expect(await screen.findByText("Reports page")).toBeInTheDocument();
  });

  it("waits for the answer before showing anything", () => {
    apiGet.mockReturnValue(new Promise(() => {}));
    renderGate();

    expect(screen.getByRole("status")).toBeInTheDocument();
    expect(screen.queryByText("Reports page")).toBeNull();
  });
});
