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
  default: ({ title, children }) => (
    <div>
      <h1>{title}</h1>
      {children}
    </div>
  ),
}));

import BusinessSupport from "../pages/seller/Support";
import AdminSupport from "../pages/superadmin/Support";

const TICKET = { id: "t1", subject: "Printer offline", category: "technical", status: "open", messages: 1, last_message_at: "2026-12-03T08:00:00Z", business_name: "Duka A" };
const THREAD = {
  ticket: { ...TICKET },
  messages: [{ id: "m1", author_type: "business", author_name: "Amina", body: "It is offline", created_at: "2026-12-03T08:00:00Z" }],
};

beforeEach(() => {
  apiGet.mockReset();
  apiPost.mockReset();
  apiPatch.mockReset();
  localStorage.setItem("mydukaBusinessId", "biz1");
});

test("business sees its requests and the support contact", async () => {
  apiGet.mockResolvedValue({ data: { tickets: [TICKET], contact: { email: "help@myduka.co", phone: "" } } });
  render(<BusinessSupport />);
  expect(await screen.findByText("Printer offline")).toBeInTheDocument();
  expect(screen.getByText("Waiting for MyDuka")).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "help@myduka.co" })).toHaveAttribute("href", "mailto:help@myduka.co");
});

test("business sends a new request", async () => {
  apiGet.mockImplementation((url) =>
    Promise.resolve(url.includes("/tickets/") ? { data: THREAD } : { data: { tickets: [], contact: { email: "", phone: "" } } })
  );
  apiPost.mockResolvedValue({ data: { id: "t1" } });
  render(<BusinessSupport />);
  fireEvent.change(await screen.findByLabelText("Subject"), { target: { value: "Printer offline" } });
  fireEvent.change(screen.getByLabelText("How can we help?"), { target: { value: "It is offline" } });
  fireEvent.click(screen.getByRole("button", { name: "Send request" }));
  await waitFor(() => expect(apiPost).toHaveBeenCalled());
  expect(apiPost).toHaveBeenCalledWith("/businesses/biz1/support/tickets", { subject: "Printer offline", category: "general", message: "It is offline" });
  expect(await screen.findByText("It is offline")).toBeInTheDocument();
});

test("business cannot reply to a closed request", async () => {
  apiGet.mockImplementation((url) =>
    Promise.resolve(url.includes("/tickets/")
      ? { data: { ...THREAD, ticket: { ...TICKET, status: "closed" } } }
      : { data: { tickets: [{ ...TICKET, status: "closed" }], contact: {} } })
  );
  render(<BusinessSupport />);
  fireEvent.click(await screen.findByText("Printer offline"));
  expect(await screen.findByText(/This request is closed/)).toBeInTheDocument();
  expect(screen.queryByLabelText("Your message")).not.toBeInTheDocument();
});

test("platform admin replies to a request", async () => {
  apiGet.mockImplementation((url) =>
    Promise.resolve(url.includes("/tickets/")
      ? { data: THREAD }
      : { data: { tickets: [TICKET], total: 1, page: 1, per_page: 20, counts: { open: 1, pending: 0, resolved: 0, closed: 0 } } })
  );
  apiPost.mockResolvedValue({ data: { status: "success" } });
  render(<MemoryRouter><AdminSupport /></MemoryRouter>);
  fireEvent.click(await screen.findByRole("button", { name: "Open" }));
  fireEvent.change(await screen.findByLabelText("Reply"), { target: { value: "Please restart it" } });
  fireEvent.click(screen.getByRole("button", { name: "Send reply" }));
  await waitFor(() => expect(apiPost).toHaveBeenCalled());
  expect(apiPost).toHaveBeenCalledWith("/superadmin/support/tickets/t1/messages", { body: "Please restart it" });
});

test("platform admin can mark a request resolved", async () => {
  apiGet.mockImplementation((url) =>
    Promise.resolve(url.includes("/tickets/")
      ? { data: THREAD }
      : { data: { tickets: [TICKET], total: 1, page: 1, per_page: 20, counts: {} } })
  );
  apiPatch.mockResolvedValue({ data: { status: "success" } });
  render(<MemoryRouter><AdminSupport /></MemoryRouter>);
  fireEvent.click(await screen.findByRole("button", { name: "Open" }));
  fireEvent.click(await screen.findByRole("button", { name: "Mark resolved" }));
  await waitFor(() => expect(apiPatch).toHaveBeenCalledWith("/superadmin/support/tickets/t1", { status: "resolved" }));
});
