import "server-only";

import { getFirebaseWebConfig } from "@/lib/shared/firebase-config";
import { getSingleUserId, isSingleUserMode } from "./env";
import {
  getAdminAuth,
  isAdminFirestoreConfigured,
  isRestFirestoreConfigured,
} from "./firebase-admin";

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
  emailVerified?: boolean;
  idToken?: string;
}

interface IdentityToolkitLookupResponse {
  users?: Array<{
    localId?: string;
    email?: string;
    emailVerified?: boolean;
  }>;
}

export async function verifyIdTokenWithIdentityToolkit(
  token: string,
  apiKey: string
): Promise<{ userId: string; email?: string; emailVerified: boolean }> {
  const res = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(
      apiKey
    )}`,
    {
      method: "POST",
      cache: "no-store",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({ idToken: token }),
    }
  );

  if (!res.ok) {
    throw new AuthError(
      "Sessão expirada ou token inválido. Faça login novamente com sua conta Google.",
      401
    );
  }

  const data = (await res.json()) as IdentityToolkitLookupResponse;
  const user = data.users?.[0];
  if (!user?.localId) {
    throw new AuthError(
      "Token de autenticação inválido. Faça login novamente com sua conta Google.",
      401
    );
  }

  const emailVerified = user.emailVerified === true;
  if (!emailVerified) {
    throw new AuthError(
      "Sua conta Google precisa ter o e-mail verificado para acessar seus dados no Firestore.",
      403
    );
  }

  return {
    userId: user.localId,
    email: user.email,
    emailVerified,
  };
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

  const webCfg = getFirebaseWebConfig();
  const useEmulator = Boolean(
    process.env.FIREBASE_AUTH_EMULATOR_HOST?.trim() ||
      process.env.FIRESTORE_EMULATOR_HOST?.trim()
  );

  if (isRestFirestoreConfigured() && webCfg.apiKey && !useEmulator) {
    const verified = await verifyIdTokenWithIdentityToolkit(
      token,
      webCfg.apiKey
    );
    return {
      userId: verified.userId,
      mode: "google",
      email: verified.email,
      emailVerified: verified.emailVerified,
      idToken: token,
    };
  }

  if (!isAdminFirestoreConfigured()) {
    throw new AuthError(
      "Firebase não configurado para validar o token de acesso.",
      503
    );
  }

  try {
    const decoded = await getAdminAuth().verifyIdToken(token);
    if (decoded.email_verified === false) {
      throw new AuthError(
        "Sua conta Google precisa ter o e-mail verificado para acessar seus dados no Firestore.",
        403
      );
    }
    return {
      userId: decoded.uid,
      mode: "google",
      email: decoded.email,
      emailVerified: decoded.email_verified,
      idToken: token,
    };
  } catch (err) {
    if (err instanceof AuthError) throw err;
    throw new AuthError(
      "Sessão expirada ou token inválido. Faça login novamente com sua conta Google.",
      401
    );
  }
}
