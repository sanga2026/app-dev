import { Component, inject, OnInit, ChangeDetectorRef, ChangeDetectionStrategy, Output, EventEmitter, HostListener, ElementRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { TranslateModule } from '@ngx-translate/core';
import { AuthService } from '../../features/auth/auth.service';
import { AppInstallService } from '../../core/services/app-install.service';
import { roleTypeLabel } from '../../shared/utils/role-type-label.util';
import { NotificationBellComponent } from '../../shared/components/notification-bell/notification-bell.component';
import { WorkingDateSwitchComponent } from '../../shared/components/working-date/working-date-switch.component';
import { PlatformLanguageService, PlatformLanguage } from '../../core/services/platform-language.service';
import { QuickSearchComponent } from '../../shared/components/quick-search/quick-search.component';

@Component({
  selector: 'app-header',
  standalone: true,
  imports: [CommonModule, TranslateModule, NotificationBellComponent, WorkingDateSwitchComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './header.component.html',
})
export class HeaderComponent implements OnInit {
  // Mobile-only hamburger — the sidebar is an off-canvas drawer below the
  // `md` breakpoint (see layout.component.html), and the header is the only
  // always-visible chrome there to trigger it open.
  @Output() menuClick = new EventEmitter<void>();
  /** Opens quick search (the layout owns the window). */
  @Output() searchClick = new EventEmitter<void>();

  private authService = inject(AuthService);
  private router      = inject(Router);
  private http        = inject(HttpClient);
  private cdr         = inject(ChangeDetectorRef);
  readonly appInstall = inject(AppInstallService);
  private languageSvc = inject(PlatformLanguageService);
  private host        = inject(ElementRef<HTMLElement>);

  // ── Theme and language: one click, saved to the profile straight away ──
  get isDark(): boolean { return this.authService.isDarkMode$.value; }
  get canQuickSearch(): boolean { return QuickSearchComponent.canUse(this.authService); }
  get currentLang(): string { return this.authService.language$.value || 'en'; }
  languages: PlatformLanguage[] = [];
  langMenuOpen = false;
  private languagesLoaded = false;

  toggleTheme() {
    this.authService.saveThemePreference(!this.isDark);
    this.cdr.markForCheck();
  }

  toggleLangMenu() {
    this.langMenuOpen = !this.langMenuOpen;
    // The list is only fetched the first time someone opens the menu.
    if (this.langMenuOpen && !this.languagesLoaded) {
      this.languagesLoaded = true;
      this.languageSvc.getAll().subscribe({
        next: (l) => { this.languages = l.filter((x) => x.isActive !== false); this.cdr.markForCheck(); },
        error: () => { this.languagesLoaded = false; this.cdr.markForCheck(); },
      });
    }
    this.cdr.markForCheck();
  }

  pickLanguage(code: string) {
    this.langMenuOpen = false;
    if (code !== this.currentLang) this.authService.saveLanguagePreference(code);
    this.cdr.markForCheck();
  }

  @HostListener('document:click', ['$event'])
  onDocClick(e: MouseEvent) {
    if (!this.langMenuOpen) return;
    const menu = this.host.nativeElement.querySelector('[data-testid=header-language]');
    if (menu && !menu.contains(e.target as Node)) { this.langMenuOpen = false; this.cdr.markForCheck(); }
  }

  @HostListener('document:keydown.escape')
  onEscape() { if (this.langMenuOpen) { this.langMenuOpen = false; this.cdr.markForCheck(); } }

  currentUser: any = null;
  userInitials = '??';
  readonly roleTypeLabel = roleTypeLabel;

  // Platform-level per-bank feature exclusion (Platform Settings > Feature
  // Access) — hides the bell entirely for an excluded tenant, same
  // reasoning as the chat widget's isFeatureExcluded('chat') check.
  public get notificationsExcluded(): boolean {
    return this.authService.isFeatureExcluded('notifications');
  }

  /** Branch details — shown in header for branch-scoped users */
  branchName    = '';
  branchIfsc    = '';
  branchCity    = '';
  isBranchUser  = false;

  ngOnInit() {
    this.currentUser = this.authService.getUserProfile();
    if (this.currentUser) {
      const f = this.currentUser.firstName || '';
      const l = this.currentUser.lastName  || '';
      this.userInitials = f && l
        ? (f[0] + l[0]).toUpperCase()
        : (this.currentUser.fullName || '??').split(' ').map((n: string) => n[0]).join('').substring(0, 2).toUpperCase();

      // Load branch info if the user is branch-scoped
      this.isBranchUser = !!(this.currentUser.bankId && this.currentUser.branchId);
      if (this.isBranchUser) {
        this.loadBranch(this.currentUser.bankId, this.currentUser.branchId);
      }
    }
  }

  private loadBranch(bankId: string, branchId: string) {
    this.http.get<any>(`/banks/${bankId}/branches/${branchId}`)
      .subscribe({
        next: (res) => {
          const b = res.data ?? res;
          this.branchName = b.name || '';
          this.branchIfsc = b.ifsc || '';
          this.branchCity = b.city || '';
          this.cdr.markForCheck();
        },
        // Loan/KYC Officer have no `branches` permission (they don't manage
        // branches, they just work in one) — this 403s for them specifically.
        // Purely cosmetic (the header badge just stays blank), so swallow it
        // rather than leaving an uncaught 403 in the console on every load.
        error: () => {},
      });
  }

  goToProfile()  { this.router.navigate(['/profile']); }

  installApp(): void {
    void this.appInstall.install();
  }
}
