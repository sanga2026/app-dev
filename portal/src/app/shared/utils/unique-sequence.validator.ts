import { AbstractControl, FormGroup, ValidationErrors, ValidatorFn } from '@angular/forms';

/**
 * Cross-field validator for a `navigationOrder` FormGroup (one numeric
 * control per NAVIGATION_RESOURCES key — see role.model.ts and
 * main-layout.component.ts's buildMenu()). Since a role's sidebar is now
 * sorted purely by this single flat sequence number across every section
 * (no more per-group partitioning), two items sharing the same number would
 * make the sidebar's actual order ambiguous/unstable — this enforces
 * uniqueness the same way both the Create Role modal and the Role Detail
 * editor build this FormGroup, so it applies identically in both places.
 *
 * Runs as a FormGroup-level validator (Angular re-invokes it automatically
 * whenever any child control's value changes, since a child's
 * updateValueAndValidity bubbles up to its parent). Besides returning a
 * group-level error, it also stamps/clears a `duplicateSequence` error on
 * each individual offending control so the permission-matrix template can
 * highlight exactly which inputs collide, not just report "something's
 * wrong" at the top of the form.
 */
export function uniqueNavSequenceValidator(): ValidatorFn {
  return (group: AbstractControl): ValidationErrors | null => {
    const controls = (group as FormGroup).controls;
    const byValue = new Map<number, string[]>();

    for (const [key, ctrl] of Object.entries(controls)) {
      const val = ctrl.value;
      if (typeof val !== 'number' || Number.isNaN(val)) continue;
      const keys = byValue.get(val) ?? [];
      keys.push(key);
      byValue.set(val, keys);
    }

    const duplicateKeys = new Set<string>();
    const duplicateValues: number[] = [];
    for (const [val, keys] of byValue) {
      if (keys.length > 1) {
        duplicateValues.push(val);
        keys.forEach(k => duplicateKeys.add(k));
      }
    }

    for (const [key, ctrl] of Object.entries(controls)) {
      const isDup = duplicateKeys.has(key);
      const existing = ctrl.errors;
      if (isDup) {
        if (!existing?.['duplicateSequence']) {
          ctrl.setErrors({ ...(existing || {}), duplicateSequence: true });
        }
      } else if (existing?.['duplicateSequence']) {
        const { duplicateSequence, ...rest } = existing;
        ctrl.setErrors(Object.keys(rest).length ? rest : null);
      }
    }

    return duplicateValues.length > 0 ? { duplicateNavSequence: duplicateValues.sort((a, b) => a - b) } : null;
  };
}
