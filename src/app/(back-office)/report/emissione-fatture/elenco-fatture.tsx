"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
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
  ETICHETTA_TIPO_DOCUMENTO,
  STATI_FATTURA,
  spostaInOrdine,
  tokenMeseDellaData,
  totaliMese,
  trascinaInOrdine,
  ultimoGiornoDelMeseSuccessivo,
  type StatoFattura,
} from "@/domain/emissione-fatture";
import type { FatturaVista } from "@/lib/emissione-fatture";
import { formattaEuro, formattaNumero } from "@/lib/formattazione";
import {
  cambiaStatoAzione,
  clonaAzione,
  eliminaFatturaAzione,
  renumeraAzione,
  riordinaAzione,
  spostaAzione,
  splitRigaAzione,
} from "./actions";
import {
  CLASSE_CAMPO,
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

/** «Fattura N. 102», «Nota di credito N. —». */
function tipoENumero(fattura: FatturaVista): string {
  return `${ETICHETTA_TIPO_DOCUMENTO[fattura.tipo]} N. ${fattura.numero ?? "—"}`;
}

/** Finestra di dialogo aperta: una alla volta. */
type Dialogo =
  | { tipo: "elimina"; fattura: FatturaVista }
  | { tipo: "sposta"; fattura: FatturaVista }
  | { tipo: "clona"; fattura: FatturaVista }
  | { tipo: "renumera" };

/** Esito di un'azione che porta un documento in un altro mese. */
interface Avviso {
  testo: string;
  mese: string;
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
  const [avviso, setAvviso] = useState<Avviso | null>(null);
  const [dialogo, setDialogo] = useState<Dialogo | null>(null);
  const [sceltaClona, setSceltaClona] = useState<"copia" | "nota-di-credito">("copia");
  const [partenza, setPartenza] = useState("1");
  const [erroreDialogo, setErroreDialogo] = useState<string | null>(null);
  const [trascinata, setTrascinata] = useState<string | null>(null);
  const [bersaglio, setBersaglio] = useState<string | null>(null);
  const finestra = useRef<HTMLDialogElement>(null);

  const etichetta = etichettaMese(mese);
  const totali = totaliMese(fatture);
  const ordine = fatture.map((fattura) => fattura.id);

  // La scheda indicata nell'indirizzo (collegamento «da fattura …») si porta in vista.
  useEffect(() => {
    if (!idratata || !window.location.hash.startsWith("#fattura-")) return;
    document.getElementById(window.location.hash.slice(1))?.scrollIntoView({ block: "center" });
  }, [idratata]);

  function vaiAlMese(token: string) {
    router.push(`${PERCORSO}?mese=${token}`);
  }

  function apriDialogo(nuovo: Dialogo) {
    setDialogo(nuovo);
    setErroreDialogo(null);
    setSceltaClona("copia");
    setPartenza("1");
    finestra.current?.showModal();
  }

  function chiudiDialogo() {
    finestra.current?.close();
  }

  /** Esegue un'azione del server mostrando l'errore, senza far perdere la vista. */
  function esegui(azione: () => Promise<void>, messaggioErrore: string, ripristina = false) {
    setErrore(null);
    setAvviso(null);
    avviaTransizione(async () => {
      try {
        await azione();
      } catch {
        setErrore(messaggioErrore);
        if (ripristina) setFatture(fattureServer);
      }
    });
  }

  function applicaOrdine(ids: string[]) {
    const perId = new Map(fatture.map((fattura) => [fattura.id, fattura]));
    setFatture(ids.map((id) => perId.get(id)!));
    esegui(() => riordinaAzione(mese, ids), "Non è stato possibile salvare il nuovo ordine. Riprova.", true);
  }

  function cambiaStato(id: string, stato: StatoFattura) {
    setFatture((attuali) => attuali.map((fattura) => (fattura.id === id ? { ...fattura, stato } : fattura)));
    esegui(() => cambiaStatoAzione(id, stato), "Non è stato possibile cambiare lo stato. Riprova.", true);
  }

  function split(rigaId: string) {
    esegui(async () => {
      const esito = await splitRigaAzione(rigaId);
      if (!esito.ok) setErrore(esito.errore);
    }, "Non è stato possibile fare lo split della riga. Riprova.");
  }

  function clona(fattura: FatturaVista, come: "copia" | "nota-di-credito") {
    esegui(async () => {
      const esito = await clonaAzione(fattura.id, come);
      if (!esito.ok) {
        setErrore(esito.errore);
        return;
      }
      if (esito.mese && esito.mese !== mese) {
        setAvviso({
          testo: `Nota di credito creata a ${etichettaMese(esito.mese).toLowerCase()}, in fondo all'elenco.`,
          mese: esito.mese,
        });
      }
    }, "Non è stato possibile clonare la fattura. Riprova.");
  }

  function confermaDialogo() {
    if (!dialogo) return;
    if (dialogo.tipo === "renumera") {
      avviaTransizione(async () => {
        try {
          const esito = await renumeraAzione(mese, partenza);
          if (!esito.ok) {
            setErroreDialogo(esito.errore);
            return;
          }
          chiudiDialogo();
        } catch {
          setErroreDialogo("Non è stato possibile renumerare le fatture. Riprova.");
        }
      });
      return;
    }
    const { fattura } = dialogo;
    chiudiDialogo();
    if (dialogo.tipo === "elimina") {
      // Niente try/catch: l'eliminazione termina con un redirect, che non è un errore.
      setErrore(null);
      setAvviso(null);
      avviaTransizione(async () => {
        await eliminaFatturaAzione(fattura.id, mese);
      });
    } else if (dialogo.tipo === "sposta") {
      esegui(async () => {
        const esito = await spostaAzione(fattura.id);
        if (!esito.ok) {
          setErrore(esito.errore);
          return;
        }
        setAvviso({
          testo: `${tipoENumero(fattura)} di ${fattura.clienteRagioneSociale} spostata a ${etichettaMese(esito.mese).toLowerCase()}.`,
          mese: esito.mese,
        });
      }, "Non è stato possibile spostare la fattura. Riprova.");
    } else {
      clona(fattura, sceltaClona);
    }
  }

  return (
    <div aria-busy={inAttesa} data-testid="elenco-fatture" data-idratata={idratata ? "true" : "false"}>
      {/* ── Mese, renumerazione e nuovi documenti ── */}
      {/* Su smartphone, come nell'anteprima: frecce e mese, poi i pulsanti a larghezza piena. */}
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
          <button
            type="button"
            onClick={() => apriDialogo({ tipo: "renumera" })}
            disabled={fatture.length === 0 || inAttesa}
            className={CLASSE_PULSANTE_NEUTRO + " h-9 px-3 max-sm:col-span-2 max-sm:h-11"}
          >
            Renumera fatture
          </button>
        </div>
        <span className="flex-1" />
        <div className="flex gap-2 max-sm:grid max-sm:w-full max-sm:grid-cols-2">
          <Link href={`${PERCORSO}/nuova?mese=${mese}`} className={CLASSE_PULSANTE_PRIMARIO + " h-9 max-sm:h-11"}>
            <span aria-hidden="true">+</span> Nuova fattura
          </Link>
          <Link
            href={`${PERCORSO}/nuova?mese=${mese}&tipo=nota-di-credito`}
            className="inline-flex h-9 items-center justify-center gap-2 rounded-[10px] border border-red-300 bg-white px-3 text-sm font-medium text-red-700 shadow-sm transition-colors hover:bg-red-50 max-sm:h-11 dark:border-red-800 dark:bg-zinc-800 dark:text-red-400 dark:hover:bg-red-950/40"
          >
            <span aria-hidden="true">+</span> Nuova nota di credito
          </Link>
        </div>
      </div>

      {messaggioEsito && !errore && !avviso && (
        <div role="status" className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm font-medium text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200">
          {messaggioEsito}
        </div>
      )}
      {avviso && !errore && (
        <div role="status" className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm font-medium text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200">
          <span>{avviso.testo}</span>
          <Link href={`${PERCORSO}?mese=${avviso.mese}`} className="font-semibold text-indigo-700 underline-offset-2 hover:underline dark:text-indigo-300">
            Apri {etichettaMese(avviso.mese).toLowerCase()}
          </Link>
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
              Crea una fattura con «Nuova fattura» oppure portala in emissione da «Anteprima fatture».
            </p>
          </div>
        ) : (
          <ol className="flex list-none flex-col gap-3.5 p-0">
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
                  onRiordina={(delta) => applicaOrdine(spostaInOrdine(ordine, fattura.id, delta))}
                  onCambiaStato={(stato) => cambiaStato(fattura.id, stato)}
                  onSplit={split}
                  onClona={() =>
                    fattura.tipo === "FATTURA" ? apriDialogo({ tipo: "clona", fattura }) : clona(fattura, "copia")
                  }
                  onSposta={() => apriDialogo({ tipo: "sposta", fattura })}
                  onElimina={() => apriDialogo({ tipo: "elimina", fattura })}
                />
              </li>
            ))}
          </ol>
        )}

        {fatture.length > 0 && (
          <div className="mt-4 flex flex-wrap items-baseline justify-end gap-x-6 gap-y-2 px-1 tabular-nums">
            <span className="text-sm text-testo-metadati">
              Fatture{" "}
              <span data-testid="totale-fatture" className="text-base font-semibold text-testo-principale">
                {formattaEuro(totali.fatture)}
              </span>
            </span>
            {totali.noteDiCredito !== 0 && (
              <span className="text-sm text-testo-metadati">
                Note di credito{" "}
                <span data-testid="totale-note-di-credito" className="text-base font-semibold text-red-700 dark:text-red-400">
                  − {formattaEuro(totali.noteDiCredito)}
                </span>
              </span>
            )}
            <span className="text-sm text-testo-metadati">
              Totale imponibile del mese{" "}
              <span data-testid="totale-mese" className="text-2xl font-semibold text-indigo-600 dark:text-indigo-400">
                {formattaEuro(totali.netto)}
              </span>
            </span>
          </div>
        )}
      </section>

      <dialog
        ref={finestra}
        aria-labelledby="titolo-dialogo-fatture"
        className="m-auto w-[min(500px,92vw)] rounded-xl border border-zinc-200 bg-white p-6 text-testo-principale shadow-xl backdrop:bg-zinc-900/40 dark:border-zinc-700 dark:bg-zinc-800"
        onClose={() => setDialogo(null)}
      >
        {dialogo && (
          <form
            method="dialog"
            onSubmit={(evento) => {
              evento.preventDefault();
              confermaDialogo();
            }}
          >
            <ContenutoDialogo
              dialogo={dialogo}
              mese={mese}
              numeroFatture={fatture.length}
              sceltaClona={sceltaClona}
              onSceltaClona={setSceltaClona}
              partenza={partenza}
              onPartenza={setPartenza}
              errore={erroreDialogo}
            />
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" onClick={chiudiDialogo} className={CLASSE_PULSANTE_NEUTRO + " h-9 px-3"}>
                Annulla
              </button>
              <button
                type="submit"
                disabled={inAttesa}
                className={(dialogo.tipo === "elimina" ? CLASSE_PULSANTE_PERICOLO : CLASSE_PULSANTE_PRIMARIO) + " h-9"}
              >
                {{ elimina: "Elimina", sposta: "Sposta", clona: "Clona", renumera: "Renumera" }[dialogo.tipo]}
              </button>
            </div>
          </form>
        )}
      </dialog>
    </div>
  );
}

// ── Contenuto delle finestre di dialogo ─────────────────────────

interface ContenutoDialogoProps {
  dialogo: Dialogo;
  mese: string;
  numeroFatture: number;
  sceltaClona: "copia" | "nota-di-credito";
  onSceltaClona: (scelta: "copia" | "nota-di-credito") => void;
  partenza: string;
  onPartenza: (valore: string) => void;
  errore: string | null;
}

function ContenutoDialogo({
  dialogo,
  mese,
  numeroFatture,
  sceltaClona,
  onSceltaClona,
  partenza,
  onPartenza,
  errore,
}: ContenutoDialogoProps) {
  const titolo = "mb-2 text-base font-semibold";
  const testo = "text-sm leading-relaxed text-testo-metadati";

  if (dialogo.tipo === "renumera") {
    return (
      <>
        <h2 id="titolo-dialogo-fatture" className={titolo}>
          Renumera fatture di {etichettaMese(mese).toLowerCase()}
        </h2>
        <p className={testo}>
          {numeroFatture === 1
            ? "Il documento del mese riceve un numero progressivo"
            : `I ${numeroFatture} documenti del mese (fatture e note di credito) ricevono un numero progressivo`}{" "}
          nell&apos;ordine dell&apos;elenco. I numeri attuali vengono sostituiti.
        </p>
        <label htmlFor="numero-partenza" className="mb-1.5 mt-4 block text-xs font-semibold text-testo-secondario">
          Numero della prima fattura
        </label>
        <input
          id="numero-partenza"
          inputMode="numeric"
          autoFocus
          value={partenza}
          onChange={(evento) => onPartenza(evento.target.value)}
          aria-invalid={!!errore}
          aria-describedby={errore ? "errore-numero-partenza" : undefined}
          className={CLASSE_CAMPO + " tabular-nums"}
        />
        {errore && (
          <p id="errore-numero-partenza" className="mt-1 text-xs text-red-600 dark:text-red-400">
            {errore}
          </p>
        )}
      </>
    );
  }

  const { fattura } = dialogo;
  const descrizione = `${tipoENumero(fattura)} di ${fattura.clienteRagioneSociale}`;

  if (dialogo.tipo === "elimina") {
    return (
      <>
        <h2 id="titolo-dialogo-fatture" className={titolo}>
          Eliminare {fattura.tipo === "FATTURA" ? "la fattura" : "la nota di credito"}?
        </h2>
        <p className={testo}>
          {descrizione} del {formattaData(fattura.dataEmissione)} ({formattaEuro(fattura.totale)}) sarà eliminata con tutte le sue righe.
        </p>
      </>
    );
  }

  if (dialogo.tipo === "sposta") {
    const nuovaData = ultimoGiornoDelMeseSuccessivo(fattura.dataEmissione);
    return (
      <>
        <h2 id="titolo-dialogo-fatture" className={titolo}>
          Spostare al mese successivo?
        </h2>
        <p className={testo}>
          {descrizione} ({formattaEuro(fattura.totale)}) esce da {etichettaMese(mese).toLowerCase()} e passa a{" "}
          {etichettaMese(tokenMeseDellaData(nuovaData)).toLowerCase()}, con data di emissione {formattaData(nuovaData)}. Gli altri
          dati restano invariati.
        </p>
      </>
    );
  }

  const meseCorrente = tokenMeseCorrente();
  const opzione = (valore: "copia" | "nota-di-credito", etichetta: string, spiegazione: string, rossa = false) => (
    <label
      className={`mb-2.5 flex cursor-pointer items-start gap-3 rounded-[10px] border px-3.5 py-3 ${
        sceltaClona === valore
          ? "border-indigo-400 ring-2 ring-indigo-100 dark:border-indigo-500 dark:ring-indigo-900"
          : "border-zinc-200 dark:border-zinc-700"
      }`}
    >
      <input
        type="radio"
        name="come-clonare"
        value={valore}
        checked={sceltaClona === valore}
        onChange={() => onSceltaClona(valore)}
        className="mt-1 accent-indigo-600"
      />
      <span>
        <span className={`block text-sm font-semibold ${rossa ? "text-red-700 dark:text-red-400" : "text-testo-principale"}`}>{etichetta}</span>
        <span className="block text-xs leading-relaxed text-testo-metadati">{spiegazione}</span>
      </span>
    </label>
  );

  return (
    <>
      <h2 id="titolo-dialogo-fatture" className={titolo}>
        Clona {descrizione.charAt(0).toLowerCase() + descrizione.slice(1)}
      </h2>
      <p className={testo + " mb-3"}>Cosa vuoi creare?</p>
      {opzione("copia", "Fattura", `Copia identica, subito dopo l'originale, a ${etichettaMese(mese).toLowerCase()}.`)}
      {opzione(
        "nota-di-credito",
        "Nota di credito",
        `Nel mese corrente (${etichettaMese(meseCorrente).toLowerCase()}), in fondo all'elenco, con il riferimento a questa fattura.`,
        true,
      )}
    </>
  );
}

// ── Scheda di un documento ──────────────────────────────────────

interface SchedaFatturaProps {
  fattura: FatturaVista;
  primo: boolean;
  ultimo: boolean;
  inTrascinamento: boolean;
  bersaglio: boolean;
  occupato: boolean;
  onIniziaTrascinamento: (evento: React.DragEvent<HTMLElement>) => void;
  onFineTrascinamento: () => void;
  onRiordina: (delta: number) => void;
  onCambiaStato: (stato: StatoFattura) => void;
  onSplit: (rigaId: string) => void;
  onClona: () => void;
  onSposta: () => void;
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
  onRiordina,
  onCambiaStato,
  onSplit,
  onClona,
  onSposta,
  onElimina,
}: SchedaFatturaProps) {
  const idTitolo = `fattura-${fattura.id}-cliente`;
  const splitPossibile = fattura.righe.length > 1;
  const notaDiCredito = fattura.tipo === "NOTA_DI_CREDITO";
  const origine = fattura.fatturaOrigine;

  return (
    <article
      id={`fattura-${fattura.id}`}
      data-testid={`fattura-${fattura.id}`}
      data-tipo={fattura.tipo}
      aria-labelledby={idTitolo}
      className={`overflow-hidden rounded-xl border bg-white transition dark:bg-zinc-800 ${
        bersaglio
          ? "border-indigo-400 ring-2 ring-indigo-200 dark:border-indigo-500 dark:ring-indigo-900"
          : "border-zinc-200 dark:border-zinc-700"
      } ${notaDiCredito ? "border-l-[6px] border-l-red-600 dark:border-l-red-500" : ""} ${inTrascinamento ? "opacity-50" : ""}`}
    >
      <header className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3 px-4 pb-3 pt-4 lg:flex-nowrap">
        <div className="flex min-w-0 items-start gap-2 lg:flex-1">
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
                onClick={() => onRiordina(-1)}
                disabled={primo || occupato}
                aria-label={`Sposta su la fattura di ${fattura.clienteRagioneSociale}`}
                title="Sposta su nell'elenco"
                className="cursor-pointer rounded px-1 text-[10px] leading-tight text-zinc-400 hover:text-zinc-700 disabled:invisible dark:hover:text-zinc-200"
              >
                ▲
              </button>
              <button
                type="button"
                onClick={() => onRiordina(1)}
                disabled={ultimo || occupato}
                aria-label={`Sposta giù la fattura di ${fattura.clienteRagioneSociale}`}
                title="Sposta giù nell'elenco"
                className="cursor-pointer rounded px-1 text-[10px] leading-tight text-zinc-400 hover:text-zinc-700 disabled:invisible dark:hover:text-zinc-200"
              >
                ▼
              </button>
            </div>
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <span
                className={
                  notaDiCredito
                    ? "rounded-md bg-red-600 px-2 py-0.5 text-[11px] font-bold tracking-wide text-white"
                    : "rounded-md border border-zinc-300 bg-zinc-100 px-2 py-px text-[11px] font-bold tracking-wide text-zinc-700 dark:border-zinc-600 dark:bg-zinc-700 dark:text-zinc-200"
                }
              >
                {notaDiCredito ? "NOTA DI CREDITO" : "FATTURA"}
              </span>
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
            {/* I cinque dati su una riga; vanno a capo solo se lo spazio non basta (smartphone). */}
            <dl className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-[13px]">
              <DatoScheda etichetta="Numero" testId={`fattura-${fattura.id}-numero`}>
                <span className={`font-semibold ${notaDiCredito ? "text-red-700 dark:text-red-400" : "text-testo-principale"}`}>
                  {tipoENumero(fattura)}
                </span>
              </DatoScheda>
              <DatoScheda etichetta="Data di emissione" testId={`fattura-${fattura.id}-data`}>
                {formattaData(fattura.dataEmissione)}
              </DatoScheda>
              <DatoScheda etichetta="Competenza" testId={`fattura-${fattura.id}-competenza`}>
                {fattura.annoCompetenza}
              </DatoScheda>
              <DatoScheda etichetta="Ordine" testId={`fattura-${fattura.id}-ordine`}>
                {fattura.ordine ?? "—"}
              </DatoScheda>
              <DatoScheda etichetta="Origine" testId={`fattura-${fattura.id}-origine`}>
                {origine ? (
                  <span className="text-red-700 dark:text-red-400">
                    da fattura{" "}
                    {origine.id && origine.dataEmissione ? (
                      <Link
                        href={`${PERCORSO}?mese=${tokenMeseDellaData(origine.dataEmissione)}#fattura-${origine.id}`}
                        className="font-semibold text-indigo-700 underline underline-offset-2 dark:text-indigo-300"
                      >
                        N. {origine.numero ?? "—"} del {formattaData(origine.dataEmissione)}
                      </Link>
                    ) : (
                      <>
                        N. {origine.numero ?? "—"}
                        {origine.dataEmissione ? ` del ${formattaData(origine.dataEmissione)}` : ""}
                      </>
                    )}
                  </span>
                ) : (
                  ETICHETTA_ORIGINE_FATTURA[fattura.origine]
                )}
              </DatoScheda>
            </dl>
          </div>
        </div>
        <div className="flex items-start gap-4">
          <div className="text-right">
            <div className="text-xs text-testo-metadati">Imponibile</div>
            <div
              data-testid={`fattura-${fattura.id}-totale`}
              className={`whitespace-nowrap text-xl font-semibold tabular-nums ${
                notaDiCredito ? "text-red-700 dark:text-red-400" : "text-indigo-600 dark:text-indigo-400"
              }`}
            >
              {notaDiCredito ? `− ${formattaEuro(fattura.totale)}` : formattaEuro(fattura.totale)}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            <Link href={`${PERCORSO}/${fattura.id}`} className={CLASSE_PULSANTE_NEUTRO + " h-8 px-3"}>
              Modifica
            </Link>
            <button type="button" onClick={onClona} disabled={occupato} className={CLASSE_PULSANTE_NEUTRO + " h-8 px-3"}>
              Clona
            </button>
            <button
              type="button"
              onClick={onSposta}
              disabled={occupato}
              title="Sposta al mese successivo"
              aria-label="Sposta al mese successivo"
              className={CLASSE_PULSANTE_NEUTRO + " h-8 px-3"}
            >
              Sposta
            </button>
            <button type="button" onClick={onElimina} disabled={occupato} className={CLASSE_PULSANTE_PERICOLO + " h-8"}>
              Elimina
            </button>
          </div>
        </div>
      </header>

      {/* Metà larghezza, una riga: al passaggio del mouse o col tasto Tab si apre per intero. */}
      <div
        tabIndex={0}
        title={fattura.note ?? undefined}
        data-testid={`fattura-${fattura.id}-note`}
        className="mx-4 mb-3 w-[calc(50%-1rem)] truncate rounded-[9px] border border-dashed border-zinc-300 bg-zinc-50 px-3 py-1.5 text-[13px] text-testo-secondario outline-none hover:whitespace-pre-line hover:border-solid hover:border-indigo-300 hover:bg-white hover:shadow-md focus:whitespace-pre-line focus:border-solid focus:border-indigo-300 focus:bg-white focus:shadow-md max-sm:w-[calc(100%-2rem)] dark:border-zinc-600 dark:bg-zinc-900/40 dark:hover:bg-zinc-900 dark:focus:bg-zinc-900"
      >
        <span className="font-semibold text-testo-principale">Note:</span>{" "}
        {fattura.note ? (
          <span>{fattura.note}</span>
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

function DatoScheda({ etichetta, testId, children }: { etichetta: string; testId: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-[11px] font-medium uppercase tracking-wide text-testo-metadati">{etichetta}</dt>
      <dd data-testid={testId} className="whitespace-nowrap text-testo-principale">
        {children}
      </dd>
    </div>
  );
}
