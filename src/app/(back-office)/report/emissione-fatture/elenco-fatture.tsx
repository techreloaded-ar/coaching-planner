"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { SelettoreMese, useIdratata } from "@/components";
import {
  etichettaMese,
  mesePrecedente,
  meseSuccessivo,
  tokenMeseCorrente,
} from "@/domain/calendario";
import {
  ETICHETTA_ORIGINE_FATTURA,
  ETICHETTA_STATO_FATTURA,
  STATI_FATTURA,
  sommaImporti,
  spostaInOrdine,
  trascinaInOrdine,
  type StatoFattura,
} from "@/domain/emissione-fatture";
import type { FatturaVista } from "@/lib/emissione-fatture";
import { formattaEuro, formattaNumero } from "@/lib/formattazione";
import {
  cambiaStatoAzione,
  eliminaFatturaAzione,
  riordinaAzione,
  splitRigaAzione,
} from "./actions";
import {
  CLASSE_CELLA,
  CLASSE_INTESTAZIONE,
  CLASSE_PULSANTE_NEUTRO,
  CLASSE_PULSANTE_PERICOLO,
  CLASSE_PULSANTE_PRIMARIO,
  CLASSE_PULSANTE_SECONDARIO,
  CLASSE_STATO,
} from "./stile";

const PERCORSO = "/report/emissione-fatture";

function formattaData(data: string): string {
  const [anno, mese, giorno] = data.split("-");
  return `${giorno}/${mese}/${anno}`;
}

function formattaQuantita(quantita: string | null): string {
  return quantita === null ? "—" : formattaNumero(Number(quantita), { maximumFractionDigits: 5 });
}

interface ElencoFattureProps {
  mese: string;
  fatture: FatturaVista[];
  messaggioEsito: string | null;
}

export default function ElencoFatture({ mese, fatture: fattureServer, messaggioEsito }: ElencoFattureProps) {
  const router = useRouter();
  const idratata = useIdratata();
  const [inAttesa, avviaTransizione] = useTransition();

  // Copia locale per riordino e stato immediati; il server resta autorevole:
  // a ogni nuovo payload (dopo un'azione) la copia si riallinea.
  const [fatture, setFatture] = useState(fattureServer);
  const [payloadServer, setPayloadServer] = useState(fattureServer);
  if (payloadServer !== fattureServer) {
    setPayloadServer(fattureServer);
    setFatture(fattureServer);
  }

  const [errore, setErrore] = useState<string | null>(null);
  const [daEliminare, setDaEliminare] = useState<FatturaVista | null>(null);
  const [trascinata, setTrascinata] = useState<string | null>(null);
  const [bersaglio, setBersaglio] = useState<string | null>(null);
  const finestraElimina = useRef<HTMLDialogElement>(null);

  const etichetta = etichettaMese(mese);
  const totaleMese = sommaImporti(fatture.map((fattura) => fattura.totale));

  function vaiAlMese(token: string) {
    router.push(`${PERCORSO}?mese=${token}`);
  }

  function applicaOrdine(ids: string[]) {
    const perId = new Map(fatture.map((fattura) => [fattura.id, fattura]));
    setFatture(ids.map((id) => perId.get(id)!));
    setErrore(null);
    avviaTransizione(async () => {
      try {
        await riordinaAzione(mese, ids);
      } catch {
        setErrore("Non è stato possibile salvare il nuovo ordine. Riprova.");
        setFatture(fattureServer);
      }
    });
  }

  function cambiaStato(id: string, stato: StatoFattura) {
    setFatture((attuali) => attuali.map((fattura) => (fattura.id === id ? { ...fattura, stato } : fattura)));
    setErrore(null);
    avviaTransizione(async () => {
      try {
        await cambiaStatoAzione(id, stato);
      } catch {
        setErrore("Non è stato possibile cambiare lo stato. Riprova.");
        setFatture(fattureServer);
      }
    });
  }

  function split(rigaId: string) {
    setErrore(null);
    avviaTransizione(async () => {
      try {
        const esito = await splitRigaAzione(rigaId);
        if (!esito.ok) setErrore(esito.errore);
      } catch {
        setErrore("Non è stato possibile fare lo split della riga. Riprova.");
      }
    });
  }

  function chiediEliminazione(fattura: FatturaVista) {
    setDaEliminare(fattura);
    finestraElimina.current?.showModal();
  }

  function confermaEliminazione() {
    const fattura = daEliminare;
    finestraElimina.current?.close();
    if (!fattura) return;
    avviaTransizione(async () => {
      await eliminaFatturaAzione(fattura.id, mese);
    });
  }

  const ordine = fatture.map((fattura) => fattura.id);

  return (
    <div aria-busy={inAttesa} data-testid="elenco-fatture" data-idratata={idratata ? "true" : "false"}>
      {/* ── Mese e nuova fattura ── */}
      {/* Su smartphone, come nell'anteprima: frecce e mese, poi «Mese corrente». */}
      <div className="mb-5 flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-2 max-sm:grid max-sm:w-full max-sm:grid-cols-[2.75rem_1fr_1fr_2.75rem]">
        <button
          type="button"
          onClick={() => vaiAlMese(mesePrecedente(mese))}
          className={CLASSE_PULSANTE_NEUTRO + " h-9 w-9 max-sm:h-11 max-sm:w-11"}
          aria-label="Mese precedente"
          title="Mese precedente"
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} className="h-[18px] w-[18px]">
            <path d="m15 6-6 6 6 6" />
          </svg>
        </button>
        <div className="max-sm:col-span-2">
          <SelettoreMese tokenVisualizzato={mese} onScegliMese={vaiAlMese} />
        </div>
        <button
          type="button"
          onClick={() => vaiAlMese(meseSuccessivo(mese))}
          className={CLASSE_PULSANTE_NEUTRO + " h-9 w-9 max-sm:h-11 max-sm:w-11"}
          aria-label="Mese successivo"
          title="Mese successivo"
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} className="h-[18px] w-[18px]">
            <path d="m9 6 6 6-6 6" />
          </svg>
        </button>
        <button
          type="button"
          onClick={() => vaiAlMese(tokenMeseCorrente())}
          className={CLASSE_PULSANTE_NEUTRO + " h-9 px-3 max-sm:col-span-2 max-sm:h-11"}
        >
          Mese corrente
        </button>
        <Link
          href={`${PERCORSO}/nuova?mese=${mese}`}
          className={CLASSE_PULSANTE_PRIMARIO + " h-9 sm:hidden max-sm:col-span-2 max-sm:h-11"}
        >
          <span aria-hidden="true">+</span> Nuova fattura
        </Link>
        </div>
        <span className="flex-1" />
        <Link href={`${PERCORSO}/nuova?mese=${mese}`} className={CLASSE_PULSANTE_PRIMARIO + " h-9 max-sm:hidden"}>
          <span aria-hidden="true">+</span> Nuova fattura
        </Link>
      </div>

      {messaggioEsito && !errore && (
        <div role="status" className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm font-medium text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200">
          {messaggioEsito}
        </div>
      )}
      {errore && (
        <div role="alert" className="mb-4 rounded-xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-sm font-medium text-amber-900 dark:border-amber-700 dark:bg-amber-950/50 dark:text-amber-200">
          {errore}
        </div>
      )}

      <section aria-label={`Fatture di ${etichetta}`}>
        {fatture.length === 0 ? (
          <div className="rounded-xl border border-zinc-200 bg-white px-6 py-12 text-center dark:border-zinc-700 dark:bg-zinc-800">
            <h2 className="mb-2 text-base font-semibold text-testo-principale">Nessuna fattura da emettere a {etichetta.toLowerCase()}</h2>
            <p className="mx-auto max-w-[460px] text-sm leading-relaxed text-testo-metadati">
              Crea una fattura con «Nuova fattura» oppure clonala da «Anteprima emissione fatture».
            </p>
          </div>
        ) : (
          <ol className="flex list-none flex-col gap-3 p-0">
            {fatture.map((fattura, indice) => (
              <li
                key={fattura.id}
                onDragOver={(evento) => {
                  if (!trascinata || trascinata === fattura.id) return;
                  evento.preventDefault();
                  evento.dataTransfer.dropEffect = "move";
                  setBersaglio(fattura.id);
                }}
                onDragLeave={() => setBersaglio((attuale) => (attuale === fattura.id ? null : attuale))}
                onDrop={(evento) => {
                  evento.preventDefault();
                  const id = trascinata ?? evento.dataTransfer.getData("text/plain");
                  setTrascinata(null);
                  setBersaglio(null);
                  if (id && id !== fattura.id) applicaOrdine(trascinaInOrdine(ordine, id, fattura.id));
                }}
              >
                <SchedaFattura
                  fattura={fattura}
                  primo={indice === 0}
                  ultimo={indice === fatture.length - 1}
                  inTrascinamento={trascinata === fattura.id}
                  bersaglio={bersaglio === fattura.id}
                  occupato={inAttesa}
                  onIniziaTrascinamento={(evento) => {
                    evento.dataTransfer.effectAllowed = "move";
                    evento.dataTransfer.setData("text/plain", fattura.id);
                    const scheda = evento.currentTarget.closest("article");
                    if (scheda) evento.dataTransfer.setDragImage(scheda, 24, 24);
                    setTrascinata(fattura.id);
                  }}
                  onFineTrascinamento={() => {
                    setTrascinata(null);
                    setBersaglio(null);
                  }}
                  onSposta={(delta) => applicaOrdine(spostaInOrdine(ordine, fattura.id, delta))}
                  onCambiaStato={(stato) => cambiaStato(fattura.id, stato)}
                  onSplit={split}
                  onElimina={() => chiediEliminazione(fattura)}
                />
              </li>
            ))}
          </ol>
        )}

        {fatture.length > 0 && (
          <div className="mt-4 flex items-baseline justify-end gap-3 px-1">
            <span className="text-sm text-testo-metadati">Totale imponibile del mese</span>
            <span data-testid="totale-mese" className="text-2xl font-semibold tabular-nums text-indigo-600 dark:text-indigo-400">
              {formattaEuro(totaleMese)}
            </span>
          </div>
        )}
      </section>

      <dialog
        ref={finestraElimina}
        aria-labelledby="titolo-elimina-fattura"
        className="m-auto w-[min(440px,92vw)] rounded-xl border border-zinc-200 bg-white p-6 text-testo-principale shadow-xl backdrop:bg-zinc-900/40 dark:border-zinc-700 dark:bg-zinc-800"
        onClose={() => setDaEliminare(null)}
      >
        <h2 id="titolo-elimina-fattura" className="mb-2 text-base font-semibold">Eliminare la fattura?</h2>
        <p className="mb-5 text-sm text-testo-metadati">
          {daEliminare
            ? `La fattura di ${daEliminare.clienteRagioneSociale} del ${formattaData(daEliminare.dataEmissione)} (${formattaEuro(daEliminare.totale)}) sarà eliminata con tutte le sue righe.`
            : ""}
        </p>
        <div className="flex justify-end gap-2">
          <button type="button" onClick={() => finestraElimina.current?.close()} className={CLASSE_PULSANTE_NEUTRO + " h-9 px-3"}>
            Annulla
          </button>
          <button type="button" onClick={confermaEliminazione} className={CLASSE_PULSANTE_PERICOLO + " h-9"}>
            Elimina
          </button>
        </div>
      </dialog>
    </div>
  );
}

// ── Scheda di una fattura ───────────────────────────────────────

interface SchedaFatturaProps {
  fattura: FatturaVista;
  primo: boolean;
  ultimo: boolean;
  inTrascinamento: boolean;
  bersaglio: boolean;
  occupato: boolean;
  onIniziaTrascinamento: (evento: React.DragEvent<HTMLElement>) => void;
  onFineTrascinamento: () => void;
  onSposta: (delta: number) => void;
  onCambiaStato: (stato: StatoFattura) => void;
  onSplit: (rigaId: string) => void;
  onElimina: () => void;
}

function SchedaFattura({
  fattura,
  primo,
  ultimo,
  inTrascinamento,
  bersaglio,
  occupato,
  onIniziaTrascinamento,
  onFineTrascinamento,
  onSposta,
  onCambiaStato,
  onSplit,
  onElimina,
}: SchedaFatturaProps) {
  const idTitolo = `fattura-${fattura.id}-cliente`;
  const splitPossibile = fattura.righe.length > 1;

  return (
    <article
      data-testid={`fattura-${fattura.id}`}
      aria-labelledby={idTitolo}
      className={`overflow-hidden rounded-xl border bg-white transition dark:bg-zinc-800 ${
        bersaglio
          ? "border-indigo-400 ring-2 ring-indigo-200 dark:border-indigo-500 dark:ring-indigo-900"
          : "border-zinc-200 dark:border-zinc-700"
      } ${inTrascinamento ? "opacity-50" : ""}`}
    >
      <header className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 px-4 pb-2.5 pt-4">
        <div className="flex min-w-0 items-start gap-2">
          <div className="flex flex-col items-center gap-0.5 pt-0.5">
            <span
              draggable
              onDragStart={onIniziaTrascinamento}
              onDragEnd={onFineTrascinamento}
              data-testid={`trascina-fattura-${fattura.id}`}
              title="Trascina per riordinare"
              aria-hidden="true"
              className="cursor-grab select-none rounded px-1 text-lg leading-none text-zinc-400 hover:bg-zinc-100 hover:text-zinc-600 active:cursor-grabbing dark:hover:bg-zinc-700"
            >
              ⠿
            </span>
            <div className="flex flex-col">
              <button
                type="button"
                onClick={() => onSposta(-1)}
                disabled={primo || occupato}
                aria-label={`Sposta su la fattura di ${fattura.clienteRagioneSociale}`}
                title="Sposta su"
                className="cursor-pointer rounded px-1 text-[10px] leading-tight text-zinc-400 hover:text-zinc-700 disabled:invisible dark:hover:text-zinc-200"
              >
                ▲
              </button>
              <button
                type="button"
                onClick={() => onSposta(1)}
                disabled={ultimo || occupato}
                aria-label={`Sposta giù la fattura di ${fattura.clienteRagioneSociale}`}
                title="Sposta giù"
                className="cursor-pointer rounded px-1 text-[10px] leading-tight text-zinc-400 hover:text-zinc-700 disabled:invisible dark:hover:text-zinc-200"
              >
                ▼
              </button>
            </div>
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 id={idTitolo} className="text-[17px] font-semibold text-testo-principale">
                {fattura.clienteRagioneSociale}
              </h2>
              <select
                aria-label={`Stato della fattura di ${fattura.clienteRagioneSociale}`}
                value={fattura.stato}
                onChange={(evento) => onCambiaStato(evento.target.value as StatoFattura)}
                className={`cursor-pointer rounded-full border px-2.5 py-0.5 text-xs font-semibold outline-none focus-visible:ring-2 focus-visible:ring-indigo-300 ${CLASSE_STATO[fattura.stato]}`}
              >
                {STATI_FATTURA.map((stato) => (
                  <option key={stato} value={stato}>
                    {ETICHETTA_STATO_FATTURA[stato]}
                  </option>
                ))}
              </select>
            </div>
            <p className="mt-1 text-xs text-testo-metadati">
              <span>N. {fattura.numero ?? "—"}</span> · <span>emessa il {formattaData(fattura.dataEmissione)}</span> ·{" "}
              <span>competenza {fattura.annoCompetenza}</span> · <span>ordine {fattura.ordine ?? "—"}</span> ·{" "}
              <span>{ETICHETTA_ORIGINE_FATTURA[fattura.origine]}</span>
            </p>
          </div>
        </div>
        <div className="flex items-center gap-4">
          <div className="text-right">
            <div className="text-xs text-testo-metadati">Imponibile</div>
            <div data-testid={`fattura-${fattura.id}-totale`} className="text-xl font-semibold tabular-nums text-indigo-600 dark:text-indigo-400">
              {formattaEuro(fattura.totale)}
            </div>
          </div>
          <div className="flex gap-1.5">
            <Link href={`${PERCORSO}/${fattura.id}`} className={CLASSE_PULSANTE_NEUTRO + " h-8 px-2.5"}>
              Modifica
            </Link>
            <button type="button" onClick={onElimina} className={CLASSE_PULSANTE_PERICOLO + " h-8"}>
              Elimina
            </button>
          </div>
        </div>
      </header>

      <div className="mx-4 mb-3 rounded-[9px] border border-dashed border-zinc-300 bg-zinc-50 px-3 py-2 text-[13px] text-testo-secondario dark:border-zinc-600 dark:bg-zinc-900/40">
        <span className="font-semibold text-testo-principale">Note:</span>{" "}
        {fattura.note ? (
          <span className="whitespace-pre-line">{fattura.note}</span>
        ) : (
          <span className="text-testo-metadati">nessuna nota</span>
        )}
      </div>

      {fattura.righe.length === 0 ? (
        <p className="border-t border-zinc-100 px-4 py-3 text-sm text-testo-metadati dark:border-zinc-700">
          Nessuna riga: aggiungile con «Modifica».
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="bg-zinc-50 dark:bg-zinc-900/30">
                <th className={CLASSE_INTESTAZIONE + " w-[18%] text-left"}>Offerta</th>
                <th className={CLASSE_INTESTAZIONE + " text-left"}>Descrizione</th>
                <th className={CLASSE_INTESTAZIONE + " text-right"}>Quantità</th>
                <th className={CLASSE_INTESTAZIONE + " text-right"}>Prezzo</th>
                <th className={CLASSE_INTESTAZIONE + " text-right"}>Importo</th>
                <th className={CLASSE_INTESTAZIONE + " w-[1%]"}>
                  <span className="sr-only">Azioni riga</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {fattura.righe.map((riga) => (
                <tr key={riga.id}>
                  <td className={CLASSE_CELLA + " text-xs font-semibold whitespace-nowrap text-testo-secondario"}>
                    {riga.offertaCodice ?? <span className="font-normal text-testo-metadati">—</span>}
                  </td>
                  <td className={CLASSE_CELLA + " text-testo-principale"}>{riga.descrizione || "—"}</td>
                  <td className={CLASSE_CELLA + " text-right whitespace-nowrap"}>{formattaQuantita(riga.quantita)}</td>
                  <td className={CLASSE_CELLA + " text-right whitespace-nowrap"}>
                    {riga.prezzoUnitario === null ? "—" : formattaEuro(riga.prezzoUnitario)}
                  </td>
                  <td className={CLASSE_CELLA + " text-right whitespace-nowrap"}>{formattaEuro(riga.importo)}</td>
                  <td className={CLASSE_CELLA + " text-right"}>
                    {splitPossibile && (
                      <button
                        type="button"
                        onClick={() => onSplit(riga.id)}
                        disabled={occupato}
                        aria-label={`Split della riga ${riga.descrizione || riga.offertaCodice || ""}`.trim()}
                        title="Fai di questa riga una fattura separata"
                        className={CLASSE_PULSANTE_SECONDARIO + " h-7 whitespace-nowrap px-2 text-xs"}
                      >
                        ⇱ Split
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </article>
  );
}
