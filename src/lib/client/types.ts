import type {
  FirestoreProfileDoc,
  GoalItem,
  GoodArtifact,
  GoodCharacter,
  GoodWeapon,
} from "@/lib/schemas/good-firestore";

export interface HealthStatus {
  ok: boolean;
  authMode: "google";
  singleUserId: null;
  firestoreConfigured: boolean;
  firestoreMode: "client-sdk" | "unconfigured";
  firestoreDatabaseId: string;
  hasAppletConfig: boolean;
  geminiConfigured: boolean;
  extractionModel: string;
  coachModel: string;
  modelConfigError: string | null;
}

export interface ClientCharacter extends GoodCharacter {
  namePt: string;
  nameEn: string;
  rarity: number;
  elementPt: string;
  iconUrl: string | null;
}

export interface ClientWeapon extends GoodWeapon {
  namePt: string;
  nameEn: string;
  rarity: number;
  weaponTextPt: string;
  iconUrl: string | null;
}

export interface ClientArtifact extends GoodArtifact {
  setNamePt: string;
  setNameEn: string;
  iconUrl: string | null;
}

export interface ClientMaterialEntry {
  key: string;
  count: number;
  namePt: string;
  nameEn: string;
  rarity: number;
  typeTextPt: string;
  iconUrl: string | null;
}

export interface ClientGoalItem extends GoalItem {
  namePt: string;
  iconUrl: string | null;
}

export interface ClientAccountPayload {
  profile: FirestoreProfileDoc;
  characters: ClientCharacter[];
  weapons: ClientWeapon[];
  artifacts: ClientArtifact[];
  materials: ClientMaterialEntry[];
  goals: ClientGoalItem[];
  artifactBucketCount: number;
  updatedAt: number;
}

export interface CatalogItemOption {
  goodKey: string;
  namePt: string;
  nameEn: string;
  rarity?: number;
  subtitle: string;
  iconUrl: string | null;
  iconFilename?: string;
  slotIcons?: Partial<Record<GoodArtifact["slotKey"], string>>;
}

export interface ClientPlannedMaterial {
  goodKey: string;
  namePt: string;
  nameEn: string;
  category: string;
  typeTextPt: string;
  rarity: number;
  iconUrl: string | null;
  dropDomainNamePt: string | null;
  daysOfWeekIndices: number[];
  daysOfWeekPt: string[];
  required: number;
  owned: number;
  missing: number;
  neededBy: Array<{
    goalId: string;
    targetKey: string;
    targetNamePt: string;
    amount: number;
  }>;
}

export interface ClientFarmPlan {
  dayOfWeek: number;
  dayLabelPt: string;
  activeGoalsCount: number;
  materials: ClientPlannedMaterial[];
  todayDomains: Array<{
    domainNamePt: string;
    items: ClientPlannedMaterial[];
  }>;
  alwaysAvailableMissing: ClientPlannedMaterial[];
  warnings: string[];
}
