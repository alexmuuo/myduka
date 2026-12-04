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

import Deliveries from "../pages/seller/Deliveries";
import { whatsappNumber } from "../utils/whatsapp";

const order = {
  id: "o1",
  order_number: "ORD-1",
  customer_name: "Wanjiku",
  customer_phone: "0700000000",
  fulfillment_type: "delivery",
  order_status: "ready",
  total_amount: 500,
  delivery_person_name: null,
  delivery_person_phone: null,
};

describe("delivery person", () => {
  beforeEach(() => {
    localStorage.setItem("mydukaBusinessId", "b1");
    apiGet.mockReset();
    apiPost.mockReset();
    apiGet.mockResolvedValue({ data: { orders: [order] } });
  });

  it("saves the delivery person for an order", async () => {
    apiPost.mockResolvedValue({
      data: {
        message: "Delivery person saved.",
        order: { ...order, delivery_person_name: "Otieno", delivery_person_phone: "0712345678" },
      },
    });

    render(<Deliveries />);
    await screen.findByText("ORD-1");
    fireEvent.click(screen.getByRole("button", { name: "View" }));

    fireEvent.change(screen.getByLabelText("Delivery person name"), { target: { value: "Otieno" } });
    fireEvent.change(screen.getByLabelText("Delivery person phone"), { target: { value: "0712345678" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() =>
      expect(apiPost).toHaveBeenCalledWith("/businesses/b1/orders/o1/courier", {
        name: "Otieno",
        phone: "0712345678",
      })
    );
    expect(await screen.findByText("Call Otieno")).toBeTruthy();
  });
});

describe("whatsappNumber", () => {
  it("turns local and international numbers into wa.me digits", () => {
    expect(whatsappNumber("0712 345 678")).toBe("254712345678");
    expect(whatsappNumber("+254 712 345 678")).toBe("254712345678");
  });
});
