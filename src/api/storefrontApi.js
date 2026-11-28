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

export async function placeStorefrontOrder(slug, order) {
  const { data } = await publicApi.post(`${shopUrl(slug)}/orders`, order);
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
    primaryColor: shop?.primary_color || "#4f46e5",
    secondaryColor: shop?.secondary_color || "#172033",
    backgroundColor: "#f8fafc",
    logoUrl: shop?.logo_url || "",
    bannerUrl: shop?.banner_url || "",
    ordersEnabled: shop?.orders_enabled !== false,
  };
}

export function storeLoadError(error) {
  if (error?.response?.status === 404) {
    return "This shop could not be found or is not open yet.";
  }
  return "We couldn't load this shop. Please try again shortly.";
}
