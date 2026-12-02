import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { vi } from "vitest";

vi.mock("../components/ThemeSwitcher", () => ({
  default: () => <div>theme switcher</div>,
}));
vi.mock("../supabaseClient", () => ({
  supabase: { auth: { signInWithPassword: vi.fn(), signOut: vi.fn() } },
}));
vi.mock("../api/api", () => ({ default: { get: vi.fn(), post: vi.fn() } }));

import AuthLayout, { AuthField, PasswordInput } from "../components/AuthLayout";
import SuperAdminLogin from "../pages/SuperAdminLogin";
import CashierLogin from "../pages/cashier/CashierLogin";

test("layout shows the brand, heading, children and footer", () => {
  render(
    <AuthLayout tagline="Tag" heading="Hello" description="Desc" footer={<a href="/">Back</a>}>
      <p>body</p>
    </AuthLayout>
  );
  expect(screen.getByRole("heading", { name: "MyDuka" })).toBeInTheDocument();
  expect(screen.getByRole("heading", { name: "Hello" })).toBeInTheDocument();
  expect(screen.getByText("body")).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Back" })).toBeInTheDocument();
});

test("password input toggles visibility and is labelled", () => {
  render(
    <AuthField id="pw" label="Password">
      <PasswordInput id="pw" />
    </AuthField>
  );
  const input = screen.getByLabelText("Password");
  expect(input).toHaveAttribute("type", "password");
  fireEvent.click(screen.getByRole("button", { name: "Show password" }));
  expect(input).toHaveAttribute("type", "text");
  expect(screen.getByRole("button", { name: "Hide password" })).toBeInTheDocument();
});

test("platform admin sign-in uses the shared layout", () => {
  render(<MemoryRouter><SuperAdminLogin /></MemoryRouter>);
  expect(screen.getByLabelText("Email address")).toBeInTheDocument();
  expect(screen.getByLabelText("Password")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Sign In to Dashboard" })).toBeInTheDocument();
});

test("cashier sign-in uses the shared layout", () => {
  render(<MemoryRouter><CashierLogin /></MemoryRouter>);
  expect(screen.getByLabelText("Email address")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Sign In" })).toBeInTheDocument();
  expect(screen.getByText("Authorized business members only.")).toBeInTheDocument();
});
