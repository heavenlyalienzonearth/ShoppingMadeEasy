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
    attachment_name: str | None = None
    attachment_size: int = 0


class EmailService:
    """Configurable email delivery service (console adapter for dev, SMTP for production)."""

    # In-memory capture for automated tests; never exposed via API.
    test_outbox: list[OutgoingEmail] = []

    def __init__(self, settings: Settings) -> None:
        self.settings = settings

    def _deliver(
        self,
        to_address: str,
        subject: str,
        body: str,
        attachment_bytes: bytes | None = None,
        attachment_name: str | None = None,
    ) -> None:
        if self.settings.EMAIL_PROVIDER == "console":
            if self.settings.APP_ENV == "test":
                EmailService.test_outbox.append(
                    OutgoingEmail(
                        to_address=to_address,
                        subject=subject,
                        body=body,
                        attachment_name=attachment_name,
                        attachment_size=len(attachment_bytes) if attachment_bytes else 0,
                    )
                )
            logger.info("Console email adapter: email dispatched (%s).", subject)
            return

        msg = EmailMessage()
        msg["Subject"] = subject
        msg["From"] = self.settings.EMAIL_FROM_ADDRESS
        msg["To"] = to_address
        msg.set_content(body)
        if attachment_bytes and attachment_name:
            msg.add_attachment(
                attachment_bytes,
                maintype="application",
                subtype="pdf",
                filename=attachment_name,
            )

        with smtplib.SMTP(self.settings.EMAIL_HOST, self.settings.EMAIL_PORT, timeout=15) as server:
            if self.settings.EMAIL_USE_TLS:
                server.starttls()
            if self.settings.EMAIL_USERNAME:
                server.login(self.settings.EMAIL_USERNAME, self.settings.EMAIL_PASSWORD)
            server.send_message(msg)
        logger.info("SMTP email adapter: email sent (%s).", subject)

    def send_password_reset_email(self, to_address: str, reset_url: str) -> None:
        subject = f"{self.settings.APP_NAME} - Password Reset Request"
        body = (
            "You requested a password reset. Use the link below within "
            f"{self.settings.PASSWORD_RESET_TOKEN_EXPIRE_MINUTES} minutes:\n\n"
            f"{reset_url}\n\n"
            "If you did not request this, you can safely ignore this message."
        )
        self._deliver(to_address, subject, body)

    def send_supplier_invoice_email(
        self,
        to_address: str,
        store_name: str,
        invoice_ref: str,
        email_date_str: str,
        pdf_bytes: bytes,
        filename: str,
    ) -> None:
        subject = f"[{self.settings.APP_NAME}] Auto Restock Invoice {invoice_ref} - {store_name}"
        body = (
            f"Hello,\n\n"
            f"Please find attached the automated restock purchase invoice for {store_name}.\n\n"
            f"Invoice ID: {invoice_ref}\n"
            f"Email Date (UTC): {email_date_str}\n\n"
            f"Kindly call the store owner to confirm receipt and dispatch.\n\n"
            f"Regards,\n{self.settings.APP_NAME} Automated Inventory"
        )
        self._deliver(
            to_address=to_address,
            subject=subject,
            body=body,
            attachment_bytes=pdf_bytes,
            attachment_name=filename,
        )
