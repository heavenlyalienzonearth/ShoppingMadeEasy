#!/usr/bin/env bash
set -euo pipefail

# Consolidated Hostinger Deployment + DB Migration/Seed/Cleanup Script for GreenBasket
# Usage:
#   bash deploy_hostinger.sh

cd /opt/apps/greenbasket && \
  git pull origin main && \
  (cd backend && \
    .venv/bin/pip install -q -e . && \
    .venv/bin/alembic upgrade head && \
    .venv/bin/python -m app.db.seed && \
    .venv/bin/python -m app.db.cleanup_test_orders --yes) && \
  (cd frontend && \
    npm ci && \
    npx ng build --configuration production) && \
  sudo chown -R www-data:www-data /opt/apps/greenbasket/frontend/dist/frontend/browser && \
  sudo systemctl daemon-reload && \
  sudo systemctl restart greenbasket-api && \
  sleep 3 && \
  (curl -fsS https://greenbasket.samarpya.tech/ready || \
    (sudo systemctl status greenbasket-api --no-pager && sudo journalctl -u greenbasket-api -n 30 --no-pager))
