import { notFound } from "next/navigation";
import { richiediPermesso } from "@/lib/dal";
import { clientiSelezionabili, leggiFattura } from "@/lib/emissione-fatture";
import ModuloFattura from "../modulo-fattura";

const MESSAGGI_ESITO: Record<string, string> = {
  split: "Modifiche salvate: la riga è diventata una fattura separata, subito sotto questa nell'elenco del mese.",
  "split-non-riuscito": "Modifiche salvate, ma lo split non è riuscito: la fattura ha una sola riga o la riga non esiste più.",
};

export default async function FatturaPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ esito?: string }>;
}) {
  await richiediPermesso("GESTIRE_EMISSIONE_FATTURE");

  const { id } = await params;
  const { esito } = await searchParams;
  const [fattura, clienti] = await Promise.all([leggiFattura(id), clientiSelezionabili()]);
  if (!fattura) notFound();

  return (
    <ModuloFattura
      // Dopo uno split la pagina si ricarica con le righe nuove: il modulo riparte da lì.
      key={fattura.righe.map((riga) => riga.id).join("|")}
      clienti={clienti}
      fattura={fattura}
      dataProposta={fattura.dataEmissione}
      annoProposto={fattura.annoCompetenza}
      messaggio={esito ? MESSAGGI_ESITO[esito] ?? null : null}
    />
  );
}
