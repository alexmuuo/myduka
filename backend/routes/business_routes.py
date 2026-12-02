import os
import logging
import re
import secrets
import copy

from datetime import datetime, timedelta, timezone
from uuid import UUID

import requests

from flask import Blueprint, request, jsonify, g
from sqlalchemy import text
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import undefer_group

from supabase import create_client
from supabase.lib.client_options import ClientOptions

from extensions import db
from auth import (
    supabase_auth_required,
    permission_required,
    permissions_for_role,
)

import permissions
import superadmin_platform

from models.branch import Branch
from models.business import Business, PROFILE_EXTRA_GROUP
from models.business_member import BusinessMember
from models.business_settings import (
    BusinessSettings,
    DEFAULT_BUSINESS_SETTINGS,
)

from responses import success, error

from validators import (
    ValidationError,
    clean_email,
    clean_number,
    clean_phone,
    clean_slug,
    clean_text,
    clean_url,
)


logger = logging.getLogger("myduka.business")

business_bp = Blueprint(
    "business",
    __name__,
    url_prefix="/api/businesses"
)


# ==================================================
# HELPERS
# ==================================================


def get_or_create_settings(business_id):
    """Return the settings row, creating it with defaults if missing.

    Uses INSERT ... ON CONFLICT DO NOTHING so two simultaneous first
    requests cannot collide on the unique business_id constraint.
    """
    record = db.session.get(BusinessSettings, business_id)

    if record:
        return record

    db.session.execute(
        pg_insert(BusinessSettings)
        .values(
            business_id=business_id,
            settings=copy.deepcopy(DEFAULT_BUSINESS_SETTINGS)
        )
        .on_conflict_do_nothing(index_elements=["business_id"])
    )
    db.session.commit()

    return db.session.get(BusinessSettings, business_id)


def validate_settings_payload(submitted_settings):
    """
    Validate settings without modifying unrelated groups.

    Returns:
        (validated_settings, error_message)
    """

    if not isinstance(submitted_settings, dict):
        return None, "Settings must be a valid object."

    allowed_fields = {
        "store": {
            "currency",
            "timezone",
            "dateFormat",
            "language",
            "storeName",
            "storeSlug",
            "storeEmail",
            "storePhone",
            "storeDescription",
            "primaryColor",
            "secondaryColor",
        },
        "orders": {
            "orderPrefix",
            "taxEnabled",
            "taxRate",
            "requireCustomerPhone",
            "allowGuestCheckout",
            "orderConfirmation",
        },
        "notifications": {
            "newOrderNotification",
            "lowStockNotification",
            "paymentNotification",
            "emailNotifications",
            "smsNotifications",
        },
    }

    boolean_fields = {
        "orders": {
            "taxEnabled",
            "requireCustomerPhone",
            "allowGuestCheckout",
            "orderConfirmation",
        },
        "notifications": {
            "newOrderNotification",
            "lowStockNotification",
            "paymentNotification",
            "emailNotifications",
            "smsNotifications",
        },
    }

    validated = copy.deepcopy(submitted_settings)

    for group, values in validated.items():

        if group not in allowed_fields:
            return None, (
                f"Unsupported settings group: {group}."
            )

        if not isinstance(values, dict):
            return None, (
                f"The {group} settings must be an object."
            )

        invalid_fields = set(values.keys()) - allowed_fields[group]

        if invalid_fields:
            return None, (
                f"Unsupported fields in {group}: "
                f"{', '.join(sorted(invalid_fields))}."
            )

    # Validate boolean settings.
    for group, fields in boolean_fields.items():
        group_values = validated.get(group, {})

        for key in fields:
            if key in group_values:
                if not isinstance(group_values[key], bool):
                    return None, (
                        f"{group}.{key} must be a boolean."
                    )

    # Validate tax rate.
    orders = validated.get("orders", {})

    if "taxRate" in orders:
        value = orders["taxRate"]

        if isinstance(value, bool):
            return None, "Tax rate must be a number."

        try:
            tax_rate = float(value)

            if not 0 <= tax_rate <= 100:
                raise ValueError()

            orders["taxRate"] = tax_rate

        except (TypeError, ValueError):
            return None, (
                "Tax rate must be between 0 and 100."
            )

    # Validate store string settings.
    store = validated.get("store", {})

    string_limits = {
        "timezone": 100,
        "dateFormat": 30,
        "language": 20,
        "storeName": 150,
        "storeSlug": 60,
        "storeEmail": 254,
        "storePhone": 30,
        "storeDescription": 2000,
        "primaryColor": 20,
        "secondaryColor": 20,
    }

    for key, maximum_length in string_limits.items():
        if key not in store:
            continue

        value = store[key]

        if value is None:
            value = ""

        if not isinstance(value, str):
            return None, f"store.{key} must be text."

        value = value.strip()

        if len(value) > maximum_length:
            return None, (
                f"store.{key} cannot exceed "
                f"{maximum_length} characters."
            )

        store[key] = value

    # Validate currency.
    if "currency" in store:
        currency = str(store["currency"]).strip().upper()

        if not re.fullmatch(r"[A-Z]{3}", currency):
            return None, (
                "Currency must be a valid three-letter code."
            )

        store["currency"] = currency

    # Validate store email.
    if "storeEmail" in store:
        email = store["storeEmail"]

        if email and not re.fullmatch(
            r"[^@\s]+@[^@\s]+\.[^@\s]+",
            email
        ):
            return None, (
                "Enter a valid store email address."
            )

        store["storeEmail"] = email or None

    # Validate store slug.
    if "storeSlug" in store:
        slug = store["storeSlug"].lower()

        if slug and not re.fullmatch(
            r"[a-z0-9]+(?:-[a-z0-9]+)*",
            slug
        ):
            return None, (
                "Store URL slug must contain only letters, "
                "numbers and hyphens."
            )

        store["storeSlug"] = slug

    # Validate brand colours.
    for colour_field in ("primaryColor", "secondaryColor"):
        if colour_field in store:
            colour = store[colour_field]

            if colour and not re.fullmatch(
                r"#[0-9a-fA-F]{6}",
                colour
            ):
                return None, (
                    f"{colour_field} must be a valid hex colour."
                )

    # Validate order prefix.
    if "orderPrefix" in orders:
        prefix = orders["orderPrefix"]

        if not isinstance(prefix, str):
            return None, "Order prefix must be text."

        prefix = prefix.strip()

        if not prefix or len(prefix) > 20:
            return None, (
                "Order prefix must contain between 1 and 20 characters."
            )

        orders["orderPrefix"] = prefix

    return validated, None


# ==================================================
# LIST USER BUSINESSES
# ==================================================

@business_bp.route("", methods=["GET"])
@supabase_auth_required
def list_businesses():

    memberships = (
        db.session.query(BusinessMember, Business)
        .join(
            Business,
            Business.id == BusinessMember.business_id
        )
        .filter(
            BusinessMember.user_id == g.current_user_id,
            BusinessMember.is_active.is_(True),
            Business.is_active.is_(True)
        )
        .order_by(Business.created_at.desc())
        .all()
    )

    return jsonify({
        "status": "success",
        "businesses": [
            {
                **business.to_dict(),
                "role": membership.role,
                "permissions": permissions_for_role(membership.role),
                "membership_id": str(membership.id)
            }
            for membership, business in memberships
        ]
    }), 200


# ==================================================
# CREATE BUSINESS
# ==================================================

@business_bp.route("", methods=["POST"])
@supabase_auth_required
def create_business():

    data = request.get_json(silent=True) or {}

    name = str(data.get("name", "")).strip()
    slug = str(data.get("slug", "")).strip().lower()

    phone = data.get("phone")
    address = data.get("address")

    if not name or not slug:
        return jsonify({
            "status": "error",
            "message": "Business name and slug are required."
        }), 400

    if len(name) > 150:
        return jsonify({
            "status": "error",
            "message": "Business name cannot exceed 150 characters."
        }), 400

    if len(slug) > 60 or not re.fullmatch(
        r"[a-z0-9]+(?:-[a-z0-9]+)*",
        slug
    ):
        return jsonify({
            "status": "error",
            "message": (
                "Use a valid lowercase slug with letters, "
                "numbers and hyphens."
            )
        }), 400

    if phone is not None and len(str(phone)) > 30:
        return jsonify({
            "status": "error",
            "message": "Phone number is too long."
        }), 400

    try:
        sign_ups_open = superadmin_platform.registrations_open(db.session)
    except Exception:
        db.session.rollback()
        sign_ups_open = True

    if not sign_ups_open:
        return jsonify({
            "status": "error",
            "message": (
                "New business registration is closed at the moment. "
                "Please try again later."
            )
        }), 403

    supabase_url = os.getenv("SUPABASE_URL", "").rstrip("/")
    supabase_key = os.getenv("SUPABASE_ANON_KEY", "")

    if not supabase_url or not supabase_key:
        logger.error("Supabase configuration is missing.")

        return jsonify({
            "status": "error",
            "message": (
                "Business registration service is not configured."
            )
        }), 503

    try:
        response = requests.post(
            f"{supabase_url}/rest/v1/rpc/create_business",
            headers={
                "apikey": supabase_key,
                "Authorization": f"Bearer {g.supabase_access_token}",
                "Content-Type": "application/json"
            },
            json={
                "p_name": name,
                "p_slug": slug,
                "p_phone": phone,
                "p_address": address
            },
            timeout=20
        )

        if response.status_code not in (200, 201):
            logger.error(
                "Business registration failed. HTTP %s: %s",
                response.status_code,
                response.text
            )

            return jsonify({
                "status": "error",
                "message": (
                    "Business registration failed. Check the "
                    "business details and try again."
                )
            }), 400

        business_id = response.json()

        if isinstance(business_id, list):
            business_id = (
                business_id[0] if business_id else None
            )

        if isinstance(business_id, dict):
            business_id = business_id.get("create_business")

        if not business_id:
            logger.error("Supabase returned no business ID.")

            return jsonify({
                "status": "error",
                "message": (
                    "Business creation returned an invalid response."
                )
            }), 500

        try:
            days = superadmin_platform.read_settings(
                db.session
            )["default_trial_days"]
            db.session.execute(
                text(
                    "UPDATE public.subscriptions "
                    "SET trial_ends_at = now() + (:days * interval '1 day') "
                    "WHERE business_id = :business_id AND status = 'trial'"
                ),
                {"days": int(days), "business_id": business_id}
            )
            db.session.commit()
        except Exception:
            db.session.rollback()
            logger.warning(
                "Could not apply the default trial length to %s.",
                business_id
            )

        business = db.session.get(Business, business_id)

        if not business:
            logger.error(
                "Business %s was created but could not be retrieved.",
                business_id
            )

            return jsonify({
                "status": "error",
                "message": (
                    "Business was created, but could not be retrieved."
                )
            }), 500

        return jsonify({
            "status": "success",
            "message": "Business created successfully.",
            "business": business.to_dict(),
            "role": "owner"
        }), 201

    except requests.RequestException:
        logger.exception(
            "Supabase business registration request failed."
        )

        return jsonify({
            "status": "error",
            "message": (
                "Unable to contact the registration service."
            )
        }), 503

    except Exception:
        db.session.rollback()

        logger.exception(
            "Unexpected business registration error."
        )

        return jsonify({
            "status": "error",
            "message": "An unexpected error occurred."
        }), 500

    finally:
        db.session.remove()


# ==================================================
# BUSINESS PROFILE AND ACCOUNT INFORMATION
# ==================================================

PROFILE_TEXT_LIMITS = {
    "description": 2000,
    "city": 100,
    "region": 100,
    "country": 100,
}

PROFILE_FIELDS = {
    "name",
    "slug",
    "email",
    "phone",
    "address",
    "logo_url",
    "website",
    "latitude",
    "longitude",
} | set(PROFILE_TEXT_LIMITS)


def load_business_profile(business_id):
    """The business with the Phase 2 profile columns loaded in one query."""

    return (
        db.session.query(Business)
        .options(undefer_group(PROFILE_EXTRA_GROUP))
        .filter(Business.id == business_id)
        .first()
    )


def validate_profile_changes(data, business):
    """
    Validates the submitted profile fields.

    Returns {field: cleaned value} for the fields that were submitted.
    Raises ValidationError for the first problem found.
    """

    changes = {}

    if "name" in data:
        changes["name"] = clean_text(
            data["name"],
            "business name",
            150,
            required=True
        )

    if "slug" in data:
        changes["slug"] = clean_slug(data["slug"], "business URL")

    if "email" in data:
        changes["email"] = clean_email(
            data["email"],
            "business email",
            required=False
        )

    if "phone" in data:
        changes["phone"] = clean_phone(data["phone"], "business phone")

    if "address" in data:
        changes["address"] = clean_text(
            data["address"],
            "address",
            500
        )

    if "logo_url" in data:
        changes["logo_url"] = clean_url(data["logo_url"], "logo URL")

    if "website" in data:
        changes["website"] = clean_url(data["website"], "website")

    for field, limit in PROFILE_TEXT_LIMITS.items():
        if field in data:
            changes[field] = clean_text(data[field], field, limit)

    if "latitude" in data:
        changes["latitude"] = clean_number(
            data["latitude"],
            "latitude",
            -90,
            90
        )

    if "longitude" in data:
        changes["longitude"] = clean_number(
            data["longitude"],
            "longitude",
            -180,
            180
        )

    # A map position needs both coordinates, or neither.
    if "latitude" in changes or "longitude" in changes:
        latitude = changes.get("latitude", business.latitude)
        longitude = changes.get("longitude", business.longitude)

        if (latitude is None) != (longitude is None):
            raise ValidationError(
                "Enter both latitude and longitude, or leave both empty."
            )

    return changes


@business_bp.route(
    "/<uuid:business_id>",
    methods=["GET"]
)
@permission_required(permissions.BUSINESS_VIEW)
def get_business_profile(business_id):
    """
    The business profile, its account status and what the signed-in
    member may do in it.
    """

    try:
        business = load_business_profile(g.business_id)

        if business is None:
            return error("Business not found.", 404)

        membership = g.business_membership

        response = {
            "business": business.to_profile_dict(),
            "account": {
                "is_active": business.is_active,
                "status": (
                    "active" if business.is_active else "suspended"
                ),
                "created_at": (
                    business.created_at.isoformat()
                    if business.created_at else None
                ),
                "updated_at": (
                    business.updated_at.isoformat()
                    if business.updated_at else None
                )
            },
            "membership": {
                "id": str(membership.id),
                **permissions.describe_role(membership.role)
            }
        }

        # Totals across the whole business are for owners only.
        if permissions.normalize_role(
            membership.role
        ) == permissions.ROLE_OWNER:

            response["summary"] = {
                "active_branches": Branch.query.filter_by(
                    business_id=g.business_id,
                    is_active=True
                ).count(),
                "active_staff": BusinessMember.query.filter_by(
                    business_id=g.business_id,
                    is_active=True
                ).count()
            }

        return success(**response)

    except Exception:
        db.session.rollback()

        logger.exception(
            "Failed to retrieve business profile for %s.",
            business_id
        )

        return error("Unable to retrieve the business profile.", 500)

    finally:
        db.session.remove()


@business_bp.route(
    "/<uuid:business_id>/roles",
    methods=["GET"]
)
@permission_required(permissions.BUSINESS_VIEW)
def get_roles(business_id):
    """
    The role and permission matrix, plus what the signed-in member may
    assign. The policy itself lives in permissions.py.
    """

    can_assign = permissions.has_permission(
        g.business_role,
        permissions.STAFF_ROLE
    )

    return success(
        roles=permissions.role_matrix(),
        current=permissions.describe_role(g.business_role),
        invitable_roles=list(
            permissions.invitable_roles_for(g.business_role)
        ),
        assignable_roles=(
            list(permissions.ASSIGNABLE_ROLES) if can_assign else []
        )
    )


# ==================================================
# UPDATE BUSINESS PROFILE
# ==================================================

@business_bp.route(
    "/<uuid:business_id>",
    methods=["PUT"]
)
@permission_required(permissions.BUSINESS_UPDATE)
def update_business(business_id):

    data = request.get_json(silent=True)

    if not isinstance(data, dict):
        return error("A valid JSON request body is required.", 400)

    unsupported = set(data.keys()) - PROFILE_FIELDS

    if unsupported:
        return error(
            "Unsupported business profile fields: "
            + ", ".join(sorted(unsupported)),
            400
        )

    try:
        business = load_business_profile(g.business_id)

        if business is None:
            return error("Business not found.", 404)

        changes = validate_profile_changes(data, business)

        new_slug = changes.get("slug")

        if new_slug and new_slug != business.slug:
            taken = Business.query.filter(
                Business.slug == new_slug,
                Business.id != business.id
            ).first()

            if taken:
                return error(
                    "That business URL is already in use.",
                    409
                )

        for field, value in changes.items():
            setattr(business, field, value)

        business.updated_at = db.func.now()

        db.session.commit()

        return success(
            "Business profile updated successfully.",
            business=load_business_profile(g.business_id).to_profile_dict()
        )

    except ValidationError as problem:
        db.session.rollback()
        return error(str(problem), 400)

    except IntegrityError:
        # The unique slug constraint caught a request that raced past
        # the check above.
        db.session.rollback()
        return error("That business URL is already in use.", 409)

    except Exception:
        db.session.rollback()

        logger.exception(
            "Failed to update business profile for %s.",
            business_id
        )

        return error("Unable to update business profile.", 500)

    finally:
        db.session.remove()


# ==================================================
# GET BUSINESS SETTINGS
# ==================================================

@business_bp.route(
    "/<uuid:business_id>/settings",
    methods=["GET"]
)
@permission_required(permissions.SETTINGS_VIEW)
def get_business_settings(business_id):

    try:
        settings_record = get_or_create_settings(business_id)

        settings = copy.deepcopy(
            settings_record.settings or DEFAULT_BUSINESS_SETTINGS
        )

        return jsonify({
            "status": "success",
            "settings": settings
        }), 200

    except Exception:
        db.session.rollback()

        logger.exception(
            "Failed to retrieve settings for business %s.",
            business_id
        )

        return jsonify({
            "status": "error",
            "message": "Unable to retrieve business settings."
        }), 500

    finally:
        db.session.remove()


# ==================================================
# UPDATE BUSINESS SETTINGS
# ==================================================

@business_bp.route(
    "/<uuid:business_id>/settings",
    methods=["PUT"]
)
@permission_required(permissions.SETTINGS_UPDATE)
def update_business_settings(business_id):

    data = request.get_json(silent=True)

    if not isinstance(data, dict):
        return jsonify({
            "status": "error",
            "message": "A valid JSON request body is required."
        }), 400

    submitted_settings = data.get("settings", data)

    validated_settings, validation_error = (
        validate_settings_payload(submitted_settings)
    )

    if validation_error:
        return jsonify({
            "status": "error",
            "message": validation_error
        }), 400

    if not validated_settings:
        return jsonify({
            "status": "error",
            "message": "No settings were provided."
        }), 400

    try:
        settings_record = get_or_create_settings(business_id)

        current_settings = copy.deepcopy(
            settings_record.settings or {}
        )

        # Preserve existing groups and update only submitted fields.
        for group, values in validated_settings.items():

            current_group = current_settings.setdefault(
                group,
                {}
            )

            current_group.update(values)

        settings_record.settings = current_settings

        db.session.commit()

        return jsonify({
            "status": "success",
            "message": "Business settings updated successfully.",
            "settings": copy.deepcopy(
                settings_record.settings
            )
        }), 200

    except Exception:
        db.session.rollback()

        logger.exception(
            "Failed to update settings for business %s.",
            business_id
        )

        return jsonify({
            "status": "error",
            "message": "Unable to update business settings."
        }), 500

    finally:
        db.session.remove()
