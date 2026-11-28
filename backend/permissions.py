"""
MyDuka role and permission policy.

This module is the single source of truth for what each business role
may do. It is deliberately plain Python (no Flask, no SQLAlchemy) so the
policy can be unit tested on its own. The Flask decorators that enforce
it on every request live in auth.py (permission_required).

Roles
-----
OWNER    Full control of the business.
MANAGER  Day to day management of the branches they are assigned to.
CASHIER  Point-of-sale work in the branches they are assigned to.

"admin" is a legacy Phase 1 role. It is still accepted in the database
but it is no longer assignable. It receives exactly the MANAGER
permissions.
"""

# ============================================================
# ROLES
# ============================================================

ROLE_OWNER = "owner"
ROLE_ADMIN = "admin"  # legacy, behaves as manager
ROLE_MANAGER = "manager"
ROLE_CASHIER = "cashier"

# Roles that may be stored on a membership.
VALID_ROLES = frozenset({
    ROLE_OWNER,
    ROLE_ADMIN,
    ROLE_MANAGER,
    ROLE_CASHIER,
})

# Roles that can be given to someone through the API.
ASSIGNABLE_ROLES = (
    ROLE_OWNER,
    ROLE_MANAGER,
    ROLE_CASHIER,
)

# Roles that an invitation can carry. Ownership is never granted by
# invitation: an existing owner promotes an existing member instead.
INVITABLE_ROLES = (
    ROLE_MANAGER,
    ROLE_CASHIER,
)

ROLE_LABELS = {
    ROLE_OWNER: "Owner",
    ROLE_MANAGER: "Manager",
    ROLE_CASHIER: "Cashier",
}


# ============================================================
# PERMISSIONS
# ============================================================

BUSINESS_VIEW = "business.view"
BUSINESS_UPDATE = "business.update"

SETTINGS_VIEW = "settings.view"
SETTINGS_UPDATE = "settings.update"

BRANCHES_VIEW = "branches.view"
BRANCHES_CREATE = "branches.create"
BRANCHES_UPDATE = "branches.update"
BRANCHES_STATUS = "branches.status"
BRANCHES_ASSIGN_MANAGER = "branches.assign_manager"

STAFF_VIEW = "staff.view"
STAFF_INVITE = "staff.invite"
STAFF_INVITATIONS_VIEW = "staff.invitations.view"
STAFF_INVITATIONS_REVOKE = "staff.invitations.revoke"
STAFF_STATUS = "staff.status"
STAFF_ROLE = "staff.role"
STAFF_BRANCHES = "staff.branches"

POS_USE = "pos.use"

ALL_PERMISSIONS = frozenset({
    BUSINESS_VIEW,
    BUSINESS_UPDATE,
    SETTINGS_VIEW,
    SETTINGS_UPDATE,
    BRANCHES_VIEW,
    BRANCHES_CREATE,
    BRANCHES_UPDATE,
    BRANCHES_STATUS,
    BRANCHES_ASSIGN_MANAGER,
    STAFF_VIEW,
    STAFF_INVITE,
    STAFF_INVITATIONS_VIEW,
    STAFF_INVITATIONS_REVOKE,
    STAFF_STATUS,
    STAFF_ROLE,
    STAFF_BRANCHES,
    POS_USE,
})

_MANAGER_PERMISSIONS = frozenset({
    BUSINESS_VIEW,
    SETTINGS_VIEW,
    BRANCHES_VIEW,
    BRANCHES_UPDATE,
    STAFF_VIEW,
    STAFF_INVITE,
    STAFF_INVITATIONS_VIEW,
    STAFF_INVITATIONS_REVOKE,
    STAFF_STATUS,
    POS_USE,
})

_CASHIER_PERMISSIONS = frozenset({
    BUSINESS_VIEW,
    BRANCHES_VIEW,
    POS_USE,
})

ROLE_PERMISSIONS = {
    ROLE_OWNER: ALL_PERMISSIONS,
    ROLE_MANAGER: _MANAGER_PERMISSIONS,
    ROLE_CASHIER: _CASHIER_PERMISSIONS,
}


# ============================================================
# ROLE HELPERS
# ============================================================

def normalize_role(role):
    """
    Returns the effective role used for permission decisions.

    Unknown values return None, which has no permissions at all.
    The legacy "admin" role is treated as "manager".
    """

    if not isinstance(role, str):
        return None

    role = role.strip().lower()

    if role == ROLE_ADMIN:
        return ROLE_MANAGER

    if role in ROLE_PERMISSIONS:
        return role

    return None


def permissions_for(role):
    """Permissions granted to a role, as a frozenset."""

    effective = normalize_role(role)

    if effective is None:
        return frozenset()

    return ROLE_PERMISSIONS[effective]


def has_permission(role, permission):
    return permission in permissions_for(role)


def is_branch_scoped(role):
    """
    True when the role only reaches the branches it is assigned to.

    Owners reach every branch of their business.
    """

    return normalize_role(role) != ROLE_OWNER


# ============================================================
# ROLE ASSIGNMENT RULES
# ============================================================

def invitable_roles_for(actor_role):
    """Roles the actor may put on a new invitation."""

    effective = normalize_role(actor_role)

    if effective == ROLE_OWNER:
        return INVITABLE_ROLES

    if effective == ROLE_MANAGER:
        return (ROLE_CASHIER,)

    return ()


def can_invite_role(actor_role, role):
    return (
        isinstance(role, str)
        and role.strip().lower() in invitable_roles_for(actor_role)
    )


def can_assign_role(actor_role, new_role):
    """
    Only an owner can change anyone's role, and only to a role the API
    can assign. Nobody can change their own role (the routes enforce
    that separately because it needs the target's identity).
    """

    return (
        normalize_role(actor_role) == ROLE_OWNER
        and isinstance(new_role, str)
        and new_role.strip().lower() in ASSIGNABLE_ROLES
    )


def can_manage_member(actor_role, target_role):
    """
    May the actor activate or deactivate a member with target_role?

    Owners can manage every member. Managers can only manage cashiers.
    """

    actor = normalize_role(actor_role)
    target = normalize_role(target_role)

    if actor == ROLE_OWNER:
        return target is not None

    if actor == ROLE_MANAGER:
        return target == ROLE_CASHIER

    return False


# ============================================================
# OWNERSHIP SAFETY
# ============================================================

def removes_ownership(
    current_role,
    current_is_active,
    new_role,
    new_is_active
):
    """
    True when a change takes an active owner out of the owner group
    (demotion or deactivation).
    """

    was_active_owner = (
        normalize_role(current_role) == ROLE_OWNER
        and bool(current_is_active)
    )

    still_active_owner = (
        normalize_role(new_role) == ROLE_OWNER
        and bool(new_is_active)
    )

    return was_active_owner and not still_active_owner


def violates_last_owner_rule(
    current_role,
    current_is_active,
    new_role,
    new_is_active,
    other_active_owner_count
):
    """
    True when the change would leave the business without an active
    owner. other_active_owner_count excludes the member being changed.
    """

    return (
        removes_ownership(
            current_role,
            current_is_active,
            new_role,
            new_is_active
        )
        and other_active_owner_count < 1
    )


# ============================================================
# DESCRIPTIONS FOR THE API
# ============================================================

def describe_role(role):
    effective = normalize_role(role)

    return {
        "role": role,
        "effective_role": effective,
        "permissions": sorted(permissions_for(role)),
    }


def role_matrix():
    """Every assignable role with its permissions, for the UI."""

    return [
        {
            "role": role,
            "label": ROLE_LABELS[role],
            "permissions": sorted(ROLE_PERMISSIONS[role]),
            "invitable": role in INVITABLE_ROLES,
        }
        for role in ASSIGNABLE_ROLES
    ]
