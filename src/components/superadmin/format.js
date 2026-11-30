// Number, money and date formatting shared by the Super Admin pages.

const money = new Intl.NumberFormat("en-KE", {
  style: "currency",
  currency: "KES",
  maximumFractionDigits: 0,
});
const count = new Intl.NumberFormat("en-KE");

export const num = (value) => Number(value ?? 0) || 0;
export const formatMoney = (value) => money.format(num(value));
export const formatCount = (value) => count.format(num(value));

export function formatDate(value) {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "-";
  return date.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

export function titleCase(value) {
  const text = String(value ?? "").replace(/_/g, " ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}
