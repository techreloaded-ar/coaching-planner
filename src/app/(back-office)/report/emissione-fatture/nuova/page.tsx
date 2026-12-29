import { richiediPermesso } from "@/lib/dal";
import { clientiSelezionabili } from "@/lib/emissione-fatture";
import { parseTokenMese, tokenMeseCorrente } from "@/domain/calendario";
import { annoCorrente } from "@/domain/anagrafiche/codice-progressivo-offerta";
import { ultimoGiornoDelMese } from "@/domain/emissione-fatture";
import ModuloFattura from "../modulo-fattura";

export default async function NuovaFatturaPage({
  searchParams,
}: {
  searchParams: Promise<{ mese?: string; tipo?: string }>;
}) {
  await richiediPermesso("GESTIRE_EMISSIONE_FATTURE");

  const { mese: meseRichiesto, tipo } = await searchParams;
  const mese = meseRichiesto && parseTokenMese(meseRichiesto) ? meseRichiesto : tokenMeseCorrente();
  const clienti = await clientiSelezionabili();

  return (
    <ModuloFattura
      clienti={clienti}
      tipoNuovo={tipo === "nota-di-credito" ? "NOTA_DI_CREDITO" : "FATTURA"}
      dataProposta={ultimoGiornoDelMese(mese)!}
      annoProposto={annoCorrente()}
    />
  );
}
