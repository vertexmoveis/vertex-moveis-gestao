ALTER TABLE "Project"
    ADD COLUMN "customerSitePausedAt" TIMESTAMP(3),
    ADD COLUMN "customerSitePauseNote" TEXT,
    ADD COLUMN "customerSiteReviewDate" DATE;

ALTER TABLE "ProjectEnvironment"
    ADD COLUMN "customerSitePausedAt" TIMESTAMP(3),
    ADD COLUMN "customerSitePauseNote" TEXT,
    ADD COLUMN "customerSiteReviewDate" DATE;
