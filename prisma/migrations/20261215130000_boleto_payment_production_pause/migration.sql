CREATE TYPE "ProductionBlockKind" AS ENUM ('AWAITING_BOLETO_PAYMENT');

ALTER TABLE "Project" ADD COLUMN "productionBlockKind" "ProductionBlockKind";
