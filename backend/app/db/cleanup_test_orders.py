from __future__ import annotations

import argparse
from collections import Counter
from datetime import datetime, timezone

from sqlalchemy import delete, select, update

from app.db.session import get_session_factory
from app.models import Order, Store, WalletTransaction, WhatsAppOrderRequest


def cleanup_test_orders(
    *,
    store_id: int | None = None,
    store_name: str | None = None,
    hard_delete: bool = False,
    include_whatsapp: bool = False,
    dry_run: bool = True,
) -> dict[str, int]:
    """Clean test orders for store owners (soft-delete by default, or hard-delete)."""
    session_factory = get_session_factory()
    now = datetime.now(timezone.utc)

    with session_factory() as db:
        store_stmt = select(Store)
        if store_id is not None:
            store_stmt = store_stmt.where(Store.StoreId == store_id)
        if store_name:
            store_stmt = store_stmt.where(Store.StoreName.ilike(f"%{store_name.strip()}%"))

        stores = db.scalars(store_stmt).all()
        if not stores:
            print("No matching stores found.")
            return {"orders_matched": 0, "orders_cleaned": 0, "whatsapp_cleaned": 0}

        target_store_ids = [s.StoreId for s in stores]
        store_map = {s.StoreId: s.StoreName for s in stores}

        order_stmt = select(Order).where(Order.StoreId.in_(target_store_ids))
        if not hard_delete:
            order_stmt = order_stmt.where(Order.DeletedAtUtc.is_(None))

        orders = db.scalars(order_stmt).all()
        by_store_status: Counter[tuple[str, str]] = Counter(
            (store_map.get(o.StoreId, f"Store#{o.StoreId}"), o.Status) for o in orders
        )

        wa_requests = []
        if include_whatsapp:
            wa_requests = db.scalars(
                select(WhatsAppOrderRequest).where(WhatsAppOrderRequest.StoreId.in_(target_store_ids))
            ).all()

        print("=== Test Order Cleanup Summary ===")
        print(f"Mode: {'DRY-RUN (no changes written)' if dry_run else ('HARD DELETE' if hard_delete else 'SOFT DELETE')}")
        print(f"Stores matched: {', '.join(f'{s.StoreId}:{s.StoreName}' for s in stores)}")
        print(f"Orders matched: {len(orders)}")
        for (sname, status), count in sorted(by_store_status.items()):
            print(f"  - {sname} | status={status}: {count}")
        if include_whatsapp:
            print(f"WhatsApp requests matched: {len(wa_requests)}")

        if dry_run or (not orders and not wa_requests):
            if dry_run and (orders or wa_requests):
                print("\nRe-run with --yes to apply cleanup.")
            return {
                "orders_matched": len(orders),
                "orders_cleaned": 0,
                "whatsapp_cleaned": 0,
            }

        order_ids = [o.OrderId for o in orders]
        if hard_delete and order_ids:
            db.execute(
                update(WalletTransaction)
                .where(WalletTransaction.OrderId.in_(order_ids))
                .values(OrderId=None)
            )
            db.execute(
                update(WhatsAppOrderRequest)
                .where(WhatsAppOrderRequest.OrderId.in_(order_ids))
                .values(OrderId=None)
            )
            for order in orders:
                db.delete(order)
        else:
            for order in orders:
                order.DeletedAtUtc = now
                order.UpdatedAtUtc = now

        wa_deleted = 0
        if include_whatsapp and wa_requests:
            wa_deleted = len(wa_requests)
            db.execute(
                delete(WhatsAppOrderRequest).where(WhatsAppOrderRequest.StoreId.in_(target_store_ids))
            )

        db.commit()
        print(f"\nCleanup complete: {len(orders)} orders cleaned, {wa_deleted} WhatsApp requests removed.")
        return {
            "orders_matched": len(orders),
            "orders_cleaned": len(orders),
            "whatsapp_cleaned": wa_deleted,
        }


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Clean test orders for Store Owners (run in Hostinger web console)."
    )
    parser.add_argument("--store-id", type=int, default=None, help="Target a specific StoreId.")
    parser.add_argument("--store-name", type=str, default=None, help="Filter stores by name substring.")
    parser.add_argument(
        "--hard-delete",
        action="store_true",
        help="Permanently delete Order & OrderItem rows instead of soft-deleting (DeletedAtUtc).",
    )
    parser.add_argument(
        "--include-whatsapp",
        action="store_true",
        help="Also delete WhatsAppOrderRequests for the target store(s).",
    )
    parser.add_argument(
        "--yes",
        action="store_true",
        help="Apply changes. Without --yes, runs as a dry-run preview.",
    )
    args = parser.parse_args()

    cleanup_test_orders(
        store_id=args.store_id,
        store_name=args.store_name,
        hard_delete=args.hard_delete,
        include_whatsapp=args.include_whatsapp,
        dry_run=not args.yes,
    )


if __name__ == "__main__":
    main()
