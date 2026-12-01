import type {
  ApiHistoryResponse,
  ApiListResponse,
  ApiSaveResponse,
  EncryptedPayload,
} from "../types";
import { supabase } from "./supabase";

const FUNCTION_NAME = "contratos-atomica-api";

async function invoke<T>(body: Record<string, unknown>, fallbackMessage: string): Promise<T> {
  if (!supabase) throw new Error("A configuração Supabase está incompleta.");

  const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
  if (sessionError || !sessionData.session) {
    throw new Error("A sessão expirou. Inicie sessão novamente para continuar.");
  }

  const { data, error } = await supabase.functions.invoke<T>(FUNCTION_NAME, { body });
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
): Promise<ApiSaveResponse> {
  return invoke(
    { action: "save", documentId, encryptedPayload },
    "Não foi possível guardar a versão cifrada.",
  );
}
