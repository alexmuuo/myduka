import SuperAdminShell from "../../components/superadmin/SuperAdminShell";
import { LoadError, Pager, directoryStyles, useDirectory } from "../../components/superadmin/directory";
import { formatDate, titleCase } from "../../components/superadmin/format";

// Everyone with a MyDuka account, the businesses they belong to and their role
// there. Read-only. Backed by GET /api/superadmin/users.

export default function SuperAdminUsers() {
  const { search, setSearch, query, page, setPage, data, loading, error, load } = useDirectory(
    "/superadmin/users",
    {},
    "We could not load the users. Please try again."
  );
  const users = data?.users || [];

  return (
    <SuperAdminShell title="Users" subtitle="Every account on the platform and where it works.">
      <style>{directoryStyles}</style>
      <section className="sa-card">
        <div className="sd-toolbar">
          <input
            type="search"
            className="sd-search"
            placeholder="Search by name, email or phone"
            aria-label="Search users"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </div>

        <LoadError error={error} onRetry={load} />
        {loading && !data ? <p className="sa-empty">Loading users...</p> : null}
        {data && !users.length ? (
          <p className="sa-empty">{query ? "No user matches this search." : "No users yet."}</p>
        ) : null}

        {users.length ? (
          <div className="sa-table-wrap" aria-busy={loading}>
            <table>
              <thead>
                <tr>
                  <th>User</th>
                  <th>Phone</th>
                  <th>Businesses</th>
                  <th>Joined</th>
                </tr>
              </thead>
              <tbody>
                {users.map((user) => (
                  <tr key={user.id}>
                    <td>
                      {user.full_name || user.email || "-"}
                      {user.is_platform_admin ? <span className="sa-tag ok" style={{ marginLeft: 8 }}>platform admin</span> : null}
                      {user.full_name && user.email ? <span className="sa-sub">{user.email}</span> : null}
                    </td>
                    <td>{user.phone || "-"}</td>
                    <td>
                      {user.memberships?.length ? (
                        <div className="sd-chips">
                          {user.memberships.map((m) => (
                            <span key={`${m.business_id}-${m.role}`} className={`sa-tag ${m.is_active ? "" : "warn"}`}>
                              {m.business} · {titleCase(m.role)}
                              {m.is_active ? "" : " (inactive)"}
                            </span>
                          ))}
                        </div>
                      ) : (
                        "-"
                      )}
                    </td>
                    <td>{formatDate(user.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}

        <Pager page={page} setPage={setPage} total={data?.total || 0} loading={loading} noun="user" />
      </section>
    </SuperAdminShell>
  );
}
