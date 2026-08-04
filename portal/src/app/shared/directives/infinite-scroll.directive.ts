import { Directive, ElementRef, EventEmitter, Input, OnDestroy, OnInit, Output, inject } from '@angular/core';

/**
 * Attach to a sentinel element right after a list/table's last row. Fires
 * `(scrolled)` once when the sentinel enters the viewport (200px early, so
 * the next page is loading before the user hits the literal bottom) —
 * driving auto "load next 10" instead of a manual button click. Re-arms
 * automatically once `loading` clears, so scrolling further keeps paging.
 */
@Directive({
  selector: '[appInfiniteScroll]',
  standalone: true,
})
export class InfiniteScrollDirective implements OnInit, OnDestroy {
  @Input() scrollDisabled = false;
  @Output() scrolled = new EventEmitter<void>();

  private el = inject(ElementRef<HTMLElement>);
  private observer?: IntersectionObserver;
  private fired = false;

  ngOnInit() {
    this.observer = new IntersectionObserver(
      (entries) => {
        const isVisible = entries[0]?.isIntersecting ?? false;
        if (isVisible && !this.scrollDisabled && !this.fired) {
          this.fired = true;
          this.scrolled.emit();
        } else if (!isVisible) {
          // Left the viewport — arm again for the next time it scrolls in.
          this.fired = false;
        }
      },
      { root: null, rootMargin: '200px', threshold: 0 },
    );
    this.observer.observe(this.el.nativeElement);
  }

  ngOnDestroy() {
    this.observer?.disconnect();
  }
}
