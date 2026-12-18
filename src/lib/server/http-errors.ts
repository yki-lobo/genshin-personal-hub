import "server-only";

import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { AuthError } from "./auth";
import { FirestoreRestError } from "./firestore-rest";

export function jsonErrorResponse(error: unknown, fallbackStatus = 500) {
  if (error instanceof AuthError) {
    return NextResponse.json(
      { error: error.message, code: "unauthorized" },
      { status: error.status }
    );
  }

  if (error instanceof FirestoreRestError) {
    return NextResponse.json(
      {
        error: error.message,
        code: error.rpcStatus ?? "firestore_rest_error",
      },
      { status: error.status >= 400 ? error.status : 502 }
    );
  }

  if (error instanceof ZodError) {
    const first = error.issues[0];
    return NextResponse.json(
      {
        error: first
          ? `Dados inválidos (${first.path.join(".") || "payload"}): ${first.message}`
          : "Dados de entrada inválidos.",
        code: "validation_error",
        issues: error.issues,
      },
      { status: 400 }
    );
  }

  const message =
    error instanceof Error ? error.message : "Erro interno inesperado.";
  return NextResponse.json(
    { error: message, code: "internal_error" },
    { status: fallbackStatus }
  );
}
