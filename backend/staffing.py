"""
Shared helpers for staff, branch assignment and member lookups.

Used by the branch and staff routes. All functions work inside the
caller's database transaction: they never commit. The route decides
when to commit or roll back.
"""

import logging
import os

import requests

from extensions import db
from models.branch import Branch
from models.branch_staff import BranchStaff
from models.business_member import BusinessMember
from models.user import Profile

from permissions import ROLE_OWNER
from validators import ValidationError


logger = logging.getLogger("myduka.staffing")

# Upper bound of Supabase Auth lookups made in one request when profile
# rows have no email stored.
MAX_AUTH_EMAIL_LOOKUPS = 25


class ScopeViolation(Exception):
    """The caller referred to a branch outside their own branch scope."""


# ============================================================
# PROFILES AND EMAIL ADDRESSES
# ============================================================

def load_profiles(user_ids):
    """Returns {user_id: Profile} for the given user ids."""

    user_ids = [user_id for user_id in set(user_ids) if user_id]

    if not user_ids:
        return {}

    rows = Profile.query.filter(Profile.id.in_(user_ids)).all()

    return {row.id: row for row in rows}


def find_user_ids_by_email(email):
    """
    Profile ids whose stored email matches (case insensitive).
    """

    rows = db.session.query(Profile.id).filter(
        db.func.lower(Profile.email) == email.lower()
    ).all()

    return [row[0] for row in rows]


def lookup_auth_email(user_id):
    """
    Last resort lookup of a user's email in Supabase Auth, used only when
    the profiles table has no email for that user. It needs the
    server-side SUPABASE_SECRET_KEY (or SUPABASE_SERVICE_ROLE_KEY) and returns None when that is not
    configured or the lookup fails.
    """

    supabase_url = os.getenv("SUPABASE_URL", "").rstrip("/")
    secret_key = os.getenv("SUPABASE_SECRET_KEY") or os.getenv("SUPABASE_SERVICE_ROLE_KEY", "")

    if not supabase_url or not secret_key:
        return None

    try:
        response = requests.get(
            f"{supabase_url}/auth/v1/admin/users/{user_id}",
            headers={
                "apikey": secret_key,
                "Authorization": f"Bearer {secret_key}",
                "Accept": "application/json"
            },
            timeout=5,
            allow_redirects=False
        )

        if response.status_code != 200:
            return None

        data = response.json()

        email = data.get("email") if isinstance(data, dict) else None

        return email.lower() if isinstance(email, str) else None

    except (requests.RequestException, ValueError):
        logger.warning("Could not look up email for user %s.", user_id)
        return None


def resolve_emails(user_ids, profiles):
    """
    Returns {user_id: email or None}. Uses the profiles table first and
    falls back to Supabase Auth for the (few) users without one.
    """

    emails = {}
    lookups = 0

    for user_id in user_ids:
        profile = profiles.get(user_id)
        email = profile.email if profile and profile.email else None

        if not email and lookups < MAX_AUTH_EMAIL_LOOKUPS:
            lookups += 1
            email = lookup_auth_email(user_id)

        emails[user_id] = email

    return emails


# ============================================================
# BRANCH ASSIGNMENTS
# ============================================================

def assignments_for_users(business_id, user_ids):
    """
    Active branch assignments, one query for all users.

    Returns {user_id: [{"id": ..., "name": ..., "is_active": ...}]}
    """

    user_ids = list(set(user_ids))

    if not user_ids:
        return {}

    rows = (
        db.session.query(
            BranchStaff.user_id,
            Branch.id,
            Branch.name,
            Branch.is_active
        )
        .join(
            Branch,
            db.and_(
                Branch.id == BranchStaff.branch_id,
                Branch.business_id == BranchStaff.business_id
            )
        )
        .filter(
            BranchStaff.business_id == business_id,
            BranchStaff.user_id.in_(user_ids),
            BranchStaff.is_active.is_(True)
        )
        .order_by(Branch.name.asc())
        .all()
    )

    result = {}

    for user_id, branch_id, branch_name, branch_active in rows:
        result.setdefault(user_id, []).append({
            "id": str(branch_id),
            "name": branch_name,
            "is_active": branch_active
        })

    return result


def validate_branches(
    business_id,
    branch_ids,
    scope=None,
    require_active=True
):
    """
    Confirms every branch id belongs to the business (and is active).

    scope is None for "all branches" or a set of branch ids the caller
    may use. Raises ValidationError (unknown or inactive branch) or
    ScopeViolation (branch outside the caller's scope).

    Returns the Branch rows.
    """

    branches = Branch.query.filter(
        Branch.business_id == business_id,
        Branch.id.in_(branch_ids)
    ).all()

    if len(branches) != len(set(branch_ids)):
        raise ValidationError(
            "One or more branches do not belong to this business."
        )

    if require_active and any(not branch.is_active for branch in branches):
        raise ValidationError("A selected branch is inactive.")

    if scope is not None and any(
        branch.id not in scope for branch in branches
    ):
        raise ScopeViolation()

    return branches


def ensure_branch_assignment(business_id, branch_id, user_id):
    """Creates or re-activates one assignment."""

    assignment = db.session.get(
        BranchStaff,
        (business_id, branch_id, user_id)
    )

    if assignment is None:
        db.session.add(
            BranchStaff(
                business_id=business_id,
                branch_id=branch_id,
                user_id=user_id,
                is_active=True
            )
        )

    elif not assignment.is_active:
        assignment.is_active = True


def replace_branch_assignments(business_id, user_id, branch_ids):
    """
    Makes the member's active assignments exactly branch_ids.

    Rows are kept (and switched off) rather than deleted so the history
    of assignments is preserved.
    """

    wanted = set(branch_ids)

    existing = BranchStaff.query.filter_by(
        business_id=business_id,
        user_id=user_id
    ).all()

    seen = set()

    for assignment in existing:
        seen.add(assignment.branch_id)
        assignment.is_active = assignment.branch_id in wanted

    for branch_id in wanted - seen:
        db.session.add(
            BranchStaff(
                business_id=business_id,
                branch_id=branch_id,
                user_id=user_id,
                is_active=True
            )
        )


# ============================================================
# OWNERSHIP SAFETY
# ============================================================

def lock_active_owners(business_id):
    """
    Locks every active owner row of the business (in a stable order, so
    concurrent requests cannot deadlock) and returns them.

    Holding these locks until commit makes the "never remove the last
    owner" check safe even when two owners are changed at the same time.
    """

    return (
        BusinessMember.query
        .filter(
            BusinessMember.business_id == business_id,
            BusinessMember.role == ROLE_OWNER,
            BusinessMember.is_active.is_(True)
        )
        .order_by(BusinessMember.id.asc())
        .with_for_update()
        .all()
    )


def other_active_owner_count(business_id, membership_id):
    owners = lock_active_owners(business_id)

    return len([
        owner for owner in owners
        if owner.id != membership_id
    ])


# ============================================================
# SERIALIZATION
# ============================================================

def serialize_member(
    membership,
    profile=None,
    email=None,
    branches=None,
    current_user_id=None
):
    return {
        "membership_id": str(membership.id),
        "user_id": str(membership.user_id),
        "email": email,
        "full_name": profile.full_name if profile else None,
        "role": membership.role,
        "is_active": membership.is_active,
        "is_self": (
            current_user_id is not None
            and membership.user_id == current_user_id
        ),
        "created_at": (
            membership.created_at.isoformat()
            if membership.created_at else None
        ),
        "branches": branches or []
    }
