from flask import Blueprint, jsonify, g, request
from sqlalchemy import desc

from extensions import db
from auth import platform_admin_required
import logging
import superadmin_analytics
import superadmin_business_detail
import superadmin_businesses
import superadmin_directory
import superadmin_notifications
import superadmin_platform
import support
from routes.storefront_routes import _json_safe

from models.business import Business
from models.user import Profile
from models.business_member import BusinessMember
from models.platform_admin import PlatformAdmin


superadmin_bp = Blueprint(
    "superadmin",
    __name__,
    url_prefix="/api/superadmin"
)


# ============================================================
# SUPER ADMIN PROFILE
# ============================================================

@superadmin_bp.route("/me", methods=["GET"])
@platform_admin_required
def superadmin_me():

    return jsonify({
        "status": "success",
        "is_superadmin": True,

        "admin": {
            "id": str(g.platform_admin.id),
            "user_id": str(g.platform_admin.user_id),
            "is_active": g.platform_admin.is_active
        },

        "user": {
            "id": str(g.current_user_id),
            "email": g.current_user.get("email"),
            "full_name": (
                g.current_user.get("user_metadata", {}).get("full_name")
            )
        }
    }), 200


# ============================================================
# PLATFORM DASHBOARD OVERVIEW
# ============================================================

@superadmin_bp.route("/dashboard", methods=["GET"])
@platform_admin_required
def superadmin_dashboard():

    try:

        total_businesses = Business.query.count()

        active_businesses = Business.query.filter_by(
            is_active=True
        ).count()

        inactive_businesses = Business.query.filter_by(
            is_active=False
        ).count()

        total_users = Profile.query.count()

        total_memberships = BusinessMember.query.filter_by(
            is_active=True
        ).count()

        recent_businesses = (
            Business.query
            .order_by(desc(Business.created_at))
            .limit(10)
            .all()
        )

        recent_list = [
            {
                "id": str(business.id),
                "name": business.name,
                "slug": business.slug,
                "email": business.email,
                "phone": business.phone,
                "is_active": business.is_active,
                "created_at": (
                    business.created_at.isoformat()
                    if business.created_at else None
                )
            }
            for business in recent_businesses
        ]

        total_platform_admins = PlatformAdmin.query.filter_by(
            is_active=True
        ).count()

        return jsonify({
            "status": "success",

            "statistics": {
                "total_businesses": total_businesses,
                "active_businesses": active_businesses,
                "inactive_businesses": inactive_businesses,
                "total_users": total_users,
                "total_memberships": total_memberships,
                "total_platform_admins": total_platform_admins
            },

            "recent_businesses": recent_list

        }), 200

    except Exception:

        db.session.rollback()

        return jsonify({
            "status": "error",
            "message": "Unable to load platform dashboard."
        }), 500


# ============================================================
# PLATFORM ANALYTICS (real numbers, see superadmin_analytics.py)
# ============================================================

@superadmin_bp.route("/analytics", methods=["GET"])
@platform_admin_required
def superadmin_analytics_overview():

    try:

        payload = superadmin_analytics.fetch_analytics(
            db.session,
            request.args.get("months")
        )

        response = jsonify(_json_safe({"status": "success", **payload}))
        response.headers["Cache-Control"] = "no-store"

        return response, 200

    except Exception:

        db.session.rollback()
        logging.getLogger("myduka.superadmin").exception(
            "Platform analytics failed."
        )

        return jsonify({
            "status": "error",
            "message": "Unable to load platform analytics."
        }), 500


# ============================================================
# BUSINESSES: LIST, SUSPEND, REACTIVATE
# ============================================================

@superadmin_bp.route("/businesses", methods=["GET"])
@platform_admin_required
def superadmin_list_businesses():

    try:

        payload = superadmin_businesses.list_businesses(
            db.session,
            search=request.args.get("search"),
            status=request.args.get("status"),
            page=request.args.get("page"),
            per_page=request.args.get("per_page"),
        )

        response = jsonify(_json_safe({"status": "success", **payload}))
        response.headers["Cache-Control"] = "no-store"

        return response, 200

    except Exception:

        db.session.rollback()
        logging.getLogger("myduka.superadmin").exception(
            "Business list failed."
        )

        return jsonify({
            "status": "error",
            "message": "Unable to load businesses."
        }), 500


@superadmin_bp.route("/businesses/<uuid:business_id>", methods=["GET"])
@platform_admin_required
def superadmin_business_detail_view(business_id):

    try:

        payload = superadmin_business_detail.fetch_business_detail(
            db.session,
            business_id
        )

        if payload is None:
            return jsonify({
                "status": "error",
                "message": "Business not found."
            }), 404

        response = jsonify(_json_safe({"status": "success", **payload}))
        response.headers["Cache-Control"] = "no-store"

        return response, 200

    except Exception:

        db.session.rollback()
        logging.getLogger("myduka.superadmin").exception(
            "Business detail failed for %s.", business_id
        )

        return jsonify({
            "status": "error",
            "message": "Unable to load this business."
        }), 500


@superadmin_bp.route("/businesses/<uuid:business_id>", methods=["PATCH"])
@platform_admin_required
def superadmin_update_business(business_id):

    data = request.get_json(silent=True)

    if (
        not isinstance(data, dict)
        or not isinstance(data.get("is_active"), bool)
    ):
        return jsonify({
            "status": "error",
            "message": "Send is_active as true or false."
        }), 400

    try:

        business, changed = superadmin_businesses.set_business_active(
            db.session,
            business_id,
            data["is_active"],
            g.current_user_id,
        )

        if business is None:
            db.session.rollback()
            return jsonify({
                "status": "error",
                "message": "Business not found."
            }), 404

        db.session.commit()

        return jsonify(_json_safe({
            "status": "success",
            "changed": changed,
            "business": {
                "id": business["id"],
                "name": business["name"],
                "is_active": business["is_active"],
            }
        })), 200

    except Exception:

        db.session.rollback()
        logging.getLogger("myduka.superadmin").exception(
            "Business status change failed for %s.", business_id
        )

        return jsonify({
            "status": "error",
            "message": "Unable to update the business."
        }), 500


# ============================================================
# DIRECTORIES: USERS, SUBSCRIPTIONS, AUDIT LOGS (read-only)
# ============================================================

def _directory_response(label, loader, **kwargs):

    try:

        payload = loader(db.session, **kwargs)

        response = jsonify(_json_safe({"status": "success", **payload}))
        response.headers["Cache-Control"] = "no-store"

        return response, 200

    except Exception:

        db.session.rollback()
        logging.getLogger("myduka.superadmin").exception(
            "%s failed.", label
        )

        return jsonify({
            "status": "error",
            "message": f"Unable to load {label.lower()}."
        }), 500


@superadmin_bp.route("/users", methods=["GET"])
@platform_admin_required
def superadmin_list_users():

    return _directory_response(
        "Users",
        superadmin_directory.list_users,
        search=request.args.get("search"),
        page=request.args.get("page"),
        per_page=request.args.get("per_page"),
    )


@superadmin_bp.route("/subscriptions", methods=["GET"])
@platform_admin_required
def superadmin_list_subscriptions():

    return _directory_response(
        "Subscriptions",
        superadmin_directory.list_subscriptions,
        search=request.args.get("search"),
        status=request.args.get("status"),
        plan=request.args.get("plan"),
        page=request.args.get("page"),
        per_page=request.args.get("per_page"),
    )


@superadmin_bp.route("/audit-logs", methods=["GET"])
@platform_admin_required
def superadmin_list_audit_logs():

    return _directory_response(
        "Audit logs",
        superadmin_directory.list_audit_logs,
        search=request.args.get("search"),
        action=request.args.get("action"),
        page=request.args.get("page"),
        per_page=request.args.get("per_page"),
    )


# ============================================================
# PLANS, PLATFORM SETTINGS AND SUBSCRIPTION CHANGES
# ============================================================

def _failed(label, business_id=None):
    db.session.rollback()
    logging.getLogger("myduka.superadmin").exception("%s failed.", label)
    return jsonify({
        "status": "error",
        "message": f"Unable to {label.lower()}."
    }), 500


def _bad(message, status=400):
    return jsonify({"status": "error", "message": message}), status


@superadmin_bp.route("/plans", methods=["GET"])
@platform_admin_required
def superadmin_list_plans():

    try:
        payload = superadmin_platform.list_plans(db.session)
        response = jsonify(_json_safe({"status": "success", **payload}))
        response.headers["Cache-Control"] = "no-store"
        return response, 200
    except Exception:
        return _failed("Load plans")


@superadmin_bp.route("/plans", methods=["POST"])
@platform_admin_required
def superadmin_create_plan():

    fields, err = superadmin_platform.parse_plan(request.get_json(silent=True), True)

    if err:
        return _bad(err)

    try:
        code, err = superadmin_platform.create_plan(db.session, fields, g.current_user_id)

        if err:
            db.session.rollback()
            return _bad(err, 409)

        db.session.commit()
        return jsonify({"status": "success", "code": code}), 201
    except Exception:
        return _failed("Create the plan")


@superadmin_bp.route("/plans/<code>", methods=["PATCH"])
@platform_admin_required
def superadmin_update_plan(code):

    fields, err = superadmin_platform.parse_plan(request.get_json(silent=True), False)

    if err:
        return _bad(err)

    try:
        found, err = superadmin_platform.update_plan(
            db.session, code.lower(), fields, g.current_user_id
        )

        if not found:
            db.session.rollback()
            return _bad("Plan not found.", 404)

        if err:
            db.session.rollback()
            return _bad(err)

        db.session.commit()
        return jsonify({"status": "success"}), 200
    except Exception:
        return _failed("Update the plan")


@superadmin_bp.route("/settings", methods=["GET"])
@platform_admin_required
def superadmin_get_settings():

    try:
        response = jsonify({
            "status": "success",
            "settings": superadmin_platform.read_settings(db.session)
        })
        response.headers["Cache-Control"] = "no-store"
        return response, 200
    except Exception:
        return _failed("Load settings")


@superadmin_bp.route("/settings", methods=["PATCH"])
@platform_admin_required
def superadmin_update_settings():

    fields, err = superadmin_platform.parse_settings(request.get_json(silent=True))

    if err:
        return _bad(err)

    try:
        settings = superadmin_platform.update_settings(
            db.session, fields, g.current_user_id
        )
        db.session.commit()
        return jsonify({"status": "success", "settings": settings}), 200
    except Exception:
        return _failed("Save settings")


@superadmin_bp.route(
    "/subscriptions/<uuid:business_id>", methods=["PATCH"]
)
@platform_admin_required
def superadmin_update_subscription(business_id):

    fields, err = superadmin_platform.parse_subscription_change(
        request.get_json(silent=True)
    )

    if err:
        return _bad(err)

    try:
        subscription, err = superadmin_platform.change_subscription(
            db.session, business_id, fields, g.current_user_id
        )

        if subscription is None and err is None:
            db.session.rollback()
            return _bad("Subscription not found.", 404)

        if err:
            db.session.rollback()
            return _bad(err)

        db.session.commit()
        return jsonify(_json_safe({
            "status": "success",
            "subscription": subscription
        })), 200
    except Exception:
        return _failed("Update the subscription")


@superadmin_bp.route("/notifications", methods=["GET"])
@platform_admin_required
def superadmin_notifications_list():

    try:
        response = jsonify({
            "status": "success",
            **superadmin_notifications.build_notifications(db.session)
        })
        response.headers["Cache-Control"] = "no-store"
        return response, 200
    except Exception:
        return _failed("Load notifications")


# ============================================================
# SUPPORT INBOX
# ============================================================

@superadmin_bp.route("/support/tickets", methods=["GET"])
@platform_admin_required
def superadmin_support_tickets():

    try:
        payload = support.admin_tickets(
            db.session,
            status=request.args.get("status", ""),
            search=request.args.get("search", ""),
            page=request.args.get("page"),
            per_page=request.args.get("per_page"),
        )
        response = jsonify(_json_safe({"status": "success", **payload}))
        response.headers["Cache-Control"] = "no-store"
        return response, 200
    except Exception:
        return _failed("Load support requests")


@superadmin_bp.route("/support/tickets/<uuid:ticket_id>", methods=["GET"])
@platform_admin_required
def superadmin_support_ticket(ticket_id):

    try:
        found = support.get_ticket(db.session, ticket_id)
    except Exception:
        return _failed("Load the request")

    if not found:
        return _bad("Request not found.", 404)

    response = jsonify(_json_safe({"status": "success", **found}))
    response.headers["Cache-Control"] = "no-store"
    return response, 200


@superadmin_bp.route("/support/tickets/<uuid:ticket_id>/messages", methods=["POST"])
@platform_admin_required
def superadmin_support_reply(ticket_id):

    body, err = support.parse_message(request.get_json(silent=True))

    if err:
        return _bad(err)

    try:
        found = support.get_ticket(db.session, ticket_id)

        if not found:
            return _bad("Request not found.", 404)

        refusal = support.add_message(
            db.session, found["ticket"], g.current_user_id, "platform", body
        )

        if refusal:
            db.session.rollback()
            return _bad(refusal, 409)

        db.session.commit()
        return jsonify({"status": "success"}), 201
    except Exception:
        return _failed("Send the reply")


@superadmin_bp.route("/support/tickets/<uuid:ticket_id>", methods=["PATCH"])
@platform_admin_required
def superadmin_support_status(ticket_id):

    status, err = support.parse_status(request.get_json(silent=True))

    if err:
        return _bad(err)

    try:
        if not support.get_ticket(db.session, ticket_id):
            return _bad("Request not found.", 404)

        support.set_status(db.session, ticket_id, status)
        db.session.commit()
        return jsonify({"status": "success"}), 200
    except Exception:
        return _failed("Update the request")
