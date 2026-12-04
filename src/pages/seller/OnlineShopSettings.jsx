import ColorPicker from "../../components/ColorPicker";
import { DEFAULT_DARK_COLOR, DEFAULT_MAIN_COLOR } from "../../config/brandColors";
import { useCallback, useEffect, useState } from "react";
import api from "../../api/api";

// Owner settings for the public online shop (/s/<address>). Rendered inside
// Settings.jsx, so it relies on that page's `.md-settings` styles.

const EMPTY = {
  slug: "",
  store_name: "",
  store_description: "",
  contact_phone: "",
  contact_email: "",
  primary_color: "var(--primary)",
  secondary_color: "var(--info)",
  fulfilment_branch_id: "",
  delivery_enabled: true,
  pickup_enabled: true,
  allow_guest_checkout: true,
  allow_customer_accounts: true,
  minimum_order_amount: "0",
  is_published: false,
};

function fromApi(settings) {
  if (!settings) return { ...EMPTY };

  const next = { ...EMPTY };

  Object.keys(EMPTY).forEach((key) => {
    const value = settings[key];
    if (value !== null && value !== undefined) next[key] = value;
  });

  next.fulfilment_branch_id = settings.fulfilment_branch_id || "";
  next.minimum_order_amount = String(settings.minimum_order_amount ?? "0");

  return next;
}

function messageFrom(error) {
  return (
    error?.response?.data?.message ||
    error?.message ||
    "Something went wrong. Please try again."
  );
}

export default function OnlineShopSettings({ businessId, onError, onSuccess }) {
  const [form, setForm] = useState(EMPTY);
  const [branches, setBranches] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);

    try {
      const { data } = await api.get(`/businesses/${businessId}/storefront`);
      setForm(fromApi(data.settings));
      setBranches(data.branches || []);
    } catch (error) {
      onError(messageFrom(error));
    } finally {
      setLoading(false);
    }
  }, [businessId, onError]);

  useEffect(() => {
    load();
  }, [load]);

  const update = (key, value) =>
    setForm((current) => ({ ...current, [key]: value }));

  async function save() {
    setSaving(true);
    onError("");
    onSuccess("");

    try {
      const payload = {
        ...form,
        fulfilment_branch_id: form.fulfilment_branch_id || null,
      };

      // The address is only sent once the owner has typed one.
      if (!payload.slug) delete payload.slug;

      const { data } = await api.put(
        `/businesses/${businessId}/storefront`,
        payload
      );

      setForm(fromApi(data.settings));
      onSuccess("Online shop settings saved.");
    } catch (error) {
      onError(messageFrom(error));
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return <div className="loading">Loading online shop settings...</div>;
  }

  const shopLink = form.slug ? `${window.location.origin}/s/${form.slug}` : "";

  return (
    <section className="settings-panel">
      <div className="panel-heading">
        <h2>Online shop</h2>
        <p>
          Your public shop shows products from one branch. Customers see the
          price of the next batch in stock at that branch.
        </p>
      </div>

      <div className="panel-body">
        <div className="form-grid">
          <div className="field">
            <label htmlFor="shop-slug">Shop address</label>
            <input
              id="shop-slug"
              value={form.slug}
              onChange={(event) => update("slug", event.target.value.toLowerCase())}
              placeholder="your-shop"
            />
            <div className="field-hint">
              {shopLink
                ? `Your shop: ${shopLink}`
                : "3-40 letters, numbers and hyphens."}
            </div>
          </div>

          <div className="field">
            <label htmlFor="shop-branch">Online fulfilment branch</label>
            <select
              id="shop-branch"
              value={form.fulfilment_branch_id}
              onChange={(event) => update("fulfilment_branch_id", event.target.value)}
            >
              <option value="">Main branch (default)</option>
              {branches.map((branch) => (
                <option key={branch.id} value={branch.id}>
                  {branch.name}
                  {branch.is_main ? " (main)" : ""}
                </option>
              ))}
            </select>
            <div className="field-hint">
              Stock shown in the shop, and online orders, come from this branch.
            </div>
          </div>

          <div className="field">
            <label htmlFor="shop-name">Shop name</label>
            <input
              id="shop-name"
              value={form.store_name}
              onChange={(event) => update("store_name", event.target.value)}
              placeholder="Shown at the top of your shop"
            />
          </div>

          <div className="field">
            <label htmlFor="shop-min">Minimum order (KES)</label>
            <input
              id="shop-min"
              type="number"
              min="0"
              step="0.01"
              value={form.minimum_order_amount}
              onChange={(event) => update("minimum_order_amount", event.target.value)}
            />
          </div>

          <div className="field">
            <label htmlFor="shop-phone">Contact phone</label>
            <input
              id="shop-phone"
              value={form.contact_phone}
              onChange={(event) => update("contact_phone", event.target.value)}
            />
          </div>

          <div className="field">
            <label htmlFor="shop-email">Contact email</label>
            <input
              id="shop-email"
              type="email"
              value={form.contact_email}
              onChange={(event) => update("contact_email", event.target.value)}
            />
          </div>

          <div className="field">
            <ColorPicker
              label="Main colour"
              value={form.primary_color}
              fallback={DEFAULT_MAIN_COLOR}
              onChange={(value) => update("primary_color", value)}
            />
          </div>

          <div className="field">
            <ColorPicker
              label="Dark colour"
              value={form.secondary_color}
              fallback={DEFAULT_DARK_COLOR}
              onChange={(value) => update("secondary_color", value)}
            />
          </div>

          <div className="field full">
            <label htmlFor="shop-description">Description</label>
            <textarea
              id="shop-description"
              rows={3}
              value={form.store_description}
              onChange={(event) => update("store_description", event.target.value)}
            />
          </div>
        </div>

        {[
          ["delivery_enabled", "Offer delivery"],
          ["pickup_enabled", "Offer pickup"],
          ["allow_guest_checkout", "Allow checkout without an account"],
          ["allow_customer_accounts", "Let customers create accounts"],
          ["is_published", "Shop is open to customers"],
        ].map(([key, label]) => (
          <div className="setting-row" key={key}>
            <label htmlFor={`shop-${key}`} style={{ margin: 0 }}>
              {label}
            </label>
            <input
              id={`shop-${key}`}
              type="checkbox"
              style={{ width: "auto" }}
              checked={Boolean(form[key])}
              onChange={(event) => update(key, event.target.checked)}
            />
          </div>
        ))}
      </div>

      <div className="panel-footer">
        <button
          type="button"
          className="btn btn-primary"
          onClick={save}
          disabled={saving}
        >
          {saving ? "Saving..." : "Save online shop"}
        </button>
      </div>
    </section>
  );
}
