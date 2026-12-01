import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { vi } from "vitest";

vi.mock("../context/ThemeContext", () => ({
  useTheme: () => ({ themePreference: "light", setTheme: () => {} }),
}));

vi.mock("../context/CartContext", () => ({
  useCart: () => ({ cartCount: 3, activeStoreSlug: "green-shop" }),
}));

vi.mock("../api/storefrontApi", () => ({
  readCustomerSession: () => null,
  clearCustomerSession: () => {},
}));

import Navbar from "../components/Navbar";

describe("Shop navbar", () => {
  it("sends Sign in to the shop's own account page, never /login", () => {
    render(
      <MemoryRouter initialEntries={["/s/green-shop"]}>
        <Navbar />
      </MemoryRouter>
    );

    const signIn = screen.getAllByRole("link", { name: /sign in/i })[0];
    expect(signIn).toHaveAttribute("href", "/s/green-shop/account");

    screen.getAllByRole("link").forEach((link) => {
      expect(link.getAttribute("href")).not.toBe("/login");
    });
  });

  it("shows the cart count", () => {
    render(
      <MemoryRouter initialEntries={["/s/green-shop"]}>
        <Navbar />
      </MemoryRouter>
    );

    expect(screen.getByLabelText("Shopping cart, 3 items")).toBeInTheDocument();
  });
});
