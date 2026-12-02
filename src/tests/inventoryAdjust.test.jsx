import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { vi } from "vitest";

const apiGet = vi.fn();
const apiPost = vi.fn();

vi.mock("../api/api", () => ({
  default: {
    get: (...args) => apiGet(...args),
    post: (...args) => apiPost(...args),
  },
}));

import Inventory from "../pages/seller/Inventory";

const BRANCH = "11111111-1111-4111-8111-111111111111";
const PRODUCT = "22222222-2222-4222-8222-222222222222";
const BATCH = "33333333-3333-4333-8333-333333333333";

const respond = (url) => {
  if (url.endsWith("/products"))
    return { data: { products: [{ id: PRODUCT, name: "Milk", sku: "MLK", is_active: true }] } };
  if (url.endsWith("/branches"))
    return { data: { branches: [{ id: BRANCH, name: "Main", is_active: true }] } };
  if (url.endsWith("/inventory/batches"))
    return {
      data: {
        batches: [{
          id: BATCH, branch_id: BRANCH, product_id: PRODUCT, product_name: "Milk",
          branch_name: "Main", batch_number: "B-1", quantity_received: 10,
          quantity_remaining: 4, buying_price: 50, selling_price: 70,
        }],
      },
    };
  if (url.endsWith("/inventory/stock")) return { data: { stock: [] } };
  if (url.endsWith("/inventory/valuation")) return { data: { valuation: [] } };
  return { data: { receipts: [] } };
};

beforeEach(() => {
  apiGet.mockReset();
  apiPost.mockReset();
  apiGet.mockImplementation((url) => Promise.resolve(respond(url)));
  localStorage.setItem("mydukaBusinessId", "biz1");
});

const openModal = async () => {
  render(<Inventory />);
  fireEvent.click(await screen.findByRole("button", { name: /Adjust Stock/i }));
  fireEvent.change(screen.getByLabelText(/Branch/), { target: { value: BRANCH } });
  fireEvent.change(screen.getByLabelText(/^Product/), { target: { value: PRODUCT } });
  fireEvent.change(screen.getByLabelText(/^Batch/), { target: { value: BATCH } });
};

test("the adjust button is enabled", async () => {
  render(<Inventory />);
  expect(await screen.findByRole("button", { name: /Adjust Stock/i })).toBeEnabled();
});

test("removing stock posts a negative change for the chosen batch", async () => {
  apiPost.mockResolvedValue({ data: { message: "Stock adjusted successfully." } });
  await openModal();
  fireEvent.change(screen.getByLabelText(/Quantity/), { target: { value: "3" } });
  fireEvent.change(screen.getByLabelText(/^Reason \*/), { target: { value: "Crushed cartons" } });
  fireEvent.click(screen.getByRole("button", { name: "Save Adjustment" }));

  await waitFor(() => expect(apiPost).toHaveBeenCalled());
  expect(apiPost).toHaveBeenCalledWith("/businesses/biz1/inventory/adjustments", {
    branch_id: BRANCH,
    adjustment_type: "damage",
    reason: "Crushed cartons",
    items: [{ product_id: PRODUCT, batch_id: BATCH, quantity_change: -3 }],
  });
});

test("removing more than the batch holds is rejected before any request", async () => {
  await openModal();
  fireEvent.change(screen.getByLabelText(/Quantity/), { target: { value: "5" } });
  fireEvent.change(screen.getByLabelText(/^Reason \*/), { target: { value: "Recount" } });
  fireEvent.click(screen.getByRole("button", { name: "Save Adjustment" }));

  expect(await screen.findByRole("alert")).toHaveTextContent(/more than the 4 left/);
  expect(apiPost).not.toHaveBeenCalled();
});
