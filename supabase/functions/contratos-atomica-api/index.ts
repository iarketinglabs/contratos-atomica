import { createSupabaseContext } from "npm:@supabase/server@1";

type AllowedLogin = string | { email: string; displayName?: string };
type Envelope = {
  envelopeVersion?: number;
  algorithm?: string;
  keyDerivation?: { algorithm?: string; hash?: string; iterations?: number; salt?: string };
  iv?: string;
  ciphertext?: string;
  [key: string]: unknown;
};
type RequestContext = { supabaseAdmin: any; userClaims?: { id?: string; email?: string } | null };

const APP_ORIGIN = Deno.env.get("CONTRATOS_ATOMICA_ALLOWED_ORIGIN") ?? "https://iarketinglabs.github.io";
const DEV_ORIGINS = new Set(["http://localhost:5173", "http://127.0.0.1:5173"]);
const MAX_PAYLOAD_BYTES = 16 * 1024 * 1024;

function isAllowedOrigin(origin: string | null): boolean {
  return origin === null || origin === APP_ORIGIN || DEV_ORIGINS.has(origin);
}

function responseHeaders(origin: string | null): Record<string, string> {
  return {
    "Access-Control-Allow-Origin": origin ?? APP_ORIGIN,
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Max-Age": "86400",
    "Cache-Control": "no-store",
    "Vary": "Origin",
  };
}

function jsonResponse(body: unknown, status: number, headers: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...headers, "Content-Type": "application/json; charset=utf-8" },
  });
}

function allowedEmails(): Set<string> {
  const raw = Deno.env.get("CONTRATOS_ATOMICA_LOGIN");
  if (!raw) return new Set();
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    const emails = parsed
      .map((item: AllowedLogin) => typeof item === "string" ? item : item.email)
      .filter((email): email is string => typeof email === "string" && email.includes("@"))
      .map((email) => email.trim().toLowerCase());
    return new Set(emails);
  } catch {
    return new Set();
  }
}

function isEnvelope(value: unknown): value is Envelope {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const envelope = value as Envelope;
  if (
    envelope.envelopeVersion !== 1
    || envelope.algorithm !== "AES-GCM"
    || envelope.keyDerivation?.algorithm !== "PBKDF2"
    || envelope.keyDerivation?.hash !== "SHA-256"
    || envelope.keyDerivation?.iterations !== 600_000
    || typeof envelope.keyDerivation?.salt !== "string"
    || envelope.keyDerivation.salt.length > 128
    || typeof envelope.iv !== "string"
    || typeof envelope.ciphertext !== "string"
  ) return false;

  try {
    return atob(envelope.iv).length === 12 && atob(envelope.ciphertext).length >= 16;
  } catch {
    return false;
  }
}

function isUuid(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

async function handleAuthenticatedRequest(request: Request, context: RequestContext): Promise<Response> {
  const headers = responseHeaders(request.headers.get("origin"));
  const allowlist = allowedEmails();
  if (allowlist.size !== 2) {
    return jsonResponse({ error: "application_not_configured" }, 503, headers);
  }

  const email = context.userClaims?.email?.trim().toLowerCase();
  if (!email || !allowlist.has(email)) {
    return jsonResponse({ error: "account_not_authorized" }, 403, headers);
  }

  if (request.method !== "POST") {
    return jsonResponse({ error: "method_not_allowed" }, 405, headers);
  }

  const declaredLength = Number(request.headers.get("content-length") ?? 0);
  if (declaredLength > MAX_PAYLOAD_BYTES) {
    return jsonResponse({ error: "payload_too_large" }, 413, headers);
  }

  const rawBody = await request.text();
  if (new TextEncoder().encode(rawBody).byteLength > MAX_PAYLOAD_BYTES) {
    return jsonResponse({ error: "payload_too_large" }, 413, headers);
  }

  let body: Record<string, unknown>;
  try {
    body = JSON.parse(rawBody);
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error("object_required");
  } catch {
    return jsonResponse({ error: "invalid_json" }, 400, headers);
  }

  const action = body.action;
  const admin = context.supabaseAdmin;
  const actor = context.userClaims?.id;
  if (!isUuid(actor)) {
    return jsonResponse({ error: "invalid_user_claims" }, 401, headers);
  }

  try {
    if (action === "list") {
      const { data, error } = await admin
        .from("contratos_atomica_documents")
        .select("id, encrypted_payload, revision, created_at, updated_at, updated_by")
        .order("updated_at", { ascending: false });
      if (error) throw error;
      return jsonResponse({ documents: (data ?? []).map((row: { id: string; revision: number; encrypted_payload: Envelope }) => ({ documentId: row.id, revision: row.revision, encryptedPayload: row.encrypted_payload })) }, 200, headers);
    }

    if (action === "history") {
      const documentId = body.documentId;
      if (!isUuid(documentId)) return jsonResponse({ error: "invalid_document_id" }, 400, headers);
      const { data, error } = await admin
        .from("contratos_atomica_versions")
        .select("version_number, encrypted_payload, actor_id, created_at")
        .eq("document_id", documentId)
        .order("version_number", { ascending: true });
      if (error) throw error;
      return jsonResponse({ versions: (data ?? []).map((row: { version_number: number; encrypted_payload: Envelope }) => ({ versionId: String(row.version_number), encryptedPayload: row.encrypted_payload })) }, 200, headers);
    }

    if (action === "save") {
      const documentId = body.documentId;
      const encryptedPayload = body.encryptedPayload;
      const expectedRevision = body.expectedRevision;
      if (!isUuid(documentId)) return jsonResponse({ error: "invalid_document_id" }, 400, headers);
      if (!Number.isInteger(expectedRevision) || (expectedRevision as number) < 0) {
        return jsonResponse({ error: "invalid_expected_revision" }, 400, headers);
      }
      if (!isEnvelope(encryptedPayload)) return jsonResponse({ error: "invalid_encrypted_payload" }, 400, headers);
      const serialized = JSON.stringify(encryptedPayload);
      if (new TextEncoder().encode(serialized).byteLength > MAX_PAYLOAD_BYTES) {
        return jsonResponse({ error: "payload_too_large" }, 413, headers);
      }

      const { data, error } = await admin.rpc("contratos_atomica_save_document", {
        p_document_id: documentId,
        p_encrypted_payload: encryptedPayload,
        p_actor: actor,
        p_expected_revision: expectedRevision,
      });
      if (error) throw error;
      return jsonResponse({ documentId, versionId: String(data), revision: data }, 200, headers);
    }

    return jsonResponse({ error: "unsupported_action" }, 400, headers);
  } catch (requestError) {
    if (requestError && typeof requestError === "object" && "code" in requestError && requestError.code === "40001") {
      return jsonResponse({ error: "version_conflict" }, 409, headers);
    }
    console.error("contratos_atomica_api_database_request_failed");
    return jsonResponse({ error: "request_failed" }, 500, headers);
  }
}

Deno.serve(async (request) => {
  const origin = request.headers.get("origin");
  const headers = responseHeaders(origin);
  if (!isAllowedOrigin(origin)) return jsonResponse({ error: "origin_not_allowed" }, 403, headers);
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });

  const { data: context, error } = await createSupabaseContext(request, { auth: "none" });
  if (error || !context) {
    return jsonResponse({ error: "authentication_required" }, error?.status ?? 401, headers);
  }

  const authorization = request.headers.get("authorization") ?? "";
  const tokenMatch = /^Bearer\s+(.+)$/i.exec(authorization);
  if (!tokenMatch) return jsonResponse({ error: "authentication_required" }, 401, headers);

  // Auth.getUser validates the session against Supabase Auth and supports legacy symmetric JWTs.
  const { data: authData, error: authError } = await context.supabase.auth.getUser(tokenMatch[1]);
  if (authError || !authData.user) return jsonResponse({ error: "authentication_required" }, 401, headers);

  return handleAuthenticatedRequest(request, {
    supabaseAdmin: context.supabaseAdmin,
    userClaims: { id: authData.user.id, email: authData.user.email },
  });
});
