import { Directive, ElementRef, HostBinding, HostListener, Input, OnChanges, inject } from '@angular/core';
import { SecureDocumentService } from '../services/secure-document.service';
import { UploadedAttachment } from '../models/attachment.model';

type DocRef = Pick<UploadedAttachment, 'url' | 'storageKey'> & { mimeType?: string; filename?: string };

/** <img [appDocSrc]="doc"> — thumbnail of a private document, loaded with
 * the user's sign-in (see SecureDocumentService). Shows nothing if the user
 * may not see it. */
@Directive({ selector: 'img[appDocSrc]', standalone: true })
export class SecureDocSrcDirective implements OnChanges {
  @Input({ required: true }) appDocSrc!: DocRef | null | undefined;
  private readonly el = inject(ElementRef<HTMLImageElement>);
  private readonly docs = inject(SecureDocumentService);

  ngOnChanges() {
    const img = this.el.nativeElement as HTMLImageElement;
    img.removeAttribute('src');
    const doc = this.appDocSrc;
    if (!doc) return;
    this.docs
      .objectUrl(doc)
      .then((url) => {
        if (this.appDocSrc === doc) img.src = url;
      })
      .catch(() => (img.style.visibility = 'hidden'));
  }
}

/** <a [appDocOpen]="doc"> — opens a private document in a new tab. */
@Directive({ selector: 'a[appDocOpen]', standalone: true })
export class SecureDocOpenDirective {
  @Input({ required: true }) appDocOpen!: DocRef;
  private readonly docs = inject(SecureDocumentService);

  @HostBinding('attr.href') readonly href = '#';
  @HostBinding('attr.role') readonly role = 'button';

  @HostListener('click', ['$event'])
  onClick(event: MouseEvent) {
    event.preventDefault();
    event.stopPropagation();
    if (this.appDocOpen) this.docs.open(this.appDocOpen);
  }
}
