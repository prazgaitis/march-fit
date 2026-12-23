/** Accounts made before email confirmation existed keep working as they are. */
const CONFIRMATION_REQUIRED_FROM = Date.UTC(2026, 11, 23);

export function needsEmailConfirmation(user: {
  emailVerified: boolean;
  createdAt: Date | string | number;
}): boolean {
  return (
    !user.emailVerified &&
    !(new Date(user.createdAt).getTime() < CONFIRMATION_REQUIRED_FROM)
  );
}
