import { Component, ChangeDetectionStrategy } from '@angular/core';
import { Logo } from '../logo/logo';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-footer',
  imports: [Logo],
  templateUrl: './footer.html',
  styleUrl: './footer.scss',
})
export class Footer {}
