import { Injectable } from '@angular/core';

/**
 * My Tasks has no per-selection URL (it's all in-component state), so
 * navigating away — e.g. clicking "View Customer Profile" in the reading
 * pane — and then clicking Back destroys and recreates the whole component.
 * Without this, that reset it to its hardcoded defaults regardless of what
 * the user actually had open. This singleton just remembers the last view
 * so `ngOnInit` can restore it.
 */
@Injectable({ providedIn: 'root' })
export class MyTasksStateService {
  activeTab: string | null = null;
  searchQuery: string | null = null;
  selectedId: string | null = null;
  selectedTaskType: 'LOAN' | 'CUSTOMER' | null = null;
}
