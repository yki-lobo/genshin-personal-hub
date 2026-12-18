import rawAppletConfig from "../../../firebase-applet-config.json";

export interface FirebaseWebConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  appId: string;
  firestoreDatabaseId: string;
  storageBucket: string;
  messagingSenderId: string;
}

interface RawAppletConfig {
  projectId?: string;
  appId?: string;
  apiKey?: string;
  authDomain?: string;
  firestoreDatabaseId?: string;
  storageBucket?: string;
  messagingSenderId?: string;
}

const appletConfig = rawAppletConfig as RawAppletConfig;

/**
 * Lê a configuração Web do Firebase priorizando variáveis `NEXT_PUBLIC_FIREBASE_*`
 * (se preenchidas manualmente) e usando `firebase-applet-config.json` (provisionado
 * automaticamente pelo AI Studio) como fallback.
 */
export function getFirebaseWebConfig(): FirebaseWebConfig {
  const apiKey =
    process.env.NEXT_PUBLIC_FIREBASE_API_KEY?.trim() ||
    appletConfig.apiKey?.trim() ||
    "";
  const authDomain =
    process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN?.trim() ||
    appletConfig.authDomain?.trim() ||
    "";
  const projectId =
    process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID?.trim() ||
    appletConfig.projectId?.trim() ||
    "";
  const appId =
    process.env.NEXT_PUBLIC_FIREBASE_APP_ID?.trim() ||
    appletConfig.appId?.trim() ||
    "";
  const firestoreDatabaseId =
    process.env.NEXT_PUBLIC_FIREBASE_FIRESTORE_DATABASE_ID?.trim() ||
    appletConfig.firestoreDatabaseId?.trim() ||
    "(default)";
  const storageBucket =
    process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET?.trim() ||
    appletConfig.storageBucket?.trim() ||
    "";
  const messagingSenderId =
    process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID?.trim() ||
    appletConfig.messagingSenderId?.trim() ||
    "";

  return {
    apiKey,
    authDomain,
    projectId,
    appId,
    firestoreDatabaseId,
    storageBucket,
    messagingSenderId,
  };
}

export function isFirebaseWebConfigured(): boolean {
  const cfg = getFirebaseWebConfig();
  return Boolean(cfg.apiKey && cfg.authDomain && cfg.projectId && cfg.appId);
}

export function hasProvisionedAppletConfig(): boolean {
  return Boolean(
    appletConfig.projectId?.trim() &&
      appletConfig.apiKey?.trim() &&
      appletConfig.appId?.trim()
  );
}
