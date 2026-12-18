import "server-only";

import { getSingleUserId, isSingleUserMode } from "./env";
import { getAdminAuth, isFirestoreConfigured } from "./firebase-admin";

export class AuthError extends Error {
  public readonly status: number;

  constructor(message: string, status = 401) {
    super(message);
    this.name = "AuthError";
    this.status = status;
  }
}

export interface AuthenticatedUser {
  userId: string;
  mode: "single-user" | "google";
  email?: string;
}

export async function resolveRequestUser(
  request: Request
): Promise<AuthenticatedUser> {
  if (isSingleUserMode()) {
    return {
      userId: getSingleUserId(),
      mode: "single-user",
    };
  }

  const authHeader = request.headers.get("authorization") ?? "";
  const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
  const token = match?.[1]?.trim();

  if (!token) {
    throw new AuthError(
      "Autenticação necessária. Faça login com sua conta Google ou habilite SINGLE_USER_MODE=true no .env.local.",
      401
    );
  }

  if (!isFirestoreConfigured()) {
    throw new AuthError(
      "Firebase Admin não configurado para validar o token de acesso.",
      503
    );
  }

  try {
    const decoded = await getAdminAuth().verifyIdToken(token);
    return {
      userId: decoded.uid,
      mode: "google",
      email: decoded.email,
    };
  } catch {
    throw new AuthError(
      "Sessão expirada ou token inválido. Faça login novamente com sua conta Google.",
      401
    );
  }
}
