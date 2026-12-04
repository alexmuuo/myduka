// wa.me wants digits only with the country code; Kenyan numbers may start 0 or +254.
export function whatsappNumber(phone) {
  const digits = String(phone || "").replace(/[^0-9]/g, "");
  return digits.startsWith("0") ? "254" + digits.slice(1) : digits;
}
