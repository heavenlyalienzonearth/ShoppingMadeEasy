from __future__ import annotations

from fastapi.testclient import TestClient


def test_super_admin_store_and_owner_onboarding(client: TestClient) -> None:
    sa_login = client.post(
        "/api/v1/auth/login",
        json={"email": "superadmin@freshcart.example.com", "password": "SuperAdmin1234!"},
    )
    assert sa_login.status_code == 200, sa_login.text
    assert sa_login.json()["user"]["role"] == "super_admin"
    sa_headers = {"Authorization": f"Bearer {sa_login.json()['access_token']}"}

    # Regular store owner cannot access SuperAdmin endpoints
    owner_login = client.post(
        "/api/v1/auth/login",
        json={"email": "owner.indiranagar@freshcart.example.com", "password": "StoreOwner1234!"},
    )
    assert owner_login.status_code == 200
    owner_headers = {"Authorization": f"Bearer {owner_login.json()['access_token']}"}
    assert client.get("/api/v1/super-admin/stores", headers=owner_headers).status_code == 403

    # SuperAdmin onboards a new store with initial owner
    create_res = client.post(
        "/api/v1/super-admin/stores",
        headers=sa_headers,
        json={
            "store_name": "FreshCart Jayanagar",
            "address": "4th Block, Jayanagar",
            "area": "Jayanagar",
            "city": "Bengaluru",
            "owner_full_name": "Jayanagar Owner",
            "owner_email": "owner.jayanagar@freshcart.example.com",
            "owner_password": "StoreOwner1234!",
        },
    )
    assert create_res.status_code == 201, create_res.text
    created = create_res.json()
    assert created["store_name"] == "FreshCart Jayanagar"
    assert len(created["owners"]) == 1
    first_owner_id = created["owners"][0]["user_id"]
    store_id = created["store_id"]

    # Add second owner, then remove first owner
    add_owner = client.post(
        f"/api/v1/super-admin/stores/{store_id}/owners",
        headers=sa_headers,
        json={
            "full_name": "Second Jayanagar Owner",
            "email": "owner2.jayanagar@freshcart.example.com",
            "password": "StoreOwner1234!",
        },
    )
    assert add_owner.status_code == 201, add_owner.text
    assert len(add_owner.json()["owners"]) == 2

    rem_owner = client.delete(
        f"/api/v1/super-admin/stores/{store_id}/owners/{first_owner_id}",
        headers=sa_headers,
    )
    assert rem_owner.status_code == 200, rem_owner.text
    assert len(rem_owner.json()["owners"]) == 1


def test_owner_team_co_owner_and_supervisor_multi_system_rbac(client: TestClient) -> None:
    owner_login = client.post(
        "/api/v1/auth/login",
        json={"email": "owner.indiranagar@freshcart.example.com", "password": "StoreOwner1234!"},
    )
    assert owner_login.status_code == 200
    owner_headers = {"Authorization": f"Bearer {owner_login.json()['access_token']}"}

    # Co-Owner requires 18+ confirmation
    bad_co = client.post(
        "/api/v1/store-owner/team",
        headers=owner_headers,
        json={
            "full_name": "Minor Kid",
            "email": "minor@freshcart.example.com",
            "password": "CoOwner1234!",
            "role": "co_owner",
            "co_owner_relationship": "Adult Child (18+)",
            "age_confirmed_18_plus": False,
        },
    )
    assert bad_co.status_code == 400

    # Add Co-Owner (Wife / Spouse, 18+)
    co_res = client.post(
        "/api/v1/store-owner/team",
        headers=owner_headers,
        json={
            "full_name": "Ananya Co-Owner",
            "email": "coowner.indiranagar@freshcart.example.com",
            "password": "CoOwner1234!",
            "role": "co_owner",
            "co_owner_relationship": "Wife / Spouse",
            "age_confirmed_18_plus": True,
        },
    )
    assert co_res.status_code == 201, co_res.text

    # Add a second staff/supervisor for transfer test
    sup2_res = client.post(
        "/api/v1/store-owner/team",
        headers=owner_headers,
        json={
            "full_name": "Backup Staff",
            "email": "backup.indiranagar@freshcart.example.com",
            "password": "Supervisor1234!",
            "role": "store_staff",
        },
    )
    assert sup2_res.status_code == 201, sup2_res.text
    backup_id = sup2_res.json()["user_id"]

    # Co-Owner can access Owner-only endpoints (team & audit logs)
    co_login = client.post(
        "/api/v1/auth/login",
        json={"email": "coowner.indiranagar@freshcart.example.com", "password": "CoOwner1234!"},
    )
    assert co_login.status_code == 200
    assert co_login.json()["user"]["role"] == "co_owner"
    co_headers = {"Authorization": f"Bearer {co_login.json()['access_token']}"}
    team_list = client.get("/api/v1/store-owner/team", headers=co_headers)
    assert team_list.status_code == 200
    assert client.get("/api/v1/store-owner/audit-logs", headers=co_headers).status_code == 200

    # Supervisor can log in on multiple systems simultaneously under the same store
    sup_login_1 = client.post(
        "/api/v1/auth/login",
        json={"email": "supervisor.indiranagar@freshcart.example.com", "password": "Supervisor1234!"},
    )
    sup_login_2 = client.post(
        "/api/v1/auth/login",
        json={"email": "supervisor.indiranagar@freshcart.example.com", "password": "Supervisor1234!"},
    )
    assert sup_login_1.status_code == 200 and sup_login_2.status_code == 200
    sup_h1 = {"Authorization": f"Bearer {sup_login_1.json()['access_token']}"}
    sup_h2 = {"Authorization": f"Bearer {sup_login_2.json()['access_token']}"}

    assert client.get("/api/v1/store-owner/orders", headers=sup_h1).status_code == 200
    assert client.get("/api/v1/store-owner/orders", headers=sup_h2).status_code == 200

    # Supervisor cannot access Owner-only team management or SuperAdmin
    assert client.get("/api/v1/store-owner/team", headers=sup_h1).status_code == 403
    assert client.get("/api/v1/super-admin/stores", headers=sup_h1).status_code == 403

    # Transfer supervisor role from seeded supervisor to backup staff
    seeded_sup_id = sup_login_1.json()["user"]["user_id"]
    transfer_res = client.post(
        "/api/v1/store-owner/team/transfer-supervisor",
        headers=owner_headers,
        json={"from_user_id": seeded_sup_id, "to_user_id": backup_id},
    )
    assert transfer_res.status_code == 200, transfer_res.text
    assert transfer_res.json()["from_user"]["role"] == "store_staff"
    assert transfer_res.json()["to_user"]["role"] == "supervisor"
