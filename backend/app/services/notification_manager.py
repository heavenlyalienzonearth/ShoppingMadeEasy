from __future__ import annotations

import asyncio
import logging
from collections import defaultdict
from typing import Any

from fastapi import WebSocket

logger = logging.getLogger(__name__)


class StoreNotificationManager:
    """Manages active WebSocket connections per StoreId for real-time order notifications."""

    def __init__(self) -> None:
        self._connections: dict[int, set[WebSocket]] = defaultdict(set)
        self._lock = asyncio.Lock()

    async def connect(self, store_id: int, websocket: WebSocket) -> None:
        await websocket.accept()
        async with self._lock:
            self._connections[store_id].add(websocket)
        logger.info("Store owner WebSocket connected for store_id=%s", store_id)

    async def disconnect(self, store_id: int, websocket: WebSocket) -> None:
        async with self._lock:
            conns = self._connections.get(store_id)
            if conns:
                conns.discard(websocket)
                if not conns:
                    self._connections.pop(store_id, None)

    async def broadcast_to_store(self, store_id: int, event_type: str, payload: dict[str, Any]) -> None:
        async with self._lock:
            targets = list(self._connections.get(store_id, ()))

        if not targets:
            return

        message = {"event": event_type, "data": payload}
        stale: list[WebSocket] = []
        for ws in targets:
            try:
                await ws.send_json(message)
            except Exception:
                stale.append(ws)

        if stale:
            async with self._lock:
                conns = self._connections.get(store_id)
                if conns:
                    for ws in stale:
                        conns.discard(ws)


notification_manager = StoreNotificationManager()
