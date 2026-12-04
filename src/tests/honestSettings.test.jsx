import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { vi } from "vitest";

const apiGet = vi.fn();

vi.mock("../api/api", () => ({
  default: {
    get: (...a) => apiGet(...a),
    put: vi.fn(),
    post: vi.fn(),
  },
}));

import Payments from "../pages/seller/Payments";
import Settings from "../pages/seller/Settings";

beforeEach(() => {
  apiGet.mockReset();
  localStorage.setItem("mydukaBusinessId", "b1");
});

test("payment methods tab shows cash and M-Pesa as accepted and the rest as not available", async () => {
  apiGet.mockResolvedValue({ data: { payments: [], total: 0 } });
  render(<Payments />);
  fireEvent.click(await screen.findByRole("button", { name: /Payment Methods/i }));
  expect(await screen.findByText("Accepted Payment Methods")).toBeInTheDocument();
  expect(screen.getAllByText("Accepted")).toHaveLength(2);
  expect(screen.getAllByText("Not available yet")).toHaveLength(3);
  expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Configure" })).not.toBeInTheDocument();
});

test("settings notification preferences switch off what is not built", async () => {
  apiGet.mockImplementation((url) => {
    if (url.endsWith("/settings")) {
      return Promise.resolve({ data: { settings: { notifications: { newOrderNotification: true, lowStockNotification: true, paymentNotification: true, emailNotifications: true, smsNotifications: true } } } });
    }
    return Promise.resolve({ data: { business: { id: "b1", name: "Duka" } } });
  });
  render(<Settings />);
  fireEvent.click(await screen.findByRole("button", { name: /Notifications/ }));
  await waitFor(() => expect(screen.getByLabelText("New order notifications")).toBeEnabled());
  expect(screen.getByLabelText("New order notifications")).toBeChecked();
  expect(screen.getByLabelText("Low stock alerts")).toBeEnabled();
  for (const name of ["Payment notifications", "Email notifications", "SMS notifications"]) {
    expect(screen.getByLabelText(name)).toBeDisabled();
    expect(screen.getByLabelText(name)).not.toBeChecked();
  }
});
