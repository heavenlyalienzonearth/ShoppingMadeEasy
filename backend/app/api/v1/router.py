from fastapi import APIRouter

from app.api.v1 import analytics, auth, orders, store_owner, stores, super_admin, webhooks

api_v1_router = APIRouter(prefix="/api/v1")
api_v1_router.include_router(auth.router)
api_v1_router.include_router(stores.router)
api_v1_router.include_router(orders.router)
api_v1_router.include_router(analytics.router)
api_v1_router.include_router(store_owner.router)
api_v1_router.include_router(super_admin.router)
api_v1_router.include_router(webhooks.router)
