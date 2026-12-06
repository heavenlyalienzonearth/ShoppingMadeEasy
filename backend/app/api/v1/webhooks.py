from __future__ import annotations

import hashlib
import hmac
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.db.session import get_db
from app.models import Store
from app.services import whatsapp_order_service
from app.services.notification_manager import notification_manager

router = APIRouter(tags=["Webhooks"])


def _verify_meta_signature(raw_body: bytes, sig_header: str | None, app_secret: str) -> bool:
    if not app_secret:
        return True
    if not sig_header or not sig_header.startswith("sha256="):
        return False
    expected = "sha256=" + hmac.new(
        app_secret.encode("utf-8"), raw_body, hashlib.sha256
    ).hexdigest()
    return hmac.compare_digest(expected, sig_header)


@router.get("/webhooks/whatsapp")
def verify_whatsapp_webhook(
    hub_mode: str | None = Query(default=None, alias="hub.mode"),
    hub_verify_token: str | None = Query(default=None, alias="hub.verify_token"),
    hub_challenge: str | None = Query(default=None, alias="hub.challenge"),
    settings: Settings = Depends(get_settings),
) -> Response:
    if hub_mode == "subscribe" and hub_verify_token == settings.WHATSAPP_VERIFY_TOKEN and hub_challenge:
        return Response(content=hub_challenge, media_type="text/plain")
    raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Invalid WhatsApp verify token.")


@router.post("/webhooks/whatsapp")
async def receive_whatsapp_webhook(
    request: Request,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> dict[str, Any]:
    raw_body = await request.body()
    sig = request.headers.get("X-Hub-Signature-256")
    if not _verify_meta_signature(raw_body, sig, settings.WHATSAPP_APP_SECRET):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Invalid webhook signature.")

    payload = await request.json()
    created_requests: list[dict] = []

    for entry in payload.get("entry", []):
        for change in entry.get("changes", []):
            value = change.get("value", {})
            metadata = value.get("metadata", {})
            phone_number_id = metadata.get("phone_number_id")
            display_phone = metadata.get("display_phone_number")

            store = None
            if phone_number_id:
                store = db.scalar(
                    select(Store).where(Store.WhatsAppPhoneNumberId == str(phone_number_id), Store.IsActive == True)  # noqa: E712
                )
            if not store and display_phone:
                store = db.scalar(
                    select(Store).where(Store.WhatsAppNumber == str(display_phone), Store.IsActive == True)  # noqa: E712
                )
            if not store:
                store = db.scalar(select(Store).where(Store.IsActive == True).order_by(Store.StoreId))  # noqa: E712
            if not store:
                continue

            contacts = {c.get("wa_id"): c.get("profile", {}).get("name") for c in value.get("contacts", []) if c.get("wa_id")}
            for msg in value.get("messages", []):
                if msg.get("type") != "text":
                    continue
                sender_phone = str(msg.get("from") or "").strip()
                text_body = (msg.get("text") or {}).get("body") or ""
                if not sender_phone or not text_body.strip():
                    continue
                wa_req = whatsapp_order_service.create_whatsapp_order_request(
                    db,
                    store_id=store.StoreId,
                    sender_phone=sender_phone,
                    sender_name=contacts.get(sender_phone),
                    raw_text=text_body,
                    whatsapp_message_id=msg.get("id"),
                    store_whatsapp_number=display_phone,
                    settings=settings,
                )
                created_requests.append(wa_req)
                await notification_manager.broadcast_to_store(store.StoreId, "whatsapp_request", wa_req)

    return {"received": len(created_requests), "requests": created_requests}
