"""
Request-level tests of the authorization decorators with a real Flask
app. SQLAlchemy and the database models are replaced by small fakes
(they are not installed in every environment), and the Supabase token
check is patched, so these tests exercise the decision logic of
auth.permission_required: 401 / 400 / 403 / 404 and tenant matching.
They do NOT test real database queries.
"""
import importlib
import sys
import types
import uuid

import pytest

flask = pytest.importorskip("flask")

BIZ_A = uuid.uuid4()
BIZ_B = uuid.uuid4()
USER = uuid.uuid4()


class FakeMember:
    def __init__(self, business_id, role, active=True):
        self.business_id = business_id
        self.role = role
        self.is_active = active


class FakeBusiness:
    def __init__(self, business_id, active=True):
        self.id = business_id
        self.is_active = active


class FakeQuery:
    def __init__(self, members):
        self.members = members

    def filter_by(self, **kw):
        self.kw = kw
        return self

    def first(self):
        for m in self.members:
            if (m.business_id == self.kw["business_id"]
                    and m.is_active == self.kw.get("is_active", True)):
                return m
        return None


@pytest.fixture
def env(monkeypatch):
    state = {"members": [], "businesses": {}}

    def stub(name, **attrs):
        mod = types.ModuleType(name)
        mod.__dict__.update(attrs)
        monkeypatch.setitem(sys.modules, name, mod)
        return mod

    class SQLAlchemyError(Exception):
        pass

    stub("sqlalchemy")
    stub("sqlalchemy.exc", SQLAlchemyError=SQLAlchemyError)

    session = types.SimpleNamespace(
        get=lambda model, pk: state["businesses"].get(pk),
        rollback=lambda: None,
    )
    stub("extensions", db=types.SimpleNamespace(session=session))

    class BusinessMember:
        class query:
            @staticmethod
            def filter_by(**kw):
                return FakeQuery(state["members"]).filter_by(**kw)

    stub("models")
    stub("models.business", Business=FakeBusiness)
    stub("models.business_member", BusinessMember=BusinessMember)
    stub("models.platform_admin", PlatformAdmin=object)
    stub("models.branch_staff", BranchStaff=object)

    monkeypatch.delitem(sys.modules, "auth", raising=False)
    auth = importlib.import_module("auth")
    permissions = importlib.import_module("permissions")

    monkeypatch.setattr(
        auth, "verify_supabase_token",
        lambda token: {"id": str(USER)} if token == "good" else None,
    )

    app = flask.Flask(__name__)

    @app.route("/b/<uuid:business_id>/branches", methods=["POST"])
    @auth.permission_required(permissions.BRANCHES_CREATE)
    def create(business_id):
        return flask.jsonify(role=flask.g.business_role), 200

    @app.route("/b/<uuid:business_id>/branches", methods=["GET"])
    @auth.permission_required(permissions.BRANCHES_VIEW)
    def view(business_id):
        return flask.jsonify(ok=True), 200

    state["client"] = app.test_client()
    state["auth"] = auth
    yield state
    monkeypatch.delitem(sys.modules, "auth", raising=False)


def call(state, method, biz, header=None, token="good"):
    headers = {}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    if header is not None:
        headers["X-Business-ID"] = str(header)
    return getattr(state["client"], method)(f"/b/{biz}/branches", headers=headers)


def setup_member(state, role, biz=BIZ_A, business_active=True):
    state["members"].append(FakeMember(biz, role))
    state["businesses"][biz] = FakeBusiness(biz, business_active)


def test_no_token_is_401(env):
    setup_member(env, "owner")
    assert call(env, "get", BIZ_A, BIZ_A, token=None).status_code == 401


def test_bad_token_is_401(env):
    setup_member(env, "owner")
    assert call(env, "get", BIZ_A, BIZ_A, token="bad").status_code == 401


def test_missing_business_header_is_400(env):
    setup_member(env, "owner")
    assert call(env, "get", BIZ_A, None).status_code == 400


def test_owner_allowed(env):
    setup_member(env, "owner")
    r = call(env, "post", BIZ_A, BIZ_A)
    assert r.status_code == 200 and r.get_json()["role"] == "owner"


def test_cashier_cannot_create_branch_but_can_view(env):
    setup_member(env, "cashier")
    assert call(env, "post", BIZ_A, BIZ_A).status_code == 403
    assert call(env, "get", BIZ_A, BIZ_A).status_code == 200


def test_manager_cannot_create_branch(env):
    setup_member(env, "manager")
    assert call(env, "post", BIZ_A, BIZ_A).status_code == 403


def test_non_member_of_other_business_is_403(env):
    setup_member(env, "owner", BIZ_A)
    env["businesses"][BIZ_B] = FakeBusiness(BIZ_B)
    assert call(env, "get", BIZ_B, BIZ_B).status_code == 403


def test_url_business_must_match_header_business(env):
    # Owner of A sends A's header but targets B in the URL.
    setup_member(env, "owner", BIZ_A)
    env["businesses"][BIZ_B] = FakeBusiness(BIZ_B)
    assert call(env, "post", BIZ_B, BIZ_A).status_code == 403


def test_inactive_membership_is_403(env):
    env["members"].append(FakeMember(BIZ_A, "owner", active=False))
    env["businesses"][BIZ_A] = FakeBusiness(BIZ_A)
    assert call(env, "get", BIZ_A, BIZ_A).status_code == 403


def test_suspended_business_blocks_writes(env):
    setup_member(env, "owner", business_active=False)
    assert call(env, "post", BIZ_A, BIZ_A).status_code == 403


def test_unknown_role_has_no_access(env):
    setup_member(env, "superhero")
    assert call(env, "get", BIZ_A, BIZ_A).status_code == 403


def test_permissions_for_role_lists_what_each_role_holds(env):
    auth = env["auth"]

    owner = auth.permissions_for_role("owner")
    manager = auth.permissions_for_role("manager")
    cashier = auth.permissions_for_role("cashier")

    # Sorted, so the UI gets a stable list.
    assert owner == sorted(owner)

    # Owners hold everything a manager does, and more.
    assert set(manager) < set(owner)
    assert "branches.create" in owner
    assert "branches.create" not in manager

    # A cashier can sell but cannot manage staff or settings.
    assert "sales.create" in cashier
    assert "staff.view" not in cashier
    assert "settings.view" not in cashier


def test_permissions_for_an_unknown_role_is_empty(env):
    assert env["auth"].permissions_for_role("stranger") == []
