/**
 * Credentials that have been published in this repository. They must never be
 * accepted for a real deployment or a new administrator account.
 */
const PUBLIC_JWT_SECRETS = new Set([
  "default_development_jwt_secret",
  "super_secret_jwt_key_change_in_production",
]);

const PUBLIC_ADMIN_PASSWORDS = new Set(["AdminPassword@123", "MyPass@123"]);

const MIN_ADMIN_PASSWORD_LENGTH = 12;

export const isInsecureJwtSecret = (secret: string | undefined): boolean =>
  !secret?.trim() || PUBLIC_JWT_SECRETS.has(secret.trim());

/** Returns the reason a password is unacceptable for an admin, or null if it is fine. */
export const getAdminPasswordProblem = (password: string | undefined): string | null => {
  if (!password) return "an admin password is required";
  if (PUBLIC_ADMIN_PASSWORDS.has(password)) {
    return "this password is published in the repository and cannot be used";
  }
  if (password.length < MIN_ADMIN_PASSWORD_LENGTH) {
    return `the admin password must be at least ${MIN_ADMIN_PASSWORD_LENGTH} characters`;
  }
  return null;
};
