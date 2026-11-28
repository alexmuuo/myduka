from datetime import datetime, timedelta, timezone

import invitations as inv


def test_tokens_are_unique_and_long():
    tokens = {inv.generate_token() for _ in range(200)}
    assert len(tokens) == 200
    assert all(len(t) >= 40 for t in tokens)


def test_hash_is_stable_and_not_the_token():
    t = inv.generate_token()
    assert inv.hash_token(t) == inv.hash_token(t)
    assert inv.hash_token(t) != t
    assert len(inv.hash_token(t)) == 64


def test_token_matching():
    t = inv.generate_token()
    h = inv.hash_token(t)
    assert inv.token_matches(t, h)
    assert not inv.token_matches(t + "x", h)
    assert not inv.token_matches("", h)
    assert not inv.token_matches(None, h)
    assert not inv.token_matches(t, "")
    assert not inv.token_matches(t, None)


def test_expiry():
    now = datetime(2026, 11, 27, tzinfo=timezone.utc)
    assert inv.is_expired(now - timedelta(seconds=1), now)
    assert inv.is_expired(now, now)
    assert not inv.is_expired(now + timedelta(seconds=1), now)
    assert inv.is_expired(None, now)
    # naive datetimes are treated as UTC
    assert inv.is_expired(datetime(2026, 11, 26), now)


def test_lifetime_config(monkeypatch):
    monkeypatch.delenv("INVITATION_TTL_DAYS", raising=False)
    assert inv.invitation_lifetime() == timedelta(days=7)
    monkeypatch.setenv("INVITATION_TTL_DAYS", "3")
    assert inv.invitation_lifetime() == timedelta(days=3)
    monkeypatch.setenv("INVITATION_TTL_DAYS", "999")
    assert inv.invitation_lifetime() == timedelta(days=30)
    monkeypatch.setenv("INVITATION_TTL_DAYS", "0")
    assert inv.invitation_lifetime() == timedelta(days=1)
    monkeypatch.setenv("INVITATION_TTL_DAYS", "abc")
    assert inv.invitation_lifetime() == timedelta(days=7)


def test_accept_url_keeps_token_in_fragment():
    url = inv.build_accept_url("https://app.example/", "B1", "I1", "SECRET")
    assert url.startswith("https://app.example/accept-invitation?")
    assert "#token=SECRET" in url
    assert "SECRET" not in url.split("#")[0]


def test_email_body_contains_link():
    subject, body = inv.build_invitation_email(
        "Duka", "cashier", "https://x/y#token=T",
        datetime(2026, 12, 1, tzinfo=timezone.utc),
    )
    assert "Duka" in subject
    assert "https://x/y#token=T" in body
