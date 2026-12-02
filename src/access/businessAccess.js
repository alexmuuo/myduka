import api from "../api/api";
import { supabase } from "../supabaseClient";

// What the signed-in user may do in the active business. The backend decides
// (permissions come from GET /businesses); this only lets pages explain a
// refusal instead of showing a failed request. The backend still enforces
// every permission on every request.

const CACHE_MS = 60 * 1000;

let cached = null;
let inflight = null;

export function clearBusinessAccessCache() {
  cached = null;
  inflight = null;
}

function readAccess(businesses, businessId, user) {
  const membership = (businesses || []).find(
    (business) => String(business.id) === String(businessId)
  );

  if (!membership) return null;

  return {
    role: membership.role,
    businessName: membership.name || "",
    logoUrl: membership.logo_url || "",
    user,
    // null means "unknown" (an older backend): callers must not block.
    permissions: Array.isArray(membership.permissions)
      ? new Set(membership.permissions)
      : null,
  };
}

export async function loadBusinessAccess() {
  const businessId = localStorage.getItem("mydukaBusinessId");
  const { data } = await supabase.auth.getSession();
  const sessionUser = data?.session?.user;
  const userId = sessionUser?.id;

  if (!businessId || !userId) return null;

  const metadata = sessionUser.user_metadata || {};
  const user = {
    email: sessionUser.email || "",
    name: metadata.full_name || metadata.name || "",
  };

  const key = `${userId}:${businessId}`;

  if (cached && cached.key === key && Date.now() - cached.at < CACHE_MS) {
    return cached.value;
  }

  if (inflight && inflight.key === key) return inflight.promise;

  const promise = api
    .get("/businesses")
    .then((response) => {
      const value = readAccess(response.data?.businesses, businessId, user);
      cached = { key, at: Date.now(), value };
      return value;
    })
    .finally(() => {
      inflight = null;
    });

  inflight = { key, promise };

  return promise;
}

export function canAccess(access, required) {
  // Unknown access never blocks: the backend is the real gate.
  if (!access || !access.permissions) return true;

  // An entry that needs no permission is open to every member.
  if (required == null) return true;

  const list = Array.isArray(required) ? required : [required];

  return list.every((permission) => access.permissions.has(permission));
}
