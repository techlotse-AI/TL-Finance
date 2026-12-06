interface InstanceAdminBootstrapInput {
  email: string;
  configuredEmail?: string;
  countUsers: () => Promise<number>;
  /** Defaults to whether the server runs in production mode. */
  production?: boolean;
}

/**
 * Decides whether a new account becomes the platform administrator.
 *
 * With `INSTANCE_ADMIN_EMAIL` set, only that address qualifies. Without it,
 * the first account ever created qualifies — but only outside production:
 * on a reachable deployment "whoever signs up first" is a race anyone can
 * win, so production requires the address to be configured (the server
 * refuses to start without it, see `validateRuntimeConfiguration`).
 */
export async function shouldAssignInstanceAdmin({
  email,
  configuredEmail = process.env.INSTANCE_ADMIN_EMAIL,
  countUsers,
  production = process.env.NODE_ENV === "production",
}: InstanceAdminBootstrapInput): Promise<boolean> {
  const normalizedConfiguredEmail = configuredEmail?.trim().toLowerCase();

  if (normalizedConfiguredEmail) {
    return email.trim().toLowerCase() === normalizedConfiguredEmail;
  }

  if (production) return false;
  return (await countUsers()) === 0;
}
