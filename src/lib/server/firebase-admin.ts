import "server-only";

import {
  cert,
  getApps,
  initializeApp,
  type App,
} from "firebase-admin/app";
import { getAuth, type Auth } from "firebase-admin/auth";
import { getFirestore, type Firestore } from "firebase-admin/firestore";
import {
  getFirebaseWebConfig,
  isFirebaseWebConfigured,
} from "@/lib/shared/firebase-config";
import { isSingleUserMode } from "./env";

export type FirestoreBackendMode =
  | "emulator"
  | "rest-user-token"
  | "admin-sdk"
  | "unconfigured";

function hasExplicitServiceAccountEnv(): boolean {
  return Boolean(
    process.env.FIREBASE_PROJECT_ID?.trim() &&
      process.env.FIREBASE_CLIENT_EMAIL?.trim() &&
      process.env.FIREBASE_PRIVATE_KEY?.trim()
  );
}

export function isAdminFirestoreConfigured(): boolean {
  return Boolean(
    hasExplicitServiceAccountEnv() ||
      process.env.GOOGLE_APPLICATION_CREDENTIALS?.trim() ||
      process.env.FIRESTORE_EMULATOR_HOST?.trim()
  );
}

export function isRestFirestoreConfigured(): boolean {
  const webCfg = getFirebaseWebConfig();
  return Boolean(
    (process.env.FIREBASE_PROJECT_ID?.trim() || webCfg.projectId) &&
      (webCfg.apiKey || isFirebaseWebConfigured())
  );
}

export function isFirestoreConfigured(): boolean {
  return isRestFirestoreConfigured() || isAdminFirestoreConfigured();
}

export function getFirestoreBackendMode(): FirestoreBackendMode {
  if (process.env.FIRESTORE_EMULATOR_HOST?.trim()) {
    return "emulator";
  }
  if (!isSingleUserMode() && isRestFirestoreConfigured()) {
    return "rest-user-token";
  }
  if (isAdminFirestoreConfigured()) {
    return "admin-sdk";
  }
  if (isRestFirestoreConfigured()) {
    return "rest-user-token";
  }
  return "unconfigured";
}

export function getConfiguredDatabaseId(): string {
  const webCfg = getFirebaseWebConfig();
  return (
    process.env.FIREBASE_FIRESTORE_DATABASE_ID?.trim() ||
    webCfg.firestoreDatabaseId ||
    "(default)"
  );
}

function getOrInitAdminApp(): App {
  const existing = getApps()[0];
  if (existing) {
    return existing;
  }

  if (hasExplicitServiceAccountEnv()) {
    const projectId = process.env.FIREBASE_PROJECT_ID!.trim();
    const clientEmail = process.env.FIREBASE_CLIENT_EMAIL!.trim();
    const privateKey = process.env.FIREBASE_PRIVATE_KEY!.replace(/\\n/g, "\n");

    return initializeApp({
      credential: cert({
        projectId,
        clientEmail,
        privateKey,
      }),
      projectId,
    });
  }

  const webCfg = getFirebaseWebConfig();
  const projectId =
    process.env.FIREBASE_PROJECT_ID?.trim() || webCfg.projectId || undefined;

  if (projectId) {
    return initializeApp({ projectId });
  }

  return initializeApp();
}

/**
 * Retorna a instância do Firestore via Admin SDK (fallback local / emulador / service account).
 * Em produção no AI Studio sem chave privada, o acesso padrão ocorre via `firestore-rest.ts`
 * usando o token do próprio usuário autenticado.
 */
export function getAdminDb(): Firestore {
  if (!isAdminFirestoreConfigured()) {
    throw new Error(
      "Firestore Admin SDK não configurado. Em modo Google Sign-In sem chave privada, use o token do usuário pela Firestore REST API v1; para SINGLE_USER_MODE local, defina FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL e FIREBASE_PRIVATE_KEY (ou FIRESTORE_EMULATOR_HOST)."
    );
  }
  const app = getOrInitAdminApp();
  const databaseId = getConfiguredDatabaseId();
  return databaseId && databaseId !== "(default)"
    ? getFirestore(app, databaseId)
    : getFirestore(app);
}

export function getAdminAuth(): Auth {
  return getAuth(getOrInitAdminApp());
}
