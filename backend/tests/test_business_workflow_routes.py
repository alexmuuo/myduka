import os

os.environ.setdefault(
    "DATABASE_URL",
    "postgresql+psycopg://test:test@127.0.0.1:5432/myduka_test",
)
os.environ.setdefault("SUPABASE_URL", "https://example.supabase.co")
os.environ.setdefault("SUPABASE_ANON_KEY", "test-anon-key")

from app import app


def test_business_workflow_blueprints_are_registered():
    routes = {
        (rule.rule, method)
        for rule in app.url_map.iter_rules()
        for method in rule.methods
    }

    expected = [
        ("/api/businesses/<uuid:business_id>/pos/products", "GET"),
        ("/api/businesses/<uuid:business_id>/pos/sales", "POST"),
        ("/api/businesses/<uuid:business_id>/customers", "GET"),
        ("/api/businesses/<uuid:business_id>/orders", "GET"),
        ("/api/businesses/<uuid:business_id>/reports/overview", "GET"),
    ]

    for route in expected:
        assert route in routes
