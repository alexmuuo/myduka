import { useCallback, useEffect, useState } from "react";
import api from "../../api/api";

// Help & Support: a business owner or manager writes to the MyDuka team and
// follows the replies. Backed by /api/businesses/<id>/support.

const CATEGORIES = [
  { value: "general", label: "General question" },
  { value: "billing", label: "Billing and plan" },
  { value: "technical", label: "Something is not working" },
  { value: "account", label: "My account" },
];

const STATUS_LABELS = {
  open: "Waiting for MyDuka",
  pending: "MyDuka replied",
  resolved: "Resolved",
  closed: "Closed",
};

const when = (value) =>
  value
    ? new Date(value).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })
    : "";

const styles = `
.md-support { width: 100%; color: var(--text-primary); padding: 4px 0 30px; }
.md-support * { box-sizing: border-box; }
.md-support h1 { margin: 0 0 7px; font-size: 25px; font-weight: 750; letter-spacing: -0.6px; }
.md-support .sup-sub { margin: 0 0 22px; color: var(--text-secondary); font-size: 14px; }
.md-support .sup-grid { display: grid; grid-template-columns: minmax(0, 1fr) 340px; gap: 18px; align-items: start; }
.md-support .sup-card { padding: 18px; border-radius: 14px; background: var(--surface); border: 1px solid var(--border); margin-bottom: 18px; }
.md-support .sup-card h2 { margin: 0 0 12px; font-size: 15px; }
.md-support .sup-field { display: flex; flex-direction: column; gap: 5px; margin-bottom: 12px; }
.md-support label { font-size: 12px; font-weight: 700; }
.md-support input, .md-support select, .md-support textarea { padding: 10px 12px; border: 1px solid var(--input-border); border-radius: 10px; background: var(--input-background); color: var(--text-primary); font: inherit; font-size: 14px; }
.md-support textarea { min-height: 96px; resize: vertical; }
.md-support .sup-btn { padding: 9px 16px; border-radius: 10px; border: 1px solid var(--border); background: var(--surface); color: var(--text-primary); font: inherit; font-size: 13px; font-weight: 700; cursor: pointer; }
.md-support .sup-btn.primary { background: var(--primary); border-color: var(--primary); color: var(--text-inverse); }
.md-support .sup-btn:disabled { opacity: .6; cursor: not-allowed; }
.md-support .sup-alert { padding: 10px 12px; margin-bottom: 12px; border-radius: 10px; background: var(--danger-bg); color: var(--danger); font-size: 13px; }
.md-support .sup-ok { padding: 10px 12px; margin-bottom: 12px; border-radius: 10px; background: var(--success-bg); color: var(--success); font-size: 13px; }
.md-support .sup-ticket { display: flex; justify-content: space-between; gap: 12px; width: 100%; padding: 12px 4px; border: 0; border-bottom: 1px solid var(--border); background: transparent; color: inherit; font: inherit; text-align: left; cursor: pointer; }
.md-support .sup-ticket small { display: block; color: var(--text-secondary); font-size: 12px; margin-top: 2px; }
.md-support .sup-tag { align-self: center; padding: 2px 9px; border-radius: 999px; background: var(--surface-hover); color: var(--text-secondary); font-size: 11px; font-weight: 700; white-space: nowrap; }
.md-support .sup-tag.live { background: var(--surface-active); color: var(--primary); }
.md-support .sup-msg { padding: 10px 12px; margin-bottom: 10px; border-radius: 12px; background: var(--surface-secondary); font-size: 14px; white-space: pre-wrap; overflow-wrap: anywhere; }
.md-support .sup-msg.platform { background: var(--surface-active); }
.md-support .sup-msg small { display: block; margin-bottom: 4px; color: var(--text-secondary); font-size: 11px; font-weight: 700; }
.md-support .sup-empty { margin: 0; color: var(--text-secondary); font-size: 13px; }
.md-support .sup-contact p { margin: 0 0 6px; font-size: 14px; overflow-wrap: anywhere; }
@media (max-width: 900px) { .md-support .sup-grid { grid-template-columns: 1fr; } }
`;

export default function Support() {
  const businessId = localStorage.getItem("mydukaBusinessId");
  const [tickets, setTickets] = useState(null);
  const [contact, setContact] = useState({ email: "", phone: "" });
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const [form, setForm] = useState({ subject: "", category: "general", message: "" });
  const [creating, setCreating] = useState(false);
  const [formError, setFormError] = useState("");

  const [openId, setOpenId] = useState(null);
  const [thread, setThread] = useState(null);
  const [reply, setReply] = useState("");
  const [replying, setReplying] = useState(false);
  const [threadError, setThreadError] = useState("");

  const base = "/businesses/" + businessId + "/support";

  const load = useCallback(async () => {
    if (!businessId) {
      setError("Select a business first.");
      return;
    }
    setError("");
    try {
      const response = await api.get("/businesses/" + businessId + "/support");
      setTickets(response.data.tickets || []);
      setContact(response.data.contact || { email: "", phone: "" });
    } catch (err) {
      setError(err?.response?.data?.message || "We could not load your support requests. Please try again.");
    }
  }, [businessId]);

  useEffect(() => {
    load();
  }, [load]);

  const loadThread = useCallback(
    async (id) => {
      setThreadError("");
      try {
        const response = await api.get("/businesses/" + businessId + "/support/tickets/" + id);
        setThread(response.data);
      } catch (err) {
        setThreadError(err?.response?.data?.message || "We could not load this request.");
      }
    },
    [businessId]
  );

  const openThread = (id) => {
    setOpenId(id);
    setThread(null);
    setReply("");
    loadThread(id);
  };

  const create = async (event) => {
    event.preventDefault();
    setCreating(true);
    setFormError("");
    setNotice("");
    try {
      const response = await api.post(base + "/tickets", form);
      setForm({ subject: "", category: "general", message: "" });
      setNotice("Your request was sent. We will reply here.");
      await load();
      openThread(response.data.id);
    } catch (err) {
      setFormError(err?.response?.data?.message || "We could not send your request. Please try again.");
    } finally {
      setCreating(false);
    }
  };

  const send = async (event) => {
    event.preventDefault();
    setReplying(true);
    setThreadError("");
    try {
      await api.post(base + "/tickets/" + openId + "/messages", { body: reply });
      setReply("");
      await Promise.all([loadThread(openId), load()]);
    } catch (err) {
      setThreadError(err?.response?.data?.message || "We could not send your message. Please try again.");
    } finally {
      setReplying(false);
    }
  };

  const setField = (key) => (event) => setForm((previous) => ({ ...previous, [key]: event.target.value }));

  return (
    <div className="md-support">
      <style>{styles}</style>
      <h1>Help & Support</h1>
      <p className="sup-sub">Ask the MyDuka team a question or report a problem. Replies appear on this page.</p>

      <div className="sup-grid">
        <div>
          {openId ? (
            <section className="sup-card" aria-label="Request">
              <button type="button" className="sup-btn" onClick={() => setOpenId(null)}>
                ← All requests
              </button>
              {threadError ? <div className="sup-alert" role="alert" style={{ marginTop: 12 }}>{threadError}</div> : null}
              {!thread && !threadError ? <p className="sup-empty" style={{ marginTop: 12 }}>Loading...</p> : null}
              {thread ? (
                <>
                  <h2 style={{ marginTop: 14 }}>{thread.ticket.subject}</h2>
                  <p className="sup-sub" style={{ marginBottom: 14 }}>{STATUS_LABELS[thread.ticket.status]}</p>
                  {thread.messages.map((message) => (
                    <div key={message.id} className={`sup-msg ${message.author_type}`}>
                      <small>{message.author_name} · {when(message.created_at)}</small>
                      {message.body}
                    </div>
                  ))}
                  {thread.ticket.status === "closed" ? (
                    <p className="sup-empty">This request is closed. Send a new request if you still need help.</p>
                  ) : (
                    <form onSubmit={send}>
                      <div className="sup-field">
                        <label htmlFor="sup-reply">Your message</label>
                        <textarea id="sup-reply" value={reply} onChange={(event) => setReply(event.target.value)} maxLength={4000} required />
                      </div>
                      <button type="submit" className="sup-btn primary" disabled={replying || !reply.trim()}>
                        {replying ? "Sending..." : "Send message"}
                      </button>
                    </form>
                  )}
                </>
              ) : null}
            </section>
          ) : (
            <>
              <section className="sup-card">
                <h2>New request</h2>
                {formError ? <div className="sup-alert" role="alert">{formError}</div> : null}
                {notice ? <div className="sup-ok" role="status">{notice}</div> : null}
                <form onSubmit={create}>
                  <div className="sup-field">
                    <label htmlFor="sup-subject">Subject</label>
                    <input id="sup-subject" value={form.subject} onChange={setField("subject")} maxLength={150} required />
                  </div>
                  <div className="sup-field">
                    <label htmlFor="sup-category">Topic</label>
                    <select id="sup-category" value={form.category} onChange={setField("category")}>
                      {CATEGORIES.map((category) => (
                        <option key={category.value} value={category.value}>{category.label}</option>
                      ))}
                    </select>
                  </div>
                  <div className="sup-field">
                    <label htmlFor="sup-message">How can we help?</label>
                    <textarea id="sup-message" value={form.message} onChange={setField("message")} maxLength={4000} required />
                  </div>
                  <button type="submit" className="sup-btn primary" disabled={creating}>
                    {creating ? "Sending..." : "Send request"}
                  </button>
                </form>
              </section>

              <section className="sup-card">
                <h2>Your requests</h2>
                {error ? <div className="sup-alert" role="alert">{error}</div> : null}
                {!tickets && !error ? <p className="sup-empty">Loading...</p> : null}
                {tickets && tickets.length === 0 ? <p className="sup-empty">You have not sent any requests yet.</p> : null}
                {(tickets || []).map((ticket) => (
                  <button key={ticket.id} type="button" className="sup-ticket" onClick={() => openThread(ticket.id)}>
                    <span>
                      {ticket.subject}
                      <small>{when(ticket.last_message_at)} · {ticket.messages} {Number(ticket.messages) === 1 ? "message" : "messages"}</small>
                    </span>
                    <span className={`sup-tag ${ticket.status === "pending" ? "live" : ""}`}>{STATUS_LABELS[ticket.status]}</span>
                  </button>
                ))}
              </section>
            </>
          )}
        </div>

        <aside className="sup-card sup-contact">
          <h2>Contact MyDuka</h2>
          {contact.email || contact.phone ? (
            <>
              {contact.email ? <p>Email: <a href={"mailto:" + contact.email}>{contact.email}</a></p> : null}
              {contact.phone ? <p>Phone: {contact.phone}</p> : null}
            </>
          ) : (
            <p className="sup-empty">Send a request and we will reply here.</p>
          )}
        </aside>
      </div>
    </div>
  );
}
