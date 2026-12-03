"""Support tickets between businesses and the platform team.

Validators are pure; writers take a SQLAlchemy session and leave the commit to
the caller. A reply from the platform sets the ticket to "pending"; a message
from the business sets it to "open" again (also reopening a resolved ticket).
"""
from sqlalchemy import text

CATEGORIES = ("general", "billing", "technical", "account")
STATUSES = ("open", "pending", "resolved", "closed")
MAX_PER_PAGE = 50


def _clean(value):
    return "\n".join(line.rstrip() for line in str(value or "").strip().splitlines())


def parse_new_ticket(data):
    if not isinstance(data, dict):
        return None, "A valid JSON request body is required."
    subject = " ".join(str(data.get("subject") or "").split())
    if not 3 <= len(subject) <= 150:
        return None, "Give the request a subject of 3 to 150 characters."
    category = str(data.get("category") or "general").strip().lower()
    if category not in CATEGORIES:
        return None, "Choose a valid category."
    body = _clean(data.get("message"))
    if not body:
        return None, "Describe what you need help with."
    if len(body) > 4000:
        return None, "The message cannot exceed 4000 characters."
    return {"subject": subject, "category": category, "body": body}, None


def parse_message(data):
    if not isinstance(data, dict):
        return None, "A valid JSON request body is required."
    body = _clean(data.get("body"))
    if not body:
        return None, "Write a message first."
    if len(body) > 4000:
        return None, "The message cannot exceed 4000 characters."
    return body, None


def parse_status(data):
    if not isinstance(data, dict) or data.get("status") not in STATUSES:
        return None, "Choose a valid status."
    return data["status"], None


def _paging(page, per_page):
    try:
        page = max(int(page or 1), 1)
    except (TypeError, ValueError):
        page = 1
    try:
        per_page = min(max(int(per_page or 20), 1), MAX_PER_PAGE)
    except (TypeError, ValueError):
        per_page = 20
    return page, per_page, (page - 1) * per_page


TICKET_COLUMNS = """t.id, t.business_id, t.subject, t.category, t.status,
       t.created_at, t.last_message_at, t.resolved_at"""

BUSINESS_LIST_SQL = text(f"""
    SELECT {TICKET_COLUMNS},
           (SELECT count(*) FROM public.support_messages m WHERE m.ticket_id = t.id) AS messages
    FROM public.support_tickets t
    WHERE t.business_id = :business_id
    ORDER BY (t.status IN ('open', 'pending')) DESC, t.last_message_at DESC
    LIMIT 100
""")

ADMIN_LIST_SQL = text(f"""
    SELECT {TICKET_COLUMNS}, b.name AS business_name,
           (SELECT count(*) FROM public.support_messages m WHERE m.ticket_id = t.id) AS messages,
           count(*) OVER () AS total
    FROM public.support_tickets t
    JOIN public.businesses b ON b.id = t.business_id
    WHERE (:status = '' OR t.status = :status)
      AND (:search = '' OR t.subject ILIKE :pattern ESCAPE '\\' OR b.name ILIKE :pattern ESCAPE '\\')
    ORDER BY (t.status = 'open') DESC, (t.status = 'pending') DESC, t.last_message_at DESC
    LIMIT :limit OFFSET :offset
""")

ADMIN_COUNTS_SQL = text("SELECT status, count(*) AS n FROM public.support_tickets GROUP BY status")

TICKET_SQL = text(f"""
    SELECT {TICKET_COLUMNS}, b.name AS business_name
    FROM public.support_tickets t JOIN public.businesses b ON b.id = t.business_id
    WHERE t.id = :ticket_id AND (CAST(:business_id AS uuid) IS NULL OR t.business_id = :business_id)
""")

MESSAGES_SQL = text("""
    SELECT m.id, m.author_type, m.body, m.created_at,
           CASE WHEN m.author_type = 'platform' THEN 'MyDuka support'
                ELSE coalesce(p.full_name, p.email, 'Member') END AS author_name
    FROM public.support_messages m
    LEFT JOIN public.profiles p ON p.id = m.author_id
    WHERE m.ticket_id = :ticket_id
    ORDER BY m.created_at, m.id
""")

INSERT_TICKET_SQL = text("""
    INSERT INTO public.support_tickets (business_id, created_by, subject, category)
    VALUES (:business_id, :user_id, :subject, :category) RETURNING id
""")

INSERT_MESSAGE_SQL = text("""
    INSERT INTO public.support_messages (ticket_id, author_id, author_type, body)
    VALUES (:ticket_id, :user_id, :author_type, :body)
""")

TOUCH_SQL = text("""
    UPDATE public.support_tickets
       SET status = :status, last_message_at = now(), updated_at = now(),
           resolved_at = CASE WHEN :status IN ('resolved', 'closed') THEN resolved_at ELSE NULL END
     WHERE id = :ticket_id
""")

STATUS_SQL = text("""
    UPDATE public.support_tickets
       SET status = :status, updated_at = now(),
           resolved_at = CASE WHEN :status IN ('resolved', 'closed')
                              THEN coalesce(resolved_at, now()) ELSE NULL END
     WHERE id = :ticket_id
""")

SUPPORT_CONTACT_SQL = text("""
    SELECT key, value FROM public.platform_settings
    WHERE key IN ('support_email', 'support_phone')
""")


def business_tickets(session, business_id):
    rows = session.execute(BUSINESS_LIST_SQL, {"business_id": business_id}).mappings().all()
    contact = {"support_email": "", "support_phone": ""}
    for row in session.execute(SUPPORT_CONTACT_SQL).mappings().all():
        contact[row["key"]] = row["value"] or ""
    return {
        "tickets": [dict(r) for r in rows],
        "contact": {"email": contact["support_email"], "phone": contact["support_phone"]},
    }


def admin_tickets(session, status="", search="", page=1, per_page=20):
    status = status if status in STATUSES else ""
    search = " ".join(str(search or "").split())[:80]
    page, per_page, offset = _paging(page, per_page)
    escaped = search.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    rows = session.execute(ADMIN_LIST_SQL, {
        "status": status, "search": search, "pattern": f"%{escaped}%",
        "limit": per_page, "offset": offset,
    }).mappings().all()
    counts = {s: 0 for s in STATUSES}
    for row in session.execute(ADMIN_COUNTS_SQL).mappings().all():
        counts[row["status"]] = int(row["n"])
    tickets = [{k: v for k, v in dict(r).items() if k != "total"} for r in rows]
    return {
        "tickets": tickets,
        "total": int(rows[0]["total"]) if rows else 0,
        "page": page, "per_page": per_page, "counts": counts,
    }


def get_ticket(session, ticket_id, business_id=None):
    """Ticket with its messages, or None. Pass business_id to scope to a business."""
    ticket = session.execute(
        TICKET_SQL, {"ticket_id": ticket_id, "business_id": business_id}
    ).mappings().first()
    if not ticket:
        return None
    messages = session.execute(MESSAGES_SQL, {"ticket_id": ticket_id}).mappings().all()
    return {"ticket": dict(ticket), "messages": [dict(m) for m in messages]}


def open_ticket(session, business_id, user_id, fields):
    ticket_id = session.execute(INSERT_TICKET_SQL, {
        "business_id": business_id, "user_id": user_id,
        "subject": fields["subject"], "category": fields["category"],
    }).scalar()
    session.execute(INSERT_MESSAGE_SQL, {
        "ticket_id": ticket_id, "user_id": user_id,
        "author_type": "business", "body": fields["body"],
    })
    return ticket_id


def add_message(session, ticket, user_id, author_type, body):
    """Append a message. Returns an error string, or None when it was added."""
    if ticket["status"] == "closed":
        return "This request is closed. Open a new request if you still need help."
    session.execute(INSERT_MESSAGE_SQL, {
        "ticket_id": ticket["id"], "user_id": user_id,
        "author_type": author_type, "body": body,
    })
    session.execute(TOUCH_SQL, {
        "ticket_id": ticket["id"],
        "status": "pending" if author_type == "platform" else "open",
    })
    return None


def set_status(session, ticket_id, status):
    session.execute(STATUS_SQL, {"ticket_id": ticket_id, "status": status})
