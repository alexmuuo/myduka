"""
Minimal SMTP sender for transactional email.

The active Flask app does not initialise Flask-Mail, so this module uses
the standard library (smtplib) with the MAIL_* variables that are already
documented in backend/.env.example:

    MAIL_SERVER, MAIL_PORT, MAIL_USE_TLS,
    MAIL_USERNAME, MAIL_PASSWORD, MAIL_DEFAULT_SENDER

It never pretends that a message was delivered. send_email returns
(True, "") only when the SMTP server accepted the message for every
recipient, and (False, reason) in every other case, including when email
is not configured.
"""

import logging
import os
import smtplib

from email.message import EmailMessage


logger = logging.getLogger("myduka.mailer")

SMTP_TIMEOUT_SECONDS = 10


def mail_configured():
    return bool(
        os.getenv("MAIL_SERVER")
        and os.getenv("MAIL_USERNAME")
        and os.getenv("MAIL_PASSWORD")
    )


def send_email(to_address, subject, body):
    """
    Sends a plain text email.

    Returns (sent, reason). reason is empty when sent is True and a short,
    non-sensitive explanation otherwise.
    """

    if not mail_configured():
        return False, "Email delivery is not configured on the server."

    server = os.getenv("MAIL_SERVER")
    username = os.getenv("MAIL_USERNAME")
    password = os.getenv("MAIL_PASSWORD")

    try:
        port = int(os.getenv("MAIL_PORT", "587"))
    except ValueError:
        port = 587

    use_tls = os.getenv("MAIL_USE_TLS", "true").lower() != "false"
    sender = os.getenv("MAIL_DEFAULT_SENDER") or username

    message = EmailMessage()
    message["Subject"] = subject
    message["From"] = sender
    message["To"] = to_address
    message.set_content(body)

    try:
        with smtplib.SMTP(
            server,
            port,
            timeout=SMTP_TIMEOUT_SECONDS
        ) as smtp:

            if use_tls:
                smtp.starttls()

            smtp.login(username, password)

            refused = smtp.send_message(message)

        if refused:
            return False, "The mail server rejected the recipient."

        return True, ""

    except smtplib.SMTPAuthenticationError:
        logger.error("SMTP authentication failed.")
        return False, "The mail server rejected the sign-in details."

    except (smtplib.SMTPException, OSError):
        logger.exception("SMTP delivery failed.")
        return False, "The mail server could not be reached."
