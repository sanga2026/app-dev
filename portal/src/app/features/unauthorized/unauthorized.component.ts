import { Component, inject, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router, ActivatedRoute, RouterLink } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { AuthService } from '../auth/auth.service';
import { ButtonComponent } from '../../shared/components/ui/button/button.component';

@Component({
  selector: 'app-unauthorized',
  standalone: true,
  imports: [CommonModule, RouterLink, TranslateModule, ButtonComponent],
  templateUrl: './unauthorized.component.html',
})
export class UnauthorizedComponent implements OnInit {
  private route  = inject(ActivatedRoute);
  private router = inject(Router);
  private auth   = inject(AuthService);
  private translate = inject(TranslateService);

  resource      = '';
  action        = '';
  resourceLabel = '';

  ngOnInit() {
    this.route.queryParams.subscribe(params => {
      this.resource      = params['resource'] || '';
      this.action        = params['action']   || 'read';
      this.resourceLabel = this.resource
        ? this.translate.instant('PERMISSIONS.RESOURCES.' + this.resource)
        : '';
      if (this.resourceLabel === 'PERMISSIONS.RESOURCES.' + this.resource) this.resourceLabel = this.resource;
    });
  }

  goBack() {
    window.history.back();
  }
}
