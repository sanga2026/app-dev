/** Small helpers for the values in in-app alerts ({{alert.*}}). */
export const alertMoney = (n: unknown): string =>
  '₹' + Number(n ?? 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const alertDate = (d: unknown): string => {
  if (!d) return '';
  const x = new Date(d as any);
  if (isNaN(x.getTime())) return String(d);
  return x.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });
};

export const alertTime = (d: unknown): string => {
  if (!d) return '';
  const x = new Date(d as any);
  if (isNaN(x.getTime())) return String(d);
  return x.toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' });
};

export const personName = (u: { firstName?: string | null; lastName?: string | null; username?: string | null } | null | undefined): string =>
  (`${u?.firstName ?? ''} ${u?.lastName ?? ''}`.trim() || u?.username || '').trim();
