"""Plans, platform settings and subscription changes for the Super Admin.

Validators are pure (value in, (clean, error) out) so they are tested without
a database. Writers take a SQLAlchemy session, write the change and its audit
entry together, and leave the commit to the caller.
"""
import json
import re
from datetime import date, datetime, timezone
from decimal import Decimal, InvalidOperation

from sqlalchemy import text

SUBSCRIPTION_STATUSES = ("trial", "active", "past_due", "cancelled", "expired")
PROTECTED_PLAN = "free"  # new businesses always start here
CODE_RE = re.compile(r"^[a-z0-9]+(-[a-z0-9]+)*$")
EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
MAX_PRICE = Decimal("10000000")

SETTING_DEFAULTS = {
    "registrations_open": True,
    "default_trial_days": 14,
    "support_email": "",
    "support_phone": "",
}


# ---------------------------------------------------------------- validators

def _int(value, label, low, high, nullable=False):
    if value is None or value == "":
        return (None, None) if nullable else (None, f"{label} is required.")
    if isinstance(value, bool) or isinstance(value, float) and not value.is_integer():
        return None, f"{label} must be a whole number."
    try:
        number = int(value)
    except (TypeError, ValueError):
        return None, f"{label} must be a whole number."
    if not low <= number <= high:
        return None, f"{label} must be between {low} and {high}."
    return number, None


def parse_plan(data, creating):
    """Validate a plan payload. Returns (fields, error); on update only the
    keys that were sent are returned."""
    if not isinstance(data, dict):
        return None, "A valid JSON request body is required."

    out = {}

    if creating:
        code = str(data.get("code") or "").strip().lower()
        if not code or len(code) > 40 or not CODE_RE.match(code):
            return None, "Use a plan code of lowercase letters, numbers and hyphens."
        out["code"] = code

    if creating or "name" in data:
        name = " ".join(str(data.get("name") or "").split())
        if not name or len(name) > 80:
            return None, "A plan name of up to 80 characters is required."
        out["name"] = name

    if "description" in data:
        description = " ".join(str(data.get("description") or "").split())
        if len(description) > 300:
            return None, "The description cannot exceed 300 characters."
        out["description"] = description or None

    if creating or "price_monthly" in data:
        raw = data.get("price_monthly", 0)
        if isinstance(raw, bool):
            return None, "The monthly price must be a number."
        try:
            price = Decimal(str(raw if raw not in (None, "") else 0)).quantize(Decimal("0.01"))
        except (InvalidOperation, ValueError):
            return None, "The monthly price must be a number."
        if not price.is_finite() or price < 0 or price > MAX_PRICE:
            return None, "The monthly price must be between 0 and 10,000,000."
        out["price_monthly"] = price

    if "currency" in data:
        currency = str(data.get("currency") or "").strip().upper()
        if not re.fullmatch(r"[A-Z]{3}", currency):
            return None, "Use a three-letter currency code such as KES."
        out["currency"] = currency

    for key, label in (("max_branches", "Branch limit"), ("max_staff", "Staff limit"),
                       ("max_products", "Product limit")):
        if key in data:
            value, err = _int(data.get(key), label, 1, 1_000_000, nullable=True)
            if err:
                return None, err
            out[key] = value

    if "trial_days" in data:
        value, err = _int(data.get("trial_days"), "Trial days", 0, 365)
        if err:
            return None, err
        out["trial_days"] = value

    if "sort_order" in data:
        value, err = _int(data.get("sort_order"), "Sort order", 0, 1000)
        if err:
            return None, err
        out["sort_order"] = value

    if "is_active" in data:
        if not isinstance(data["is_active"], bool):
            return None, "Send is_active as true or false."
        out["is_active"] = data["is_active"]

    if not creating and not out:
        return None, "Nothing to update."

    return out, None


def parse_settings(data):
    if not isinstance(data, dict):
        return None, "A valid JSON request body is required."

    out = {}

    if "registrations_open" in data:
        if not isinstance(data["registrations_open"], bool):
            return None, "Send registrations_open as true or false."
        out["registrations_open"] = data["registrations_open"]

    if "default_trial_days" in data:
        value, err = _int(data["default_trial_days"], "Default trial days", 0, 365)
        if err:
            return None, err
        out["default_trial_days"] = value

    if "support_email" in data:
        email = str(data["support_email"] or "").strip()
        if email and (len(email) > 120 or not EMAIL_RE.match(email)):
            return None, "Enter a valid support email address."
        out["support_email"] = email

    if "support_phone" in data:
        phone = str(data["support_phone"] or "").strip()
        if len(phone) > 30:
            return None, "The support phone number is too long."
        out["support_phone"] = phone

    unknown = set(data) - set(SETTING_DEFAULTS)
    if unknown:
        return None, "Unknown setting: " + ", ".join(sorted(unknown)) + "."

    if not out:
        return None, "Nothing to update."

    return out, None


def _date(value, label):
    """Accept an ISO date or datetime, or null/empty to clear it."""
    if value is None or value == "":
        return None, None
    try:
        text_value = str(value).strip()
        parsed = (
            datetime.fromisoformat(text_value.replace("Z", "+00:00"))
            if "T" in text_value
            else datetime.combine(date.fromisoformat(text_value), datetime.min.time())
        )
    except ValueError:
        return None, f"{label} must be a valid date."
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    return parsed, None


def parse_subscription_change(data):
    if not isinstance(data, dict):
        return None, "A valid JSON request body is required."

    out = {}

    if "plan" in data:
        plan = str(data.get("plan") or "").strip().lower()
        if not plan or not CODE_RE.match(plan):
            return None, "Choose a plan."
        out["plan"] = plan

    if "status" in data:
        if data["status"] not in SUBSCRIPTION_STATUSES:
            return None, "Choose a valid subscription status."
        out["status"] = data["status"]

    for key, label in (("trial_ends_at", "Trial end"), ("current_period_end", "Period end")):
        if key in data:
            value, err = _date(data[key], label)
            if err:
                return None, err
            out[key] = value

    if not out:
        return None, "Nothing to update."

    return out, None


# ------------------------------------------------------------------- queries

PLANS_SQL = text("""
    SELECT p.code, p.name, p.description, p.price_monthly, p.currency,
           p.max_branches, p.max_staff, p.max_products, p.trial_days,
           p.is_active, p.sort_order, p.created_at, p.updated_at,
           (SELECT count(*) FROM public.subscriptions s WHERE s.plan = p.code) AS subscribers
    FROM public.plans p
    ORDER BY p.sort_order, p.price_monthly, p.code
""")

PLAN_ONE_SQL = text("SELECT code, is_active FROM public.plans WHERE code = :code")

PLAN_INSERT_SQL = text("""
    INSERT INTO public.plans (code, name, description, price_monthly, currency,
                              max_branches, max_staff, max_products, trial_days,
                              is_active, sort_order)
    VALUES (:code, :name, :description, :price_monthly, :currency,
            :max_branches, :max_staff, :max_products, :trial_days,
            :is_active, :sort_order)
""")

PLAN_COLUMNS = ("name", "description", "price_monthly", "currency", "max_branches",
                "max_staff", "max_products", "trial_days", "is_active", "sort_order")

AUDIT_SQL = text("""
    INSERT INTO public.business_audit_logs
      (business_id, user_id, action, entity_type, entity_id, old_values, new_values)
    VALUES
      (:business_id, :user_id, :action, :entity_type, :entity_id,
       CAST(:old_values AS jsonb), CAST(:new_values AS jsonb))
""")

SETTINGS_SQL = text("SELECT key, value FROM public.platform_settings")

SETTING_UPSERT_SQL = text("""
    INSERT INTO public.platform_settings (key, value, updated_at, updated_by)
    VALUES (:key, CAST(:value AS jsonb), now(), :user_id)
    ON CONFLICT (key) DO UPDATE
       SET value = EXCLUDED.value, updated_at = now(), updated_by = EXCLUDED.updated_by
""")

SUBSCRIPTION_ONE_SQL = text("""
    SELECT s.id, s.business_id, s.plan, s.status, s.trial_ends_at, s.current_period_end
    FROM public.subscriptions s WHERE s.business_id = :business_id
""")


def _audit(session, user_id, action, entity_type, entity_id, old, new, business_id=None):
    session.execute(AUDIT_SQL, {
        "business_id": business_id, "user_id": user_id, "action": action,
        "entity_type": entity_type, "entity_id": entity_id,
        "old_values": json.dumps(old, default=str),
        "new_values": json.dumps(new, default=str),
    })


# -------------------------------------------------------------------- plans

def list_plans(session):
    return {"plans": [dict(r) for r in session.execute(PLANS_SQL).mappings().all()]}


def create_plan(session, fields, actor_id):
    """Returns (code, error)."""
    if session.execute(PLAN_ONE_SQL, {"code": fields["code"]}).first():
        return None, "A plan with this code already exists."
    params = {
        "description": None, "currency": "KES", "max_branches": None,
        "max_staff": None, "max_products": None, "trial_days": 14,
        "is_active": True, "sort_order": 0, **fields,
    }
    session.execute(PLAN_INSERT_SQL, params)
    _audit(session, actor_id, "plan_created", "plan", None,
           {}, {k: v for k, v in params.items()})
    return fields["code"], None


def update_plan(session, code, fields, actor_id):
    """Returns (found, error)."""
    row = session.execute(PLAN_ONE_SQL, {"code": code}).mappings().first()
    if not row:
        return False, None
    if code == PROTECTED_PLAN and fields.get("is_active") is False:
        return True, "The Free plan is given to every new business and cannot be switched off."
    changes = {k: v for k, v in fields.items() if k in PLAN_COLUMNS}
    if not changes:
        return True, "Nothing to update."
    assignments = ", ".join(f"{k} = :{k}" for k in changes)
    session.execute(
        text(f"UPDATE public.plans SET {assignments}, updated_at = now() WHERE code = :code"),
        {**changes, "code": code},
    )
    _audit(session, actor_id, "plan_updated", "plan", None, {"code": code}, changes)
    return True, None


# ----------------------------------------------------------------- settings

def read_settings(session):
    values = dict(SETTING_DEFAULTS)
    for row in session.execute(SETTINGS_SQL).mappings().all():
        if row["key"] in values:
            values[row["key"]] = row["value"]
    return values


def update_settings(session, fields, actor_id):
    old = read_settings(session)
    for key, value in fields.items():
        session.execute(SETTING_UPSERT_SQL, {
            "key": key, "value": json.dumps(value), "user_id": actor_id,
        })
    _audit(session, actor_id, "platform_settings_updated", "platform", None,
           {k: old[k] for k in fields}, fields)
    return read_settings(session)


def registrations_open(session):
    """True unless the owner closed sign-ups; a missing table counts as open."""
    row = session.execute(
        text("SELECT value FROM public.platform_settings WHERE key = 'registrations_open'")
    ).first()
    return True if row is None else row[0] is not False


# ------------------------------------------------------------ subscriptions

def change_subscription(session, business_id, fields, actor_id):
    """Returns (subscription_dict, error); (None, None) means not found."""
    current = session.execute(
        SUBSCRIPTION_ONE_SQL, {"business_id": business_id}
    ).mappings().first()
    if not current:
        return None, None

    if "plan" in fields and fields["plan"] != current["plan"]:
        plan = session.execute(PLAN_ONE_SQL, {"code": fields["plan"]}).mappings().first()
        if not plan:
            return current, "That plan does not exist."
        if not plan["is_active"]:
            return current, "That plan is switched off and cannot be assigned."

    changes = {k: v for k, v in fields.items() if current[k] != v}
    if not changes:
        return dict(current), None

    assignments = ", ".join(f"{k} = :{k}" for k in changes)
    session.execute(
        text(f"UPDATE public.subscriptions SET {assignments}, updated_at = now() "
             "WHERE business_id = :business_id"),
        {**changes, "business_id": business_id},
    )
    _audit(session, actor_id, "subscription_updated", "subscription", current["id"],
           {k: current[k] for k in changes}, changes, business_id=business_id)
    return {**dict(current), **changes}, None


# ------------------------------------------------------------- plan limits

LIMIT_QUERIES = {
    "branches": (
        "max_branches", "branches",
        "SELECT count(*) FROM public.branches WHERE business_id = :b AND is_active IS TRUE"),
    "products": (
        "max_products", "products",
        "SELECT count(*) FROM public.products WHERE business_id = :b AND is_active IS TRUE"),
    "staff": (
        "max_staff", "staff members",
        "SELECT (SELECT count(*) FROM public.business_members "
        "         WHERE business_id = :b AND is_active IS TRUE AND role <> 'owner') "
        "     + (SELECT count(*) FROM public.business_invitations "
        "         WHERE business_id = :b AND status = 'pending')"),
}

PLAN_LIMIT_SQL = text("""
    SELECT p.name, p.max_branches, p.max_staff, p.max_products
    FROM public.subscriptions s
    JOIN public.plans p ON p.code = s.plan
    WHERE s.business_id = :b
""")


def limit_message(session, business_id, resource):
    """Message to show when adding one more `resource` would pass the business's
    plan limit; None when it is allowed (no limit, no plan, or room left)."""
    column, noun, count_sql = LIMIT_QUERIES[resource]
    plan = session.execute(PLAN_LIMIT_SQL, {"b": business_id}).mappings().first()
    if not plan or plan[column] is None:
        return None
    used = session.execute(text(count_sql), {"b": business_id}).scalar() or 0
    if used < plan[column]:
        return None
    return (
        f"Your {plan['name']} plan allows {plan[column]} {noun}, and you are "
        "at that limit. Ask the platform owner to move you to a larger plan."
    )
