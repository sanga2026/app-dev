import { Component, ElementRef, OnDestroy, OnInit, QueryList, ViewChildren, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';
import { Subject, takeUntil } from 'rxjs';
import { GlobalSettingsService } from '../../core/services/global-settings.service';

interface Pillar { icon: string; gradient: string; titleKey: string; descKey: string; }
interface Step { number: number; icon: string; titleKey: string; descKey: string; }
interface LeadershipRole { icon: string; gradient: string; titleKey: string; descKey: string; }

@Component({
  selector: 'app-about',
  standalone: true,
  imports: [CommonModule, TranslateModule],
  templateUrl: './about.component.html',
})
export class AboutComponent implements OnInit, OnDestroy {
  private readonly settingsService = inject(GlobalSettingsService);

  // Reveal-on-scroll targets — populated after the view renders (see
  // ngAfterViewInit via the setter below); each element starts invisible in
  // the template (`reveal` class) and gets `reveal-visible` appended the
  // first time it crosses the viewport, never removed again (a one-shot
  // entrance, not a scroll-triggered replay).
  @ViewChildren('revealEl') set revealElements(elements: QueryList<ElementRef<HTMLElement>>) {
    if (!elements || elements.length === 0) return;
    elements.forEach(el => this.observer?.observe(el.nativeElement));
  }
  private observer: IntersectionObserver | null = null;
  private destroy$ = new Subject<void>();

  public aboutUsText = '';
  public supportEmail = 'support@s-market.com';
  public supportPhone = '+91 80 4567 8900';

  public readonly pillars: Pillar[] = [
    { icon: 'pi-shield', gradient: 'from-indigo-500 to-blue-500', titleKey: 'ABOUT.PILLARS.SECURITY_TITLE', descKey: 'ABOUT.PILLARS.SECURITY_DESC' },
    { icon: 'pi-sitemap', gradient: 'from-blue-500 to-sky-500', titleKey: 'ABOUT.PILLARS.ISOLATION_TITLE', descKey: 'ABOUT.PILLARS.ISOLATION_DESC' },
    { icon: 'pi-bolt', gradient: 'from-amber-500 to-orange-500', titleKey: 'ABOUT.PILLARS.LEDGER_TITLE', descKey: 'ABOUT.PILLARS.LEDGER_DESC' },
    { icon: 'pi-check-square', gradient: 'from-emerald-500 to-teal-500', titleKey: 'ABOUT.PILLARS.WORKFLOWS_TITLE', descKey: 'ABOUT.PILLARS.WORKFLOWS_DESC' },
    { icon: 'pi-sliders-h', gradient: 'from-purple-500 to-fuchsia-500', titleKey: 'ABOUT.PILLARS.CONFIGURABLE_TITLE', descKey: 'ABOUT.PILLARS.CONFIGURABLE_DESC' },
    { icon: 'pi-file-check', gradient: 'from-rose-500 to-pink-500', titleKey: 'ABOUT.PILLARS.COMPLIANCE_TITLE', descKey: 'ABOUT.PILLARS.COMPLIANCE_DESC' },
  ];

  public readonly steps: Step[] = [
    { number: 1, icon: 'pi-building-columns', titleKey: 'ABOUT.STEPS.STEP1_TITLE', descKey: 'ABOUT.STEPS.STEP1_DESC' },
    { number: 2, icon: 'pi-users', titleKey: 'ABOUT.STEPS.STEP2_TITLE', descKey: 'ABOUT.STEPS.STEP2_DESC' },
    { number: 3, icon: 'pi-id-card', titleKey: 'ABOUT.STEPS.STEP3_TITLE', descKey: 'ABOUT.STEPS.STEP3_DESC' },
    { number: 4, icon: 'pi-chart-line', titleKey: 'ABOUT.STEPS.STEP4_TITLE', descKey: 'ABOUT.STEPS.STEP4_DESC' },
  ];

  // Role-based placeholder cards, not real individuals — this platform has
  // no actual public leadership roster to draw from, so generic icon
  // avatars + role titles stand in for photos rather than inventing names
  // or likenesses for people who don't exist.
  public readonly leadership: LeadershipRole[] = [
    { icon: 'pi-star', gradient: 'from-indigo-500 to-purple-500', titleKey: 'ABOUT.ROLES.CEO_TITLE', descKey: 'ABOUT.ROLES.CEO_DESC' },
    { icon: 'pi-cog', gradient: 'from-blue-500 to-cyan-500', titleKey: 'ABOUT.ROLES.CTO_TITLE', descKey: 'ABOUT.ROLES.CTO_DESC' },
    { icon: 'pi-shield', gradient: 'from-emerald-500 to-green-500', titleKey: 'ABOUT.ROLES.COMPLIANCE_TITLE', descKey: 'ABOUT.ROLES.COMPLIANCE_DESC' },
    { icon: 'pi-heart', gradient: 'from-rose-500 to-orange-500', titleKey: 'ABOUT.ROLES.SUCCESS_TITLE', descKey: 'ABOUT.ROLES.SUCCESS_DESC' },
  ];

  ngOnInit(): void {
    this.observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.classList.add('reveal-visible');
            this.observer?.unobserve(entry.target);
          }
        }
      },
      { threshold: 0.15 },
    );

    this.settingsService.settings$
      .pipe(takeUntil(this.destroy$))
      .subscribe((settings) => {
        if (!settings) return;
        this.aboutUsText = settings['ABOUT_US'] || '';
        this.supportEmail = settings['SUPPORT_EMAIL'] || this.supportEmail;
        this.supportPhone = settings['SUPPORT_PHONE'] || this.supportPhone;
      });
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
    this.observer?.disconnect();
  }
}
