import { richiediPermesso } from "@/lib/dal";
import { clientiSelezionabili } from "@/lib/emissione-fatture";
import { parseTokenMese, tokenMeseCorrente } from "@/domain/calendario";
import { ultimoGiornoDelMese } from "@/domain/emissione-fatture";
import ModuloFattura from "../modulo-fattura";

export default async function NuovaFatturaPage({
  searchParams,
}: {
  searchParams: Promise<{ mese?: string }>;
}) {
  await richiediPermesso("GESTIRE_EMISSIONE_FATTURE");

  const { mese: meseRichiesto } = await searchParams;
  const mese = meseRichiesto && parseTokenMese(meseRichiesto) ? meseRichiesto : tokenMeseCorrente();
  const clienti = await clientiSelezionabili();

  return (
    <ModuloFattura
      clienti={clienti}
      dataProposta={ultimoGiornoDelMese(mese)!}
      annoProposto={new Date().getFullYear()}
    />
  );
}
