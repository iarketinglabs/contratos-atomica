export type DocumentKind =
  | "contrato-cliente"
  | "contrato-sociedade"
  | "contrato-fornecedor"
  | "dpa"
  | "adenda"
  | "politica"
  | "proposta"
  | "outro";
export type DocumentStatus = "revisao" | "aprovado" | "assinado" | "arquivado";

export interface DocumentSnapshot {
  name: string;
  description: string;
  kind: DocumentKind;
  status: DocumentStatus;
  markdown: string;
}

export interface AuditEvent {
  eventId: string;
  author: string;
  createdAt: string;
  summary: string;
  anchorLine: number | null;
  anchorLines?: number[];
  before: DocumentSnapshot | null;
  after: DocumentSnapshot;
}

export interface PrivateDocument extends DocumentSnapshot {
  schemaVersion: 1;
  createdAt: string;
  updatedAt: string;
  updatedBy: string;
  audit: AuditEvent[];
}

export interface AppDocument extends PrivateDocument {
  documentId: string;
  revision: number;
  localOnly?: boolean;
}

export interface EncryptedPayload {
  envelopeVersion: 1;
  algorithm: "AES-GCM";
  keyDerivation: {
    algorithm: "PBKDF2";
    hash: "SHA-256";
    iterations: number;
    salt: string;
  };
  iv: string;
  ciphertext: string;
}

export interface EncryptedDocumentRecord {
  documentId: string;
  revision: number;
  encryptedPayload: EncryptedPayload;
}

export interface EncryptedVersionRecord {
  versionId: string;
  encryptedPayload: EncryptedPayload;
}

export interface ApiListResponse {
  documents: EncryptedDocumentRecord[];
}

export interface ApiHistoryResponse {
  versions: EncryptedVersionRecord[];
}

export interface ApiSaveResponse {
  documentId: string;
  versionId?: string;
  revision: number;
}

export interface OutlineHeading {
  line: number;
  level: number;
  title: string;
  id: string;
}
