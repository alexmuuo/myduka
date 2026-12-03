"""Help and support for business owners and managers.

Every route is scoped to the signed-in member's business. The platform team
answers from the Super Admin inbox (see superadmin_routes.py).
"""
import logging
import uuid
from datetime import date, datetime
from decimal import Decimal

from flask import Blueprint, g, jsonify, request

import support
from auth import business_permission_required
from extensions import db

support_bp = Blueprint("support_bp", __name__)
logger = logging.getLogger("myduka.support")


def json_safe(value):
    if isinstance(value, dict):
        return {key: json_safe(item) for key, item in value.items()}
    if isinstance(value, (list, tuple)):
        return [json_safe(item) for item in value]
    if isinstance(value, (Decimal, uuid.UUID)):
        return str(value)
    if isinstance(value, (datetime, date)):
        return value.isoformat()
    return value


def _error(message, status=400):
    return jsonify({"status": "error", "message": message}), status


def _wrong_business(business_id):
    if str(business_id) != str(g.business_id):
        return _error("Business access denied.", 403)
    return None


def _failed(action):
    db.session.rollback()
    logger.exception("%s failed.", action)
    return _error(f"Unable to {action.lower()}.", 500)


@support_bp.route("/api/businesses/<uuid:business_id>/support", methods=["GET"])
@business_permission_required("settings.view")
def list_support_tickets(business_id):
    denied = _wrong_business(business_id)
    if denied:
        return denied
    try:
        payload = support.business_tickets(db.session, business_id)
        response = jsonify(json_safe({"status": "success", **payload}))
        response.headers["Cache-Control"] = "no-store"
        return response, 200
    except Exception:
        return _failed("Load support requests")


@support_bp.route("/api/businesses/<uuid:business_id>/support/tickets", methods=["POST"])
@business_permission_required("settings.view")
def create_support_ticket(business_id):
    denied = _wrong_business(business_id)
    if denied:
        return denied
    fields, problem = support.parse_new_ticket(request.get_json(silent=True))
    if problem:
        return _error(problem)
    try:
        ticket_id = support.open_ticket(db.session, business_id, g.current_user_id, fields)
        db.session.commit()
        return jsonify({"status": "success", "id": str(ticket_id)}), 201
    except Exception:
        return _failed("Send the request")


@support_bp.route("/api/businesses/<uuid:business_id>/support/tickets/<uuid:ticket_id>", methods=["GET"])
@business_permission_required("settings.view")
def get_support_ticket(business_id, ticket_id):
    denied = _wrong_business(business_id)
    if denied:
        return denied
    try:
        found = support.get_ticket(db.session, ticket_id, business_id)
    except Exception:
        return _failed("Load the request")
    if not found:
        return _error("Request not found.", 404)
    response = jsonify(json_safe({"status": "success", **found}))
    response.headers["Cache-Control"] = "no-store"
    return response, 200


@support_bp.route("/api/businesses/<uuid:business_id>/support/tickets/<uuid:ticket_id>/messages", methods=["POST"])
@business_permission_required("settings.view")
def reply_to_support_ticket(business_id, ticket_id):
    denied = _wrong_business(business_id)
    if denied:
        return denied
    body, problem = support.parse_message(request.get_json(silent=True))
    if problem:
        return _error(problem)
    try:
        found = support.get_ticket(db.session, ticket_id, business_id)
        if not found:
            return _error("Request not found.", 404)
        refusal = support.add_message(
            db.session, found["ticket"], g.current_user_id, "business", body
        )
        if refusal:
            db.session.rollback()
            return _error(refusal, 409)
        db.session.commit()
        return jsonify({"status": "success"}), 201
    except Exception:
        return _failed("Send the message")
