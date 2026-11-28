from __future__ import annotations

import re
from fastapi.testclient import TestClient

from app.services.email_service import EmailService


def register_and_login(
    client: TestClient,
    email: str = "alice@example.com",
    password: str = "StrongPass1234",
    full_name: str = "Alice Johnson",
) -> str:
    reg = client.post(
        "/api/v1/auth/register",
        json={
            "full_name": full_name,
            "email": email,
            "password": password,
            "confirm_password": password,
            "accept_terms": True,
        },
    )
    assert reg.status_code == 201, reg.text
    login = client.post(
        "/api/v1/auth/login",
        json={"email": email, "password": password, "remember_me": True},
    )
    assert login.status_code == 200, login.text
    return login.json()["access_token"]


def test_registration_and_duplicate_email_rejection(client: TestClient) -> None:
    res = client.post(
        "/api/v1/auth/register",
        json={
            "full_name": "Priya Sharma",
            "email": "priya@example.com",
            "password": "ValidPassword123",
            "confirm_password": "ValidPassword123",
            "accept_terms": True,
            "role": "admin",  # Should be ignored
        },
    )
    assert res.status_code == 201
    data = res.json()
    assert data["email"] == "priya@example.com"
    assert data["role"] == "customer"

    dup = client.post(
        "/api/v1/auth/register",
        json={
            "full_name": "Priya Duplicate",
            "email": "PRIYA@example.com",
            "password": "ValidPassword123",
            "confirm_password": "ValidPassword123",
            "accept_terms": True,
        },
    )
    assert dup.status_code == 409


def test_protected_endpoint_rejects_unauthenticated(client: TestClient) -> None:
    res = client.get("/api/v1/orders")
    assert res.status_code == 401


def test_login_logout_and_refresh_flow(client: TestClient) -> None:
    token = register_and_login(client)
    me = client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert me.status_code == 200
    assert me.json()["email"] == "alice@example.com"

    # Refresh using cookies + CSRF header
    csrf = client.cookies.get("gm_csrf_token")
    refreshed = client.post("/api/v1/auth/refresh", headers={"X-CSRF-Token": csrf or ""})
    assert refreshed.status_code == 200
    assert "access_token" in refreshed.json()

    # Logout revokes refresh token
    out = client.post("/api/v1/auth/logout")
    assert out.status_code == 200
    refreshed_after = client.post("/api/v1/auth/refresh")
    assert refreshed_after.status_code == 401


def test_forgot_and_reset_password_single_use(client: TestClient) -> None:
    register_and_login(client, email="resetuser@example.com")

    # Non-existent email returns same generic 200 response
    unknown = client.post("/api/v1/auth/forgot-password", json={"email": "nobody@example.com"})
    assert unknown.status_code == 200

    known = client.post("/api/v1/auth/forgot-password", json={"email": "resetuser@example.com"})
    assert known.status_code == 200
    assert known.json()["message"] == unknown.json()["message"]
    assert len(EmailService.test_outbox) == 1

    match = re.search(r"token=([A-Za-z0-9_\-]+)", EmailService.test_outbox[0].body)
    assert match is not None
    raw_token = match.group(1)

    reset_ok = client.post(
        "/api/v1/auth/reset-password",
        json={
            "token": raw_token,
            "new_password": "NewStrongPass999",
            "confirm_password": "NewStrongPass999",
        },
    )
    assert reset_ok.status_code == 200

    # Reuse must fail
    reset_reuse = client.post(
        "/api/v1/auth/reset-password",
        json={
            "token": raw_token,
            "new_password": "AnotherPass999",
            "confirm_password": "AnotherPass999",
        },
    )
    assert reset_reuse.status_code == 400

    # Login with new password succeeds
    login_new = client.post(
        "/api/v1/auth/login",
        json={"email": "resetuser@example.com", "password": "NewStrongPass999"},
    )
    assert login_new.status_code == 200
