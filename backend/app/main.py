from __future__ import annotations

import asyncio
from contextlib import asynccontextmanager
from datetime import datetime, timezone
import logging
import uuid
from zoneinfo import ZoneInfo

from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware

from app.api.v1.health import router as health_router
from app.api.v1.router import api_v1_router
from app.core.config import get_settings
from app.core.exceptions import (
    AppError,
    app_error_handler,
    http_exception_handler,
    unhandled_exception_handler,
    validation_exception_handler,
)
from app.core.logging import configure_logging, correlation_id_var
from app.db.session import get_session_factory
from app.services.inventory_admin_service import run_scheduled_daily_reorders_for_all_stores

logger = logging.getLogger(__name__)


async def _daily_reorder_scheduler_loop(stop_event: asyncio.Event) -> None:
    """Check every 30s and dispatch queued Daily Item POs at DAILY_REORDER_SCHEDULE_HOUR:MINUTE (5 PM)."""
    last_run_date: str | None = None
    while not stop_event.is_set():
        try:
            settings = get_settings()
            if settings.DAILY_REORDER_SCHEDULE_ENABLED and settings.APP_ENV != "test":
                tz = ZoneInfo(settings.APP_TIMEZONE)
                now_local = datetime.now(timezone.utc).astimezone(tz)
                today_key = now_local.strftime("%Y-%m-%d")
                if (
                    now_local.hour == settings.DAILY_REORDER_SCHEDULE_HOUR
                    and now_local.minute == settings.DAILY_REORDER_SCHEDULE_MINUTE
                    and last_run_date != today_key
                ):
                    last_run_date = today_key
                    with get_session_factory()() as db:
                        sent = run_scheduled_daily_reorders_for_all_stores(db, settings)
                        logger.info("5 PM scheduled daily reorder dispatched %s supplier PO(s).", sent)
        except Exception as exc:
            logger.warning("Daily reorder scheduler error: %s", exc)
        try:
            await asyncio.wait_for(stop_event.wait(), timeout=30.0)
        except asyncio.TimeoutError:
            pass


@asynccontextmanager
async def lifespan(_app: FastAPI):
    settings = get_settings()
    configure_logging(settings.LOG_LEVEL)
    logger.info("Starting %s in %s mode", settings.APP_NAME, settings.APP_ENV)
    stop_event = asyncio.Event()
    scheduler_task = asyncio.create_task(_daily_reorder_scheduler_loop(stop_event))
    yield
    stop_event.set()
    await scheduler_task
    logger.info("Shutting down %s", settings.APP_NAME)


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(
        title=settings.APP_NAME,
        version="1.0.0",
        docs_url="/docs" if settings.APP_ENV != "production" else None,
        redoc_url="/redoc" if settings.APP_ENV != "production" else None,
        lifespan=lifespan,
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins_list,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @app.middleware("http")
    async def correlation_id_middleware(request: Request, call_next):
        cid = request.headers.get("X-Correlation-ID") or str(uuid.uuid4())
        token = correlation_id_var.set(cid)
        try:
            response = await call_next(request)
            response.headers["X-Correlation-ID"] = cid
            return response
        finally:
            correlation_id_var.reset(token)

    app.add_exception_handler(AppError, app_error_handler)
    app.add_exception_handler(HTTPException, http_exception_handler)
    app.add_exception_handler(RequestValidationError, validation_exception_handler)
    app.add_exception_handler(Exception, unhandled_exception_handler)

    app.include_router(health_router)
    app.include_router(api_v1_router)
    return app


app = create_app()
