from flask import Blueprint, jsonify, g, request
from sqlalchemy import desc

from extensions import db
from auth import platform_admin_required
import logging
import superadmin_analytics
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
