CREATE TABLE "landing_offers" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "title" VARCHAR(100) NOT NULL,
  "description" VARCHAR(240) NOT NULL,
  "published" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

INSERT INTO "landing_offers" ("id", "title", "description", "published")
VALUES ('ba04bb8b-f362-4e99-90e2-393345262951', '10% off every service', 'At participating salons. Confirm availability with the salon.', true);
