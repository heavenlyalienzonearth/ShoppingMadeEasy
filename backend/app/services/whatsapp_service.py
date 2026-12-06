from __future__ import annotations

import json
import logging
from typing import Any
import urllib.error
import urllib.request

from app.core.config import Settings

logger = logging.getLogger(__name__)


class WhatsAppService:
    """Meta WhatsApp Cloud API client with an in-memory test outbox."""

    test_outbox: list[dict[str, Any]] = []

    @classmethod
    def _post_message(
        cls,
        payload: dict[str, Any],
        settings: Settings,
        phone_number_id: str | None = None,
    ) -> None:
        effective_phone_id = (phone_number_id or settings.WHATSAPP_PHONE_NUMBER_ID).strip()
        if not settings.WHATSAPP_ENABLED or not settings.WHATSAPP_ACCESS_TOKEN or not effective_phone_id:
            cls.test_outbox.append({"phone_number_id": effective_phone_id or "dev", **payload})
            logger.info("WhatsApp [mock/outbox] to=%s payload=%s", payload.get("to"), payload)
            return

        url = f"https://graph.facebook.com/{settings.WHATSAPP_API_VERSION}/{effective_phone_id}/messages"
        headers = {
            "Authorization": f"Bearer {settings.WHATSAPP_ACCESS_TOKEN}",
            "Content-Type": "application/json",
        }
        req = urllib.request.Request(
            url,
            data=json.dumps(payload).encode("utf-8"),
            headers=headers,
            method="POST",
        )
        try:
            with urllib.request.urlopen(req, timeout=10.0) as resp:
                if resp.status >= 400:
                    logger.error("WhatsApp API error status=%s", resp.status)
        except urllib.error.HTTPError as err:
            body = err.read().decode("utf-8", errors="replace")
            logger.error("WhatsApp API HTTP error status=%s body=%s", err.code, body)
        except Exception:
            logger.exception("Failed to deliver WhatsApp message to=%s", payload.get("to"))

    @classmethod
    def send_text_message(
        cls,
        to_phone: str,
        text: str,
        settings: Settings,
        phone_number_id: str | None = None,
    ) -> None:
        if not to_phone:
            return
        payload = {
            "messaging_product": "whatsapp",
            "to": to_phone.strip(),
            "type": "text",
            "text": {"preview_url": False, "body": text},
        }
        cls._post_message(payload, settings, phone_number_id=phone_number_id)

    @classmethod
    def send_template_message(
        cls,
        to_phone: str,
        template_name: str,
        body_params: list[str],
        settings: Settings,
        phone_number_id: str | None = None,
    ) -> None:
        if not to_phone:
            return
        payload = {
            "messaging_product": "whatsapp",
            "to": to_phone.strip(),
            "type": "template",
            "template": {
                "name": template_name,
                "language": {"code": "en"},
                "components": [
                    {
                        "type": "body",
                        "parameters": [{"type": "text", "text": str(p)} for p in body_params],
                    }
                ],
            },
        }
        cls._post_message(payload, settings, phone_number_id=phone_number_id)

    @classmethod
    def notify_order_status(
        cls,
        *,
        to_phone: str | None,
        opt_in: bool,
        customer_name: str,
        order_reference: str,
        store_name: str,
        status: str,
        fulfillment_type: str,
        settings: Settings,
        phone_number_id: str | None = None,
    ) -> None:
        if not to_phone or not opt_in:
            return

        if status == "preparing":
            cls.send_template_message(
                to_phone=to_phone,
                template_name="order_accepted",
                body_params=[customer_name, order_reference, store_name],
                settings=settings,
                phone_number_id=phone_number_id,
            )
        elif status == "ready":
            template_name = (
                "order_ready_pickup" if fulfillment_type == "pickup" else "order_out_for_delivery"
            )
            cls.send_template_message(
                to_phone=to_phone,
                template_name=template_name,
                body_params=[customer_name, order_reference, store_name],
                settings=settings,
                phone_number_id=phone_number_id,
            )
        elif status == "cancelled":
            cls.send_text_message(
                to_phone=to_phone,
                text=f"Hi {customer_name}, your GreenBasket order {order_reference} at {store_name} has been cancelled.",
                settings=settings,
                phone_number_id=phone_number_id,
            )
