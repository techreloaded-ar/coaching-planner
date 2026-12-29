-- CreateEnum
CREATE TYPE "TipoDocumentoEmissione" AS ENUM ('FATTURA', 'NOTA_DI_CREDITO');

-- AlterTable
ALTER TABLE "FatturaEmissione" ADD COLUMN     "dataFatturaOrigine" DATE,
ADD COLUMN     "fatturaOrigineId" TEXT,
ADD COLUMN     "numeroFatturaOrigine" TEXT,
ADD COLUMN     "tipo" "TipoDocumentoEmissione" NOT NULL DEFAULT 'FATTURA';

-- AddForeignKey
ALTER TABLE "FatturaEmissione" ADD CONSTRAINT "FatturaEmissione_fatturaOrigineId_fkey" FOREIGN KEY ("fatturaOrigineId") REFERENCES "FatturaEmissione"("id") ON DELETE SET NULL ON UPDATE CASCADE;
