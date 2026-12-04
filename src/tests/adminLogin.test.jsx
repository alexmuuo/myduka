import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { vi } from "vitest";

const getSession = vi.fn();
const signIn = vi.fn();
const apiGet = vi.fn();
const apiPost = vi.fn();

vi.mock("../supabaseClient", () => ({
  supabase: {
    auth: {
      getSession: (...args) => getSession(...args),
      signInWithPassword: (...args) => signIn(...args),
      signOut: vi.fn(),
    },
  },
}));

vi.mock("../api/api", () => ({
  default: {
    get: (...args) => apiGet(...args),
    post: (...args) => apiPost(...args),
  },
}));

vi.mock("../context/ThemeContext", () => ({
  useTheme: () => ({ themePreference: "light", resolvedTheme: "light", setTheme: () => {} }),
}));

import AdminLogin from "../pages/AdminLogin";

const renderLogin = () =>
  render(
    <MemoryRouter initialEntries={["/admin-login"]}>
      <Routes>
        <Route path="/admin-login" element={<AdminLogin />} />
        <Route path="/admin" element={<div>Admin dashboard</div>} />
      </Routes>
    </MemoryRouter>
  );

// Registration leaves the business name in the account's metadata for good.
const user = (metadata = { business_name: "Green Valley", business_slug: "green-valley" }) => ({
  id: "u1",
  email: "amina@example.com",
  user_metadata: metadata,
});

beforeEach(() => {
  getSession.mockReset();
  apiGet.mockReset();
  apiPost.mockReset();
  localStorage.clear();
  sessionStorage.clear();
});

describe("Admin sign-in", () => {
  it("goes straight to the dashboard when the account already has a business", async () => {
    getSession.mockResolvedValue({ data: { session: { user: user() } } });
    // The business list may not carry the slug at all; membership is what counts.
    apiGet.mockResolvedValue({ data: { businesses: [{ id: "b1", name: "Green Valley" }] } });

    renderLogin();

    expect(await screen.findByText("Admin dashboard")).toBeInTheDocument();
    expect(apiPost).not.toHaveBeenCalled();
    expect(localStorage.getItem("mydukaBusinessId")).toBe("b1");
  });

  it("does not ask for business details when the metadata has a name but no slug", async () => {
    getSession.mockResolvedValue({ data: { session: { user: user({ business_name: "Green Valley" }) } } });
    apiGet.mockResolvedValue({ data: { businesses: [{ id: "b1", name: "Green Valley" }] } });

    renderLogin();

    expect(await screen.findByText("Admin dashboard")).toBeInTheDocument();
    expect(screen.queryByText("Complete your business setup")).toBeNull();
  });

  it("lets a person with several businesses choose one", async () => {
    getSession.mockResolvedValue({ data: { session: { user: user() } } });
    apiGet.mockResolvedValue({
      data: { businesses: [{ id: "b1", name: "Shop One" }, { id: "b2", name: "Shop Two" }] },
    });

    renderLogin();

    expect(await screen.findByText("Choose your business")).toBeInTheDocument();
  });

  it("asks for details only when the account has no business yet", async () => {
    getSession.mockResolvedValue({ data: { session: { user: user({ business_name: "New Shop" }) } } });
    apiGet.mockResolvedValue({ data: { businesses: [] } });

    renderLogin();

    await waitFor(() =>
      expect(screen.getByText("Complete your business setup")).toBeInTheDocument()
    );
  });
});
