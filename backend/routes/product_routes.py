"""Business-scoped product catalogue API.

Products are catalogue records only. Branch quantities and batch prices are
managed exclusively by the inventory receipt/transfer workflows.
"""
import logging
from decimal import Decimal, InvalidOperation
from uuid import UUID

from flask import Blueprint, jsonify, request, g
from sqlalchemy import func
from sqlalchemy.exc import IntegrityError

from extensions import db
import superadmin_platform
from auth import business_permission_required
from models.product import Product
from models.category import Category

product_bp = Blueprint("product_bp", __name__)
logger = logging.getLogger("myduka.products")


def _error(message, status=400):
    return jsonify({"status": "error", "message": message}), status


def _business_scope_matches(business_id):
    return str(getattr(g, "business_id", "")) == str(business_id)


def _decimal(value, field, max_places=2):
    if isinstance(value, bool) or value is None or value == "":
        return None
    try:
        number = Decimal(str(value).strip())
        if not number.is_finite() or number < 0:
            return None
        if number.as_tuple().exponent < -max_places:
            return None
        if number > Decimal("9999999999.99"):
            return None
        return number
    except (InvalidOperation, ValueError, TypeError, AttributeError):
        return None


def _boolean(value, default=None):
    if value is None:
        return default
    if isinstance(value, bool):
        return value
    if isinstance(value, str):
        value = value.strip().lower()
        if value in ("true", "1"):
            return True
        if value in ("false", "0"):
            return False
    return None


def _text(data, key, current=None, required=False, maximum=5000):
    value = data.get(key, current)
    if value is None:
        return None if not required else False
    if not isinstance(value, str):
        return False
    value = value.strip()
    if required and not value:
        return False
    if len(value) > maximum:
        return False
    return value or None


def _resolve_category(business_id, data, current_category_id=None):
    raw_id = data.get("category_id")
    raw_name = data.get("category")

    if raw_id:
        try:
            category_id = UUID(str(raw_id))
        except (ValueError, TypeError, AttributeError):
            return None, "Select a valid category."
        category = Category.query.filter_by(
            id=category_id, business_id=business_id
        ).first()
    elif isinstance(raw_name, str) and raw_name.strip():
        category = Category.query.filter(
            Category.business_id == business_id,
            func.lower(Category.name) == raw_name.strip().lower()
        ).first()
    elif current_category_id:
        category = Category.query.filter_by(
            id=current_category_id, business_id=business_id
        ).first()
    else:
        category = None

    if not category:
        return None, "Choose an existing category belonging to this business."
    return category, None


def _unique_value(business_id, field, value, exclude_id=None):
    if not value:
        return False
    column = getattr(Product, field)
    query = Product.query.filter(
        Product.business_id == business_id,
        func.lower(column) == value.lower()
    )
    if exclude_id:
        query = query.filter(Product.id != exclude_id)
    return query.first() is not None


def _serialize(product):
    result = product.to_dict()
    category = Category.query.filter_by(
        id=product.category_id, business_id=product.business_id
    ).first() if product.category_id else None
    result["category"] = category.name if category else ""
    result["image"] = product.image_url or ""
    result["product_count"] = None
    return result


def _validate_product(data, business_id, product=None):
    name = _text(data, "name", getattr(product, "name", None), True, 180)
    if name is False or not name:
        return None, "Product name is required and must not exceed 180 characters."

    unit = _text(data, "unit", getattr(product, "unit", "piece"), True, 40)
    if unit is False or not unit:
        return None, "Unit must be a non-empty string of at most 40 characters."

    description = _text(
        data, "description", getattr(product, "description", None),
        False, 5000
    )
    if description is False:
        return None, "Description must be text of at most 5,000 characters."

    sku = _text(data, "sku", getattr(product, "sku", None), False, 100)
    barcode = _text(data, "barcode", getattr(product, "barcode", None), False, 100)
    if sku is False or barcode is False:
        return None, "SKU and barcode must each be at most 100 characters."

    buying_price = _decimal(
        data.get("buying_price", getattr(product, "buying_price", None)),
        "buying_price"
    )
    price = _decimal(
        data.get("price", getattr(product, "price", None)),
        "price"
    )
    if buying_price is None or price is None:
        return None, "Buying and selling prices must be valid non-negative amounts with at most two decimal places."

    allow_portion = _boolean(
        data.get("allow_portion_sales", getattr(product, "allow_portion_sales", False)),
        False
    )
    if allow_portion is None:
        return None, "allow_portion_sales must be true or false."

    portions = None
    portion_price = None
    if allow_portion:
        raw_portions = data.get(
            "portions_per_unit", getattr(product, "portions_per_unit", None)
        )
        try:
            portions = Decimal(str(raw_portions))
            if not portions.is_finite() or portions <= 0 or portions.as_tuple().exponent < -3:
                raise ValueError
        except (InvalidOperation, ValueError, TypeError, AttributeError):
            return None, "Portions per unit must be a positive number."
        portion_price = _decimal(
            data.get("portion_price", getattr(product, "portion_price", None)),
            "portion_price"
        )
        if portion_price is None or portion_price <= 0:
            return None, "Enter a valid positive selling price for each portion."

    is_active = _boolean(
        data.get("is_active", getattr(product, "is_active", True)), True
    )
    if is_active is None:
        return None, "is_active must be true or false."

    image_url = _text(
        data, "image_url",
        data.get("image_url", data.get("image", getattr(product, "image_url", None))),
        False, 2000
    )
    if image_url is False:
        return None, "Image URL must be text of at most 2,000 characters."
    if image_url and not (image_url.startswith(("https://", "http://")) or (image_url.startswith("/") and not image_url.startswith("//"))):
        return None, "Use a valid HTTP(S) image URL or an application-relative image path."

    category, category_error = _resolve_category(
        business_id, data,
        getattr(product, "category_id", None)
    )
    if category_error:
        return None, category_error

    values = {
        "name": name,
        "unit": unit,
        "description": description,
        "sku": sku,
        "barcode": barcode,
        "buying_price": buying_price,
        "price": price,
        "allow_portion_sales": allow_portion,
        "portions_per_unit": portions,
        "portion_price": portion_price,
        "is_active": is_active,
        "image_url": image_url,
        "category_id": category.id,
    }
    return values, None


@product_bp.route(
    "/api/businesses/<uuid:business_id>/products", methods=["GET"]
)
@business_permission_required("products.view")
def list_products(business_id):
    if not _business_scope_matches(business_id):
        return _error("You do not have access to this business.", 403)

    include_inactive = request.args.get("include_inactive", "false").lower() in ("true", "1")
    query = Product.query.filter_by(business_id=business_id)
    if not include_inactive:
        query = query.filter(Product.is_active.is_(True))
    products = query.order_by(Product.created_at.desc(), Product.name.asc()).all()

    return jsonify({
        "status": "success",
        "products": [_serialize(product) for product in products],
        "total": len(products),
    }), 200


@product_bp.route(
    "/api/businesses/<uuid:business_id>/products/<uuid:product_id>",
    methods=["GET"]
)
@business_permission_required("products.view")
def get_product(business_id, product_id):
    if not _business_scope_matches(business_id):
        return _error("You do not have access to this business.", 403)
    product = Product.query.filter_by(
        id=product_id, business_id=business_id
    ).first()
    if not product:
        return _error("Product not found.", 404)
    return jsonify({"status": "success", "product": _serialize(product)}), 200


@product_bp.route(
    "/api/businesses/<uuid:business_id>/products", methods=["POST"]
)
@business_permission_required("products.create")
def create_product(business_id):
    if not _business_scope_matches(business_id):
        return _error("You do not have access to this business.", 403)
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return _error("A valid product payload is required.")

    values, validation_error = _validate_product(data, business_id)
    if validation_error:
        return _error(validation_error)

    try:
        limit_problem = superadmin_platform.limit_message(
            db.session, business_id, "products"
        )
    except Exception:
        db.session.rollback()
        limit_problem = None

    if limit_problem:
        return _error(limit_problem, 403)

    if _unique_value(business_id, "sku", values["sku"]):
        return _error("This SKU is already assigned to another product.", 409)
    if _unique_value(business_id, "barcode", values["barcode"]):
        return _error("This barcode is already assigned to another product.", 409)

    try:
        product = Product(business_id=business_id, **values)
        db.session.add(product)
        db.session.commit()
        return jsonify({
            "status": "success",
            "message": "Product created successfully.",
            "product": _serialize(product),
        }), 201
    except IntegrityError:
        db.session.rollback()
        return _error("The product conflicts with an existing catalogue record.", 409)
    except Exception:
        db.session.rollback()
        logger.exception("Failed to create product for business %s.", business_id)
        return _error("Unable to create product.", 500)


@product_bp.route(
    "/api/businesses/<uuid:business_id>/products/<uuid:product_id>",
    methods=["PUT"]
)
@business_permission_required("products.update")
def update_product(business_id, product_id):
    if not _business_scope_matches(business_id):
        return _error("You do not have access to this business.", 403)
    product = Product.query.filter_by(
        id=product_id, business_id=business_id
    ).first()
    if not product:
        return _error("Product not found.", 404)

    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return _error("A valid product payload is required.")

    values, validation_error = _validate_product(data, business_id, product)
    if validation_error:
        return _error(validation_error)

    if _unique_value(business_id, "sku", values["sku"], product.id):
        return _error("This SKU is already assigned to another product.", 409)
    if _unique_value(business_id, "barcode", values["barcode"], product.id):
        return _error("This barcode is already assigned to another product.", 409)

    try:
        for key, value in values.items():
            setattr(product, key, value)
        db.session.commit()
        return jsonify({
            "status": "success",
            "message": "Product updated successfully.",
            "product": _serialize(product),
        }), 200
    except IntegrityError:
        db.session.rollback()
        return _error("The product conflicts with an existing catalogue record.", 409)
    except Exception:
        db.session.rollback()
        logger.exception("Failed to update product %s.", product_id)
        return _error("Unable to update product.", 500)


@product_bp.route(
    "/api/businesses/<uuid:business_id>/products/<uuid:product_id>/status",
    methods=["PATCH"]
)
@business_permission_required("products.update")
def update_product_status(business_id, product_id):
    if not _business_scope_matches(business_id):
        return _error("You do not have access to this business.", 403)
    data = request.get_json(silent=True) or {}
    active = _boolean(data.get("is_active"))
    if active is None:
        return _error("is_active must be true or false.")
    product = Product.query.filter_by(
        id=product_id, business_id=business_id
    ).first()
    if not product:
        return _error("Product not found.", 404)
    product.is_active = active
    db.session.commit()
    return jsonify({
        "status": "success",
        "message": "Product status updated successfully.",
        "product": _serialize(product),
    }), 200


@product_bp.route(
    "/api/businesses/<uuid:business_id>/products/<uuid:product_id>",
    methods=["DELETE"]
)
@business_permission_required("products.delete")
def deactivate_product(business_id, product_id):
    if not _business_scope_matches(business_id):
        return _error("You do not have access to this business.", 403)
    product = Product.query.filter_by(
        id=product_id, business_id=business_id
    ).first()
    if not product:
        return _error("Product not found.", 404)
    product.is_active = False
    db.session.commit()
    return jsonify({
        "status": "success",
        "message": "Product deactivated successfully.",
    }), 200
