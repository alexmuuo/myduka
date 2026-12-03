import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { vi } from "vitest";

const apiGet = vi.fn();
vi.mock("../api/api", () => ({ default: { get: (...a) => apiGet(...a) } }));
vi.mock("../components/superadmin/SuperAdminShell", () => ({
  default: ({ title, actions, children }) => (
    <div>
      <h1>{title}</h1>
      {actions}
      {children}
    </div>
  ),
}));

import Notifications from "../pages/superadmin/Notifications";

beforeEach(() => {
  apiGet.mockReset();
});

test("shows alerts with names and a review link", async () => {
  apiGet.mockResolvedValue({
    data: {
      notifications: [
        { id: "past_due", severity: "danger", title: "Subscriptions past due", count: 7, names: ["Duka A", "Duka B"], more: 5, link: "/superadmin/subscriptions" },
      ],
    },
  });
  render(<MemoryRouter><Notifications /></MemoryRouter>);
  expect(await screen.findByText("Subscriptions past due")).toBeInTheDocument();
  expect(screen.getByText(/Duka A, Duka B and 5 more/)).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Review" })).toHaveAttribute("href", "/superadmin/subscriptions");
});

test("says so when nothing needs attention", async () => {
  apiGet.mockResolvedValue({ data: { notifications: [] } });
  render(<MemoryRouter><Notifications /></MemoryRouter>);
  expect(await screen.findByText("Nothing needs your attention right now.")).toBeInTheDocument();
});

test("shows an error with retry", async () => {
  apiGet.mockRejectedValue({ response: { data: { message: "boom" } } });
  render(<MemoryRouter><Notifications /></MemoryRouter>);
  expect(await screen.findByRole("alert")).toHaveTextContent("boom");
});
