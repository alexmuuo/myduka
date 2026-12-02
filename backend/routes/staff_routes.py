"""
Staff management and invitations (Phase 2).

Invitation lifecycle:

    PENDING -> ACCEPTED   the invited person accepts with their token
    PENDING -> REVOKED    an owner / manager withdraws it
    PENDING -> EXPIRED    it passes its expiry time

Security rules enforced here:

* Every endpoint except invitation preview/accept uses permission_required
  (authenticated, active member of THIS business, role grants the action).
* Every query is filtered by g.business_id. Membership, invitation and
  branch ids from the browser are only ever looked up inside the caller's
  business, so another business's records are "not found".
* Only owners change roles. Nobody changes their own role or status.
  Managers can only invite and deactivate cashiers, and only within
  their own branches.
* The last active owner can never be demoted or deactivated.
* Invitation tokens are random, stored only as a SHA-256 hash, compared
  in constant time and never returned by any list or detail endpoint.
"""

import logging
import os

from uuid import uuid4

from flask import Blueprint, request, g
from sqlalchemy.exc import IntegrityError

from extensions import db
import superadmin_platform
from auth import (
    permission_required,
    supabase_auth_required,
    accessible_branch_ids,
)

import permissions
import invitations
import mailer

from models.branch import Branch
from models.branch_staff import BranchStaff
from models.business import Business
from models.business_invitation import (
    BusinessInvitation,
    BusinessInvitationBranch,
    INVITATION_ACCEPTED,
    INVITATION_EXPIRED,
    INVITATION_PENDING,
    INVITATION_REVOKED,
    INVITATION_STATUSES,
)
from models.business_member import BusinessMember

from responses import success, error

from staffing import (
    ScopeViolation,
    assignments_for_users,
    find_user_ids_by_email,
    load_profiles,
    other_active_owner_count,
    replace_branch_assignments,
    resolve_emails,
    serialize_member,
    validate_branches,
)

from validators import (
    ValidationError,
    clean_email,
    parse_uuid_list,
    require_bool,
)


logger = logging.getLogger("myduka.staff")

staff_bp = Blueprint(
    "staff",
    __name__,
    url_prefix="/api/businesses"
)

MEMBER_NOT_FOUND = "Staff member not found."
INVITATION_NOT_FOUND = "Invitation not found."
INVITATION_INVALID = (
    "This invitation is invalid or no longer available."
)
LAST_OWNER_MESSAGE = (
    "A business must always have at least one active owner. "
    "Make another member an owner first, then change this one."
)


# ==================================================
# HELPERS
# ==================================================

def frontend_base_url():
    configured = os.getenv("FRONTEND_URL", "").strip()

    if configured:
        return configured.rstrip("/")

    return request.host_url.rstrip("/")


def expire_stale_invitations(business_id=None):
    """
    Moves pending invitations that are past their expiry to EXPIRED.
    The caller commits.
    """

    query = BusinessInvitation.query.filter(
        BusinessInvitation.status == INVITATION_PENDING,
        BusinessInvitation.expires_at <= invitations.utcnow()
    )

    if business_id is not None:
        query = query.filter(
            BusinessInvitation.business_id == business_id
        )

    return query.update(
        {BusinessInvitation.status: INVITATION_EXPIRED},
        synchronize_session=False
    )


def member_in_scope(target):
    """
    May the caller see/act on this member at all?

    Owners reach every member. Managers only reach members who share one
    of their own branches (and themselves).
    """

    scope = accessible_branch_ids()

    if scope is None or target.user_id == g.current_user_id:
        return True

    if not scope:
        return False

    return db.session.query(BranchStaff.user_id).filter(
        BranchStaff.business_id == g.business_id,
        BranchStaff.user_id == target.user_id,
        BranchStaff.is_active.is_(True),
        BranchStaff.branch_id.in_(scope)
    ).first() is not None


def find_member(membership_id, lock=False):
    """
    Membership by id, only inside the caller's business and scope.
    """

    query = BusinessMember.query.filter_by(
        id=membership_id,
        business_id=g.business_id
    )

    if lock:
        query = query.with_for_update()

    member = query.first()

    if member is None or not member_in_scope(member):
        return None

    return member


def member_actions(target):
    """What the caller may do to this member. The UI follows this."""

    role = g.business_role
    is_self = target.user_id == g.current_user_id

    return {
        "can_change_status": (
            not is_self
            and permissions.has_permission(
                role, permissions.STAFF_STATUS
            )
            and permissions.can_manage_member(role, target.role)
        ),
        "can_change_role": (
            not is_self
            and permissions.has_permission(
                role, permissions.STAFF_ROLE
            )
        ),
        "can_edit_branches": permissions.has_permission(
            role, permissions.STAFF_BRANCHES
        ),
    }


def serialize_members(members):
    user_ids = [member.user_id for member in members]

    profiles = load_profiles(user_ids)
    emails = resolve_emails(user_ids, profiles)
    assignments = assignments_for_users(g.business_id, user_ids)

    scope = accessible_branch_ids()

    result = []

    for member in members:
        branches = assignments.get(member.user_id, [])

        # A manager only sees branch names inside their own scope.
        if scope is not None:
            branches = [
                branch for branch in branches
                if branch["id"] in {str(item) for item in scope}
            ]

        item = serialize_member(
            member,
            profiles.get(member.user_id),
            emails.get(member.user_id),
            branches,
            g.current_user_id
        )

        item["actions"] = member_actions(member)

        result.append(item)

    return result


def serialize_invitations(items):
    branch_ids = {
        link.branch_id
        for item in items
        for link in item.branches
    }

    names = {}

    if branch_ids:
        names = {
            branch.id: branch.name
            for branch in Branch.query.filter(
                Branch.business_id == g.business_id,
                Branch.id.in_(branch_ids)
            ).all()
        }

    inviter_ids = [
        item.invited_by for item in items if item.invited_by
    ]

    profiles = load_profiles(inviter_ids)

    result = []

    for item in items:
        data = item.to_dict()

        data["branches"] = [
            {
                "id": str(link.branch_id),
                "name": names.get(link.branch_id)
            }
            for link in item.branches
        ]

        inviter = profiles.get(item.invited_by)
        data["invited_by_email"] = inviter.email if inviter else None

        result.append(data)

    return result


def invitation_in_scope(invitation):
    """Managers only handle cashier invitations to their own branches."""

    scope = accessible_branch_ids()

    if scope is None:
        return True

    if permissions.normalize_role(
        invitation.role
    ) != permissions.ROLE_CASHIER:
        return False

    return any(link.branch_id in scope for link in invitation.branches)


def invitation_problem(invitation):
    """
    Message and status code for an invitation that can no longer be
    accepted or revoked, or None when it is still pending and valid.
    """

    if invitation.status == INVITATION_ACCEPTED:
        return "This invitation has already been accepted.", 409

    if invitation.status == INVITATION_REVOKED:
        return "This invitation has been revoked.", 410

    if invitation.status == INVITATION_EXPIRED:
        return "This invitation has expired.", 410

    if invitations.is_expired(invitation.expires_at):
        invitation.status = INVITATION_EXPIRED
        return "This invitation has expired.", 410

    return None


def members_response(member):
    return serialize_members([member])[0]


# ==================================================
# LIST STAFF
# ==================================================

@staff_bp.route(
    "/<uuid:business_id>/staff",
    methods=["GET"]
)
@permission_required(permissions.STAFF_VIEW)
def list_staff(business_id):

    try:
        query = BusinessMember.query.filter(
            BusinessMember.business_id == g.business_id
        )

        scope = accessible_branch_ids()

        if scope is not None:
            if not scope:
                return success(staff=[])

            query = query.filter(
                db.exists().where(
                    db.and_(
                        BranchStaff.business_id
                        == BusinessMember.business_id,
                        BranchStaff.user_id == BusinessMember.user_id,
                        BranchStaff.is_active.is_(True),
                        BranchStaff.branch_id.in_(scope)
                    )
                )
            )

        members = query.order_by(
            BusinessMember.created_at.asc()
        ).all()

        return success(staff=serialize_members(members))

    except Exception:
        db.session.rollback()
        logger.exception("Failed to list staff.")
        return error("Unable to retrieve business staff.", 500)

    finally:
        db.session.remove()


# ==================================================
# LIST INVITATIONS
# ==================================================

@staff_bp.route(
    "/<uuid:business_id>/staff/invitations",
    methods=["GET"]
)
@permission_required(permissions.STAFF_INVITATIONS_VIEW)
def list_invitations(business_id):

    status_filter = request.args.get("status", "").strip().lower()

    if status_filter and status_filter not in INVITATION_STATUSES:
        return error("Unknown invitation status.", 400)

    try:
        expire_stale_invitations(g.business_id)
        db.session.commit()

        query = BusinessInvitation.query.filter(
            BusinessInvitation.business_id == g.business_id
        )

        if status_filter:
            query = query.filter(
                BusinessInvitation.status == status_filter
            )

        scope = accessible_branch_ids()

        if scope is not None:
            if not scope:
                return success(invitations=[])

            query = query.filter(
                BusinessInvitation.role == permissions.ROLE_CASHIER,
                BusinessInvitation.branches.any(
                    BusinessInvitationBranch.branch_id.in_(scope)
                )
            )

        items = query.order_by(
            BusinessInvitation.created_at.desc()
        ).limit(200).all()

        return success(invitations=serialize_invitations(items))

    except Exception:
        db.session.rollback()
        logger.exception("Failed to list invitations.")
        return error("Unable to retrieve invitations.", 500)

    finally:
        db.session.remove()


# ==================================================
# CREATE INVITATION
# ==================================================

@staff_bp.route(
    "/<uuid:business_id>/staff/invitations",
    methods=["POST"]
)
@permission_required(permissions.STAFF_INVITE)
def create_invitation(business_id):

    data = request.get_json(silent=True)

    if not isinstance(data, dict):
        return error("A valid JSON request body is required.", 400)

    try:
        email = clean_email(data.get("email"))

        role = str(data.get("role", "")).strip().lower()

        if role not in permissions.INVITABLE_ROLES:
            return error("Role must be manager or cashier.", 400)

        if not permissions.can_invite_role(g.business_role, role):
            return error(
                "You do not have permission to invite this role.",
                403
            )

        branch_ids = parse_uuid_list(
            data.get("branch_ids"),
            "branch_ids"
        )

    except ValidationError as problem:
        return error(str(problem), 400)

    try:
        limit_problem = superadmin_platform.limit_message(
            db.session, business_id, "staff"
        )
    except Exception:
        db.session.rollback()
        limit_problem = None

    if limit_problem:
        return error(limit_problem, 403)

    try:
        branches = validate_branches(
            g.business_id,
            branch_ids,
            scope=accessible_branch_ids()
        )

    except ValidationError as problem:
        return error(str(problem), 400)

    except ScopeViolation:
        return error(
            "You can only invite people to your own branches.",
            403
        )

    try:
        # Free up the "one pending invitation per email" slot of any
        # invitation that has already run out.
        expire_stale_invitations(g.business_id)

        # Duplicate protection 1: the person is already on the staff.
        known_user_ids = find_user_ids_by_email(email)

        if known_user_ids:
            existing = BusinessMember.query.filter(
                BusinessMember.business_id == g.business_id,
                BusinessMember.user_id.in_(known_user_ids)
            ).first()

            if existing and existing.is_active:
                return error(
                    "This person is already an active member "
                    "of the business.",
                    409
                )

            if existing:
                return error(
                    "This person is already on your staff list but "
                    "is deactivated. Reactivate them instead of "
                    "sending a new invitation.",
                    409
                )

        # Duplicate protection 2: a pending invitation already exists.
        pending = BusinessInvitation.query.filter_by(
            business_id=g.business_id,
            email=email,
            status=INVITATION_PENDING
        ).first()

        if pending:
            return error(
                "A pending invitation already exists for this "
                "email address. Revoke it first to send a new one.",
                409
            )

        token = invitations.generate_token()
        expires_at = invitations.utcnow() + invitations.invitation_lifetime()

        invitation = BusinessInvitation(
            id=uuid4(),
            business_id=g.business_id,
            email=email,
            role=role,
            token_hash=invitations.hash_token(token),
            status=INVITATION_PENDING,
            invited_by=g.current_user_id,
            expires_at=expires_at
        )

        for branch in branches:
            invitation.branches.append(
                BusinessInvitationBranch(branch_id=branch.id)
            )

        db.session.add(invitation)
        db.session.commit()

    except IntegrityError:
        # The unique partial index caught a request that raced past the
        # check above.
        db.session.rollback()

        return error(
            "A pending invitation already exists for this "
            "email address.",
            409
        )

    except Exception:
        db.session.rollback()
        logger.exception("Failed to create invitation.")
        return error("Unable to create the invitation.", 500)

    # The invitation is saved. Now try to deliver it. Nothing below may
    # claim a delivery that did not happen.
    try:
        accept_url = invitations.build_accept_url(
            frontend_base_url(),
            g.business_id,
            invitation.id,
            token
        )

        subject, body = invitations.build_invitation_email(
            g.business.name,
            permissions.ROLE_LABELS[role].lower(),
            accept_url,
            invitation.expires_at
        )

        sent, reason = mailer.send_email(email, subject, body)

        response = serialize_invitations([invitation])[0]

        delivery = {"email_sent": sent}

        if sent:
            delivery["message"] = f"Invitation emailed to {email}."

            message = f"Invitation sent to {email}."

        else:
            # The inviter has to pass the link on themselves. It is only
            # returned here, once, and never by any list endpoint.
            delivery["message"] = (
                f"{reason} The invitation was created but no email "
                "was sent. Share the invitation link with "
                f"{email} yourself."
            )
            delivery["accept_url"] = accept_url

            message = (
                "Invitation created, but the email could not be sent."
            )

        return success(
            message,
            201,
            invitation=response,
            delivery=delivery
        )

    except Exception:
        db.session.rollback()
        logger.exception("Invitation was saved but delivery failed.")

        return error(
            "The invitation was created but could not be delivered. "
            "Revoke it and try again.",
            500
        )

    finally:
        db.session.remove()


# ==================================================
# PREVIEW INVITATION (token holder, not yet a member)
# ==================================================

@staff_bp.route(
    "/<uuid:business_id>/staff/invitations/<uuid:invitation_id>/preview",
    methods=["POST"]
)
def preview_invitation(business_id, invitation_id):
    """
    Lets the invited person see which business and email an invitation
    belongs to before signing in. It needs the token, and answers every
    failure with the same message so it cannot be used to probe ids.
    """

    data = request.get_json(silent=True)
    token = data.get("token") if isinstance(data, dict) else None

    try:
        invitation = BusinessInvitation.query.filter_by(
            id=invitation_id,
            business_id=business_id
        ).first()

        if (
            invitation is None
            or not invitations.token_matches(token, invitation.token_hash)
            or invitation.status != INVITATION_PENDING
            or invitations.is_expired(invitation.expires_at)
        ):
            return error(INVITATION_INVALID, 404)

        business = db.session.get(Business, business_id)

        if business is None or not business.is_active:
            return error(INVITATION_INVALID, 404)

        return success(
            invitation={
                "id": str(invitation.id),
                "business_id": str(business.id),
                "business_name": business.name,
                "email": invitation.email,
                "role": invitation.role,
                "expires_at": invitation.expires_at.isoformat()
            }
        )

    except Exception:
        db.session.rollback()
        logger.exception("Failed to preview invitation.")
        return error("Unable to check this invitation.", 500)

    finally:
        db.session.remove()


# ==================================================
# ACCEPT INVITATION
# ==================================================

@staff_bp.route(
    "/<uuid:business_id>/staff/invitations/<uuid:invitation_id>/accept",
    methods=["POST"]
)
@supabase_auth_required
def accept_invitation(business_id, invitation_id):
    """
    The invited person accepts. They are signed in but not yet a member,
    so this uses plain authentication and then proves three things:

      * they hold the secret token,
      * their verified account email is the invited email,
      * the invitation is still pending and unexpired.
    """

    data = request.get_json(silent=True)
    token = data.get("token") if isinstance(data, dict) else None

    try:
        # Row lock: two simultaneous accepts cannot both succeed.
        invitation = BusinessInvitation.query.filter_by(
            id=invitation_id,
            business_id=business_id
        ).with_for_update().first()

        if invitation is None or not invitations.token_matches(
            token,
            invitation.token_hash
        ):
            return error(INVITATION_INVALID, 404)

        problem = invitation_problem(invitation)

        if problem:
            db.session.commit()
            return error(*problem)

        user = g.current_user if isinstance(g.current_user, dict) else {}

        account_email = str(user.get("email") or "").strip().lower()

        if not account_email or account_email != invitation.email:
            return error(
                "This invitation was sent to a different email "
                "address. Sign in with the invited email address.",
                403
            )

        if not (
            user.get("email_confirmed_at")
            or user.get("confirmed_at")
        ):
            return error(
                "Confirm your email address before accepting "
                "this invitation.",
                403
            )

        business = db.session.get(Business, business_id)

        if business is None or not business.is_active:
            return error(INVITATION_INVALID, 404)

        branch_ids = [link.branch_id for link in invitation.branches]

        usable = Branch.query.filter(
            Branch.business_id == business_id,
            Branch.id.in_(branch_ids),
            Branch.is_active.is_(True)
        ).all() if branch_ids else []

        if not usable:
            return error(
                "The branches in this invitation are no longer "
                "available. Ask for a new invitation.",
                409
            )

        membership = BusinessMember.query.filter_by(
            business_id=business_id,
            user_id=g.current_user_id
        ).with_for_update().first()

        if membership is None:
            membership = BusinessMember(
                business_id=business_id,
                user_id=g.current_user_id,
                role=invitation.role,
                is_active=True
            )

            db.session.add(membership)

        elif membership.is_active:
            return error(
                "You are already a member of this business.",
                409
            )

        elif permissions.normalize_role(
            membership.role
        ) == permissions.ROLE_OWNER:
            return error(
                "Your existing owner account must be reactivated "
                "by another owner.",
                409
            )

        else:
            membership.role = invitation.role
            membership.is_active = True

        db.session.flush()

        replace_branch_assignments(
            business_id,
            g.current_user_id,
            [branch.id for branch in usable]
        )

        invitation.status = INVITATION_ACCEPTED
        invitation.accepted_by = g.current_user_id
        invitation.accepted_at = invitations.utcnow()

        db.session.commit()

        return success(
            "Invitation accepted. Welcome to the team.",
            membership={
                "id": str(membership.id),
                "business_id": str(business.id),
                "business_name": business.name,
                "business_slug": business.slug,
                "role": membership.role
            }
        )

    except IntegrityError:
        db.session.rollback()

        return error(
            "You are already a member of this business.",
            409
        )

    except Exception:
        db.session.rollback()
        logger.exception("Failed to accept invitation.")
        return error("Unable to accept the invitation.", 500)

    finally:
        db.session.remove()


# ==================================================
# REVOKE INVITATION
# ==================================================

@staff_bp.route(
    "/<uuid:business_id>/staff/invitations/<uuid:invitation_id>/revoke",
    methods=["POST"]
)
@permission_required(permissions.STAFF_INVITATIONS_REVOKE)
def revoke_invitation(business_id, invitation_id):

    try:
        invitation = BusinessInvitation.query.filter_by(
            id=invitation_id,
            business_id=g.business_id
        ).with_for_update().first()

        if invitation is None or not invitation_in_scope(invitation):
            return error(INVITATION_NOT_FOUND, 404)

        problem = invitation_problem(invitation)

        if problem:
            db.session.commit()
            return error(*problem)

        invitation.status = INVITATION_REVOKED
        invitation.revoked_by = g.current_user_id
        invitation.revoked_at = invitations.utcnow()

        db.session.commit()

        return success(
            "Invitation revoked.",
            invitation=serialize_invitations([invitation])[0]
        )

    except Exception:
        db.session.rollback()
        logger.exception("Failed to revoke invitation.")
        return error("Unable to revoke the invitation.", 500)

    finally:
        db.session.remove()


# ==================================================
# ACTIVATE OR DEACTIVATE A STAFF MEMBER
# ==================================================

@staff_bp.route(
    "/<uuid:business_id>/staff/<uuid:membership_id>/status",
    methods=["PATCH"]
)
@permission_required(permissions.STAFF_STATUS)
def update_staff_status(business_id, membership_id):

    data = request.get_json(silent=True)

    if not isinstance(data, dict):
        return error("A valid JSON request body is required.", 400)

    try:
        is_active = require_bool(data.get("is_active"), "is_active")

    except ValidationError as problem:
        return error(str(problem), 400)

    try:
        target = find_member(membership_id, lock=True)

        if target is None:
            return error(MEMBER_NOT_FOUND, 404)

        if target.user_id == g.current_user_id:
            return error(
                "You cannot change your own account status.",
                403
            )

        if not permissions.can_manage_member(
            g.business_role,
            target.role
        ):
            return error(
                "You do not have permission to manage this "
                "staff member.",
                403
            )

        if target.is_active != is_active:

            if permissions.violates_last_owner_rule(
                target.role,
                target.is_active,
                target.role,
                is_active,
                other_active_owner_count(g.business_id, target.id)
            ):
                db.session.rollback()
                return error(LAST_OWNER_MESSAGE, 409)

            target.is_active = is_active
            db.session.commit()

        return success(
            "Staff account activated successfully."
            if is_active
            else "Staff account deactivated successfully.",
            staff=members_response(target)
        )

    except Exception:
        db.session.rollback()
        logger.exception("Failed to change staff status.")
        return error("Unable to update staff account status.", 500)

    finally:
        db.session.remove()


# ==================================================
# CHANGE A STAFF MEMBER'S ROLE
# ==================================================

@staff_bp.route(
    "/<uuid:business_id>/staff/<uuid:membership_id>/role",
    methods=["PATCH"]
)
@permission_required(permissions.STAFF_ROLE)
def update_staff_role(business_id, membership_id):

    data = request.get_json(silent=True)

    if not isinstance(data, dict):
        return error("A valid JSON request body is required.", 400)

    new_role = str(data.get("role", "")).strip().lower()

    if not permissions.can_assign_role(g.business_role, new_role):
        if new_role in permissions.ASSIGNABLE_ROLES:
            return error(
                "Only an owner can change a staff role.",
                403
            )

        return error(
            "Role must be owner, manager or cashier.",
            400
        )

    try:
        branch_ids = (
            parse_uuid_list(data.get("branch_ids"), "branch_ids")
            if "branch_ids" in data else None
        )

    except ValidationError as problem:
        return error(str(problem), 400)

    try:
        target = find_member(membership_id, lock=True)

        if target is None:
            return error(MEMBER_NOT_FOUND, 404)

        if target.user_id == g.current_user_id:
            return error(
                "You cannot change your own role. Ask another "
                "owner to do it.",
                403
            )

        if permissions.violates_last_owner_rule(
            target.role,
            target.is_active,
            new_role,
            target.is_active,
            other_active_owner_count(g.business_id, target.id)
        ):
            db.session.rollback()
            return error(LAST_OWNER_MESSAGE, 409)

        if new_role != permissions.ROLE_OWNER:

            if branch_ids is not None:
                validate_branches(g.business_id, branch_ids)

                replace_branch_assignments(
                    g.business_id,
                    target.user_id,
                    branch_ids
                )

            elif not assignments_for_users(
                g.business_id,
                [target.user_id]
            ).get(target.user_id):
                return error(
                    "Assign at least one branch to this staff member.",
                    400
                )

        target.role = new_role
        db.session.commit()

        return success(
            "Staff role updated successfully.",
            staff=members_response(target)
        )

    except ValidationError as problem:
        db.session.rollback()
        return error(str(problem), 400)

    except Exception:
        db.session.rollback()
        logger.exception("Failed to change staff role.")
        return error("Unable to update the staff role.", 500)

    finally:
        db.session.remove()


# ==================================================
# CHANGE A STAFF MEMBER'S BRANCH ASSIGNMENTS
# ==================================================

@staff_bp.route(
    "/<uuid:business_id>/staff/<uuid:membership_id>/branches",
    methods=["PUT"]
)
@permission_required(permissions.STAFF_BRANCHES)
def update_staff_branches(business_id, membership_id):

    data = request.get_json(silent=True)

    if not isinstance(data, dict):
        return error("A valid JSON request body is required.", 400)

    try:
        target = find_member(membership_id, lock=True)

        if target is None:
            return error(MEMBER_NOT_FOUND, 404)

        owner_target = permissions.normalize_role(
            target.role
        ) == permissions.ROLE_OWNER

        branch_ids = parse_uuid_list(
            data.get("branch_ids"),
            "branch_ids",
            allow_empty=owner_target
        )

        if branch_ids:
            validate_branches(g.business_id, branch_ids)

        replace_branch_assignments(
            g.business_id,
            target.user_id,
            branch_ids
        )

        db.session.commit()

        return success(
            "Branch access updated successfully.",
            staff=members_response(target)
        )

    except ValidationError as problem:
        db.session.rollback()
        return error(str(problem), 400)

    except Exception:
        db.session.rollback()
        logger.exception("Failed to update staff branches.")
        return error("Unable to update branch access.", 500)

    finally:
        db.session.remove()
