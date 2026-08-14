export type SessionRecord = {
  accountUuid: string;
  expiresAt: Date;
  consumedAt: Date | null;
  revokedAt: Date | null;
  account: { enabled: boolean };
};

export function isGameSessionUsable(
  record: SessionRecord | null,
  accountUuid: string,
  now = new Date()
) {
  return Boolean(
    record &&
    record.accountUuid === accountUuid &&
    !record.revokedAt &&
    !record.consumedAt &&
    record.expiresAt > now &&
    record.account.enabled
  );
}
