-- CreateEnum
CREATE TYPE "StatoFatturaEmissione" AS ENUM ('INCOMPLETA', 'DA_FARE', 'BOZZA', 'DA_INVIARE', 'INVIATA');

-- CreateEnum
CREATE TYPE "OrigineFatturaEmissione" AS ENUM ('MANUALE', 'ANTEPRIMA', 'SPLIT');

-- CreateEnum
CREATE TYPE "TipoRigaFatturaEmissione" AS ENUM ('QUANTITA', 'SOLO_IMPORTO');

-- CreateTable
CREATE TABLE "FatturaEmissione" (
    "id" TEXT NOT NULL,
    "clienteId" TEXT NOT NULL,
    "dataEmissione" DATE NOT NULL,
    "numero" TEXT,
    "annoCompetenza" INTEGER NOT NULL,
    "ordine" TEXT,
    "note" TEXT,
    "stato" "StatoFatturaEmissione" NOT NULL DEFAULT 'INCOMPLETA',
    "origine" "OrigineFatturaEmissione" NOT NULL,
    "posizione" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FatturaEmissione_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RigaFatturaEmissione" (
    "id" TEXT NOT NULL,
    "fatturaId" TEXT NOT NULL,
    "posizione" INTEGER NOT NULL DEFAULT 0,
    "tipo" "TipoRigaFatturaEmissione" NOT NULL,
    "offertaId" TEXT,
    "descrizione" TEXT NOT NULL DEFAULT '',
    "quantita" DECIMAL(14,5),
    "prezzoUnitario" DECIMAL(12,2),
    "importo" DECIMAL(12,2) NOT NULL,

    CONSTRAINT "RigaFatturaEmissione_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "FatturaEmissione_dataEmissione_posizione_idx" ON "FatturaEmissione"("dataEmissione", "posizione");

-- CreateIndex
CREATE INDEX "RigaFatturaEmissione_fatturaId_posizione_idx" ON "RigaFatturaEmissione"("fatturaId", "posizione");

-- AddForeignKey
ALTER TABLE "FatturaEmissione" ADD CONSTRAINT "FatturaEmissione_clienteId_fkey" FOREIGN KEY ("clienteId") REFERENCES "Cliente"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RigaFatturaEmissione" ADD CONSTRAINT "RigaFatturaEmissione_fatturaId_fkey" FOREIGN KEY ("fatturaId") REFERENCES "FatturaEmissione"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RigaFatturaEmissione" ADD CONSTRAINT "RigaFatturaEmissione_offertaId_fkey" FOREIGN KEY ("offertaId") REFERENCES "Offerta"("id") ON DELETE SET NULL ON UPDATE CASCADE;
