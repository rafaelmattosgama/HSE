-- CreateEnum
CREATE TYPE "ActionSuggestionTrigger" AS ENUM ('MANUAL', 'AGENT', 'SEWO_CREATED', 'COMMUNICATION_VALIDATED', 'GROUP_PATTERN');

-- CreateEnum
CREATE TYPE "ActionSuggestionStatus" AS ENUM ('PENDING', 'ACCEPTED', 'EDITED', 'REJECTED', 'EXPIRED');

-- CreateTable
CREATE TABLE "ActionSuggestion" (
    "id" TEXT NOT NULL,
    "plantId" TEXT NOT NULL,
    "sewoId" TEXT,
    "communicationId" TEXT,
    "trigger" "ActionSuggestionTrigger" NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "category" "ActionCategory" NOT NULL,
    "rationale" TEXT NOT NULL,
    "score" DOUBLE PRECISION NOT NULL,
    "status" "ActionSuggestionStatus" NOT NULL DEFAULT 'PENDING',
    "decisionReason" TEXT,
    "decidedByUserId" TEXT,
    "decidedAt" TIMESTAMP(3),
    "createdActionId" TEXT,
    "generatorVersion" TEXT NOT NULL,
    "modelId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ActionSuggestion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ActionSuggestionSource" (
    "id" TEXT NOT NULL,
    "suggestionId" TEXT NOT NULL,
    "incidentKnowledgeRecordId" TEXT,
    "incidentKnowledgeActionId" TEXT,
    "sourcePlantId" TEXT NOT NULL,
    "sourcePlantName" TEXT NOT NULL,
    "sourceCode" TEXT,
    "measureText" TEXT NOT NULL,
    "similarity" DOUBLE PRECISION NOT NULL,
    "matchedCauseCode" TEXT,

    CONSTRAINT "ActionSuggestionSource_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ActionSuggestion_createdActionId_key" ON "ActionSuggestion"("createdActionId");

-- CreateIndex
CREATE INDEX "ActionSuggestion_plantId_status_createdAt_idx" ON "ActionSuggestion"("plantId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "ActionSuggestion_sewoId_status_idx" ON "ActionSuggestion"("sewoId", "status");

-- CreateIndex
CREATE INDEX "ActionSuggestion_communicationId_status_idx" ON "ActionSuggestion"("communicationId", "status");

-- CreateIndex
CREATE INDEX "ActionSuggestionSource_suggestionId_idx" ON "ActionSuggestionSource"("suggestionId");

-- CreateIndex
CREATE INDEX "ActionSuggestionSource_incidentKnowledgeActionId_idx" ON "ActionSuggestionSource"("incidentKnowledgeActionId");

-- AddForeignKey
ALTER TABLE "ActionSuggestion" ADD CONSTRAINT "ActionSuggestion_plantId_fkey" FOREIGN KEY ("plantId") REFERENCES "Plant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ActionSuggestion" ADD CONSTRAINT "ActionSuggestion_sewoId_fkey" FOREIGN KEY ("sewoId") REFERENCES "SEWO"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ActionSuggestion" ADD CONSTRAINT "ActionSuggestion_communicationId_fkey" FOREIGN KEY ("communicationId") REFERENCES "Communication"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ActionSuggestion" ADD CONSTRAINT "ActionSuggestion_createdActionId_fkey" FOREIGN KEY ("createdActionId") REFERENCES "Action"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ActionSuggestionSource" ADD CONSTRAINT "ActionSuggestionSource_suggestionId_fkey" FOREIGN KEY ("suggestionId") REFERENCES "ActionSuggestion"("id") ON DELETE CASCADE ON UPDATE CASCADE;
