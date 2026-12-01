// Public storefront API. These endpoints need no sign-in, so this client is
// deliberately separate from api.js (which attaches the staff Supabase token
// and selected business to every request).
import axios from "axios";
import { API_BASE } from "./api";

const publicApi = axios.create({
  baseURL: API_BASE,
  timeout: 20000,
});

const shopUrl = (slug) => `/storefront/${encodeURIComponent(slug)}`;

export async function fetchShop(slug) {
  const { data } = await publicApi.get(shopUrl(slug));
  return data.shop;
}

export async function fetchShopProducts(slug, params = {}) {
  const { data } = await publicApi.get(`${shopUrl(slug)}/products`, { params });
  return data;
}

export async function fetchShopProduct(slug, productId) {
  const { data } = await publicApi.get(
    `${shopUrl(slug)}/products/${encodeURIComponent(productId)}`
  );
  return data.product;
}

// ---------------------------------------------------------------------------
// Customer accounts. An account belongs to one shop, so the session is kept
// per shop slug: signing in at one shop never signs you in at another.
// ---------------------------------------------------------------------------

const SESSION_KEY = "mydukaCustomerSession";

const sessionKey = (slug) => `${SESSION_KEY}:${String(slug).toLowerCase()}`;

export function readCustomerSession(slug) {
  if (!slug) return null;
  try {
    const saved = JSON.parse(localStorage.getItem(sessionKey(slug)) || "null");
    return saved?.token ? saved : null;
  } catch {
    return null;
  }
}

export function saveCustomerSession(slug, session) {
  try {
    localStorage.setItem(
      sessionKey(slug),
      JSON.stringify({ token: session.token, customer: session.customer })
    );
  } catch {
    // Storage can be blocked; the customer simply has to sign in again.
  }
}

export function clearCustomerSession(slug) {
  try {
    localStorage.removeItem(sessionKey(slug));
  } catch {
    // Nothing to clear.
  }
}

const authHeaders = (slug) => {
  const session = readCustomerSession(slug);
  return session ? { Authorization: `Bearer ${session.token}` } : {};
};

const accountUrl = (slug, path = "") => `${shopUrl(slug)}/account${path}`;

/** True when the API says the saved session is no longer valid. */
export const isSessionExpired = (error) => error?.response?.status === 401;

export async function registerCustomer(slug, details) {
  const { data } = await publicApi.post(accountUrl(slug, "/register"), details);
  saveCustomerSession(slug, data);
  return data.customer;
}

export async function loginCustomer(slug, identifier, password) {
  const { data } = await publicApi.post(accountUrl(slug, "/login"), {
    identifier,
    password,
  });
  saveCustomerSession(slug, data);
  return data.customer;
}

export async function fetchCustomer(slug) {
  const { data } = await publicApi.get(accountUrl(slug, "/me"), {
    headers: authHeaders(slug),
  });
  return data.customer;
}

export async function updateCustomer(slug, details) {
  const { data } = await publicApi.put(accountUrl(slug, "/me"), details, {
    headers: authHeaders(slug),
  });
  saveCustomerSession(slug, { ...readCustomerSession(slug), customer: data.customer });
  return data.customer;
}

export async function changeCustomerPassword(slug, currentPassword, newPassword) {
  const { data } = await publicApi.post(
    accountUrl(slug, "/password"),
    { current_password: currentPassword, new_password: newPassword },
    { headers: authHeaders(slug) }
  );
  saveCustomerSession(slug, data);
}

/** Ask for a reset link by email. The answer is the same for every address. */
export async function requestPasswordReset(slug, email) {
  const { data } = await publicApi.post(accountUrl(slug, "/password/forgot"), { email });
  return data.message;
}

/** Choose a new password with the token from the emailed link; signs in. */
export async function resetCustomerPassword(slug, token, newPassword) {
  const { data } = await publicApi.post(accountUrl(slug, "/password/reset"), {
    token,
    new_password: newPassword,
  });
  saveCustomerSession(slug, data);
  return data.customer;
}

export async function fetchAddresses(slug) {
  const { data } = await publicApi.get(accountUrl(slug, "/addresses"), {
    headers: authHeaders(slug),
  });
  return data.addresses;
}

export async function saveAddress(slug, address, addressId) {
  const headers = { headers: authHeaders(slug) };
  const { data } = addressId
    ? await publicApi.put(
        accountUrl(slug, `/addresses/${encodeURIComponent(addressId)}`),
        address,
        headers
      )
    : await publicApi.post(accountUrl(slug, "/addresses"), address, headers);
  return data.addresses;
}

export async function deleteAddress(slug, addressId) {
  const { data } = await publicApi.delete(
    accountUrl(slug, `/addresses/${encodeURIComponent(addressId)}`),
    { headers: authHeaders(slug) }
  );
  return data.addresses;
}

export async function fetchMyOrders(slug) {
  const { data } = await publicApi.get(accountUrl(slug, "/orders"), {
    headers: authHeaders(slug),
    params: { limit: 50 },
  });
  return data.orders;
}

export async function fetchMyOrder(slug, orderId) {
  const { data } = await publicApi.get(
    accountUrl(slug, `/orders/${encodeURIComponent(orderId)}`),
    { headers: authHeaders(slug) }
  );
  return data.order;
}

/** The message to show for a failed account request. */
export function accountErrorMessage(error, fallback) {
  return (
    error?.response?.data?.message ||
    (error?.response ? fallback : "We couldn't reach the shop. Check your connection and try again.")
  );
}

export async function placeStorefrontOrder(slug, order) {
  // A signed-in customer's token links the order to their account.
  const { data } = await publicApi.post(`${shopUrl(slug)}/orders`, order, {
    headers: authHeaders(slug),
  });
  return data.order;
}

/** Map an API product to the shape the storefront pages and cart expect. */
export function toStoreProduct(product) {
  return {
    ...product,
    image: product.image_url || "",
    price: Number(product.price ?? 0),
    available_quantity: Number(product.available_quantity ?? 0),
    is_active: true,
  };
}

/** Map the API shop to the storefront theme/store object. */
export function toStore(shop, slug) {
  return {
    name: shop?.name || slug,
    description: shop?.description || "",
    currency: "KES",
    primaryColor: shop?.primary_color || "var(--primary)",
    secondaryColor: shop?.secondary_color || "var(--text-primary)",
    backgroundColor: "var(--surface-secondary)",
    logoUrl: shop?.logo_url || "",
    bannerUrl: shop?.banner_url || "",
    ordersEnabled: shop?.orders_enabled !== false,
    accountsEnabled: shop?.allow_customer_accounts !== false,
  };
}

export function storeLoadError(error) {
  if (error?.response?.status === 404) {
    return "This shop could not be found or is not open yet.";
  }
  return "We couldn't load this shop. Please try again shortly.";
}
