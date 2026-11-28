from __future__ import annotations

import logging
import smtplib
from dataclasses import dataclass
from email.message import EmailMessage

from app.core.config import Settings

logger = logging.getLogger(__name__)


@dataclass
class OutgoingEmail:
    to_address: str
    subject: str
    body: str


class EmailService:
    """Configurable email delivery service (console adapter for dev, SMTP for production)."""

    # In-memory capture for automated tests; never exposed via API.
    test_outbox: list[OutgoingEmail] = []

    def __init__(self, settings: Settings) -> None:
        self.settings = settings

    def send_password_reset_email(self, to_address: str, reset_url: str) -> None:
        subject = f"{self.settings.APP_NAME} - Password Reset Request"
        body = (
            "You requested a password reset. Use the link below within "
            f"{self.settings.PASSWORD_RESET_TOKEN_EXPIRE_MINUTES} minutes:\n\n"
            f"{reset_url}\n\n"
            "If you did not request this, you can safely ignore this message."
        )

        if self.settings.EMAIL_PROVIDER == "console":
            if self.settings.APP_ENV == "test":
                EmailService.test_outbox.append(
                    OutgoingEmail(to_address=to_address, subject=subject, body=body)
                )
            # Never log raw reset tokens or passwords.
            logger.info("Console email adapter: password reset email dispatched.")
            return

        msg = EmailMessage()
        msg["Subject"] = subject
        msg["From"] = self.settings.EMAIL_FROM_ADDRESS
        msg["To"] = to_address
        msg.set_content(body)

        with smtplib.SMTP(self.settings.EMAIL_HOST, self.settings.EMAIL_PORT, timeout=15) as server:
            if self.settings.EMAIL_USE_TLS:
                server.starttls()
            if self.settings.EMAIL_USERNAME:
                server.login(self.settings.EMAIL_USERNAME, self.settings.EMAIL_PASSWORD)
            server.send_message(msg)
        logger.info("SMTP email adapter: password reset email sent.")
