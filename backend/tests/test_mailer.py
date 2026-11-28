import mailer


def test_reports_not_sent_when_unconfigured(monkeypatch):
    for k in ("MAIL_SERVER", "MAIL_USERNAME", "MAIL_PASSWORD"):
        monkeypatch.delenv(k, raising=False)
    assert mailer.mail_configured() is False
    sent, reason = mailer.send_email("a@b.co", "s", "b")
    assert sent is False
    assert "not configured" in reason


def test_reports_failure_when_server_unreachable(monkeypatch):
    monkeypatch.setenv("MAIL_SERVER", "127.0.0.1")
    monkeypatch.setenv("MAIL_PORT", "1")          # nothing listens here
    monkeypatch.setenv("MAIL_USERNAME", "u")
    monkeypatch.setenv("MAIL_PASSWORD", "p")
    sent, reason = mailer.send_email("a@b.co", "s", "b")
    assert sent is False
    assert reason
