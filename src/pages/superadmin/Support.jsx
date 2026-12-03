import { useCallback, useEffect, useState } from "react";
import api from "../../api/api";
import SuperAdminShell from "../../components/superadmin/SuperAdminShell";
import { LoadError, Modal, Pager, directoryStyles, modalStyles, useDirectory } from "../../components/superadmin/directory";
import { formatDate, titleCase } from "../../components/superadmin/format";

// Help requests from businesses. Backed by /api/superadmin/support/tickets:
// list, open a thread, reply, and set the status.

const STATUSES = ["open", "pending", "resolved", "closed"];
const STATUS_HELP = {
  open: "Waiting for us",
  pending: "We replied",
  resolved: "Resolved",
  closed: "Closed",
};

const when = (value) =>
  value
    ? new Date(value).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })
    : "";

export default function SuperAdminSupport() {
  const [status, setStatus] = useState("");
  const { search, setSearch, page, setPage, data, loading, error, load } = useDirectory(
    "/superadmin/support/tickets",
    { status },
    "We could not load the support requests. Please try again."
  );

  const [openId, setOpenId] = useState(null);
  const [thread, setThread] = useState(null);
  const [threadError, setThreadError] = useState("");
  const [reply, setReply] = useState("");
  const [busy, setBusy] = useState(false);

  const loadThread = useCallback(async (id) => {
    setThreadError("");
    try {
      const response = await api.get("/superadmin/support/tickets/" + id);
      setThread(response.data);
    } catch (err) {
      setThreadError(err?.response?.data?.message || "We could not load this request.");
    }
  }, []);

  useEffect(() => {
    if (openId) loadThread(openId);
  }, [openId, loadThread]);

  const close = () => {
    setOpenId(null);
    setThread(null);
    setReply("");
    load();
  };

  const send = async (event) => {
    event.preventDefault();
    setBusy(true);
    setThreadError("");
    try {
      await api.post("/superadmin/support/tickets/" + openId + "/messages", { body: reply });
      setReply("");
      await loadThread(openId);
    } catch (err) {
      setThreadError(err?.response?.data?.message || "We could not send the reply. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  const changeStatus = async (next) => {
    setBusy(true);
    setThreadError("");
    try {
      await api.patch("/superadmin/support/tickets/" + openId, { status: next });
      await loadThread(openId);
    } catch (err) {
      setThreadError(err?.response?.data?.message || "We could not change the status. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  const tickets = data?.tickets || [];
  const counts = data?.counts || {};

  return (
    <SuperAdminShell title="Support" subtitle="Help requests from businesses. Replying marks a request as answered; the business reopens it by writing back.">
      <style>{directoryStyles}</style>
      <style>{modalStyles}</style>

      <div className="sd-toolbar">
        <input
          className="sd-search"
          type="search"
          placeholder="Search by subject or business"
          aria-label="Search support requests"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        <select className="sd-select" aria-label="Filter by status" value={status} onChange={(event) => setStatus(event.target.value)}>
          <option value="">All requests</option>
          {STATUSES.map((value) => (
            <option key={value} value={value}>
              {titleCase(value)} ({counts[value] ?? 0})
            </option>
          ))}
        </select>
      </div>

      <section className="sa-card">
        <LoadError error={error} onRetry={load} />
        {loading && !data ? <p className="sa-empty">Loading requests...</p> : null}
        {data && tickets.length === 0 ? <p className="sa-empty">No support requests match.</p> : null}

        {tickets.length ? (
          <div className="sa-table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Request</th>
                  <th>Business</th>
                  <th>Topic</th>
                  <th>Messages</th>
                  <th>Last activity</th>
                  <th>Status</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {tickets.map((ticket) => (
                  <tr key={ticket.id}>
                    <td>{ticket.subject}</td>
                    <td>{ticket.business_name}</td>
                    <td>{titleCase(ticket.category)}</td>
                    <td>{ticket.messages}</td>
                    <td>{formatDate(ticket.last_message_at)}</td>
                    <td>
                      <span className={`sa-tag ${ticket.status === "open" ? "warn" : ticket.status === "resolved" || ticket.status === "closed" ? "ok" : ""}`}>
                        {STATUS_HELP[ticket.status]}
                      </span>
                    </td>
                    <td className="r">
                      <button type="button" className="sa-btn" onClick={() => setOpenId(ticket.id)}>
                        Open
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
        <Pager page={page} setPage={setPage} total={data?.total || 0} loading={loading} noun="request" />
      </section>

      {openId ? (
        <Modal title={thread ? thread.ticket.subject : "Support request"} onClose={close}>
          {threadError ? <div className="sa-alert" role="alert">{threadError}</div> : null}
          {!thread && !threadError ? <p className="sa-empty">Loading...</p> : null}
          {thread ? (
            <>
              <p className="sa-sub" style={{ marginBottom: 12 }}>
                {thread.ticket.business_name} · {titleCase(thread.ticket.category)} · {STATUS_HELP[thread.ticket.status]}
              </p>
              <div style={{ display: "grid", gap: 10, marginBottom: 14 }}>
                {thread.messages.map((message) => (
                  <div
                    key={message.id}
                    style={{ padding: "10px 12px", borderRadius: 12, background: message.author_type === "platform" ? "var(--surface-active)" : "var(--surface-secondary)", whiteSpace: "pre-wrap", overflowWrap: "anywhere", fontSize: 14 }}
                  >
                    <small style={{ display: "block", marginBottom: 4, color: "var(--text-muted)", fontWeight: 700 }}>
                      {message.author_name} · {when(message.created_at)}
                    </small>
                    {message.body}
                  </div>
                ))}
              </div>

              {thread.ticket.status !== "closed" ? (
                <form onSubmit={send} className="sd-form">
                  <div className="sd-field full">
                    <label htmlFor="support-reply">Reply</label>
                    <textarea id="support-reply" value={reply} onChange={(event) => setReply(event.target.value)} maxLength={4000} />
                  </div>
                  <div className="sd-actions">
                    <button type="submit" className="sa-btn primary" disabled={busy || !reply.trim()}>
                      {busy ? "Sending..." : "Send reply"}
                    </button>
                  </div>
                </form>
              ) : null}

              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 14 }}>
                {thread.ticket.status !== "resolved" && thread.ticket.status !== "closed" ? (
                  <button type="button" className="sa-btn" disabled={busy} onClick={() => changeStatus("resolved")}>
                    Mark resolved
                  </button>
                ) : null}
                {thread.ticket.status !== "closed" ? (
                  <button type="button" className="sa-btn danger" disabled={busy} onClick={() => changeStatus("closed")}>
                    Close request
                  </button>
                ) : (
                  <button type="button" className="sa-btn" disabled={busy} onClick={() => changeStatus("open")}>
                    Reopen
                  </button>
                )}
              </div>
            </>
          ) : null}
        </Modal>
      ) : null}
    </SuperAdminShell>
  );
}
