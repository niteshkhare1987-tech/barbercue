CREATE TABLE "landing_videos" (
  "id" TEXT NOT NULL,
  "url" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "landing_videos_pkey" PRIMARY KEY ("id")
);

INSERT INTO "landing_videos" ("id", "url")
VALUES
  ('50b707c3-ffdf-4ed6-8ca9-6ff13028cd82', '/landing/review-clip-1.mp4'),
  ('fa39e940-36ca-48f1-9b91-62a013ad7023', '/landing/review-clip-2-oil-photo-v1.mp4');
