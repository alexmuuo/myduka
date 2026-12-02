"""
Branch management (Phase 2).

Every endpoint is protected by permission_required, which authenticates
the caller, looks up their active membership of the business in the URL
and checks the role's permission. Every query below is also filtered by
g.business_id, so a branch id from another business can never be read or
changed: it is simply "not found".

Owners reach every branch. Managers and cashiers only reach the branches
they are actively assigned to.
"""

import logging

from flask import Blueprint, request, g
from sqlalchemy.exc import IntegrityError

from extensions import db
import superadmin_platform
from auth import permission_required, accessible_branch_ids

import permissions

from models.branch import Branch
from models.branch_staff import BranchStaff
from models.business_member import BusinessMember

from responses import success, error

from staffing import (
    assignments_for_users,
    ensure_branch_assignment,
    load_profiles,
    resolve_emails,
    serialize_member,
)

from validators import (
    ValidationError,
    clean_phone,
    clean_text,
    parse_uuid,
    require_bool,
)


logger = logging.getLogger("myduka.branches")

branch_bp = Blueprint(
    "branches",
    __name__,
    url_prefix="/api/businesses"
)

BRANCH_NOT_FOUND = "Branch not found."
DUPLICATE_BRANCH = "A branch with this name already exists."


# ==================================================
# HELPERS
# ==================================================

def find_branch(branch_id):
    """
    The branch, only if it belongs to the caller's business AND the caller
    may reach it. Otherwise None (the route answers 404, so the existence
    of other businesses' branches is never revealed).
    """

    branch = Branch.query.filter_by(
        id=branch_id,
        business_id=g.business_id
    ).first()

    if branch is None:
        return None

    scope = accessible_branch_ids()

    if scope is not None and branch.id not in scope:
        return None

    return branch


def name_in_use(name, exclude_branch_id=None):
    query = Branch.query.filter(
        Branch.business_id == g.business_id,
        db.func.lower(db.func.btrim(Branch.name)) == name.lower()
    )

    if exclude_branch_id is not None:
        query = query.filter(Branch.id != exclude_branch_id)

    return query.first() is not None


def serialize_branches(branches):
    """
    Branch dictionaries with manager details and staff counts, using two
    extra queries however many branches there are.
    """

    if not branches:
        return []

    branch_ids = [branch.id for branch in branches]

    counts = dict(
        db.session.query(
            BranchStaff.branch_id,
            db.func.count()
        )
        .join(
            BusinessMember,
            db.and_(
                BusinessMember.business_id == BranchStaff.business_id,
                BusinessMember.user_id == BranchStaff.user_id
            )
        )
        .filter(
            BranchStaff.business_id == g.business_id,
            BranchStaff.branch_id.in_(branch_ids),
            BranchStaff.is_active.is_(True),
            BusinessMember.is_active.is_(True)
        )
        .group_by(BranchStaff.branch_id)
        .all()
    )

    manager_ids = [
        branch.manager_user_id
        for branch in branches
        if branch.manager_user_id
    ]

    profiles = load_profiles(manager_ids)

    managers = {
        member.user_id: member
        for member in BusinessMember.query.filter(
            BusinessMember.business_id == g.business_id,
            BusinessMember.user_id.in_(manager_ids)
        ).all()
    } if manager_ids else {}

    result = []

    for branch in branches:
        data = branch.to_dict()
        data["staff_count"] = counts.get(branch.id, 0)
        data["manager"] = None

        if branch.manager_user_id:
            profile = profiles.get(branch.manager_user_id)
            member = managers.get(branch.manager_user_id)

            data["manager"] = {
                "user_id": str(branch.manager_user_id),
                "membership_id": str(member.id) if member else None,
                "email": profile.email if profile else None,
                "full_name": profile.full_name if profile else None,
                "is_active": member.is_active if member else False
            }

        result.append(data)

    return result


def serialize_branch(branch):
    return serialize_branches([branch])[0]


def read_branch_fields(data, partial):
    """
    Validates name, phone and address.

    Returns only the fields present when partial is True.
    """

    values = {}

    if not partial or "name" in data:
        values["name"] = clean_text(
            data.get("name"),
            "branch name",
            150,
            required=True
        )

    if not partial or "phone" in data:
        values["phone"] = clean_phone(
            data.get("phone"),
            "branch phone number"
        )

    if not partial or "address" in data:
        values["address"] = clean_text(
            data.get("address"),
            "address",
            500
        )

    return values


def assignable_manager(membership_id):
    """
    The active owner/manager membership to make branch manager.
    Raises ValidationError when it is not an acceptable choice.
    """

    membership = BusinessMember.query.filter_by(
        id=parse_uuid(membership_id, "manager"),
        business_id=g.business_id,
        is_active=True
    ).first()

    if membership is None or permissions.normalize_role(
        membership.role
    ) not in (
        permissions.ROLE_OWNER,
        permissions.ROLE_MANAGER
    ):
        raise ValidationError(
            "A branch manager must be an active manager "
            "or owner of this business."
        )

    return membership


# ==================================================
# LIST BRANCHES
# ==================================================

@branch_bp.route(
    "/<uuid:business_id>/branches",
    methods=["GET"]
)
@permission_required(permissions.BRANCHES_VIEW)
def list_branches(business_id):

    try:
        scope = accessible_branch_ids()

        query = Branch.query.filter(
            Branch.business_id == g.business_id
        )

        if scope is not None:
            if not scope:
                return success(branches=[])

            query = query.filter(Branch.id.in_(scope))

        branches = query.order_by(
            Branch.is_main.desc(),
            Branch.created_at.asc()
        ).all()

        return success(branches=serialize_branches(branches))

    except Exception:
        db.session.rollback()
        logger.exception("Failed to list branches.")
        return error("Unable to retrieve branches.", 500)

    finally:
        db.session.remove()


# ==================================================
# CREATE BRANCH
# ==================================================

@branch_bp.route(
    "/<uuid:business_id>/branches",
    methods=["POST"]
)
@permission_required(permissions.BRANCHES_CREATE)
def create_branch(business_id):

    data = request.get_json(silent=True)

    if not isinstance(data, dict):
        return error("A valid JSON request body is required.", 400)

    try:
        values = read_branch_fields(data, partial=False)

    except ValidationError as problem:
        return error(str(problem), 400)

    try:
        limit_problem = superadmin_platform.limit_message(
            db.session, business_id, "branches"
        )
    except Exception:
        db.session.rollback()
        limit_problem = None

    if limit_problem:
        return error(limit_problem, 403)

    try:
        if name_in_use(values["name"]):
            return error(DUPLICATE_BRANCH, 409)

        branch = Branch(
            business_id=g.business_id,
            name=values["name"],
            phone=values["phone"],
            address=values["address"],
            is_main=False,
            is_active=True
        )

        db.session.add(branch)
        db.session.commit()

        return success(
            "Branch created successfully.",
            201,
            branch=serialize_branch(branch)
        )

    except IntegrityError:
        # The unique (business, lower(name)) index caught a request that
        # raced past the check above.
        db.session.rollback()
        return error(DUPLICATE_BRANCH, 409)

    except Exception:
        db.session.rollback()
        logger.exception("Failed to create branch.")
        return error("Unable to create branch.", 500)

    finally:
        db.session.remove()


# ==================================================
# GET BRANCH
# ==================================================

@branch_bp.route(
    "/<uuid:business_id>/branches/<uuid:branch_id>",
    methods=["GET"]
)
@permission_required(permissions.BRANCHES_VIEW)
def get_branch(business_id, branch_id):

    try:
        branch = find_branch(branch_id)

        if branch is None:
            return error(BRANCH_NOT_FOUND, 404)

        return success(branch=serialize_branch(branch))

    except Exception:
        db.session.rollback()
        logger.exception("Failed to retrieve branch.")
        return error("Unable to retrieve branch.", 500)

    finally:
        db.session.remove()


# ==================================================
# UPDATE BRANCH
# ==================================================

@branch_bp.route(
    "/<uuid:business_id>/branches/<uuid:branch_id>",
    methods=["PUT"]
)
@permission_required(permissions.BRANCHES_UPDATE)
def update_branch(business_id, branch_id):

    data = request.get_json(silent=True)

    if not isinstance(data, dict):
        return error("A valid JSON request body is required.", 400)

    allowed = {"name", "phone", "address", "manager_membership_id"}
    unsupported = set(data.keys()) - allowed

    if unsupported:
        return error(
            "Unsupported branch fields: "
            + ", ".join(sorted(unsupported)),
            400
        )

    if "manager_membership_id" in data and not permissions.has_permission(
        g.business_role,
        permissions.BRANCHES_ASSIGN_MANAGER
    ):
        return error(
            "Only an owner can assign a branch manager.",
            403
        )

    try:
        values = read_branch_fields(data, partial=True)

    except ValidationError as problem:
        return error(str(problem), 400)

    try:
        branch = find_branch(branch_id)

        if branch is None:
            return error(BRANCH_NOT_FOUND, 404)

        if "name" in values and name_in_use(
            values["name"],
            exclude_branch_id=branch.id
        ):
            return error(DUPLICATE_BRANCH, 409)

        for field, value in values.items():
            setattr(branch, field, value)

        if "manager_membership_id" in data:
            manager_id = data["manager_membership_id"]

            if manager_id in (None, ""):
                branch.manager_user_id = None

            else:
                manager = assignable_manager(manager_id)

                branch.manager_user_id = manager.user_id

                # A manager always has access to the branch they manage.
                ensure_branch_assignment(
                    g.business_id,
                    branch.id,
                    manager.user_id
                )

        db.session.commit()

        return success(
            "Branch updated successfully.",
            branch=serialize_branch(branch)
        )

    except ValidationError as problem:
        db.session.rollback()
        return error(str(problem), 400)

    except IntegrityError:
        db.session.rollback()
        return error(DUPLICATE_BRANCH, 409)

    except Exception:
        db.session.rollback()
        logger.exception("Failed to update branch.")
        return error("Unable to update branch.", 500)

    finally:
        db.session.remove()


# ==================================================
# ACTIVATE OR DEACTIVATE BRANCH
# ==================================================

@branch_bp.route(
    "/<uuid:business_id>/branches/<uuid:branch_id>/status",
    methods=["PATCH"]
)
@permission_required(permissions.BRANCHES_STATUS)
def update_branch_status(business_id, branch_id):

    data = request.get_json(silent=True)

    if not isinstance(data, dict):
        return error("A valid JSON request body is required.", 400)

    try:
        is_active = require_bool(data.get("is_active"), "is_active")

    except ValidationError as problem:
        return error(str(problem), 400)

    try:
        branch = find_branch(branch_id)

        if branch is None:
            return error(BRANCH_NOT_FOUND, 404)

        if branch.is_main and not is_active:
            return error(
                "The main branch cannot be deactivated.",
                409
            )

        branch.is_active = is_active
        db.session.commit()

        return success(
            "Branch activated successfully."
            if is_active
            else "Branch deactivated successfully.",
            branch=serialize_branch(branch)
        )

    except Exception:
        db.session.rollback()
        logger.exception("Failed to change branch status.")
        return error("Unable to update branch status.", 500)

    finally:
        db.session.remove()


# ==================================================
# STAFF ASSIGNED TO A BRANCH
# ==================================================

@branch_bp.route(
    "/<uuid:business_id>/branches/<uuid:branch_id>/staff",
    methods=["GET"]
)
@permission_required(permissions.STAFF_VIEW)
def list_branch_staff(business_id, branch_id):

    try:
        branch = find_branch(branch_id)

        if branch is None:
            return error(BRANCH_NOT_FOUND, 404)

        members = (
            BusinessMember.query
            .join(
                BranchStaff,
                db.and_(
                    BranchStaff.business_id == BusinessMember.business_id,
                    BranchStaff.user_id == BusinessMember.user_id
                )
            )
            .filter(
                BusinessMember.business_id == g.business_id,
                BranchStaff.branch_id == branch.id,
                BranchStaff.is_active.is_(True)
            )
            .order_by(BusinessMember.created_at.asc())
            .all()
        )

        user_ids = [member.user_id for member in members]
        profiles = load_profiles(user_ids)
        emails = resolve_emails(user_ids, profiles)
        assignments = assignments_for_users(g.business_id, user_ids)

        staff = []

        for member in members:
            item = serialize_member(
                member,
                profiles.get(member.user_id),
                emails.get(member.user_id),
                assignments.get(member.user_id, []),
                g.current_user_id
            )

            item["is_branch_manager"] = (
                branch.manager_user_id == member.user_id
            )

            staff.append(item)

        return success(
            branch={"id": str(branch.id), "name": branch.name},
            staff=staff
        )

    except Exception:
        db.session.rollback()
        logger.exception("Failed to list branch staff.")
        return error("Unable to retrieve branch staff.", 500)

    finally:
        db.session.remove()
