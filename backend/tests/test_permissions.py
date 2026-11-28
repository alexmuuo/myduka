import permissions as p


def test_owner_has_every_permission():
    assert p.permissions_for("owner") == p.ALL_PERMISSIONS


def test_cashier_is_restricted_to_pos_work():
    perms = p.permissions_for("cashier")
    assert p.POS_USE in perms
    for forbidden in (
        p.SETTINGS_VIEW, p.SETTINGS_UPDATE, p.BUSINESS_UPDATE,
        p.BRANCHES_CREATE, p.BRANCHES_UPDATE, p.BRANCHES_STATUS,
        p.STAFF_VIEW, p.STAFF_INVITE, p.STAFF_STATUS, p.STAFF_ROLE,
    ):
        assert forbidden not in perms


def test_manager_cannot_do_owner_only_things():
    perms = p.permissions_for("manager")
    for forbidden in (
        p.BUSINESS_UPDATE, p.SETTINGS_UPDATE, p.BRANCHES_CREATE,
        p.BRANCHES_STATUS, p.BRANCHES_ASSIGN_MANAGER,
        p.STAFF_ROLE, p.STAFF_BRANCHES,
    ):
        assert forbidden not in perms
    assert p.STAFF_INVITE in perms


def test_legacy_admin_behaves_as_manager():
    assert p.permissions_for("admin") == p.permissions_for("manager")


def test_unknown_or_bad_roles_get_nothing():
    for bad in (None, "", "superuser", 5, "OWNER ".strip() + "x"):
        assert p.permissions_for(bad) == frozenset()
        assert not p.has_permission(bad, p.BUSINESS_VIEW)


def test_role_is_case_and_space_insensitive():
    assert p.normalize_role("  Owner ") == "owner"


def test_invitable_roles():
    assert p.invitable_roles_for("owner") == ("manager", "cashier")
    assert p.invitable_roles_for("manager") == ("cashier",)
    assert p.invitable_roles_for("cashier") == ()
    assert not p.can_invite_role("owner", "owner")      # never by invitation
    assert not p.can_invite_role("manager", "manager")  # no peer promotion
    assert p.can_invite_role("manager", "cashier")


def test_only_owner_assigns_roles():
    assert p.can_assign_role("owner", "manager")
    assert not p.can_assign_role("manager", "cashier")
    assert not p.can_assign_role("cashier", "owner")
    assert not p.can_assign_role("owner", "admin")       # legacy not assignable
    assert not p.can_assign_role("owner", "superuser")


def test_manager_manages_only_cashiers():
    assert p.can_manage_member("manager", "cashier")
    assert not p.can_manage_member("manager", "manager")
    assert not p.can_manage_member("manager", "owner")
    assert not p.can_manage_member("cashier", "cashier")
    assert p.can_manage_member("owner", "owner")


def test_branch_scope():
    assert not p.is_branch_scoped("owner")
    assert p.is_branch_scoped("manager")
    assert p.is_branch_scoped("cashier")
    assert p.is_branch_scoped("nonsense")


def test_last_owner_rule():
    # sole owner demoted / deactivated -> violation
    assert p.violates_last_owner_rule("owner", True, "manager", True, 0)
    assert p.violates_last_owner_rule("owner", True, "owner", False, 0)
    # another owner exists -> fine
    assert not p.violates_last_owner_rule("owner", True, "manager", True, 1)
    # unchanged owner, or a non-owner, never violates
    assert not p.violates_last_owner_rule("owner", True, "owner", True, 0)
    assert not p.violates_last_owner_rule("manager", True, "cashier", True, 0)
    # reactivating an inactive owner is not removal
    assert not p.violates_last_owner_rule("owner", False, "owner", True, 0)


def test_role_matrix_lists_assignable_roles_only():
    roles = [r["role"] for r in p.role_matrix()]
    assert roles == ["owner", "manager", "cashier"]
