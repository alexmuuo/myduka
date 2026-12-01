import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { vi } from "vitest";

vi.mock("../context/ThemeContext", () => ({
  useTheme: () => ({ themePreference: "light", setTheme: () => {} }),
}));

import PlatformHeader from "../components/PlatformHeader";

const renderAt = (path) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <PlatformHeader />
    </MemoryRouter>
  );

describe("PlatformHeader", () => {
  it("sends Log in to the business login and Get started to registration", () => {
    renderAt("/");

    expect(screen.getByRole("link", { name: "Log in" })).toHaveAttribute(
      "href",
      "/admin-login"
    );
    expect(screen.getByRole("link", { name: "Get started" })).toHaveAttribute(
      "href",
      "/business-register"
    );
  });

  it("has no customer sign-in link", () => {
    renderAt("/about");

    expect(screen.queryByRole("link", { name: /^sign in$/i })).toBeNull();
  });

  it("scrolls to sections on the home page and links back to them elsewhere", () => {
    const home = renderAt("/");
    expect(screen.getByText("Features")).toHaveAttribute("href", "#features");
    home.unmount();

    renderAt("/about");
    expect(screen.getByText("Features")).toHaveAttribute("href", "/#features");
  });
});
