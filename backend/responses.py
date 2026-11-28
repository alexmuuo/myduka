"""
Response helpers that keep the API response shape consistent:

    {"status": "success", "message": "...", ...}
    {"status": "error",   "message": "..."}
"""

from flask import jsonify


def success(message=None, status_code=200, **payload):
    body = {"status": "success"}

    if message:
        body["message"] = message

    body.update(payload)

    return jsonify(body), status_code


def error(message, status_code=400):
    return jsonify({
        "status": "error",
        "message": message
    }), status_code
