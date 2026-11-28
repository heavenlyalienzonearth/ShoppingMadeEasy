from __future__ import annotations

from collections.abc import Generator
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

from app.core.config import Settings, get_settings
from app.db.base import Base
from app.db.seed import seed_database
from app.db.session import get_db
from app.main import create_app
from app.services.email_service import EmailService
from app.services.rate_limiter import login_rate_limiter


def make_test_settings(**overrides) -> Settings:
    defaults = dict(
        APP_ENV="test",
        APP_TIMEZONE="Asia/Kolkata",
        DB_HOST="localhost",
        DB_NAME="GroceryTest",
        DB_TRUSTED_CONNECTION=True,
        DATABASE_URL_OVERRIDE="sqlite:///:memory:",
        AUTH_SECRET_KEY="test-secret-key-for-automated-tests-only-123456",
        AUTH_PASSWORD_MIN_LENGTH=12,
        AUTH_LOGIN_RATE_LIMIT=10,
        AUTH_REQUIRE_TERMS_ACCEPTANCE=True,
        PASSWORD_RESET_BASE_URL="http://localhost:4200/reset-password",
        EMAIL_PROVIDER="console",
        NEARBY_STORE_SEARCH_ENABLED=True,
        NEARBY_STORE_SEARCH_RADIUS_KM=2.0,
        NEARBY_STORE_MAX_RESULTS=5,
        INVENTORY_MIN_AVAILABLE_QUANTITY=1,
        STORE_DISTANCE_UNIT="km",
        ORDER_CURRENCY="INR",
        ORDER_ALLOW_EDIT=True,
        ORDER_ALLOW_DELETE=True,
        ORDER_DELETE_MODE="soft",
        ORDER_TAX_RATE=0.05,
        CORS_ALLOWED_ORIGINS="http://localhost:4200",
    )
    defaults.update(overrides)
    return Settings(**defaults)


@pytest.fixture()
def test_settings() -> Settings:
    return make_test_settings()


@pytest.fixture()
def db_session() -> Generator[Session, None, None]:
    engine = create_engine(
        "sqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    Base.metadata.create_all(bind=engine)
    TestingSessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False, expire_on_commit=False)
    session = TestingSessionLocal()
    seed_database(session)
    try:
        yield session
    finally:
        session.close()
        Base.metadata.drop_all(bind=engine)


@pytest.fixture()
def client(db_session: Session, test_settings: Settings) -> Generator[TestClient, None, None]:
    login_rate_limiter.reset()
    EmailService.test_outbox.clear()

    app = create_app()
    app.dependency_overrides[get_db] = lambda: db_session
    app.dependency_overrides[get_settings] = lambda: test_settings

    with TestClient(app) as c:
        yield c
