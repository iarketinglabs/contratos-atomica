import type {
  ApiHistoryResponse,
  ApiListResponse,
  ApiSaveResponse,
  EncryptedPayload,
} from "../types";
import { supabase } from "./supabase";
import { FunctionsHttpError } from "@supabase/supabase-js";

const FUNCTION_NAME = "contratos-atomica-api";

export class DocumentConflictError extends Error {
  constructor() {
    super("Este documento foi guardado por outra pessoa enquanto estava em edição. O seu rascunho continua aberto.");
    this.name = "DocumentConflictError";
  }
}

async function invoke<T>(body: Record<string, unknown>, fallbackMessage: string): Promise<T> {
  if (!supabase) throw new Error("A configuração Supabase está incompleta.");

  const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
  if (sessionError || !sessionData.session) {
    throw new Error("A sessão expirou. Inicie sessão novamente para continuar.");
  }

  const { data, error } = await supabase.functions.invoke<T>(FUNCTION_NAME, { body });
  if (error instanceof FunctionsHttpError) {
    let response: { error?: unknown } | null = null;
    try {
      response = await error.context.clone().json() as { error?: unknown };
    } catch {
      // Keep the generic message when the function response is not JSON.
    }
    if (error.context.status === 409 && response?.error === "version_conflict") {
      throw new DocumentConflictError();
    }
  }
  if (error || data == null) throw new Error(fallbackMessage);
  return data;
}

export function listEncryptedDocuments(): Promise<ApiListResponse> {
  return invoke({ action: "list" }, "Não foi possível carregar o catálogo.");
}

export function getEncryptedHistory(documentId: string): Promise<ApiHistoryResponse> {
  return invoke(
    { action: "history", documentId },
    "Não foi possível carregar o histórico deste documento.",
  );
}

export function saveEncryptedDocument(
  documentId: string,
  encryptedPayload: EncryptedPayload,
  expectedRevision: number,
): Promise<ApiSaveResponse> {
  return invoke(
    { action: "save", documentId, encryptedPayload, expectedRevision },
    "Não foi possível guardar a versão cifrada.",
  );
}
