import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { vi } from "vitest";

const getSession = vi.fn();
const apiGet = vi.fn();

vi.mock("../supabaseClient", () => ({
  supabase: {
    auth: {
      getSession: (...args) => getSession(...args),
      signOut: vi.fn(),
    },
  },
}));

vi.mock("../api/api", () => ({
  default: { get: (...args) => apiGet(...args) },
}));

vi.mock("../context/ThemeContext", () => ({
  useTheme: () => ({
    themePreference: "light",
    resolvedTheme: "light",
    setTheme: () => {},
  }),
}));

import AdminNavbar from "../components/AdminNavbar";
import { clearBusinessAccessCache } from "../access/businessAccess";

const OWNER_PERMISSIONS = [
  "branches.view",
  "business.view",
  "customers.view",
  "inventory.transfer",
  "inventory.view",
  "orders.view",
  "payments.view",
  "products.create",
  "products.view",
  "reports.view",
  "sales.view",
  "settings.view",
  "staff.view",
];

const signedIn = (user = {}) => ({
  data: {
    session: {
      user: {
        id: "u1",
        email: "amina@example.com",
        user_metadata: { full_name: "Amina Wanjiru" },
        ...user,
      },
    },
  },
});

const mockBusiness = ({
  role = "owner",
  permissions = OWNER_PERMISSIONS,
  name = "Green Valley Agrovet",
  logo = "",
  pending = 0,
  alerts = null,
} = {}) => {
  apiGet.mockImplementation((url) => {
    if (url === "/businesses") {
      return Promise.resolve({
        data: {
          businesses: [{ id: "b1", name, logo_url: logo, role, permissions }],
        },
      });
    }
    if (url.endsWith("/alerts") && alerts) {
      return Promise.resolve({ data: alerts });
    }
    if (url.endsWith("/orders/summary")) {
      return Promise.resolve({ data: { summary: { pending } } });
    }
    return Promise.reject(new Error(`unexpected request ${url}`));
  });
};

const renderNavbar = () =>
  render(
    <MemoryRouter initialEntries={["/admin"]}>
      <AdminNavbar />
    </MemoryRouter>
  );

beforeEach(() => {
  clearBusinessAccessCache();
  getSession.mockReset();
  apiGet.mockReset();
  getSession.mockResolvedValue(signedIn());
  localStorage.setItem("mydukaBusinessId", "b1");
});

describe("Admin navbar identity", () => {
  it("shows the real business, person and role", async () => {
    mockBusiness();
    renderNavbar();

    expect((await screen.findAllByText("Green Valley Agrovet")).length).toBeGreaterThan(0);
    expect(screen.getByText("Amina Wanjiru")).toBeInTheDocument();
    expect(screen.getByText("Business owner")).toBeInTheDocument();
    expect(screen.getByText("AW")).toBeInTheDocument();
  });

  it("labels a manager as a manager, not a business owner", async () => {
    mockBusiness({ role: "manager" });
    renderNavbar();

    expect(await screen.findByText("Manager")).toBeInTheDocument();
    expect(screen.queryByText("Business owner")).toBeNull();
  });

  it("falls back to the email when the account has no name", async () => {
    getSession.mockResolvedValue(signedIn({ user_metadata: {} }));
    mockBusiness();
    renderNavbar();

    expect(await screen.findByText("amina@example.com")).toBeInTheDocument();
  });

  it("shows the business logo when there is one", async () => {
    mockBusiness({ logo: "https://example.com/logo.png" });
    const { container } = renderNavbar();

    await screen.findAllByText("Green Valley Agrovet");
    expect(container.querySelector(".md-admin-brand-icon img")).toHaveAttribute(
      "src",
      "https://example.com/logo.png"
    );
  });
});

describe("Admin navbar menu by role", () => {
  it("lists every area for an owner", async () => {
    mockBusiness();
    renderNavbar();

    expect(await screen.findByRole("link", { name: "Products" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Payments" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Cashiers" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Settings" })).toBeInTheDocument();
  });

  it("hides what the role cannot open, and empty groups with it", async () => {
    mockBusiness({
      role: "cashier",
      permissions: ["products.view", "inventory.view", "sales.view"],
    });
    renderNavbar();

    expect(await screen.findByRole("link", { name: "Products" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Sales" })).toBeInTheDocument();

    expect(screen.queryByRole("link", { name: "Categories" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Payments" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Cashiers" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Settings" })).toBeNull();

    // No entry is left in this group, so the group itself is gone.
    expect(screen.queryByRole("button", { name: "Business" })).toBeNull();
    expect(screen.getByRole("button", { name: "Inventory" })).toBeInTheDocument();
  });

  it("lists only the dashboard until the answer arrives", async () => {
    let release;
    apiGet.mockImplementation(
      () => new Promise((resolve) => { release = resolve; })
    );
    renderNavbar();

    expect(screen.getByRole("link", { name: "Dashboard" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Products" })).toBeNull();

    await waitFor(() => expect(release).toBeTypeOf("function"));
    release({
      data: {
        businesses: [
          { id: "b1", name: "Late Shop", role: "owner", permissions: OWNER_PERMISSIONS },
        ],
      },
    });

    expect(await screen.findByRole("link", { name: "Products" })).toBeInTheDocument();
  });

  it("shows everything when access cannot be read (the backend still decides)", async () => {
    apiGet.mockRejectedValue(new Error("offline"));
    renderNavbar();

    expect(await screen.findByRole("link", { name: "Products" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Settings" })).toBeInTheDocument();
  });

  it("marks the current page for assistive technology", async () => {
    mockBusiness();
    renderNavbar();

    const dashboard = await screen.findByRole("link", { name: "Dashboard" });
    expect(dashboard).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "Products" })).not.toHaveAttribute(
      "aria-current"
    );
  });
});

describe("Admin navbar orders badge", () => {
  it("shows how many online orders are waiting", async () => {
    mockBusiness({ pending: 3 });
    renderNavbar();

    expect(
      await screen.findByLabelText("3 online orders waiting for confirmation")
    ).toBeInTheDocument();
  });

  it("does not ask for orders when the role cannot see them", async () => {
    mockBusiness({ role: "cashier", permissions: ["products.view"] });
    renderNavbar();

    await screen.findByRole("link", { name: "Products" });

    const asked = apiGet.mock.calls.map(([url]) => url);
    expect(asked.filter((url) => url.includes("/orders"))).toEqual([]);
    expect(asked).toContain("/businesses");
  });
});

describe("Admin navbar alerts follow the owner's preferences", () => {
  it("shows a low-stock count on Stock Management", async () => {
    mockBusiness({
      alerts: { new_orders: { enabled: true }, low_stock: { enabled: true, count: 3 } },
    });
    renderNavbar();
    expect(await screen.findAllByText("3 products low on stock")).not.toHaveLength(0);
  });

  it("hides the low-stock count when the owner switched it off", async () => {
    mockBusiness({
      alerts: { new_orders: { enabled: true }, low_stock: { enabled: false, count: null } },
    });
    renderNavbar();
    await screen.findAllByText("Green Valley Agrovet");
    await waitFor(() => expect(apiGet).toHaveBeenCalledWith(expect.stringMatching(/\/alerts$/)));
    expect(screen.queryByText(/products low on stock/)).not.toBeInTheDocument();
  });

  it("hides the waiting-orders count when new-order alerts are off", async () => {
    mockBusiness({
      pending: 5,
      alerts: { new_orders: { enabled: false }, low_stock: { enabled: false, count: null } },
    });
    renderNavbar();
    await screen.findAllByText("Green Valley Agrovet");
    await waitFor(() => expect(apiGet).toHaveBeenCalledWith(expect.stringMatching(/orders\/summary$/)));
    expect(screen.queryByText(/online orders waiting/)).not.toBeInTheDocument();
  });
});

describe("Admin navbar menus open and close by themselves (phone and laptop)", () => {
  it("opens the phone menu with the toggle button and closes it again", async () => {
    mockBusiness();
    renderNavbar();
    await screen.findByRole("link", { name: "Products" });

    const toggle = screen.getByRole("button", { name: "Toggle administrator navigation" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(document.getElementById("adminNavbar")).toHaveClass("show");

    fireEvent.click(toggle);
    expect(document.getElementById("adminNavbar")).not.toHaveClass("show");
  });

  it("opens one group at a time and closes it on Escape", async () => {
    mockBusiness();
    renderNavbar();
    await screen.findByRole("link", { name: "Products" });

    const inventory = screen.getByRole("button", { name: /^Inventory/ });
    fireEvent.click(inventory);
    expect(inventory).toHaveAttribute("aria-expanded", "true");

    fireEvent.keyDown(document, { key: "Escape" });
    expect(inventory).toHaveAttribute("aria-expanded", "false");
  });

  it("dims the page behind the phone menu and closes it when the dimmed area is tapped", async () => {
    mockBusiness();
    const { container } = renderNavbar();
    await screen.findByRole("link", { name: "Products" });

    const backdrop = container.querySelector(".md-admin-backdrop");
    expect(backdrop).not.toHaveClass("show");

    fireEvent.click(screen.getByRole("button", { name: "Toggle administrator navigation" }));
    expect(backdrop).toHaveClass("show");
    expect(document.body.style.overflow).toBe("hidden");

    fireEvent.click(backdrop);
    expect(document.getElementById("adminNavbar")).not.toHaveClass("show");
    expect(document.body.style.overflow).not.toBe("hidden");
  });

  it("has a close button inside the phone menu", async () => {
    mockBusiness();
    renderNavbar();
    await screen.findByRole("link", { name: "Products" });

    fireEvent.click(screen.getByRole("button", { name: "Toggle administrator navigation" }));
    fireEvent.click(screen.getByRole("button", { name: "Close menu", hidden: true }));

    expect(document.getElementById("adminNavbar")).not.toHaveClass("show");
  });
});
