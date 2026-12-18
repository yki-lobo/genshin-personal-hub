import type {
  FirestoreArtifactsBucketDoc,
  GoodArtifact,
} from "@/lib/schemas/good-firestore";

const DEFAULT_MAX_BUCKET_BYTES = 850_000; // Margem segura abaixo do limite de 1 MiB do Firestore

/**
 * Particiona o mapa de artefatos em documentos `artifacts_0`, `artifacts_1`, ...
 * mantendo cada documento abaixo de `maxBytesPerBucket` (850 KiB por padrão).
 */
export function partitionArtifactsIntoBuckets(
  items: Record<string, GoodArtifact>,
  updatedAt: number,
  maxBytesPerBucket = DEFAULT_MAX_BUCKET_BYTES
): FirestoreArtifactsBucketDoc[] {
  const entries = Object.entries(items).sort(([a], [b]) => a.localeCompare(b));
  if (entries.length === 0) {
    return [
      {
        bucketIndex: 0,
        items: {},
        updatedAt,
      },
    ];
  }

  const encoder = new TextEncoder();
  const buckets: FirestoreArtifactsBucketDoc[] = [];

  let currentItems: Record<string, GoodArtifact> = {};
  // Overhead aproximado do documento { bucketIndex, items: {}, updatedAt }
  let currentBytes = 96;

  for (const [id, artifact] of entries) {
    const entryBytes =
      encoder.encode(JSON.stringify(id)).length +
      encoder.encode(JSON.stringify(artifact)).length +
      4;

    if (
      Object.keys(currentItems).length > 0 &&
      currentBytes + entryBytes > maxBytesPerBucket
    ) {
      buckets.push({
        bucketIndex: buckets.length,
        items: currentItems,
        updatedAt,
      });
      currentItems = {};
      currentBytes = 96;
    }

    currentItems[id] = artifact;
    currentBytes += entryBytes;
  }

  if (Object.keys(currentItems).length > 0 || buckets.length === 0) {
    buckets.push({
      bucketIndex: buckets.length,
      items: currentItems,
      updatedAt,
    });
  }

  return buckets;
}

export function mergeArtifactBuckets(
  buckets: FirestoreArtifactsBucketDoc[]
): Record<string, GoodArtifact> {
  const merged: Record<string, GoodArtifact> = {};
  const sorted = [...buckets].sort((a, b) => a.bucketIndex - b.bucketIndex);
  for (const bucket of sorted) {
    for (const [id, artifact] of Object.entries(bucket.items)) {
      merged[id] = artifact;
    }
  }
  return merged;
}
