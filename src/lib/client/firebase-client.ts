"use client";

import { getApp, getApps, initializeApp, type FirebaseApp } from "firebase/app";
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type Auth,
  type User,
} from "firebase/auth";
import {
  doc,
  getDocFromServer,
  getFirestore,
  type Firestore,
} from "firebase/firestore";
import {
  getFirebaseWebConfig,
  isFirebaseWebConfigured,
} from "@/lib/shared/firebase-config";

export enum OperationType {
  CREATE = "create",
  UPDATE = "update",
  DELETE = "delete",
  LIST = "list",
  GET = "get",
  WRITE = "write",
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: { providerId?: string | null; email?: string | null }[];
  };
}

export class FirestoreClientError extends Error {
  public readonly details: FirestoreErrorInfo;
  public readonly code?: string;

  constructor(message: string, details: FirestoreErrorInfo, code?: string) {
    super(message);
    this.name = "FirestoreClientError";
    this.details = details;
    this.code = code;
  }
}

export class FirebaseSignInError extends Error {
  public readonly code?: string;
  public readonly requiresStandaloneTab: boolean;

  constructor(message: string, code?: string, requiresStandaloneTab = false) {
    super(message);
    this.name = "FirebaseSignInError";
    this.code = code;
    this.requiresStandaloneTab = requiresStandaloneTab;
  }
}

export function isFirebaseClientConfigured(): boolean {
  return isFirebaseWebConfigured();
}

function getFirebaseClientApp(): FirebaseApp | null {
  if (!isFirebaseWebConfigured()) return null;
  if (getApps().length > 0) return getApp();

  const cfg = getFirebaseWebConfig();
  return initializeApp({
    apiKey: cfg.apiKey,
    authDomain: cfg.authDomain,
    projectId: cfg.projectId,
    appId: cfg.appId,
    ...(cfg.storageBucket ? { storageBucket: cfg.storageBucket } : {}),
    ...(cfg.messagingSenderId
      ? { messagingSenderId: cfg.messagingSenderId }
      : {}),
  });
}

export function getFirebaseClientAuth(): Auth | null {
  const app = getFirebaseClientApp();
  return app ? getAuth(app) : null;
}

export function getFirebaseClientDb(): Firestore | null {
  const app = getFirebaseClientApp();
  if (!app) return null;
  const cfg = getFirebaseWebConfig();
  return cfg.firestoreDatabaseId && cfg.firestoreDatabaseId !== "(default)"
    ? getFirestore(app, cfg.firestoreDatabaseId)
    : getFirestore(app);
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const auth = getFirebaseClientAuth();
  const u = auth?.currentUser;
  const rawMessage = error instanceof Error ? error.message : String(error);
  const code =
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    typeof (error as { code?: unknown }).code === "string"
      ? (error as { code: string }).code
      : undefined;

  const errInfo: FirestoreErrorInfo = {
    error: rawMessage,
    operationType,
    path,
    authInfo: {
      userId: u?.uid ?? null,
      email: u?.email ?? null,
      emailVerified: u?.emailVerified ?? null,
      isAnonymous: u?.isAnonymous ?? null,
      tenantId: u?.tenantId ?? null,
      providerInfo:
        u?.providerData?.map((p) => ({
          providerId: p.providerId,
          email: p.email,
        })) ?? [],
    },
  };

  console.error("Firestore Error: ", JSON.stringify(errInfo));

  const isPermissionDenied =
    code === "permission-denied" ||
    /missing or insufficient permissions/i.test(rawMessage);

  const friendlyMessage = isPermissionDenied
    ? `Permissão negada no Firestore ao acessar "${path ?? "coleção"}" (UID: ${u?.uid ?? "não autenticado"}). Confira se as regras de firestore.rules (match /users/{userId}/{document=**}) foram aplicadas no projeto Firebase.`
    : `Erro no Firestore (${operationType}${path ? ` em ${path}` : ""}): ${rawMessage}`;

  throw new FirestoreClientError(friendlyMessage, errInfo, code);
}

export async function testFirestoreConnection(user: User): Promise<void> {
  const auth = getFirebaseClientAuth();
  const db = getFirebaseClientDb();
  if (!auth?.currentUser || auth.currentUser.uid !== user.uid || !db) return;

  const uid = auth.currentUser.uid;
  const profilePath = `users/${uid}/state/profile`;
  try {
    await getDocFromServer(doc(db, "users", uid, "state", "profile"));
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    if (msg.toLowerCase().includes("the client is offline")) {
      console.error(
        `Falha de conexão inicial com o Firestore (${profilePath}). Verifique o firebase-applet-config.json ou a conectividade do projeto.`
      );
      return;
    }
    if (msg.toLowerCase().includes("missing or insufficient permissions")) {
      handleFirestoreError(error, OperationType.GET, profilePath);
    }
  }
}

export function subscribeAuthState(
  cb: (user: User | null) => void
): () => void {
  const auth = getFirebaseClientAuth();
  if (!auth) {
    cb(null);
    return () => {};
  }

  return onAuthStateChanged(auth, (user) => {
    cb(user);
  });
}

export function isEmbeddedPreviewIframe(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

export async function signInWithGoogleClient(): Promise<User | null> {
  if (
    typeof window !== "undefined" &&
    window.location.hostname === "127.0.0.1"
  ) {
    const standaloneUrl = new URL(window.location.href);
    standaloneUrl.hostname = "localhost";
    window.location.replace(standaloneUrl.toString());
    return null;
  }

  const auth = getFirebaseClientAuth();
  if (!auth) {
    throw new FirebaseSignInError(
      "Firebase Client SDK não configurado (NEXT_PUBLIC_FIREBASE_* ou firebase-applet-config.json)."
    );
  }

  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });

  try {
    const result = await signInWithPopup(auth, provider);
    return result.user;
  } catch (err) {
    const code = (err as { code?: string }).code;
    const inIframe = isEmbeddedPreviewIframe();

    if (
      code === "auth/popup-blocked" ||
      code === "auth/popup-closed-by-user" ||
      code === "auth/cancelled-popup-request"
    ) {
      throw new FirebaseSignInError(
        inIframe
          ? "O login por popup foi bloqueado ou fechado no preview incorporado. Clique em \"Abrir em nova aba para entrar\" para autenticar normalmente."
          : "O popup de login foi bloqueado ou fechado antes da conclusão. Permita popups para este site e tente novamente.",
        code,
        inIframe || code === "auth/popup-blocked"
      );
    }

    if (code === "auth/unauthorized-domain") {
      throw new FirebaseSignInError(
        "Domínio ainda não autorizado no Firebase Authentication. Caso esteja no preview incorporado, abra o app em uma nova aba ou aguarde ~60s após o deploy.",
        code,
        true
      );
    }

    throw new FirebaseSignInError(
      err instanceof Error ? err.message : "Falha ao autenticar com Google.",
      code,
      inIframe
    );
  }
}

export async function signOutClient(): Promise<void> {
  const auth = getFirebaseClientAuth();
  if (!auth) return;
  await signOut(auth);
}

export async function getCurrentIdToken(): Promise<string | null> {
  const auth = getFirebaseClientAuth();
  const user = auth?.currentUser;
  if (!user) return null;
  return user.getIdToken();
}
