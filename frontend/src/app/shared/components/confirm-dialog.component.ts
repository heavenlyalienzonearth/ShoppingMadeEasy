import { Component, EventEmitter, Input, Output } from '@angular/core';

@Component({
  selector: 'app-confirm-dialog',
  standalone: true,
  template: `
    @if (open) {
      <div class="backdrop" role="dialog" aria-modal="true" [attr.aria-label]="title">
        <div class="dialog card">
          <h3>{{ title }}</h3>
          <p>{{ message }}</p>
          <div class="actions">
            <button type="button" class="btn btn-secondary" (click)="cancelled.emit()">Cancel</button>
            <button type="button" class="btn" [class.btn-danger]="destructive" [class.btn-primary]="!destructive" (click)="confirmed.emit()">
              {{ confirmLabel }}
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
      background: rgba(12, 24, 18, 0.52);
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 1rem;
      z-index: 1000;
    }
    .dialog {
      width: 100%;
      max-width: 420px;
    }
    h3 { margin: 0 0 0.5rem; font-size: 1.15rem; }
    p { margin: 0 0 1.25rem; color: var(--text-muted); font-size: 0.95rem; }
    .actions { display: flex; justify-content: flex-end; gap: 0.75rem; }
  `],
})
export class ConfirmDialogComponent {
  @Input() open = false;
  @Input() title = 'Confirm Action';
  @Input() message = 'Are you sure you want to proceed?';
  @Input() confirmLabel = 'Confirm';
  @Input() destructive = true;
  @Output() confirmed = new EventEmitter<void>();
  @Output() cancelled = new EventEmitter<void>();
}
