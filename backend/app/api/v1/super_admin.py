from __future__ import annotations

from decimal import Decimal

from fastapi import APIRouter, Depends, status
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.core.exceptions import AppError, ForbiddenError, NotFoundError
from app.core.security import hash_password
from app.db.session import get_db
from app.models import Order, Store, User
from app.services import enterprise_ops_service

router = APIRouter(tags=["SuperAdmin"])


def _require_super_admin(user: User) -> User:
    if user.Role != "super_admin":
        raise ForbiddenError("SuperAdmin access required.")
    return user


class SuperAdminCreateStoreRequest(BaseModel):
    store_name: str = Field(..., min_length=2, max_length=150)
    address: str = Field(..., min_length=4, max_length=300)
    area: str = Field(..., min_length=2, max_length=100)
    city: str = Field(..., min_length=2, max_length=100)
    opening_hours: str | None = Field(default="7:00 AM - 10:00 PM", max_length=120)
    description: str | None = None
    gstin: str | None = Field(default=None, max_length=20)
    whatsapp_number: str | None = Field(default=None, max_length=24)
    pickup_reward_pct: Decimal = Field(default=Decimal("1.00"), ge=Decimal("0.00"), le=Decimal("20.00"))
    # Optional initial owner during first-time onboarding
    owner_full_name: str | None = Field(default=None, min_length=2, max_length=150)
    owner_email: EmailStr | None = None
    owner_password: str | None = Field(default=None, min_length=8, max_length=128)
    owner_phone: str | None = Field(default=None, max_length=24)


class SuperAdminAssignOwnerRequest(BaseModel):
    full_name: str = Field(..., min_length=2, max_length=150)
    email: EmailStr
    password: str = Field(..., min_length=8, max_length=128)
    phone_number: str | None = Field(default=None, max_length=24)


def _serialize_store_with_owners(db: Session, store: Store) -> dict:
    users = db.scalars(select(User).where(User.StoreId == store.StoreId)).all()
    owners = [
        {
            "user_id": u.UserId,
            "full_name": u.FullName,
            "email": u.Email,
            "phone_number": u.PhoneNumber,
            "is_active": u.IsActive,
            "created_at_utc": u.CreatedAtUtc.isoformat() if u.CreatedAtUtc else None,
        }
        for u in users
        if u.Role == "store_owner"
    ]
    co_owners_count = sum(1 for u in users if u.Role == "co_owner" and u.IsActive)
    supervisors_count = sum(1 for u in users if u.Role == "supervisor" and u.IsActive)
    return {
        "store_id": store.StoreId,
        "store_name": store.StoreName,
        "address": store.Address,
        "area": store.Area,
        "city": store.City,
        "opening_hours": store.OpeningHours,
        "gstin": store.Gstin,
        "whatsapp_number": store.WhatsAppNumber,
        "pickup_reward_pct": str(store.PickupRewardPct),
        "is_active": store.IsActive,
        "owners": owners,
        "co_owners_count": co_owners_count,
        "supervisors_count": supervisors_count,
    }


@router.get("/super-admin/stores")
def list_all_stores_for_super_admin(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[dict]:
    _require_super_admin(current_user)
    stores = db.scalars(select(Store).order_by(Store.StoreId.asc())).all()
    return [_serialize_store_with_owners(db, s) for s in stores]


@router.post("/super-admin/stores", status_code=status.HTTP_201_CREATED)
def create_store_and_optional_owner(
    payload: SuperAdminCreateStoreRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    _require_super_admin(current_user)
    if db.scalar(select(Store).where(Store.StoreName == payload.store_name.strip())):
        raise AppError("A store with this name already exists.", code="STORE_EXISTS")

    has_any_owner_field = any(
        [payload.owner_full_name, payload.owner_email, payload.owner_password]
    )
    if has_any_owner_field and not all(
        [payload.owner_full_name, payload.owner_email, payload.owner_password]
    ):
        raise AppError(
            "Provide owner_full_name, owner_email, and owner_password together when onboarding an owner.",
            code="INCOMPLETE_OWNER_DETAILS",
        )

    if payload.owner_email:
        norm_email = payload.owner_email.strip().lower()
        if db.scalar(select(User).where(User.Email == norm_email)):
            raise AppError("An account with this owner email already exists.", code="EMAIL_EXISTS")

    store = Store(
        StoreName=payload.store_name.strip(),
        Address=payload.address.strip(),
        Area=payload.area.strip(),
        City=payload.city.strip(),
        OpeningHours=payload.opening_hours,
        Description=payload.description,
        Gstin=payload.gstin.strip() if payload.gstin else None,
        WhatsAppNumber=payload.whatsapp_number.strip() if payload.whatsapp_number else None,
        PickupRewardPct=payload.pickup_reward_pct,
        IsActive=True,
    )
    db.add(store)
    db.flush()

    if payload.owner_email and payload.owner_full_name and payload.owner_password:
        owner = User(
            FullName=payload.owner_full_name.strip(),
            Email=payload.owner_email.strip().lower(),
            PasswordHash=hash_password(payload.owner_password),
            Role="store_owner",
            StoreId=store.StoreId,
            PhoneNumber=payload.owner_phone.strip() if payload.owner_phone else None,
            Timezone=current_user.Timezone or "Asia/Kolkata",
            IsActive=True,
        )
        db.add(owner)

    db.commit()
    db.refresh(store)
    enterprise_ops_service.record_audit_log(
        db,
        store_id=store.StoreId,
        user=current_user,
        action_type="super_admin_onboard_store",
        entity_type="Store",
        entity_id=store.StoreId,
        details=f"SuperAdmin onboarded store {store.StoreName}",
    )
    return _serialize_store_with_owners(db, store)


@router.post("/super-admin/stores/{store_id}/owners", status_code=status.HTTP_201_CREATED)
def add_store_owner(
    store_id: int,
    payload: SuperAdminAssignOwnerRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    _require_super_admin(current_user)
    store = db.scalar(select(Store).where(Store.StoreId == store_id))
    if not store:
        raise NotFoundError("Store not found.", code="STORE_NOT_FOUND")

    email = payload.email.strip().lower()
    if db.scalar(select(User).where(User.Email == email)):
        raise AppError("An account with this email already exists.", code="EMAIL_EXISTS")

    owner = User(
        FullName=payload.full_name.strip(),
        Email=email,
        PasswordHash=hash_password(payload.password),
        Role="store_owner",
        StoreId=store.StoreId,
        PhoneNumber=payload.phone_number.strip() if payload.phone_number else None,
        Timezone=current_user.Timezone or "Asia/Kolkata",
        IsActive=True,
    )
    db.add(owner)
    db.commit()
    db.refresh(owner)
    enterprise_ops_service.record_audit_log(
        db,
        store_id=store.StoreId,
        user=current_user,
        action_type="super_admin_add_owner",
        entity_type="User",
        entity_id=owner.UserId,
        details=f"SuperAdmin added owner {owner.FullName} ({owner.Email}) to {store.StoreName}",
    )
    return _serialize_store_with_owners(db, store)


@router.delete("/super-admin/stores/{store_id}/owners/{user_id}")
def remove_store_owner(
    store_id: int,
    user_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    _require_super_admin(current_user)
    store = db.scalar(select(Store).where(Store.StoreId == store_id))
    if not store:
        raise NotFoundError("Store not found.", code="STORE_NOT_FOUND")

    owner = db.scalar(
        select(User).where(
            User.UserId == user_id,
            User.StoreId == store_id,
            User.Role == "store_owner",
        )
    )
    if not owner:
        raise NotFoundError("Store owner not found for this store.", code="OWNER_NOT_FOUND")

    owner_email = owner.Email
    owner_name = owner.FullName
    has_orders = db.scalar(select(Order.OrderId).where(Order.UserId == owner.UserId)) is not None
    if has_orders:
        owner.IsActive = False
        owner.Role = "customer"
        owner.StoreId = None
    else:
        db.delete(owner)

    db.commit()
    enterprise_ops_service.record_audit_log(
        db,
        store_id=store.StoreId,
        user=current_user,
        action_type="super_admin_remove_owner",
        entity_type="User",
        entity_id=user_id,
        details=f"SuperAdmin removed owner {owner_name} ({owner_email}) from {store.StoreName}",
    )
    return _serialize_store_with_owners(db, store)
