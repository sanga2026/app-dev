import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';

export type HelpLang = 'en' | 'kn' | 'hi';
export type HelpText = Partial<Record<HelpLang, string>>;
export type HelpAudience = 'ALL' | 'PLATFORM' | 'BANK' | 'BRANCH';

export const HELP_CATEGORIES = [
  'GETTING_STARTED', 'CUSTOMERS', 'ACCOUNTS', 'LOANS', 'LEDGER', 'REPORTS',
  'COMMUNICATION', 'OFFLINE', 'ADMIN', 'PLATFORM', 'SECURITY', 'BANK',
] as const;
export type HelpCategory = typeof HELP_CATEGORIES[number];

export interface HelpArticle {
  id: string;
  bankId: string | null;
  slug: string;
  category: HelpCategory;
  audience: HelpAudience;
  title: HelpText;
  summary: HelpText;
  body?: HelpText;
  tags: string | null;
  sortOrder: number;
  isPublished: boolean;
  updatedAt: string;
  own: boolean;
  canEdit?: boolean;
}

export interface SaveHelpArticle {
  slug: string; category: HelpCategory; audience: HelpAudience;
  title: HelpText; summary: HelpText; body: HelpText;
  tags?: string; sortOrder?: number; isPublished?: boolean;
}

@Injectable({ providedIn: 'root' })
export class HelpArticlesService {
  private http = inject(HttpClient);
  private base = `${environment.apiUrl}/help/articles`;

  list(opts: { q?: string; category?: string; drafts?: boolean } = {}): Observable<HelpArticle[]> {
    let p = new HttpParams();
    if (opts.q) p = p.set('q', opts.q);
    if (opts.category) p = p.set('category', opts.category);
    if (opts.drafts) p = p.set('drafts', '1');
    return this.http.get<HelpArticle[]>(this.base, { params: p });
  }
  get(slug: string): Observable<HelpArticle> { return this.http.get<HelpArticle>(`${this.base}/${encodeURIComponent(slug)}`); }
  create(dto: SaveHelpArticle): Observable<HelpArticle> { return this.http.post<HelpArticle>(this.base, dto); }
  update(id: string, dto: SaveHelpArticle): Observable<HelpArticle> { return this.http.patch<HelpArticle>(`${this.base}/${id}`, dto); }
  remove(id: string): Observable<unknown> { return this.http.delete(`${this.base}/${id}`); }
}
