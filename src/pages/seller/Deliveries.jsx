import { useCallback, useEffect, useMemo, useState } from "react";
import api from "../../api/api";

// Deliveries are the business's online orders that are fulfilled by delivery.
// Status changes go through the same order endpoint as the Orders page, so
// stock, history and payments stay consistent. Colours come from theme.css.

const STATUSES = [
  { value: "pending", label: "Awaiting confirmation", tone: "info" },
  { value: "confirmed", label: "Confirmed", tone: "info" },
  { value: "processing", label: "Preparing", tone: "info" },
  { value: "ready", label: "Ready to dispatch", tone: "info" },
  { value: "dispatched", label: "Out for delivery", tone: "primary" },
  { value: "delivered", label: "Delivered", tone: "success" },
  { value: "cancelled", label: "Cancelled", tone: "danger" },
];

// What the next step is, per current order status.
const NEXT_ACTION = {
  confirmed: { status: "ready", label: "Mark ready" },
  processing: { status: "ready", label: "Mark ready" },
  ready: { status: "dispatched", label: "Dispatch" },
  dispatched: { status: "delivered", label: "Mark delivered" },
};

const statusInfo = (value) =>
  STATUSES.find((item) => item.value === value) || {
    value,
    label: value || "Unknown",
    tone: "info",
  };

const money = (value) =>
  new Intl.NumberFormat("en-KE", {
    style: "currency",
    currency: "KES",
    maximumFractionDigits: 2,
  }).format(Number(value) || 0);

const when = (value) => {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "—"
    : date.toLocaleString("en-KE", { dateStyle: "medium", timeStyle: "short" });
};

const destination = (order) =>
  [order.delivery_address, order.delivery_city, order.delivery_county]
    .filter(Boolean)
    .join(", ") || "—";

const styles = `
.md-deliveries { width: 100%; color: var(--text-primary); padding: 4px 0 30px; }
.md-deliveries * { box-sizing: border-box; }
.md-deliveries button, .md-deliveries input, .md-deliveries select { font: inherit; }
.md-deliveries h1 { margin: 0 0 7px; font-size: 25px; font-weight: 750; letter-spacing: -.6px; }
.md-deliveries .dl-sub { margin: 0 0 22px; color: var(--text-secondary); font-size: 14px; }
.md-deliveries .dl-notice {
  padding: 12px 15px; margin-bottom: 16px; border-radius: 10px; font-size: 13px;
  border: 1px solid var(--border-strong); background: var(--info-bg); color: var(--info);
}
.md-deliveries .dl-notice.error { background: var(--danger-bg); border-color: var(--danger); color: var(--danger); }
.md-deliveries .dl-notice.ok { background: var(--success-bg); border-color: var(--success); color: var(--success); }
.md-deliveries .dl-stats { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; margin-bottom: 18px; }
.md-deliveries .dl-stat { background: var(--surface); border: 1px solid var(--border); border-radius: 12px; padding: 15px; }
.md-deliveries .dl-stat span { display: block; color: var(--text-muted); font-size: 12px; font-weight: 650; }
.md-deliveries .dl-stat strong { display: block; margin-top: 6px; font-size: 22px; }
.md-deliveries .dl-toolbar { display: flex; flex-wrap: wrap; gap: 10px; margin-bottom: 14px; }
.md-deliveries .dl-input {
  flex: 1 1 220px; min-height: 40px; padding: 9px 12px; border-radius: 10px;
  border: 1px solid var(--border); background: var(--surface); color: var(--text-primary);
}
.md-deliveries .dl-input.small { flex: 0 1 200px; }
.md-deliveries .dl-input:focus { outline: 2px solid var(--primary); outline-offset: 1px; }
.md-deliveries .dl-btn {
  min-height: 36px; padding: 8px 13px; border-radius: 9px; cursor: pointer;
  border: 1px solid var(--border); background: var(--surface); color: var(--text-primary);
  font-size: 12px; font-weight: 700;
}
.md-deliveries .dl-btn:hover { border-color: var(--primary); color: var(--primary); }
.md-deliveries .dl-btn.primary { background: var(--primary); border-color: var(--primary); color: var(--text-inverse); }
.md-deliveries .dl-btn.primary:hover { background: var(--primary-hover); color: var(--text-inverse); }
.md-deliveries .dl-btn:disabled { opacity: .5; cursor: not-allowed; }
.md-deliveries .dl-table-wrap { overflow-x: auto; background: var(--surface); border: 1px solid var(--border); border-radius: 12px; }
.md-deliveries table { width: 100%; border-collapse: collapse; min-width: 760px; }
.md-deliveries th, .md-deliveries td { padding: 12px 14px; text-align: left; border-bottom: 1px solid var(--border); font-size: 13px; vertical-align: top; }
.md-deliveries th { color: var(--text-muted); font-size: 11px; letter-spacing: .4px; background: var(--surface-secondary); }
.md-deliveries tr:last-child td { border-bottom: 0; }
.md-deliveries .dl-muted { color: var(--text-muted); font-size: 12px; margin-top: 2px; }
.md-deliveries .dl-badge { display: inline-block; padding: 4px 10px; border-radius: 20px; font-size: 11px; font-weight: 750; white-space: nowrap; }
.md-deliveries .dl-badge.info { background: var(--info-bg); color: var(--info); }
.md-deliveries .dl-badge.primary { background: var(--primary-light); color: var(--primary); }
.md-deliveries .dl-badge.success { background: var(--success-bg); color: var(--success); }
.md-deliveries .dl-badge.danger { background: var(--danger-bg); color: var(--danger); }
.md-deliveries .dl-empty { padding: 44px 20px; text-align: center; color: var(--text-secondary); }
.md-deliveries .dl-empty h3 { margin: 0 0 6px; color: var(--text-primary); font-size: 17px; }
.md-deliveries .dl-backdrop {
  position: fixed; inset: 0; z-index: 200; display: grid; place-items: center; padding: 16px;
  background: var(--shadow-color);
}
.md-deliveries .dl-modal {
  width: min(560px, 100%); max-height: 90vh; overflow: auto; padding: 22px;
  background: var(--surface); color: var(--text-primary);
  border: 1px solid var(--border); border-radius: 14px; box-shadow: var(--shadow-xl);
}
.md-deliveries .dl-modal h2 { margin: 0 0 14px; font-size: 19px; }
.md-deliveries .dl-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; margin: 16px 0; }
.md-deliveries .dl-grid label { display: block; color: var(--text-muted); font-size: 11px; font-weight: 700; }
.md-deliveries .dl-grid div > div { margin-top: 3px; font-size: 13px; font-weight: 650; word-break: break-word; }
.md-deliveries .dl-courier { border-top: 1px solid var(--border); padding-top: 14px; }
.md-deliveries .dl-courier h3 { margin: 0 0 8px; font-size: 14px; }
.md-deliveries .dl-courier-fields { display: flex; flex-wrap: wrap; gap: 8px; }
.md-deliveries .dl-courier-fields .dl-input { flex: 1 1 160px; }
.md-deliveries .dl-footer { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 9px; margin-top: 18px; }
@media (max-width: 800px) { .md-deliveries .dl-stats { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (max-width: 520px) { .md-deliveries .dl-grid { grid-template-columns: 1fr; } .md-deliveries h1 { font-size: 22px; } }
`;

export default function Deliveries() {
  const businessId = localStorage.getItem("mydukaBusinessId");

  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("active");
  const [selected, setSelected] = useState(null);
  const [courierName, setCourierName] = useState("");
  const [courierPhone, setCourierPhone] = useState("");

  const openOrder = (order) => {
    setSelected(order);
    setCourierName(order.delivery_person_name || "");
    setCourierPhone(order.delivery_person_phone || "");
  };

  const load = useCallback(async () => {
    if (!businessId) {
      setError("Choose a business first by signing in again.");
      setLoading(false);
      return;
    }

    setLoading(true);
    setError("");

    try {
      const { data } = await api.get("/businesses/" + businessId + "/orders", {
        params: { limit: 500 },
      });
      const all = Array.isArray(data?.orders) ? data.orders : [];
      setOrders(all.filter((order) => order.fulfillment_type === "delivery"));
    } catch (requestError) {
      setError(
        requestError?.response?.data?.message ||
          "Could not load deliveries. Please try again."
      );
    } finally {
      setLoading(false);
    }
  }, [businessId]);

  useEffect(() => {
    load();
  }, [load]);

  const stats = useMemo(() => {
    const count = (...values) =>
      orders.filter((order) => values.includes(order.order_status)).length;

    return {
      toDispatch: count("confirmed", "processing", "ready"),
      out: count("dispatched"),
      delivered: count("delivered"),
      waiting: count("pending"),
    };
  }, [orders]);

  const visible = useMemo(() => {
    const query = search.trim().toLowerCase();

    return orders.filter((order) => {
      const status = order.order_status;
      const matchesStatus =
        statusFilter === "all"
          ? true
          : statusFilter === "active"
            ? !["delivered", "cancelled"].includes(status)
            : status === statusFilter;

      const matchesSearch =
        !query ||
        [
          order.order_number,
          order.customer_name,
          order.customer_phone,
          destination(order),
        ].some((value) => String(value || "").toLowerCase().includes(query));

      return matchesStatus && matchesSearch;
    });
  }, [orders, search, statusFilter]);

  const advance = async (order, nextStatus) => {
    if (busy) return;

    setBusy(true);
    setError("");
    setMessage("");

    try {
      const { data } = await api.post(
        "/businesses/" + businessId + "/orders/" + order.id + "/status",
        { status: nextStatus }
      );
      const updated = data?.order;

      if (updated) {
        setOrders((current) =>
          current.map((item) =>
            item.id === updated.id ? { ...item, ...updated } : item
          )
        );
        setSelected((current) =>
          current?.id === updated.id ? { ...current, ...updated } : current
        );
      } else {
        await load();
      }

      setMessage(data?.message || "Delivery updated.");
    } catch (requestError) {
      setError(
        requestError?.response?.data?.message ||
          "Could not update this delivery. Please try again."
      );
    } finally {
      setBusy(false);
    }
  };

  const saveCourier = async () => {
    if (busy || !selected) return;

    setBusy(true);
    setError("");
    setMessage("");

    try {
      const { data } = await api.post(
        "/businesses/" + businessId + "/orders/" + selected.id + "/courier",
        { name: courierName, phone: courierPhone }
      );
      const updated = data?.order;

      if (updated) {
        setOrders((current) =>
          current.map((item) =>
            item.id === updated.id ? { ...item, ...updated } : item
          )
        );
        setSelected((current) =>
          current?.id === updated.id ? { ...current, ...updated } : current
        );
      }

      setMessage(data?.message || "Delivery person saved.");
    } catch (requestError) {
      setError(
        requestError?.response?.data?.message ||
          "Could not save the delivery person. Please try again."
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="md-deliveries">
      <style>{styles}</style>

      <h1>Deliveries</h1>
      <p className="dl-sub">
        Online orders that are being delivered to customers. Confirm new orders
        and take payment from Orders.
      </p>

      {error && (
        <div className="dl-notice error" role="alert">
          {error}
        </div>
      )}
      {message && (
        <div className="dl-notice ok" role="status">
          {message}
        </div>
      )}
      {loading && (
        <div className="dl-notice" role="status">
          Loading deliveries…
        </div>
      )}

      <div className="dl-stats">
        <div className="dl-stat">
          <span>Awaiting confirmation</span>
          <strong>{stats.waiting}</strong>
        </div>
        <div className="dl-stat">
          <span>To dispatch</span>
          <strong>{stats.toDispatch}</strong>
        </div>
        <div className="dl-stat">
          <span>Out for delivery</span>
          <strong>{stats.out}</strong>
        </div>
        <div className="dl-stat">
          <span>Delivered</span>
          <strong>{stats.delivered}</strong>
        </div>
      </div>

      <div className="dl-toolbar">
        <input
          className="dl-input"
          placeholder="Search order, customer, phone or address"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          aria-label="Search deliveries"
        />

        <select
          className="dl-input small"
          value={statusFilter}
          onChange={(event) => setStatusFilter(event.target.value)}
          aria-label="Filter by status"
        >
          <option value="active">Active deliveries</option>
          <option value="all">All deliveries</option>
          {STATUSES.map((status) => (
            <option key={status.value} value={status.value}>
              {status.label}
            </option>
          ))}
        </select>

        <button type="button" className="dl-btn" onClick={load} disabled={loading}>
          Refresh
        </button>
      </div>

      <div className="dl-table-wrap">
        {visible.length === 0 ? (
          <div className="dl-empty">
            <h3>
              {orders.length === 0
                ? "No deliveries yet"
                : "No matching deliveries"}
            </h3>
            <p>
              {orders.length === 0
                ? "Orders that customers place for delivery will appear here."
                : "Try a different search or status."}
            </p>
          </div>
        ) : (
          <table>
            <thead>
              <tr>
                <th>ORDER</th>
                <th>CUSTOMER</th>
                <th>DESTINATION</th>
                <th>PLACED</th>
                <th>TOTAL</th>
                <th>DELIVERY PERSON</th>
                <th>STATUS</th>
                <th>ACTION</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((order) => {
                const info = statusInfo(order.order_status);
                const next = NEXT_ACTION[order.order_status];

                return (
                  <tr key={order.id}>
                    <td>
                      <strong>{order.order_number}</strong>
                      <div className="dl-muted">{order.branch_name}</div>
                    </td>
                    <td>
                      {order.customer_name || "—"}
                      <div className="dl-muted">{order.customer_phone}</div>
                    </td>
                    <td>{destination(order)}</td>
                    <td>{when(order.placed_at)}</td>
                    <td>{money(order.total_amount)}</td>
                    <td>
                      {order.delivery_person_name ? (
                        <>
                          {order.delivery_person_name}
                          <div className="dl-muted">{order.delivery_person_phone}</div>
                        </>
                      ) : (
                        <span className="dl-muted">Not assigned</span>
                      )}
                    </td>
                    <td>
                      <span className={`dl-badge ${info.tone}`}>{info.label}</span>
                    </td>
                    <td>
                      <button
                        type="button"
                        className="dl-btn"
                        onClick={() => openOrder(order)}
                      >
                        View
                      </button>{" "}
                      {next && (
                        <button
                          type="button"
                          className="dl-btn primary"
                          disabled={busy}
                          onClick={() => advance(order, next.status)}
                        >
                          {next.label}
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {selected && (
        <div
          className="dl-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setSelected(null);
          }}
        >
          <div className="dl-modal" role="dialog" aria-modal="true">
            <h2>Delivery {selected.order_number}</h2>
            <span className={`dl-badge ${statusInfo(selected.order_status).tone}`}>
              {statusInfo(selected.order_status).label}
            </span>

            <div className="dl-grid">
              {[
                ["Customer", selected.customer_name],
                ["Phone", selected.customer_phone],
                ["Destination", destination(selected)],
                ["Branch", selected.branch_name],
                ["Order total", money(selected.total_amount)],
                ["Delivery fee", money(selected.delivery_fee)],
                ["Paid", money(selected.amount_paid)],
                ["Payment", selected.payment_status],
                ["Placed", when(selected.placed_at)],
                ["Delivered", when(selected.delivered_at)],
              ].map(([label, value]) => (
                <div key={label}>
                  <label>{label}</label>
                  <div>{value || "—"}</div>
                </div>
              ))}
            </div>

            {!["delivered", "cancelled"].includes(selected.order_status) && (
              <div className="dl-courier">
                <h3>Delivery person</h3>
                <div className="dl-courier-fields">
                  <input
                    className="dl-input"
                    aria-label="Delivery person name"
                    placeholder="Name, e.g. Otieno"
                    maxLength={80}
                    value={courierName}
                    onChange={(event) => setCourierName(event.target.value)}
                  />
                  <input
                    className="dl-input"
                    aria-label="Delivery person phone"
                    placeholder="Phone, e.g. 0712 345 678"
                    inputMode="tel"
                    value={courierPhone}
                    onChange={(event) => setCourierPhone(event.target.value)}
                  />
                  <button
                    type="button"
                    className="dl-btn"
                    disabled={busy}
                    onClick={saveCourier}
                  >
                    Save
                  </button>
                </div>
                {selected.delivery_person_phone && (
                  <a className="dl-muted" href={"tel:" + selected.delivery_person_phone.replace(/[^0-9+]/g, "")}>
                    Call {selected.delivery_person_name}
                  </a>
                )}
              </div>
            )}

            <div className="dl-footer">
              {NEXT_ACTION[selected.order_status] && (
                <button
                  type="button"
                  className="dl-btn primary"
                  disabled={busy}
                  onClick={() =>
                    advance(selected, NEXT_ACTION[selected.order_status].status)
                  }
                >
                  {NEXT_ACTION[selected.order_status].label}
                </button>
              )}
              <button type="button" className="dl-btn" onClick={() => setSelected(null)}>
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
