-- CreateTable
CREATE TABLE "ActionKnowledgeEntry" (
    "id" TEXT NOT NULL,
    "actionId" TEXT NOT NULL,
    "plantId" TEXT NOT NULL,
    "sourceType" "ActionSourceType" NOT NULL,
    "actionCode" TEXT,
    "status" "ActionStatus" NOT NULL,
    "originLabel" TEXT NOT NULL,
    "measureText" TEXT NOT NULL,
    "closureText" TEXT,
    "contextText" TEXT,
    "areaName" TEXT,
    "workstationName" TEXT,
    "content" TEXT NOT NULL,
    "contentHash" CHAR(64) NOT NULL,
    "embedding" vector(1536),
    "embeddingModel" TEXT,
    "indexedAt" TIMESTAMP(3),
    "actionCreatedAt" TIMESTAMP(3) NOT NULL,
    "actionClosedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ActionKnowledgeEntry_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ActionKnowledgeEntry_actionId_key" ON "ActionKnowledgeEntry"("actionId");
CREATE INDEX "ActionKnowledgeEntry_plantId_status_idx" ON "ActionKnowledgeEntry"("plantId", "status");
CREATE INDEX "ActionKnowledgeEntry_sourceType_idx" ON "ActionKnowledgeEntry"("sourceType");

-- AddForeignKey
ALTER TABLE "ActionKnowledgeEntry" ADD CONSTRAINT "ActionKnowledgeEntry_actionId_fkey" FOREIGN KEY ("actionId") REFERENCES "Action"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ActionKnowledgeEntry" ADD CONSTRAINT "ActionKnowledgeEntry_plantId_fkey" FOREIGN KEY ("plantId") REFERENCES "Plant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AlterTable
ALTER TABLE "ActionSuggestionSource" ADD COLUMN "sourceActionId" TEXT,
ADD COLUMN "sourceActionStatus" "ActionStatus";

-- CreateIndex
CREATE INDEX "ActionSuggestionSource_sourceActionId_idx" ON "ActionSuggestionSource"("sourceActionId");
