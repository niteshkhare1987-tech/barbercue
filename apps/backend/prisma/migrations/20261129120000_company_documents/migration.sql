-- Company Documents (admin portal). Additive only: two new tables, no change to existing data.

CREATE TABLE "company_documents" (
    "id" UUID NOT NULL,
    "type" VARCHAR(40) NOT NULL,
    "title" VARCHAR(120),
    "createdByUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "removedAt" TIMESTAMPTZ(6),
    "removedByUserId" TEXT,

    CONSTRAINT "company_documents_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "company_document_versions" (
    "id" UUID NOT NULL,
    "documentId" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "fileName" VARCHAR(200) NOT NULL,
    "mimeType" VARCHAR(100) NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "sha256" VARCHAR(64) NOT NULL,
    "storageKey" VARCHAR(200) NOT NULL,
    "uploadedByUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "company_document_versions_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "company_documents_type_removedAt_idx" ON "company_documents"("type", "removedAt");
CREATE UNIQUE INDEX "company_document_versions_storageKey_key" ON "company_document_versions"("storageKey");
CREATE UNIQUE INDEX "company_document_versions_documentId_version_key" ON "company_document_versions"("documentId", "version");

ALTER TABLE "company_document_versions" ADD CONSTRAINT "company_document_versions_documentId_fkey"
    FOREIGN KEY ("documentId") REFERENCES "company_documents"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- At most one active document per box; Miscellaneous may hold any number.
CREATE UNIQUE INDEX "company_documents_one_active_per_type"
    ON "company_documents"("type") WHERE "removedAt" IS NULL AND "type" <> 'MISC';

-- Uploaded versions are history: never rewritten or deleted.
CREATE FUNCTION "company_document_versions_immutable"() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'company_document_versions are append-only';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "company_document_versions_no_update_delete"
    BEFORE UPDATE OR DELETE ON "company_document_versions"
    FOR EACH ROW EXECUTE FUNCTION "company_document_versions_immutable"();
