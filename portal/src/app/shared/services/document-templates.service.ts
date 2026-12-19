import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable, shareReplay } from 'rxjs';
import { environment } from '../../../environments/environment';

export type DocumentType =
  | 'PASSBOOK' | 'ACCOUNT_STATEMENT' | 'LOAN_STATEMENT' | 'ACCOUNT_SUMMARY' | 'INTEREST_CERTIFICATE'
  | 'FD_CERTIFICATE' | 'LOAN_INTEREST_CERTIFICATE' | 'BALANCE_CONFIRMATION' | 'CUSTOMER_LETTER'
  | 'LEDGER_BALANCE_SHEET' | 'LEDGER_PROFIT_LOSS' | 'LEDGER_TRIAL_BALANCE' | 'LEDGER_DAY_BOOK' | 'LEDGER_CASH_BANK' | 'LEDGER_CHART' | 'LEDGER_ADJUSTMENTS';

export type BlockType = 'heading' | 'text' | 'box' | 'fields' | 'table' | 'columns' | 'divider' | 'spacer' | 'signature' | 'image' | 'pageBreak';
export type Align = 'left' | 'center' | 'right' | 'justify';

export interface BlockStyle {
  fontSize?: number; bold?: boolean; italic?: boolean; underline?: boolean; align?: Align; color?: string;
  /** Text style for this block; the page's font when not set. */
  font?: 'SANS' | 'SERIF' | 'MONO';
  background?: string | null; borderColor?: string | null; marginTop?: number; marginBottom?: number;
  /** Share of the page width, 10–100. */
  width?: number;
  /** Sits beside the block before. */
  inline?: boolean;
  place?: 'left' | 'center' | 'right';
  borderWidth?: number; radius?: number; padding?: number;
  showIf?: string | null;
  /** Pinned at a spot (mm from the page's top-left corner) on the chosen pages. */
  pin?: { x: number; y: number; pages: 'all' | 'first' | 'rest' | 'last' } | null;
}
export interface Calculation { key: string; label: string; formula: string; format?: string | null }
export interface TableColumn { header: string; value: string; align?: Align; width?: number }
export interface LayoutBlock {
  id: string;
  type: BlockType;
  style?: BlockStyle;
  text?: string;
  level?: 1 | 2 | 3;
  columns?: any; // 1|2|3 for fields, TableColumn[] for table
  items?: any;   // {label,value}[] for fields, string[] for signature
  source?: string;
  zebra?: boolean;
  totals?: string[] | null;
  emptyText?: string;
  left?: string;
  right?: string;
  thickness?: number;
  height?: number;
  /** Own table (source "custom"): one text per column. */
  rows?: string[][];
  showHeader?: boolean;
  grid?: boolean;
  headerBackground?: string | null;
  headerColor?: string | null;
  /** Picture block: PNG or JPEG data URL, height in mm, how it fills its frame, see-through level. */
  src?: string;
  fit?: 'contain' | 'cover' | 'stretch';
  opacity?: number;
}
export interface PageSetup {
  size: 'A4' | 'A5' | 'LETTER' | 'LEGAL' | 'PASSBOOK' | 'CUSTOM';
  widthMm?: number; heightMm?: number;
  orientation: 'portrait' | 'landscape';
  margins: { top: number; right: number; bottom: number; left: number };
  font: 'SANS' | 'SERIF' | 'MONO';
  fontSize: number; color: string; accentColor: string;
  watermark?: string | null; repeatHeader?: string | null; footer?: string | null;
  showPageNumbers: boolean;
  pageNumberText?: string | null;
  fitToContent?: boolean;
  restTopMargin?: number | null;
  footerPages?: 'all' | 'first' | 'rest' | 'last';
}
export interface DocumentLayout { page: PageSetup; blocks: LayoutBlock[]; calcs?: Calculation[] }

export interface DocumentTemplate {
  id: string;
  code: string | null;
  name: string;
  description: string | null;
  documentType: DocumentType;
  documentLabel: string;
  isStandard: boolean;
  isDefault: boolean;
  isActive: boolean;
  inUse: boolean;
  editable: boolean;
  copiedFromId: string | null;
  layout: DocumentLayout;
  updatedAt: string;
}

export interface CatalogField { key: string; label: string; kind: string; sample?: string | number }
export interface DocumentCatalog {
  types: { type: DocumentType; label: string; subject: 'ACCOUNT' | 'CUSTOMER' | 'LOAN' | 'LEDGER'; period: 'NONE' | 'RANGE' | 'FINANCIAL_YEAR' | 'AS_OF'; groups: string[]; tables: string[]; accountTypes?: string[] }[];
  groups: { key: string; label: string; fields: CatalogField[] }[];
  tables: { key: string; label: string; fields: CatalogField[]; sampleRows?: Record<string, string | number>[] }[];
  formats: string[];
  functions?: string[];
}
export interface DocumentDefault { documentType: DocumentType; label: string; templateId: string | null; standardTemplateId: string | null; chosenByBank: boolean }

export interface PrintParams {
  accountId?: string; customerId?: string; templateId?: string;
  dateFrom?: string; dateTo?: string; financialYear?: string; asOf?: string;
}

@Injectable({ providedIn: 'root' })
export class DocumentTemplatesService {
  private http = inject(HttpClient);
  private base = `${environment.apiUrl}/document-templates`;
  private catalog$?: Observable<DocumentCatalog>;

  catalog(): Observable<DocumentCatalog> {
    if (!this.catalog$) this.catalog$ = this.http.get<DocumentCatalog>(`${this.base}/catalog`).pipe(shareReplay(1));
    return this.catalog$;
  }
  list(documentType?: string): Observable<DocumentTemplate[]> {
    const params = documentType ? new HttpParams().set('documentType', documentType) : undefined;
    return this.http.get<DocumentTemplate[]>(this.base, { params });
  }
  get(id: string): Observable<DocumentTemplate> { return this.http.get<DocumentTemplate>(`${this.base}/${id}`); }
  create(body: { name: string; description?: string; documentType: string; layout: DocumentLayout }): Observable<DocumentTemplate> {
    return this.http.post<DocumentTemplate>(this.base, body);
  }
  update(id: string, body: Partial<{ name: string; description: string; layout: DocumentLayout; isActive: boolean }>): Observable<DocumentTemplate> {
    return this.http.patch<DocumentTemplate>(`${this.base}/${id}`, body);
  }
  copy(id: string, name?: string): Observable<DocumentTemplate> { return this.http.post<DocumentTemplate>(`${this.base}/${id}/copy`, name ? { name } : {}); }
  remove(id: string): Observable<{ success: boolean }> { return this.http.delete<{ success: boolean }>(`${this.base}/${id}`); }
  defaults(): Observable<DocumentDefault[]> { return this.http.get<DocumentDefault[]>(`${this.base}/defaults`); }
  setDefault(documentType: string, templateId: string | null): Observable<unknown> {
    return this.http.put(`${this.base}/defaults`, { documentType, templateId });
  }
  /** PDF of a saved form with sample values. */
  previewSaved(id: string): Observable<Blob> { return this.http.get(`${this.base}/${id}/preview`, { responseType: 'blob' }); }
  /** PDF of an unsaved design with sample values. */
  previewLayout(documentType: string, layout: DocumentLayout): Observable<Blob> {
    return this.http.post(`${this.base}/preview`, { documentType, layout }, { responseType: 'blob' });
  }
  /** A real document for an account or customer, using the bank's chosen form. */
  print(bankId: string, documentType: DocumentType, p: PrintParams): Observable<Blob> {
    let params = new HttpParams().set('inline', 'true');
    for (const [k, v] of Object.entries(p)) if (v) params = params.set(k, String(v));
    return this.http.get(`${environment.apiUrl}/banks/${bankId}/documents/${documentType}`, { params, responseType: 'blob' });
  }
}
