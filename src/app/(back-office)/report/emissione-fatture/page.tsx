import { richiediPermesso } from "@/lib/dal";
import { elencoFattureMese } from "@/lib/emissione-fatture";
import { parseTokenMese, tokenMeseCorrente } from "@/domain/calendario";
import ElencoFatture from "./elenco-fatture";

const MESSAGGI_ESITO: Record<string, string> = {
  creata: "Documento creato.",
  salvata: "Documento salvato.",
  eliminata: "Documento eliminato.",
};

export default async function EmissioneFatturePage({
  searchParams,
}: {
  searchParams: Promise<{ mese?: string; esito?: string }>;
}) {
  await richiediPermesso("GESTIRE_EMISSIONE_FATTURE");

  const params = await searchParams;
  const mese = params.mese && parseTokenMese(params.mese) ? params.mese : tokenMeseCorrente();
  const fatture = await elencoFattureMese(mese);

  return (
    <div>
      <div className="mb-6">
        <div className="mb-1 text-xs font-medium text-testo-metadati">Reportistica</div>
        <h1 className="text-[23px] font-semibold tracking-tight text-testo-principale max-sm:text-[21px]">
          Emissione fatture
        </h1>
        <p className="mt-1.5 max-w-[640px] text-sm text-testo-metadati">
          Le fatture da preparare e seguire in Aruba, per mese di emissione. Trascina una scheda per riordinarle.
        </p>
      </div>

      <ElencoFatture
        // Un mese diverso è un elenco nuovo: lo stato locale riparte dal server.
        key={mese}
        mese={mese}
        fatture={fatture}
        messaggioEsito={params.esito ? MESSAGGI_ESITO[params.esito] ?? null : null}
      />
    </div>
  );
}
