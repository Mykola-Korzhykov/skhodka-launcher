export function isRegistrationConflict(
  existing: { uuid: string } | null,
  error?: unknown
): boolean {
  if (existing) return true;
  return error instanceof Error && "code" in error && error.code === "P2002";
}
