import { Component, inject, ChangeDetectionStrategy } from '@angular/core';
import { ToastService } from './toast.service';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-toast-container',
  templateUrl: './toast-container.html',
})
export class ToastContainer {
  
  protected readonly toastService = inject(ToastService);

}
