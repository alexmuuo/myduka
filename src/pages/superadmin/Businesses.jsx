import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import api from "../../api/api";
import SuperAdminShell from "../../components/superadmin/SuperAdminShell";
import { formatCount, formatDate, formatMoney, titleCase } from "../../components/superadmin/format";

// Every business on the platform, with search, a status filter, paging and a
// suspend / reactivate control. Backed by GET and PATCH /api/superadmin/businesses.
// Suspending blocks the business's sign-in checks and hides its public shop;
// reactivating restores everything (no data is deleted).

const PER_PAGE = 20;
const FILTERS = [
  { value: "all", label: "All" },
  { value: "active", label: "Active" },
  { value: "suspended", label: "Suspended" },
];

export default function SuperAdminBusinesses() {
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("all");
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState("");
  const [notice, setNotice] = useState("");
  const latest = useRef(0);

  // Wait for a pause in typing before searching.
  useEffect(() => {
    const timer = setTimeout(() => {
      setQuery(search.trim());
      setPage(1);
    }, 350);
    return () => clearTimeout(timer);
  }, [search]);

  const load = useCallback(async () => {
    const request = ++latest.current;
    setLoading(true);
    setError("");
    try {
      const response = await api.get("/superadmin/businesses", {
        params: { search: query, status, page, per_page: PER_PAGE },
      });
      if (request === latest.current) setData(response.data);
    } catch (err) {
      if (request === latest.current) {
        setData(null);
        setError(err?.response?.data?.message || "We could not load the businesses. Please try again.");
      }
    } finally {
      if (request === latest.current) setLoading(false);
    }
  }, [query, status, page]);

  useEffect(() => {
    load();
  }, [load]);

  const toggle = async (business) => {
    const suspending = business.is_active !== false;
    const question = suspending
      ? `Suspend ${business.name}? Its staff are blocked and its online shop closes until you reactivate it. No data is deleted.`
      : `Reactivate ${business.name}? Its staff and online shop work again.`;
    if (!window.confirm(question)) return;

    setBusyId(business.id);
    setNotice("");
    setError("");
    try {
      await api.patch(`/superadmin/businesses/${business.id}`, { is_active: !suspending });
      setNotice(suspending ? `${business.name} is suspended.` : `${business.name} is active again.`);
      await load();
    } catch (err) {
      setError(err?.response?.data?.message || "We could not change the business. Please try again.");
    } finally {
      setBusyId("");
    }
  };

  const businesses = data?.businesses || [];
  const total = data?.total || 0;
  const pages = Math.max(1, Math.ceil(total / PER_PAGE));

  return (
    <SuperAdminShell
      title="Businesses"
      subtitle="Every business on MyDuka. Revenue is the last 30 days: point of sale plus confirmed online orders."
    >
      <style>{styles}</style>

      <section className="sa-card">
        <div className="sb-toolbar">
          <input
            type="search"
            className="sb-search"
            placeholder="Search by name, shop link or email"
            aria-label="Search businesses"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
          <div className="sb-filters" role="group" aria-label="Status">
            {FILTERS.map((filter) => (
              <button
                key={filter.value}
                type="button"
                aria-pressed={status === filter.value}
                onClick={() => {
                  setStatus(filter.value);
                  setPage(1);
                }}
              >
                {filter.label}
              </button>
            ))}
          </div>
        </div>

        {notice ? (
          <p className="sb-notice" role="status">
            {notice}
          </p>
        ) : null}

        {error ? (
          <div className="sa-alert" role="alert">
            {error}{" "}
            <button type="button" onClick={load}>
              Try again
            </button>
          </div>
        ) : null}

        {loading && !data ? <p className="sa-empty">Loading businesses...</p> : null}

        {data && !businesses.length ? (
          <p className="sa-empty">{query || status !== "all" ? "No business matches this search." : "No businesses yet."}</p>
        ) : null}

        {businesses.length ? (
          <div className="sa-table-wrap" aria-busy={loading}>
            <table>
              <thead>
                <tr>
                  <th>Business</th>
                  <th>Plan</th>
                  <th className="r">Branches</th>
                  <th className="r">Staff</th>
                  <th className="r">Products</th>
                  <th className="r">Revenue (30 days)</th>
                  <th>Last sale</th>
                  <th>Status</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {businesses.map((business) => (
                  <tr key={business.id}>
                    <td>
                      <Link to={`/superadmin/businesses/${business.id}`} style={{ color: "inherit", fontWeight: 600 }}>
                        {business.name}
                      </Link>
                      {business.shop_published ? <span className="sa-tag">shop open</span> : null}
                      <span className="sa-sub">
                        {[business.email, business.city].filter(Boolean).join(" · ") || business.slug}
                      </span>
                    </td>
                    <td>
                      {business.plan ? titleCase(business.plan) : "-"}
                      {business.subscription_status ? (
                        <span className="sa-sub">{titleCase(business.subscription_status)}</span>
                      ) : null}
                    </td>
                    <td className="r">{formatCount(business.branches)}</td>
                    <td className="r">{formatCount(business.members)}</td>
                    <td className="r">{formatCount(business.products)}</td>
                    <td className="r">{formatMoney(business.revenue_30d)}</td>
                    <td>{formatDate(business.last_sale_at)}</td>
                    <td>
                      <span className={`sa-tag ${business.is_active ? "ok" : "warn"}`}>
                        {business.is_active ? "Active" : "Suspended"}
                      </span>
                    </td>
                    <td className="r">
                      <button
                        type="button"
                        className={`sa-btn ${business.is_active ? "danger" : "primary"}`}
                        disabled={busyId === business.id}
                        onClick={() => toggle(business)}
                      >
                        {busyId === business.id ? "Saving..." : business.is_active ? "Suspend" : "Reactivate"}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}

        {total > PER_PAGE ? (
          <div className="sb-pager">
            <button type="button" className="sa-btn" disabled={page <= 1 || loading} onClick={() => setPage(page - 1)}>
              Previous
            </button>
            <span>
              Page {page} of {pages} · {formatCount(total)} businesses
            </span>
            <button type="button" className="sa-btn" disabled={page >= pages || loading} onClick={() => setPage(page + 1)}>
              Next
            </button>
          </div>
        ) : data && total ? (
          <p className="sb-count">{formatCount(total)} {total === 1 ? "business" : "businesses"}</p>
        ) : null}
      </section>
    </SuperAdminShell>
  );
}

const styles = `
.sb-toolbar { display: flex; gap: 12px; flex-wrap: wrap; align-items: center; margin-bottom: 14px; }
.sb-search { flex: 1; min-width: 220px; padding: 10px 12px; border: 1px solid var(--border-strong, #d8dee9); border-radius: 10px; font: inherit; font-size: 13px; background: var(--surface, #fff); color: inherit; }
.sb-filters { display: inline-flex; border: 1px solid var(--border, #e7eaf0); border-radius: 10px; overflow: hidden; }
.sb-filters button { border: 0; background: transparent; padding: 9px 14px; font: inherit; font-size: 13px; font-weight: 600; cursor: pointer; color: inherit; }
.sb-filters button[aria-pressed="true"] { background: var(--primary, #635bff); color: #fff; }
.sb-notice { margin: 0 0 12px; padding: 10px 12px; border-radius: 10px; background: #e7f6ef; color: #0f7a4d; font-size: 13px; }
.sb-pager { display: flex; justify-content: space-between; align-items: center; gap: 12px; margin-top: 14px; font-size: 13px; color: var(--text-muted, #64748b); }
.sb-count { margin: 12px 0 0; font-size: 12px; color: var(--text-muted, #64748b); }
`;
