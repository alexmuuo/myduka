import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { vi } from "vitest";

const apiGet = vi.fn();
const apiPost = vi.fn();
const apiPatch = vi.fn();

vi.mock("../api/api", () => ({
  default: {
    get: (...a) => apiGet(...a),
    post: (...a) => apiPost(...a),
    patch: (...a) => apiPatch(...a),
  },
}));
vi.mock("../components/superadmin/SuperAdminShell", () => ({
  default: ({ title, actions, children }) => (
    <div>
      <h1>{title}</h1>
      {actions}
      {children}
    </div>
  ),
  Kpi: ({ label, value }) => <div>{label}: {value}</div>,
}));
vi.mock("../context/ThemeContext", () => ({
  useTheme: () => ({ themePreference: "light", setTheme: vi.fn() }),
}));

import Plans from "../pages/superadmin/Plans";
import Settings from "../pages/superadmin/Settings";

const PLANS = [
  { code: "free", name: "Free", price_monthly: "0.00", currency: "KES", trial_days: 14, is_active: true, subscribers: 2, max_branches: null, max_staff: null, max_products: null, sort_order: 0 },
  { code: "starter", name: "Starter", price_monthly: "1500.00", currency: "KES", trial_days: 7, is_active: true, subscribers: 0, max_branches: 2, max_staff: 5, max_products: null, sort_order: 1 },
];

beforeEach(() => {
  apiGet.mockReset();
  apiPost.mockReset();
  apiPatch.mockReset();
});

test("plans list shows limits and offers no switch-off for Free", async () => {
  apiGet.mockResolvedValue({ data: { plans: PLANS } });
  render(<MemoryRouter><Plans /></MemoryRouter>);
  expect(await screen.findByText("Starter")).toBeInTheDocument();
  expect(screen.getAllByText("Unlimited").length).toBeGreaterThan(0);
  expect(screen.getAllByRole("button", { name: "Switch off" })).toHaveLength(1);
});

test("creating a plan posts the form and reloads", async () => {
  apiGet.mockResolvedValue({ data: { plans: PLANS } });
  apiPost.mockResolvedValue({ data: { status: "success" } });
  render(<MemoryRouter><Plans /></MemoryRouter>);
  await screen.findByText("Starter");

  fireEvent.click(screen.getByRole("button", { name: "New plan" }));
  fireEvent.change(screen.getByLabelText("Code"), { target: { value: "business" } });
  fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Business" } });
  fireEvent.change(screen.getByLabelText("Price per month"), { target: { value: "4000" } });
  fireEvent.change(screen.getByLabelText("Branch limit"), { target: { value: "5" } });
  fireEvent.click(screen.getByRole("button", { name: "Save plan" }));

  await waitFor(() => expect(apiPost).toHaveBeenCalled());
  const [url, body] = apiPost.mock.calls[0];
  expect(url).toBe("/superadmin/plans");
  expect(body).toMatchObject({ code: "business", name: "Business", price_monthly: "4000", max_branches: 5, max_staff: null });
  expect(await screen.findByText("Plan created.")).toBeInTheDocument();
});

test("a server error is shown inside the plan form", async () => {
  apiGet.mockResolvedValue({ data: { plans: PLANS } });
  apiPost.mockRejectedValue({ response: { data: { message: "A plan with this code already exists." } } });
  render(<MemoryRouter><Plans /></MemoryRouter>);
  await screen.findByText("Starter");
  fireEvent.click(screen.getByRole("button", { name: "New plan" }));
  fireEvent.change(screen.getByLabelText("Code"), { target: { value: "free" } });
  fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Free 2" } });
  fireEvent.click(screen.getByRole("button", { name: "Save plan" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("already exists");
});

test("settings load and save", async () => {
  apiGet.mockResolvedValue({ data: { settings: { registrations_open: true, default_trial_days: 14, support_email: "", support_phone: "" } } });
  apiPatch.mockResolvedValue({ data: { status: "success" } });
  render(<MemoryRouter><Settings /></MemoryRouter>);
  const toggle = await screen.findByLabelText("Allow new businesses to register");
  expect(toggle).toBeChecked();
  fireEvent.click(toggle);
  fireEvent.change(screen.getByLabelText(/Support email/), { target: { value: "help@myduka.co" } });
  fireEvent.click(screen.getByRole("button", { name: "Save settings" }));
  await waitFor(() => expect(apiPatch).toHaveBeenCalled());
  expect(apiPatch).toHaveBeenCalledWith("/superadmin/settings", {
    registrations_open: false,
    default_trial_days: 14,
    support_email: "help@myduka.co",
    support_phone: "",
  });
  expect(await screen.findByText("Settings saved.")).toBeInTheDocument();
});
