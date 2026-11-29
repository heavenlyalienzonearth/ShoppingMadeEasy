import { CommonModule } from '@angular/common';
import { Component, EventEmitter, Input, Output } from '@angular/core';

@Component({
  selector: 'app-pickup-reminder-modal',
  standalone: true,
  imports: [CommonModule],
  template: `
    @if (open) {
      <div class="backdrop" role="dialog" aria-modal="true" aria-label="Order modification locked">
        <div class="modal-card card">
          <div class="modal-icon">⏰</div>
          <h2>Order Locked Within {{ cutoffHours }} Hours of Delivery</h2>
          <p class="lead">
            Your scheduled delivery for <strong>{{ orderRef }}</strong> is less than
            <strong>{{ cutoffHours }} hours</strong> away, so this order can no longer be modified.
          </p>

          <div class="eco-reminder">
            <div class="eco-title">🌿 Next Time: Pick Up &amp; Save!</div>
            <p>
              Did you know? Picking up your groceries yourself — especially by <strong>walking or cycling</strong> —
              keeps you active, cuts carbon emissions, and earns you
              <strong>{{ pickupRewardPct }}%</strong> back in your wallet on the total price
              (plus an extra <strong>+{{ greenBonusPct }}%</strong> when verified by store security)!
            </p>
            <div class="eco-tagline">Healthier You. Greener Earth.</div>
          </div>

          <div class="actions">
            <button type="button" class="btn btn-primary" (click)="closed.emit()">
              Got It
            </button>
          </div>
        </div>
      </div>
    }
  `,
  styles: [`
    .backdrop {
      position: fixed;
      inset: 0;
      background: rgba(12, 24, 18, 0.58);
      backdrop-filter: blur(3px);
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 1rem;
      z-index: 1100;
    }
    .modal-card {
      width: 100%;
      max-width: 480px;
      padding: 1.75rem;
      text-align: center;
      animation: popIn 0.25s ease;
    }
    .modal-icon {
      width: 54px;
      height: 54px;
      margin: 0 auto 0.85rem;
      border-radius: 50%;
      background: var(--warning-soft);
      display: grid;
      place-items: center;
      font-size: 1.6rem;
    }
    h2 { margin: 0 0 0.5rem; font-size: 1.25rem; color: var(--text); }
    .lead { margin: 0 0 1.15rem; color: var(--text-muted); font-size: 0.94rem; }
    .eco-reminder {
      text-align: left;
      background: linear-gradient(135deg, #e8f6ee 0%, #f4fbf7 100%);
      border: 1px solid #b7dfc9;
      border-radius: var(--radius-sm);
      padding: 1rem;
      margin-bottom: 1.25rem;
    }
    .eco-title { font-weight: 800; color: var(--primary); margin-bottom: 0.35rem; font-size: 0.98rem; }
    .eco-reminder p { margin: 0 0 0.5rem; font-size: 0.88rem; color: var(--text); line-height: 1.5; }
    .eco-tagline { font-size: 0.78rem; font-weight: 800; color: var(--primary); letter-spacing: 0.04em; }
    .actions { display: flex; justify-content: center; }
    @keyframes popIn {
      from { transform: scale(0.94); opacity: 0; }
      to { transform: scale(1); opacity: 1; }
    }
  `],
})
export class PickupReminderModalComponent {
  @Input() open = false;
  @Input() orderRef = '';
  @Input() cutoffHours = 3;
  @Input() pickupRewardPct = 1.0;
  @Input() greenBonusPct = 0.3;
  @Output() closed = new EventEmitter<void>();
}
