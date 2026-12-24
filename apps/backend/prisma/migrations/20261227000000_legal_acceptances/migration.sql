-- Which version of the terms a person accepted (docs: packages/shared/src/legal). New table only.
CREATE TABLE "legal_acceptances" (
    "id" UUID NOT NULL,
    "userId" TEXT NOT NULL,
    "document" VARCHAR(40) NOT NULL,
    "version" VARCHAR(20) NOT NULL,
    "contentHash" CHAR(64) NOT NULL,
    "language" "Language" NOT NULL,
    "channel" VARCHAR(10) NOT NULL,
    "ip" VARCHAR(64),
    "userAgent" VARCHAR(300),
    "acceptedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "legal_acceptances_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "legal_acceptances_userId_document_version_key" ON "legal_acceptances"("userId", "document", "version");

ALTER TABLE "legal_acceptances" ADD CONSTRAINT "legal_acceptances_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
