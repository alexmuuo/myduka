import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  accountErrorMessage,
  changeCustomerPassword,
  clearCustomerSession,
  deleteAddress,
  fetchAddresses,
  fetchCustomer,
  fetchMyOrder,
  fetchMyOrders,
  fetchShop,
  isSessionExpired,
  loginCustomer,
  requestPasswordReset,
  resetCustomerPassword,
  readCustomerSession,
  registerCustomer,
  saveAddress,
  toStore,
  updateCustomer,
} from "../../api/storefrontApi";

const formatPrice = (amount, currency = "KES") => {
  try {
    return new Intl.NumberFormat("en-KE", {
      style: "currency",
      currency,
      maximumFractionDigits: 2,
    }).format(Number(amount || 0));
  } catch {
    return `${currency} ${Number(amount || 0).toLocaleString("en-KE")}`;
  }
};

const formatDate = (value) => {
  if (!value) return "";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? ""
    : date.toLocaleDateString("en-KE", {
        day: "numeric",
        month: "short",
        year: "numeric",
      });
};

const STATUS_LABELS = {
  pending: "Waiting for the shop to confirm",
  confirmed: "Confirmed",
  processing: "Being prepared",
  ready: "Ready",
  dispatched: "On the way",
  delivered: "Delivered",
  cancelled: "Cancelled",
  partially_fulfilled: "Partly fulfilled",
  refunded: "Refunded",
};

const statusLabel = (status) =>
  STATUS_LABELS[status] || String(status || "").replace(/_/g, " ");

const EMPTY_ADDRESS = {
  recipient_name: "",
  phone: "",
  address_line: "",
  city: "",
  delivery_instructions: "",
  is_default: false,
};

const styles = `
.md-account {
  --acct-primary: var(--primary);
  --acct-text: var(--text-primary);
  --acct-muted: var(--text-secondary);
  --acct-border: var(--border);
  min-height: 80vh;
  padding: 32px 16px 70px;
  background: var(--surface-secondary);
  color: var(--acct-text);
}
.md-account-inner { width: min(860px, 100%); margin: auto; }
.md-account-back {
  display: inline-flex; align-items: center; gap: 6px;
  margin-bottom: 18px; color: var(--acct-muted);
  font-size: 13px; font-weight: 700; text-decoration: none;
}
.md-account-back:hover { color: var(--acct-primary); }
.md-account h1 { margin: 0 0 4px; font-size: 28px; font-weight: 850; letter-spacing: -.8px; }
.md-account-sub { margin: 0 0 22px; color: var(--acct-muted); font-size: 14px; }
.md-account-card {
  background: var(--surface); border: 1px solid var(--acct-border);
  border-radius: 14px; padding: 22px;
}
.md-account-tabs { display: flex; gap: 6px; margin-bottom: 18px; flex-wrap: wrap; }
.md-account-tab {
  border: 1px solid var(--acct-border); background: var(--surface); color: var(--acct-muted);
  border-radius: 999px; padding: 8px 16px; font-size: 13px; font-weight: 750; cursor: pointer;
}
.md-account-tab[aria-selected="true"] {
  background: var(--acct-primary); border-color: var(--acct-primary); color: var(--text-inverse);
}
.md-account label { display: block; margin: 0 0 5px; font-size: 12px; font-weight: 750; }
.md-account input, .md-account textarea {
  width: 100%; border: 1px solid var(--border-strong); border-radius: 9px;
  padding: 10px 12px; font: inherit; font-size: 14px; background: var(--surface);
}
.md-account input:focus, .md-account textarea:focus {
  outline: 2px solid color-mix(in srgb, var(--acct-primary) 35%, transparent);
  border-color: var(--acct-primary);
}
.md-account input[readonly] { background: var(--info-bg); color: var(--acct-muted); }
.md-account-field { margin-bottom: 14px; }
.md-account-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 0 14px; }
@media (max-width: 600px) { .md-account-grid { grid-template-columns: 1fr; } }
.md-account-hint { margin: 5px 0 0; color: var(--acct-muted); font-size: 12px; }
.md-account-link { background: none; border: 0; padding: 0; color: var(--acct-primary); font: inherit; font-size: 13px; text-decoration: underline; cursor: pointer; }
.md-account-button {
  border: 0; border-radius: 10px; padding: 11px 18px; background: var(--acct-primary);
  color: var(--text-inverse); font: inherit; font-size: 13px; font-weight: 800; cursor: pointer;
}
.md-account-button:disabled { opacity: .6; cursor: not-allowed; }
.md-account-button.secondary {
  background: var(--surface); color: var(--acct-text); border: 1px solid var(--border-strong);
}
.md-account-button.link {
  background: none; color: var(--acct-primary); padding: 4px 6px; font-weight: 750;
}
.md-account-button.danger { background: none; color: var(--danger); padding: 4px 6px; font-weight: 750; }
.md-account-alert {
  margin-bottom: 16px; padding: 11px 13px; border-radius: 9px; font-size: 13px;
}
.md-account-alert.error { background: var(--danger-bg); color: var(--danger); border: 1px solid var(--danger-bg); }
.md-account-alert.success { background: var(--success-bg); color: var(--success); border: 1px solid var(--success); }
.md-account-row {
  display: flex; justify-content: space-between; align-items: flex-start;
  gap: 14px; padding: 14px 0; border-bottom: 1px solid var(--acct-border);
}
.md-account-row:last-child { border-bottom: 0; }
.md-account-row strong { display: block; font-size: 14px; }
.md-account-row span.meta { display: block; color: var(--acct-muted); font-size: 12px; margin-top: 3px; }
.md-account-badge {
  display: inline-block; margin-left: 8px; padding: 2px 8px; border-radius: 999px;
  background: var(--info-bg); color: var(--info); font-size: 11px; font-weight: 800;
}
.md-account-items { margin: 12px 0 0; padding: 0; list-style: none; font-size: 13px; }
.md-account-items li { display: flex; justify-content: space-between; padding: 4px 0; }
.md-account-empty { padding: 26px 0; text-align: center; color: var(--acct-muted); font-size: 14px; }
.md-account-actions { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
.md-account-section-title { margin: 0 0 14px; font-size: 16px; font-weight: 800; }
.md-account-divider { border: 0; border-top: 1px solid var(--acct-border); margin: 24px 0; }
`;

function Alert({ kind, children }) {
  if (!children) return null;
  return (
    <div className={`md-account-alert ${kind}`} role={kind === "error" ? "alert" : "status"}>
      {children}
    </div>
  );
}

function Field({ label, hint, ...props }) {
  return (
    <div className="md-account-field">
      <label htmlFor={props.name}>{label}</label>
      <input id={props.name} {...props} />
      {hint ? <p className="md-account-hint">{hint}</p> : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Signed-out: sign in or create an account
// ---------------------------------------------------------------------------

function AuthForms({ slug, notice, onSignedIn }) {
  const [mode, setMode] = useState("login");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [form, setForm] = useState({
    identifier: "",
    name: "",
    phone: "",
    email: "",
    password: "",
  });

  const change = (event) => {
    setForm((current) => ({ ...current, [event.target.name]: event.target.value }));
    setError("");
  };

  const [sentMessage, setSentMessage] = useState("");

  const submit = async (event) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      if (mode === "forgot") {
        setSentMessage(await requestPasswordReset(slug, form.email.trim()));
        return;
      }
      const customer =
        mode === "login"
          ? await loginCustomer(slug, form.identifier.trim(), form.password)
          : await registerCustomer(slug, {
              name: form.name.trim(),
              phone: form.phone.trim(),
              email: form.email.trim() || null,
              password: form.password,
            });
      onSignedIn(customer);
    } catch (err) {
      setError(
        accountErrorMessage(
          err,
          mode === "forgot"
            ? "We could not send the reset link. Please try again."
            : mode === "login"
            ? "We could not sign you in. Please try again."
            : "We could not create your account. Please try again."
        )
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="md-account-card">
      <div className="md-account-tabs" role="tablist">
        {[["login", "Sign in"], ["register", "Create account"]].map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={mode === id}
            className="md-account-tab"
            onClick={() => {
              setMode(id);
              setError("");
              setSentMessage("");
            }}
          >
            {label}
          </button>
        ))}
      </div>

      <Alert kind="error">{notice}</Alert>
      <Alert kind="error">{error}</Alert>

      {mode === "forgot" ? (
        <form onSubmit={submit} noValidate>
          <p className="md-account-hint" style={{ marginBottom: 12 }}>
            Enter the email address on your account and we will send you a link to
            choose a new password. Accounts made with only a phone number cannot
            reset by email; please contact the shop.
          </p>
          {sentMessage ? <Alert kind="success">{sentMessage}</Alert> : null}
          <Field
            label="Email"
            name="email"
            type="email"
            autoComplete="email"
            value={form.email}
            onChange={change}
            required
          />
          <button type="submit" className="md-account-button" disabled={busy}>
            {busy ? "Please wait..." : "Send reset link"}
          </button>
          <p style={{ marginTop: 14 }}>
            <button
              type="button"
              className="md-account-link"
              onClick={() => {
                setMode("login");
                setError("");
                setSentMessage("");
              }}
            >
              Back to sign in
            </button>
          </p>
        </form>
      ) : (
      <form onSubmit={submit} noValidate>
        {mode === "login" ? (
          <Field
            label="Phone number or email"
            name="identifier"
            autoComplete="username"
            value={form.identifier}
            onChange={change}
            required
          />
        ) : (
          <>
            <div className="md-account-grid">
              <Field
                label="Full name"
                name="name"
                autoComplete="name"
                value={form.name}
                onChange={change}
                required
              />
              <Field
                label="Phone number"
                name="phone"
                type="tel"
                autoComplete="tel"
                value={form.phone}
                onChange={change}
                required
              />
            </div>
            <Field
              label="Email (optional)"
              name="email"
              type="email"
              autoComplete="email"
              value={form.email}
              onChange={change}
            />
          </>
        )}

        <Field
          label="Password"
          name="password"
          type="password"
          autoComplete={mode === "login" ? "current-password" : "new-password"}
          value={form.password}
          onChange={change}
          hint={mode === "register" ? "At least 8 characters." : undefined}
          required
        />

        <button type="submit" className="md-account-button" disabled={busy}>
          {busy ? "Please wait..." : mode === "login" ? "Sign in" : "Create account"}
        </button>
        {mode === "login" ? (
          <p style={{ marginTop: 14 }}>
            <button
              type="button"
              className="md-account-link"
              onClick={() => {
                setMode("forgot");
                setError("");
              }}
            >
              Forgot your password?
            </button>
          </p>
        ) : null}
      </form>
      )}

      <p className="md-account-hint" style={{ marginTop: 16 }}>
        Your account is only for this shop. You can also order without an account
        when the shop allows it.
      </p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Choose a new password (opened from the emailed link)
// ---------------------------------------------------------------------------

function ResetForm({ slug, token, onDone, onCancel }) {
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const submit = async (event) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      onDone(await resetCustomerPassword(slug, token, password));
    } catch (err) {
      setError(accountErrorMessage(err, "We could not reset your password. Please try again."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="md-account-card">
      <h2 className="md-account-section-title">Choose a new password</h2>
      <Alert kind="error">{error}</Alert>
      <form onSubmit={submit} noValidate>
        <Field
          label="New password"
          name="new_password"
          type="password"
          autoComplete="new-password"
          value={password}
          onChange={(e) => {
            setPassword(e.target.value);
            setError("");
          }}
          hint="At least 8 characters."
          required
        />
        <button type="submit" className="md-account-button" disabled={busy}>
          {busy ? "Saving..." : "Save new password"}
        </button>
        <p style={{ marginTop: 14 }}>
          <button type="button" className="md-account-link" onClick={onCancel}>
            Back to sign in
          </button>
        </p>
      </form>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Signed-in sections
// ---------------------------------------------------------------------------

function Orders({ slug, currency, onExpired }) {
  const [orders, setOrders] = useState(null);
  const [error, setError] = useState("");
  const [openId, setOpenId] = useState("");
  const [details, setDetails] = useState({});

  useEffect(() => {
    let cancelled = false;
    fetchMyOrders(slug)
      .then((list) => !cancelled && setOrders(list))
      .catch((err) => {
        if (cancelled) return;
        if (isSessionExpired(err)) return onExpired();
        setError(accountErrorMessage(err, "We could not load your orders."));
      });
    return () => {
      cancelled = true;
    };
  }, [slug, onExpired]);

  const toggle = async (orderId) => {
    if (openId === orderId) return setOpenId("");
    setOpenId(orderId);
    if (details[orderId]) return;
    try {
      const order = await fetchMyOrder(slug, orderId);
      setDetails((current) => ({ ...current, [orderId]: order }));
    } catch (err) {
      if (isSessionExpired(err)) return onExpired();
      setError(accountErrorMessage(err, "We could not load that order."));
    }
  };

  if (error) return <Alert kind="error">{error}</Alert>;
  if (!orders) return <p className="md-account-empty">Loading your orders...</p>;
  if (orders.length === 0) {
    return (
      <p className="md-account-empty">
        No orders yet. Orders you place while signed in will appear here.
      </p>
    );
  }

  return (
    <div>
      {orders.map((order) => {
        const detail = details[order.id];
        return (
          <div className="md-account-row" key={order.id}>
            <div style={{ flex: 1 }}>
              <strong>
                {order.order_number}
                <span className="md-account-badge">{statusLabel(order.status)}</span>
              </strong>
              <span className="meta">
                {formatDate(order.placed_at)} · {order.order_type === "delivery" ? "Delivery" : "Pickup"}
                {" · "}
                {order.payment_status === "paid" ? "Paid" : "Payment due"}
              </span>
              {openId === order.id ? (
                detail ? (
                  <ul className="md-account-items">
                    {detail.items.map((item) => (
                      <li key={`${item.product_id}-${item.product_name}`}>
                        <span>
                          {Number(item.quantity)} {item.unit || ""} × {item.product_name}
                        </span>
                        <span>{formatPrice(item.line_total, currency)}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <span className="meta">Loading...</span>
                )
              ) : null}
            </div>
            <div style={{ textAlign: "right" }}>
              <strong>{formatPrice(order.total, currency)}</strong>
              <button
                type="button"
                className="md-account-button link"
                onClick={() => toggle(order.id)}
              >
                {openId === order.id ? "Hide" : "Details"}
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}

function AddressForm({ initial, onCancel, onSave }) {
  const [form, setForm] = useState({ ...EMPTY_ADDRESS, ...initial });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const change = (event) => {
    const { name, value, type, checked } = event.target;
    setForm((current) => ({ ...current, [name]: type === "checkbox" ? checked : value }));
    setError("");
  };

  const submit = async (event) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      await onSave({
        recipient_name: form.recipient_name?.trim() || null,
        phone: form.phone?.trim() || null,
        address_line: form.address_line.trim(),
        city: form.city?.trim() || null,
        delivery_instructions: form.delivery_instructions?.trim() || null,
        is_default: Boolean(form.is_default),
      });
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} noValidate>
      <Alert kind="error">{error}</Alert>
      <Field
        label="Address or delivery location"
        name="address_line"
        value={form.address_line}
        onChange={change}
        required
      />
      <div className="md-account-grid">
        <Field label="Town or city" name="city" value={form.city || ""} onChange={change} />
        <Field
          label="Recipient name"
          name="recipient_name"
          value={form.recipient_name || ""}
          onChange={change}
          hint="Leave blank to use your name."
        />
        <Field
          label="Phone for this address"
          name="phone"
          type="tel"
          value={form.phone || ""}
          onChange={change}
          hint="Leave blank to use your phone."
        />
        <Field
          label="Delivery instructions"
          name="delivery_instructions"
          value={form.delivery_instructions || ""}
          onChange={change}
        />
      </div>
      <label style={{ display: "flex", gap: 8, alignItems: "center", fontWeight: 600 }}>
        <input
          type="checkbox"
          name="is_default"
          checked={Boolean(form.is_default)}
          onChange={change}
          style={{ width: "auto" }}
        />
        Use as my default address
      </label>
      <div className="md-account-actions" style={{ marginTop: 16 }}>
        <button type="submit" className="md-account-button" disabled={busy}>
          {busy ? "Saving..." : "Save address"}
        </button>
        <button type="button" className="md-account-button secondary" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}

function Addresses({ slug, onExpired }) {
  const [addresses, setAddresses] = useState(null);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState(null); // null | "new" | address

  useEffect(() => {
    let cancelled = false;
    fetchAddresses(slug)
      .then((list) => !cancelled && setAddresses(list))
      .catch((err) => {
        if (cancelled) return;
        if (isSessionExpired(err)) return onExpired();
        setError(accountErrorMessage(err, "We could not load your addresses."));
      });
    return () => {
      cancelled = true;
    };
  }, [slug, onExpired]);

  const save = async (values) => {
    try {
      const list = await saveAddress(
        slug,
        values,
        editing && editing !== "new" ? editing.id : undefined
      );
      setAddresses(list);
      setEditing(null);
    } catch (err) {
      if (isSessionExpired(err)) return onExpired();
      throw new Error(accountErrorMessage(err, "We could not save this address."), { cause: err });
    }
  };

  const remove = async (address) => {
    if (!window.confirm("Delete this address?")) return;
    try {
      setAddresses(await deleteAddress(slug, address.id));
    } catch (err) {
      if (isSessionExpired(err)) return onExpired();
      setError(accountErrorMessage(err, "We could not delete this address."));
    }
  };

  if (!addresses && !error) return <p className="md-account-empty">Loading your addresses...</p>;

  return (
    <div>
      <Alert kind="error">{error}</Alert>
      {editing ? (
        <AddressForm
          initial={editing === "new" ? {} : editing}
          onCancel={() => setEditing(null)}
          onSave={save}
        />
      ) : (
        <>
          {addresses?.length === 0 ? (
            <p className="md-account-empty">
              No saved addresses yet. Save one to speed up delivery orders.
            </p>
          ) : (
            addresses?.map((address) => (
              <div className="md-account-row" key={address.id}>
                <div>
                  <strong>
                    {address.address_line}
                    {address.is_default ? <span className="md-account-badge">Default</span> : null}
                  </strong>
                  <span className="meta">
                    {[address.city, address.recipient_name, address.phone]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                  {address.delivery_instructions ? (
                    <span className="meta">{address.delivery_instructions}</span>
                  ) : null}
                </div>
                <div className="md-account-actions">
                  <button type="button" className="md-account-button link" onClick={() => setEditing(address)}>
                    Edit
                  </button>
                  <button type="button" className="md-account-button danger" onClick={() => remove(address)}>
                    Delete
                  </button>
                </div>
              </div>
            ))
          )}
          {addresses && addresses.length < 10 ? (
            <button
              type="button"
              className="md-account-button secondary"
              style={{ marginTop: 14 }}
              onClick={() => setEditing("new")}
            >
              Add an address
            </button>
          ) : null}
        </>
      )}
    </div>
  );
}

function Profile({ slug, customer, onUpdated, onExpired }) {
  const [form, setForm] = useState({ name: customer.name, email: customer.email || "" });
  const [passwords, setPasswords] = useState({ current: "", next: "" });
  const [message, setMessage] = useState({ kind: "", text: "" });
  const [busy, setBusy] = useState("");

  const run = async (which, work, success, fallback) => {
    if (busy) return;
    setBusy(which);
    setMessage({ kind: "", text: "" });
    try {
      await work();
      setMessage({ kind: "success", text: success });
    } catch (err) {
      if (isSessionExpired(err) && which === "profile") return onExpired();
      setMessage({ kind: "error", text: accountErrorMessage(err, fallback) });
    } finally {
      setBusy("");
    }
  };

  return (
    <div>
      <Alert kind={message.kind}>{message.text}</Alert>

      <h3 className="md-account-section-title">Your details</h3>
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          run(
            "profile",
            async () =>
              onUpdated(
                await updateCustomer(slug, {
                  name: form.name.trim(),
                  email: form.email.trim() || null,
                })
              ),
            "Your details were saved.",
            "We could not save your details."
          );
        }}
      >
        <div className="md-account-grid">
          <Field
            label="Full name"
            name="name"
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            required
          />
          <Field
            label="Email"
            name="email"
            type="email"
            value={form.email}
            onChange={(e) => setForm({ ...form, email: e.target.value })}
          />
        </div>
        <Field
          label="Phone number"
          name="phone"
          value={customer.phone}
          readOnly
          hint="Your phone number is how you sign in, so it can't be changed here."
        />
        <button type="submit" className="md-account-button" disabled={Boolean(busy)}>
          {busy === "profile" ? "Saving..." : "Save details"}
        </button>
      </form>

      <hr className="md-account-divider" />

      <h3 className="md-account-section-title">Change password</h3>
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          run(
            "password",
            async () => {
              await changeCustomerPassword(slug, passwords.current, passwords.next);
              setPasswords({ current: "", next: "" });
            },
            "Your password was changed.",
            "We could not change your password."
          );
        }}
      >
        <div className="md-account-grid">
          <Field
            label="Current password"
            name="current_password"
            type="password"
            autoComplete="current-password"
            value={passwords.current}
            onChange={(e) => setPasswords({ ...passwords, current: e.target.value })}
            required
          />
          <Field
            label="New password"
            name="new_password"
            type="password"
            autoComplete="new-password"
            value={passwords.next}
            onChange={(e) => setPasswords({ ...passwords, next: e.target.value })}
            hint="At least 8 characters."
            required
          />
        </div>
        <button type="submit" className="md-account-button" disabled={Boolean(busy)}>
          {busy === "password" ? "Saving..." : "Change password"}
        </button>
      </form>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export default function StorefrontAccount() {
  const { slug } = useParams();
  const navigate = useNavigate();

  const [shop, setShop] = useState(null);
  const [shopError, setShopError] = useState("");
  const [customer, setCustomer] = useState(null);
  const [checking, setChecking] = useState(() => Boolean(readCustomerSession(slug)));
  const [notice, setNotice] = useState("");
  const [tab, setTab] = useState("orders");
  // The emailed link is /s/<slug>/account#reset=<token>. Read it once and take
  // it out of the address bar so it is not left in history or shared by accident.
  const [resetToken, setResetToken] = useState(() => {
    const match = /(?:^#|&)reset=([^&]+)/.exec(window.location.hash || "");
    return match ? decodeURIComponent(match[1]) : "";
  });
  useEffect(() => {
    if (resetToken && window.location.hash) {
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
    }
  }, [resetToken]);

  useEffect(() => {
    let cancelled = false;
    fetchShop(slug)
      .then((data) => !cancelled && setShop(data))
      .catch(() => !cancelled && setShopError("This shop could not be found or is not open yet."));
    return () => {
      cancelled = true;
    };
  }, [slug]);

  // Confirm a saved session is still good before showing the account.
  useEffect(() => {
    let cancelled = false;
    if (!readCustomerSession(slug)) return undefined;
    fetchCustomer(slug)
      .then((data) => !cancelled && setCustomer(data))
      .catch((err) => {
        if (cancelled) return;
        if (isSessionExpired(err)) {
          clearCustomerSession(slug);
          setNotice("Your session has ended. Please sign in again.");
        }
        setCustomer(null);
      })
      .finally(() => !cancelled && setChecking(false));
    return () => {
      cancelled = true;
    };
  }, [slug]);

  const expired = useCallback(() => {
    clearCustomerSession(slug);
    setCustomer(null);
    setNotice("Your session has ended. Please sign in again.");
  }, [slug]);

  const signOut = () => {
    clearCustomerSession(slug);
    setCustomer(null);
    setNotice("");
  };

  const store = toStore(shop, slug);
  const shopPath = `/s/${encodeURIComponent(slug)}`;

  return (
    <div className="md-account" style={{ "--acct-primary": store.primaryColor }}>
      <style>{styles}</style>
      <div className="md-account-inner">
        <Link to={shopPath} className="md-account-back">
          <i className="bi bi-arrow-left" /> Back to {store.name}
        </Link>

        {shopError ? (
          <Alert kind="error">{shopError}</Alert>
        ) : store.accountsEnabled === false ? (
          <>
            <h1>Your account</h1>
            <p className="md-account-sub">
              {store.name} does not use customer accounts. You can order without
              signing in.
            </p>
          </>
        ) : resetToken ? (
          <>
            <h1>Reset your password</h1>
            <ResetForm
              slug={slug}
              token={resetToken}
              onCancel={() => setResetToken("")}
              onDone={(signedIn) => {
                setNotice("");
                setCustomer(signedIn);
                setChecking(false);
                setResetToken("");
              }}
            />
          </>
        ) : checking ? (
          <p className="md-account-empty">Loading your account...</p>
        ) : !customer ? (
          <>
            <h1>Your account</h1>
            <p className="md-account-sub">
              Sign in to {store.name} to see your orders and saved addresses.
            </p>
            <AuthForms
              slug={slug}
              notice={notice}
              onSignedIn={(signedIn) => {
                setNotice("");
                setCustomer(signedIn);
              }}
            />
          </>
        ) : (
          <>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "flex-end",
                gap: 12,
                flexWrap: "wrap",
              }}
            >
              <div>
                <h1>Hello, {customer.name.split(" ")[0]}</h1>
                <p className="md-account-sub">
                  Your {store.name} account · {customer.phone}
                </p>
              </div>
              <div className="md-account-actions" style={{ marginBottom: 22 }}>
                <button type="button" className="md-account-button" onClick={() => navigate(shopPath)}>
                  Continue shopping
                </button>
                <button type="button" className="md-account-button secondary" onClick={signOut}>
                  Sign out
                </button>
              </div>
            </div>

            <div className="md-account-tabs" role="tablist">
              {[["orders", "My orders"], ["addresses", "Addresses"], ["profile", "Profile"]].map(
                ([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    role="tab"
                    aria-selected={tab === id}
                    className="md-account-tab"
                    onClick={() => setTab(id)}
                  >
                    {label}
                  </button>
                )
              )}
            </div>

            <div className="md-account-card">
              {tab === "orders" ? (
                <Orders slug={slug} currency={store.currency} onExpired={expired} />
              ) : tab === "addresses" ? (
                <Addresses slug={slug} onExpired={expired} />
              ) : (
                <Profile
                  slug={slug}
                  customer={customer}
                  onUpdated={setCustomer}
                  onExpired={expired}
                />
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
