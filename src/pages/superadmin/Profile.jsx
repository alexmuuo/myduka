import { useEffect, useState } from "react";
import api from "../../api/api";
import SuperAdminShell from "../../components/superadmin/SuperAdminShell";

// The signed-in platform admin's own account. Read-only. Backed by GET /api/superadmin/me.

export default function SuperAdminProfile() {
  const [me, setMe] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    api
      .get("/superadmin/me")
      .then((response) => active && setMe(response.data))
      .catch((err) => active && setError(err?.response?.data?.message || "We could not load your profile. Please try again."));
    return () => {
      active = false;
    };
  }, []);

  const rows = me
    ? [
        ["Name", me.user?.full_name || "-"],
        ["Email", me.user?.email || "-"],
        ["Role", "Platform admin"],
        ["Access", me.admin?.is_active ? "Active" : "Disabled"],
      ]
    : [];

  return (
    <SuperAdminShell title="My profile" subtitle="Your platform admin account.">
      {error ? <div className="sa-alert" role="alert">{error}</div> : null}
      {!me && !error ? <p className="sa-empty">Loading profile...</p> : null}
      {me ? (
        <section className="sa-card">
          <table>
            <tbody>
              {rows.map(([label, value]) => (
                <tr key={label}>
                  <th style={{ width: 160 }}>{label}</th>
                  <td>{value}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ) : null}
    </SuperAdminShell>
  );
}
