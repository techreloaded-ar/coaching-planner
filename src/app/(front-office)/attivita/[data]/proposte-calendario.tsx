"use client";

import { useCallback, useEffect, useState } from "react";
import { creaRiga } from "@/lib/actions/righe-attivita";
import { rifiutaPropostaCalendario } from "@/lib/actions/calendario-google";
import { PulsanteAttesa } from "@/components";
import { CATEGORIA_ATTIVITA_PREDEFINITA } from "@/domain/types";
import { validaOre } from "@/domain/consuntivi";
import type {
  PropostaCalendarioClient,
  ProposteCalendarioGiornata,
} from "@/lib/attivita-contract";
import { formattaNumeroOre, formattaOre } from "@/lib/formattazione";

type StatoProposte = ProposteCalendarioGiornata["stato"] | "CARICAMENTO";

/** Scintilla: segnala un suggerimento arrivato dall'AI. */
function IconaSuggerimento({ className }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor" className={className}>
      <path d="M12 2.5l1.9 5.2a3 3 0 0 0 1.8 1.8l5.2 1.9-5.2 1.9a3 3 0 0 0-1.8 1.8L12 20.3l-1.9-5.2a3 3 0 0 0-1.8-1.8L3.1 11.4l5.2-1.9a3 3 0 0 0 1.8-1.8z" />
      <path d="M19 15.5l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7z" />
    </svg>
  );
}

/**
 * Proposte dal calendario della giornata, lette una volta al montaggio.
 *
 * Il dettaglio giornata è rimontato a ogni cambio giorno, quindi ogni apertura
 * di una giornata produce una sola lettura (e al più una richiesta a Jev per impegno).
 * Senza calendario collegato non parte alcuna richiesta.
 */
export function useProposteCalendario(data: string, calendarioCollegato: boolean) {
  const [stato, setStato] = useState<StatoProposte>(
    calendarioCollegato ? "CARICAMENTO" : "NON_COLLEGATO"
  );
  const [proposte, setProposte] = useState<PropostaCalendarioClient[]>([]);

  useEffect(() => {
    if (!calendarioCollegato) return;
    const controller = new AbortController();

    fetch(`/api/attivita/proposte-calendario?data=${encodeURIComponent(data)}`, {
      headers: { Accept: "application/json" },
      credentials: "same-origin",
      signal: controller.signal,
    })
      .then(async (risposta) => {
        if (!risposta.ok) throw new Error(`HTTP ${risposta.status}`);
        const dati = (await risposta.json()) as ProposteCalendarioGiornata;
        setProposte(dati.proposte);
        setStato(dati.stato);
      })
      .catch(() => {
        if (!controller.signal.aborted) setStato("ERRORE");
      });

    return () => controller.abort();
  }, [data, calendarioCollegato]);

  const rimuovi = useCallback((eventoId: string) => {
    setProposte((correnti) => correnti.filter((p) => p.eventoId !== eventoId));
  }, []);

  return { stato, proposte, rimuovi };
}

interface SezioneProposteCalendarioProps {
  data: string;
  stato: StatoProposte;
  proposte: PropostaCalendarioClient[];
  /** Rimuove una proposta gestita dall'elenco mostrato */
  onPropostaGestita: (eventoId: string) => void;
  /** Una proposta confermata è diventata riga: la giornata va riletta */
  onRigaCreata: () => void;
  /** Apre il form riga precompilato con i dati della proposta */
  onModifica: (proposta: PropostaCalendarioClient) => void;
}

/**
 * Sezione «Proposte dal calendario»: ogni impegno del giorno si può
 * confermare (se associato a cliente e offerta), modificare nel form riga o
 * rifiutare. L'inserimento manuale resta disponibile accanto.
 *
 * Le ore di una proposta confermabile sono un campo: si possono ritoccare
 * (es. 1 → 1,25) e «Conferma» crea la riga con il valore scritto.
 *
 * Con proposte la sezione è un avviso in evidenza: dice quante sono e quante
 * hanno cliente e offerta suggeriti dall'AI, e le apre con «Mostra proposte».
 * L'elenco parte chiuso, così il form resta dov'è. Lettura in corso, errore e
 * assenza di proposte restano una striscia discreta, sempre visibile.
 */
export function SezioneProposteCalendario({
  data,
  stato,
  proposte,
  onPropostaGestita,
  onRigaCreata,
  onModifica,
}: SezioneProposteCalendarioProps) {
  const [inAttesaId, setInAttesaId] = useState<string | null>(null);
  const [aperto, setAperto] = useState(false);
  const [errori, setErrori] = useState<Record<string, string>>({});
  // Testo del campo ore per evento; assente finché non lo si tocca.
  const [oreScritte, setOreScritte] = useState<Record<string, string>>({});

  const validaOreProposta = useCallback(
    (proposta: PropostaCalendarioClient) =>
      validaOre(oreScritte[proposta.eventoId] ?? formattaNumeroOre(proposta.ore)),
    [oreScritte]
  );

  const impostaErrore = useCallback((eventoId: string, errore: string | null) => {
    setErrori((correnti) => {
      const prossimi = { ...correnti };
      if (errore) prossimi[eventoId] = errore;
      else delete prossimi[eventoId];
      return prossimi;
    });
  }, []);

  const conferma = useCallback(
    async (proposta: PropostaCalendarioClient) => {
      const ore = validaOreProposta(proposta);
      if (!proposta.cliente || !proposta.offerta || ore.valore === undefined) return;
      const fd = new FormData();
      fd.append("clienteId", proposta.cliente.id);
      fd.append("offertaId", proposta.offerta.id);
      fd.append("ore", ore.valore.toString());
      fd.append("data", data);
      fd.append("nota", proposta.titolo);
      fd.append("categoria", CATEGORIA_ATTIVITA_PREDEFINITA);
      fd.append("voceRimborsoTrasfertaId", "");
      fd.append("eventoCalendarioId", proposta.eventoId);

      setInAttesaId(proposta.eventoId);
      try {
        const esito = await creaRiga(fd);
        if (!esito.success) {
          impostaErrore(proposta.eventoId, esito.error ?? "Conferma non riuscita");
          return;
        }
        impostaErrore(proposta.eventoId, null);
        onPropostaGestita(proposta.eventoId);
        onRigaCreata();
      } catch {
        impostaErrore(proposta.eventoId, "Conferma non riuscita, riprova");
      } finally {
        setInAttesaId(null);
      }
    },
    [data, impostaErrore, onPropostaGestita, onRigaCreata, validaOreProposta]
  );

  const rifiuta = useCallback(
    async (proposta: PropostaCalendarioClient) => {
      setInAttesaId(proposta.eventoId);
      try {
        const esito = await rifiutaPropostaCalendario(proposta.eventoId);
        if (!esito.success) {
          impostaErrore(proposta.eventoId, esito.error ?? "Rifiuto non riuscito");
          return;
        }
        impostaErrore(proposta.eventoId, null);
        onPropostaGestita(proposta.eventoId);
      } catch {
        impostaErrore(proposta.eventoId, "Rifiuto non riuscito, riprova");
      } finally {
        setInAttesaId(null);
      }
    },
    [impostaErrore, onPropostaGestita]
  );

  if (stato === "NON_COLLEGATO") return null;

  const conProposte = stato === "COLLEGATO" && proposte.length > 0;

  // Azioni secondarie di una proposta: area touch di 40px su smartphone.
  const classePulsante =
    "inline-flex h-10 items-center rounded-lg border border-zinc-200 bg-white px-3 text-sm font-medium text-testo-secondario transition-colors hover:bg-zinc-50 hover:text-testo-principale focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rose-600 sm:h-8 dark:border-zinc-700 dark:bg-zinc-900 dark:hover:bg-zinc-800";

  // Quante proposte arrivano già con cliente e offerta suggeriti dall'AI.
  const suggerite = proposte.filter((p) => p.cliente !== null && p.offerta !== null).length;

  return (
    <section
      aria-labelledby="titolo-proposte-calendario"
      aria-busy={stato === "CARICAMENTO"}
      data-in-evidenza={conProposte ? "true" : "false"}
      // Con proposte la striscia diventa un avviso: fondo e banda rosa, perché
      // un suggerimento pronto non passi inosservato. Senza, resta discreta.
      className={
        conProposte
          ? "border-b border-rose-200 bg-rose-50 px-4 py-3 shadow-[inset_3px_0_0] shadow-rose-600 sm:px-5 dark:border-rose-500/30 dark:bg-rose-500/10 dark:shadow-rose-400"
          : "border-b border-zinc-200 bg-zinc-50 px-4 py-3 sm:px-5 dark:border-zinc-800 dark:bg-zinc-900/60"
      }
    >
      {conProposte ? (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <span
            aria-hidden="true"
            className="grid h-[34px] w-[34px] flex-none place-items-center rounded-[9px] bg-rose-600 text-white dark:bg-rose-500"
          >
            <IconaSuggerimento className="h-[18px] w-[18px]" />
          </span>
          <div className="min-w-0 flex-1">
            <h2
              id="titolo-proposte-calendario"
              className="text-[15px] font-semibold text-zinc-900 dark:text-zinc-50"
            >
              {proposte.length === 1
                ? "1 proposta dal calendario"
                : `${proposte.length} proposte dal calendario`}
            </h2>
            <p data-testid="sintesi-proposte" className="text-[13px] text-testo-secondario">
              {suggerite > 0
                ? `${suggerite} con cliente e offerta suggeriti dall'AI`
                : "Cliente e offerta da scegliere"}
            </p>
          </div>
          {/* Pattern disclosure: il pulsante apre e chiude l'elenco, che parte chiuso. */}
          <button
            type="button"
            aria-expanded={aperto}
            aria-controls="elenco-proposte-calendario"
            onClick={() => setAperto((corrente) => !corrente)}
            className="inline-flex h-10 flex-none cursor-pointer items-center gap-1.5 rounded-lg bg-rose-600 px-3.5 text-sm font-semibold text-white transition-colors hover:bg-rose-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rose-600 sm:h-9 dark:bg-rose-500 dark:hover:bg-rose-400"
          >
            {aperto ? "Nascondi proposte" : "Mostra proposte"}
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
              strokeLinecap="round"
              strokeLinejoin="round"
              className={`h-4 w-4 transition-transform ${aperto ? "rotate-180" : ""}`}
            >
              <path d="m6 9 6 6 6-6" />
            </svg>
          </button>
        </div>
      ) : (
        <h2
          id="titolo-proposte-calendario"
          className="text-[13px] font-medium text-testo-secondario"
        >
          Proposte dal calendario
        </h2>
      )}

      {stato === "CARICAMENTO" && (
        <p className="mt-1 text-sm text-testo-metadati">
          Lettura degli impegni dal calendario…
        </p>
      )}

      {stato === "ERRORE" && (
        <p
          role="alert"
          className="mt-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200"
        >
          Impossibile leggere il calendario, prova a{" "}
          {/* Navigazione documentale verso il consenso Google, non una rotta client. */}
          <a href="/api/calendario-google/collega" className="font-medium underline">
            ricollegarlo
          </a>
          . Puoi comunque inserire le ore a mano.
        </p>
      )}

      {stato === "COLLEGATO" && proposte.length === 0 && (
        <p className="mt-1 text-sm text-testo-metadati">
          Nessun impegno da proporre per questa giornata.
        </p>
      )}

      {conProposte && (
        <ul
          id="elenco-proposte-calendario"
          hidden={!aperto}
          className="mt-3 divide-y divide-rose-200 border-t border-rose-200 dark:divide-rose-500/20 dark:border-rose-500/30"
        >
          {proposte.map((proposta) => {
            const associata = proposta.cliente !== null && proposta.offerta !== null;
            const inAttesa = inAttesaId === proposta.eventoId;
            const ore = validaOreProposta(proposta);
            const idCampoOre = `ore-proposta-${proposta.eventoId}`;
            return (
              <li
                key={proposta.eventoId}
                data-testid="proposta-calendario"
                aria-label={`Proposta ${proposta.titolo}`}
                className="py-3"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="text-xs tabular-nums text-testo-metadati">
                      {proposta.inizio}–{proposta.fine}
                    </div>
                    <div className="mt-0.5 text-sm font-medium text-testo-principale">
                      {proposta.titolo}
                    </div>
                    <div className="mt-0.5 text-[13px] text-testo-secondario [overflow-wrap:anywhere]">
                      {associata ? (
                        <>
                          {proposta.cliente!.ragioneSociale}
                          {" · "}
                          {[proposta.offerta!.codice, proposta.offerta!.descrizione].filter(Boolean).join(" — ")}
                          {/* Cliente e offerta arrivano solo da Jev sopra la soglia di confidenza. */}{" "}
                          <span
                            data-testid="badge-suggerito-ai"
                            className="ml-1 inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-rose-200 bg-white px-2 align-[1px] text-xs font-semibold text-rose-700 dark:border-rose-500/40 dark:bg-zinc-900 dark:text-rose-300"
                          >
                            <IconaSuggerimento className="h-[11px] w-[11px]" />
                            Suggerito dall&apos;AI
                          </span>
                        </>
                      ) : (
                        <span className="text-amber-800 dark:text-amber-300">
                          Cliente e offerta da scegliere
                        </span>
                      )}
                    </div>
                  </div>
                  {associata ? (
                    <div className="flex flex-none flex-col items-end">
                      <div className="flex items-center gap-1.5">
                        <input
                          id={idCampoOre}
                          type="text"
                          inputMode="decimal"
                          aria-label={`Ore da registrare per ${proposta.titolo}`}
                          value={oreScritte[proposta.eventoId] ?? formattaNumeroOre(proposta.ore)}
                          onChange={(e) => {
                            const valore = e.target.value;
                            setOreScritte((correnti) => ({ ...correnti, [proposta.eventoId]: valore }));
                          }}
                          aria-invalid={ore.valido ? undefined : true}
                          aria-describedby={ore.valido ? undefined : `${idCampoOre}-errore`}
                          className={`h-10 w-16 rounded-lg border bg-white px-2 text-right text-[15px] font-medium tabular-nums text-testo-principale focus:outline-none focus:ring-1 sm:h-8 dark:bg-zinc-900 ${
                            ore.valido
                              ? "border-zinc-200 focus:border-rose-500 focus:ring-rose-500 dark:border-zinc-700"
                              : "border-red-300 focus:border-red-500 focus:ring-red-500 dark:border-red-500/50"
                          }`}
                        />
                        <span aria-hidden="true" className="text-[13px] text-testo-secondario">
                          h
                        </span>
                      </div>
                      {/* La durata del calendario resta visibile quando le ore sono state ritoccate. */}
                      {ore.valore !== proposta.ore && (
                        <span className="mt-1 whitespace-nowrap text-xs text-testo-metadati">
                          calendario: {formattaOre(proposta.ore)}
                        </span>
                      )}
                    </div>
                  ) : (
                    <span className="whitespace-nowrap text-[15px] font-medium tabular-nums text-testo-principale">
                      {formattaOre(proposta.ore)}
                    </span>
                  )}
                </div>

                {associata && !ore.valido && (
                  <p
                    id={`${idCampoOre}-errore`}
                    className="mt-2 text-xs font-medium text-red-600 dark:text-red-400"
                  >
                    {ore.errore}
                  </p>
                )}

                {errori[proposta.eventoId] && (
                  <p role="alert" className="mt-2 text-xs font-medium text-red-600 dark:text-red-400">
                    {errori[proposta.eventoId]}
                  </p>
                )}

                <div className="mt-2 flex flex-wrap items-center gap-2">
                  {associata && (
                    <PulsanteAttesa
                      type="button"
                      attesaEsterna={inAttesa}
                      disabled={!ore.valido}
                      onClick={() => conferma(proposta)}
                      className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-zinc-900 px-3 text-sm font-medium text-white transition-colors hover:bg-zinc-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rose-600 sm:h-8 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-white"
                    >
                      Conferma
                    </PulsanteAttesa>
                  )}
                  <PulsanteAttesa
                    type="button"
                    attesaEsterna={inAttesa}
                    onClick={() =>
                      onModifica(ore.valore !== undefined ? { ...proposta, ore: ore.valore } : proposta)
                    }
                    className={classePulsante}
                  >
                    Modifica
                  </PulsanteAttesa>
                  <PulsanteAttesa
                    type="button"
                    attesaEsterna={inAttesa}
                    onClick={() => rifiuta(proposta)}
                    className={classePulsante}
                  >
                    Rifiuta
                  </PulsanteAttesa>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
