import {
  ChangeDetectionStrategy, ChangeDetectorRef, Component, ElementRef, EventEmitter, Input, OnChanges, Output, ViewChild, inject,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TranslateModule } from '@ngx-translate/core';
import { ModalShellComponent } from '../../../../shared/components/ui/modal-shell/modal-shell.component';
import { ButtonComponent } from '../../../../shared/components/ui/button/button.component';

/** Largest side of the saved picture, in pixels (sharp enough for print at logo sizes). */
const MAX_SIDE = 1400;
/** Longest data URL the server accepts (keep in step with IMAGE_MAX_CHARS in the API). */
export const IMAGE_MAX_CHARS = 820_000;

type Aspect = 'free' | 'square' | 'wide' | 'banner';
const RATIO: Record<Aspect, number | null> = { free: null, square: 1, wide: 4 / 3, banner: 3 };
/** Crop box in image pixels (after rotation). */
interface Box { x: number; y: number; w: number; h: number }

/**
 * Crop and adjust a picture for a form: drag the box (or its corners), pick a
 * shape, turn it, and set brightness and contrast. The result is a PNG (when
 * the picture has see-through parts) or a JPEG, shrunk to fit what the server
 * accepts.
 */
@Component({
  selector: 'app-image-crop',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, ModalShellComponent, ButtonComponent],
  templateUrl: './image-crop.component.html',
  styleUrls: ['./image-crop.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ImageCropComponent implements OnChanges {
  private cdr = inject(ChangeDetectorRef);

  @Input() visible = false;
  @Input() src: string | null = null;
  @Output() visibleChange = new EventEmitter<boolean>();
  @Output() done = new EventEmitter<string>();

  @ViewChild('stage') stage?: ElementRef<HTMLDivElement>;

  readonly aspects: Aspect[] = ['free', 'square', 'wide', 'banner'];
  aspect: Aspect = 'free';
  rotation = 0;
  brightness = 100;
  contrast = 100;
  box: Box = { x: 0, y: 0, w: 0, h: 0 };
  /** Shown size of the picture on screen. */
  view = { w: 0, h: 0, k: 1 };
  /** The turned picture, drawn once per rotation. */
  turned: HTMLCanvasElement | null = null;
  turnedUrl = '';
  error = '';
  saving = false;
  private img: HTMLImageElement | null = null;
  private hasAlpha = false;

  ngOnChanges() {
    if (this.visible && this.src) this.load(this.src);
  }

  private load(src: string) {
    this.error = '';
    const img = new Image();
    img.onload = () => {
      this.img = img;
      this.hasAlpha = src.startsWith('data:image/png') || src.startsWith('data:image/webp') || src.startsWith('data:image/gif');
      this.rotation = 0;
      this.brightness = 100;
      this.contrast = 100;
      this.aspect = 'free';
      this.draw();
      this.box = { x: 0, y: 0, w: this.turned!.width, h: this.turned!.height };
      this.cdr.markForCheck();
    };
    img.onerror = () => { this.error = 'DOCS.CROP.BAD_FILE'; this.cdr.markForCheck(); };
    img.src = src;
  }

  /** Draws the picture turned by `rotation`, and fits it on screen. */
  private draw() {
    const img = this.img!;
    const turn = this.rotation % 180 !== 0;
    const c = document.createElement('canvas');
    c.width = turn ? img.naturalHeight : img.naturalWidth;
    c.height = turn ? img.naturalWidth : img.naturalHeight;
    const ctx = c.getContext('2d')!;
    ctx.translate(c.width / 2, c.height / 2);
    ctx.rotate((this.rotation * Math.PI) / 180);
    ctx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);
    this.turned = c;
    this.turnedUrl = c.toDataURL(this.hasAlpha ? 'image/png' : 'image/jpeg', 0.9);
    const k = Math.min(560 / c.width, 380 / c.height, 1);
    this.view = { w: Math.round(c.width * k), h: Math.round(c.height * k), k };
  }

  get filter(): string {
    return `brightness(${this.brightness}%) contrast(${this.contrast}%)`;
  }

  rotate() {
    if (!this.img) return;
    this.rotation = (this.rotation + 90) % 360;
    this.draw();
    this.box = { x: 0, y: 0, w: this.turned!.width, h: this.turned!.height };
    this.setAspect(this.aspect);
  }

  setAspect(a: Aspect) {
    this.aspect = a;
    const r = RATIO[a];
    const c = this.turned;
    if (!c) return;
    if (r) {
      let w = c.width, h = w / r;
      if (h > c.height) { h = c.height; w = h * r; }
      this.box = { x: (c.width - w) / 2, y: (c.height - h) / 2, w, h };
    } else {
      this.box = { x: 0, y: 0, w: c.width, h: c.height };
    }
    this.cdr.markForCheck();
  }

  reset() {
    if (this.src) this.load(this.src);
  }

  /** Move the box, or resize it from a corner ('nw', 'ne', 'sw', 'se'). */
  startDrag(e: PointerEvent, mode: 'move' | 'nw' | 'ne' | 'sw' | 'se') {
    e.preventDefault();
    e.stopPropagation();
    const c = this.turned;
    if (!c) return;
    const k = this.view.k;
    const start = { ...this.box };
    const [sx, sy] = [e.clientX, e.clientY];
    const r = RATIO[this.aspect];
    const min = Math.max(10, 20 / k);
    const move = (ev: PointerEvent) => {
      const dx = (ev.clientX - sx) / k;
      const dy = (ev.clientY - sy) / k;
      let { x, y, w, h } = start;
      if (mode === 'move') {
        x = Math.min(Math.max(0, x + dx), c.width - w);
        y = Math.min(Math.max(0, y + dy), c.height - h);
      } else {
        const right = x + w, bottom = y + h;
        if (mode.includes('w')) { x = Math.min(Math.max(0, x + dx), right - min); w = right - x; }
        if (mode.includes('e')) { w = Math.min(Math.max(min, w + dx), c.width - x); }
        if (mode.includes('n')) { y = Math.min(Math.max(0, y + dy), bottom - min); h = bottom - y; }
        if (mode.includes('s')) { h = Math.min(Math.max(min, h + dy), c.height - y); }
        if (r) {
          // Keep the shape: the height follows the width.
          h = w / r;
          if (mode.includes('n')) y = bottom - h;
          if (y < 0) { y = 0; h = bottom; w = h * r; if (mode.includes('w')) x = right - w; }
          if (y + h > c.height) { h = c.height - y; w = h * r; if (mode.includes('w')) x = right - w; }
        }
      }
      this.box = { x, y, w, h };
      this.cdr.detectChanges();
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  }

  close() {
    this.visibleChange.emit(false);
  }

  /** Cuts the box out, applies the adjustments and shrinks it until the server will take it. */
  apply() {
    const c = this.turned;
    if (!c) return;
    this.saving = true;
    const b = this.box;
    let side = Math.min(MAX_SIDE, Math.max(b.w, b.h));
    let quality = 0.88;
    let out = '';
    for (let tries = 0; tries < 8; tries++) {
      const k = side / Math.max(b.w, b.h);
      const o = document.createElement('canvas');
      o.width = Math.max(1, Math.round(b.w * k));
      o.height = Math.max(1, Math.round(b.h * k));
      const ctx = o.getContext('2d')!;
      if (!this.hasAlpha) { ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, o.width, o.height); }
      ctx.filter = this.filter;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(c, b.x, b.y, b.w, b.h, 0, 0, o.width, o.height);
      out = this.hasAlpha ? o.toDataURL('image/png') : o.toDataURL('image/jpeg', quality);
      if (out.length <= IMAGE_MAX_CHARS) break;
      side = Math.round(side * 0.75);
      quality = Math.max(0.6, quality - 0.08);
    }
    this.saving = false;
    if (out.length > IMAGE_MAX_CHARS) { this.error = 'DOCS.CROP.TOO_BIG'; this.cdr.markForCheck(); return; }
    this.done.emit(out);
    this.close();
  }
}
