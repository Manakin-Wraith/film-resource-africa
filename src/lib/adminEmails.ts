/** Admin allowlist: ADMIN_EMAILS is a comma-separated env var. Unset or empty means nobody is admin. */
export function isAdminEmail(email: string | null | undefined, allowlist = process.env.ADMIN_EMAILS): boolean {
  const wanted = email?.trim().toLowerCase();
  if (!wanted) return false;
  return (allowlist ?? '').split(',').some((e) => e.trim().toLowerCase() === wanted);
}
