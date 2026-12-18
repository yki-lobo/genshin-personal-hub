import "server-only";

import {
  cert,
  getApps,
  initializeApp,
  type App,
} from "firebase-admin/app";
import { getAuth, type Auth } from "firebase-admin/auth";
import { getFirestore, type Firestore } from "firebase-admin/firestore";

function hasExplicitServiceAccountEnv(): boolean {
  return Boolean(
    process.env.FIREBASE_PROJECT_ID?.trim() &&
      process.env.FIREBASE_CLIENT_EMAIL?.trim() &&
      process.env.FIREBASE_PRIVATE_KEY?.trim()
  );
}

export function isFirestoreConfigured(): boolean {
  return Boolean(
    hasExplicitServiceAccountEnv() ||
      process.env.GOOGLE_APPLICATION_CREDENTIALS?.trim() ||
      process.env.FIRESTORE_EMULATOR_HOST?.trim()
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

  const projectId =
    process.env.FIREBASE_PROJECT_ID?.trim() ||
    process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID?.trim();

  if (projectId) {
    return initializeApp({ projectId });
  }

  return initializeApp();
}

/**
 * Retorna a instância do banco `(default)` do Firestore para permanecer
 * no tier gratuito (1 GiB, 50k leituras/dia, 20k escritas/dia).
 */
export function getAdminDb(): Firestore {
  if (!isFirestoreConfigured()) {
    throw new Error(
      "Firestore não configurado. Defina FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL e FIREBASE_PRIVATE_KEY (ou GOOGLE_APPLICATION_CREDENTIALS / FIRESTORE_EMULATOR_HOST) no .env.local."
    );
  }
  return getFirestore(getOrInitAdminApp());
}

export function getAdminAuth(): Auth {
  return getAuth(getOrInitAdminApp());
}
