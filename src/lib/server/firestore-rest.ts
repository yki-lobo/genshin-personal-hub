import "server-only";

import { getFirebaseWebConfig } from "@/lib/shared/firebase-config";

export type FirestoreRestValue =
  | { nullValue: null }
  | { booleanValue: boolean }
  | { integerValue: string }
  | { doubleValue: number }
  | { stringValue: string }
  | { timestampValue: string }
  | { arrayValue: { values?: FirestoreRestValue[] } }
  | { mapValue: { fields?: Record<string, FirestoreRestValue> } };

export interface FirestoreRestDocument {
  name: string;
  fields?: Record<string, FirestoreRestValue>;
  createTime?: string;
  updateTime?: string;
}

export class FirestoreRestError extends Error {
  public readonly status: number;
  public readonly rpcStatus?: string;

  constructor(message: string, status: number, rpcStatus?: string) {
    super(message);
    this.name = "FirestoreRestError";
    this.status = status;
    this.rpcStatus = rpcStatus;
  }
}

export function toFirestoreValue(value: unknown): FirestoreRestValue {
  if (value === null || value === undefined) {
    return { nullValue: null };
  }
  if (typeof value === "boolean") {
    return { booleanValue: value };
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      return { doubleValue: 0 };
    }
    if (Number.isInteger(value) && Number.isSafeInteger(value)) {
      return { integerValue: String(value) };
    }
    return { doubleValue: value };
  }
  if (typeof value === "string") {
    return { stringValue: value };
  }
  if (Array.isArray(value)) {
    const converted = value
      .filter((item) => item !== undefined)
      .map((item) => toFirestoreValue(item));
    return {
      arrayValue: converted.length > 0 ? { values: converted } : {},
    };
  }
  if (typeof value === "object") {
    const fields: Record<string, FirestoreRestValue> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v === undefined) continue;
      fields[k] = toFirestoreValue(v);
    }
    return {
      mapValue: Object.keys(fields).length > 0 ? { fields } : {},
    };
  }
  return { stringValue: String(value) };
}

export function fromFirestoreValue(v: FirestoreRestValue): unknown {
  if ("nullValue" in v) return null;
  if ("booleanValue" in v) return v.booleanValue;
  if ("integerValue" in v) return Number(v.integerValue);
  if ("doubleValue" in v) return Number(v.doubleValue);
  if ("stringValue" in v) return v.stringValue;
  if ("timestampValue" in v) return v.timestampValue;
  if ("arrayValue" in v) {
    return (v.arrayValue.values ?? []).map(fromFirestoreValue);
  }
  if ("mapValue" in v) {
    return fromFirestoreFields(v.mapValue.fields);
  }
  return null;
}

export function toFirestoreFields(
  obj: Record<string, unknown>
): Record<string, FirestoreRestValue> {
  const fields: Record<string, FirestoreRestValue> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined) continue;
    fields[k] = toFirestoreValue(v);
  }
  return fields;
}

export function fromFirestoreFields(
  fields?: Record<string, FirestoreRestValue>
): Record<string, unknown> {
  if (!fields) return {};
  const result: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(fields)) {
    result[k] = fromFirestoreValue(v);
  }
  return result;
}

function resolveRestTarget(): {
  projectId: string;
  databaseId: string;
  documentsBaseUrl: string;
  resourcePrefix: string;
} {
  const cfg = getFirebaseWebConfig();
  const projectId =
    process.env.FIREBASE_PROJECT_ID?.trim() || cfg.projectId;
  const databaseId =
    process.env.FIREBASE_FIRESTORE_DATABASE_ID?.trim() ||
    cfg.firestoreDatabaseId ||
    "(default)";

  if (!projectId) {
    throw new FirestoreRestError(
      "Projeto Firebase não configurado (projectId ausente).",
      503
    );
  }

  const encodedDb =
    databaseId === "(default)" ? "(default)" : encodeURIComponent(databaseId);
  const documentsBaseUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    projectId
  )}/databases/${encodedDb}/documents`;
  const resourcePrefix = `projects/${projectId}/databases/${databaseId}/documents`;

  return { projectId, databaseId, documentsBaseUrl, resourcePrefix };
}

async function parseRestError(res: Response): Promise<FirestoreRestError> {
  const text = await res.text();
  let message = `Erro na Firestore REST API (${res.status}).`;
  let rpcStatus: string | undefined;

  if (text) {
    try {
      const parsed = JSON.parse(text) as {
        error?: { message?: string; status?: string };
      };
      if (parsed.error?.message) {
        message = parsed.error.message;
      }
      if (parsed.error?.status) {
        rpcStatus = parsed.error.status;
      }
    } catch {
      message = text;
    }
  }

  if (res.status === 401) {
    message =
      "Sessão expirada ao acessar o Firestore. Faça login novamente com sua conta Google.";
  } else if (res.status === 403 || rpcStatus === "PERMISSION_DENIED") {
    message = `Permissão negada pelas regras de segurança do Firestore (${message}).`;
  }

  return new FirestoreRestError(message, res.status, rpcStatus);
}

function encodeDocumentPath(docPath: string): string {
  return docPath
    .split("/")
    .filter(Boolean)
    .map((seg) => encodeURIComponent(seg))
    .join("/");
}

export async function restListStateDocuments(
  userId: string,
  idToken: string
): Promise<Array<{ id: string; data: Record<string, unknown> }>> {
  const { documentsBaseUrl } = resolveRestTarget();
  const collectionPath = `users/${encodeURIComponent(userId)}/state`;
  const docs: Array<{ id: string; data: Record<string, unknown> }> = [];

  let pageToken: string | undefined;
  do {
    const qs = new URLSearchParams({ pageSize: "200" });
    if (pageToken) qs.set("pageToken", pageToken);

    const res = await fetch(
      `${documentsBaseUrl}/${collectionPath}?${qs.toString()}`,
      {
        method: "GET",
        cache: "no-store",
        headers: {
          Authorization: `Bearer ${idToken}`,
          Accept: "application/json",
        },
      }
    );

    if (res.status === 404) {
      return [];
    }
    if (!res.ok) {
      throw await parseRestError(res);
    }

    const json = (await res.json()) as {
      documents?: FirestoreRestDocument[];
      nextPageToken?: string;
    };

    for (const doc of json.documents ?? []) {
      const id = doc.name.split("/").pop() ?? "";
      if (id) {
        docs.push({
          id,
          data: fromFirestoreFields(doc.fields),
        });
      }
    }

    pageToken = json.nextPageToken;
  } while (pageToken);

  return docs;
}

export async function restGetDocument(
  docPath: string,
  idToken: string
): Promise<Record<string, unknown> | null> {
  const { documentsBaseUrl } = resolveRestTarget();
  const res = await fetch(`${documentsBaseUrl}/${encodeDocumentPath(docPath)}`, {
    method: "GET",
    cache: "no-store",
    headers: {
      Authorization: `Bearer ${idToken}`,
      Accept: "application/json",
    },
  });

  if (res.status === 404) {
    return null;
  }
  if (!res.ok) {
    throw await parseRestError(res);
  }

  const doc = (await res.json()) as FirestoreRestDocument;
  return fromFirestoreFields(doc.fields);
}

export async function restSetDocument(
  docPath: string,
  data: Record<string, unknown>,
  idToken: string
): Promise<void> {
  const { documentsBaseUrl } = resolveRestTarget();
  const res = await fetch(`${documentsBaseUrl}/${encodeDocumentPath(docPath)}`, {
    method: "PATCH",
    cache: "no-store",
    headers: {
      Authorization: `Bearer ${idToken}`,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({
      fields: toFirestoreFields(data),
    }),
  });

  if (!res.ok) {
    throw await parseRestError(res);
  }
}

export async function restDeleteDocument(
  docPath: string,
  idToken: string
): Promise<void> {
  const { documentsBaseUrl } = resolveRestTarget();
  const res = await fetch(`${documentsBaseUrl}/${encodeDocumentPath(docPath)}`, {
    method: "DELETE",
    cache: "no-store",
    headers: {
      Authorization: `Bearer ${idToken}`,
      Accept: "application/json",
    },
  });

  if (res.status === 404) return;
  if (!res.ok) {
    throw await parseRestError(res);
  }
}

export async function restCommitWrites(
  writes: Array<{ path: string; data: Record<string, unknown> }>,
  deletes: string[],
  idToken: string
): Promise<void> {
  if (writes.length === 0 && deletes.length === 0) return;

  const { documentsBaseUrl, resourcePrefix } = resolveRestTarget();
  const commitWrites = [
    ...writes.map((w) => ({
      update: {
        name: `${resourcePrefix}/${w.path}`,
        fields: toFirestoreFields(w.data),
      },
    })),
    ...deletes.map((delPath) => ({
      delete: `${resourcePrefix}/${delPath}`,
    })),
  ];

  const res = await fetch(`${documentsBaseUrl}:commit`, {
    method: "POST",
    cache: "no-store",
    headers: {
      Authorization: `Bearer ${idToken}`,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({ writes: commitWrites }),
  });

  if (!res.ok) {
    throw await parseRestError(res);
  }
}
