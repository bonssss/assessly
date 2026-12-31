import crypto from "node:crypto";
import { config } from "../../config/env.js";
import type { TokenPayload, UserRole } from "../types/index.js";
import { signToken } from "./jwt.js";

interface SessionUser {
  id: string;
  email: string;
  role: UserRole;
  passwordHash: string;
}

/** Changes whenever the password does. Keyed, so it reveals nothing about the stored hash. */
const passwordFingerprint = (passwordHash: string): string =>
  crypto
    .createHmac("sha256", config.jwtSecret)
    .update(`session:${passwordHash}`)
    .digest("base64url")
    .slice(0, 22);

export const createSessionToken = (user: SessionUser): string =>
  signToken({
    userId: user.id,
    email: user.email,
    role: user.role,
    pwd: passwordFingerprint(user.passwordHash),
  });

/** False once the password has changed since the token was issued, which ends the session. */
export const isSessionCurrent = (token: TokenPayload, passwordHash: string): boolean =>
  token.pwd === passwordFingerprint(passwordHash);
