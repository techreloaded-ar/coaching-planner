"use client";

import { useCallback, useState } from "react";
import { creaRiga } from "@/lib/actions/righe-attivita";
import { rifiutaPropostaCalendario } from "@/lib/actions/calendario-google";
import { PulsanteAttesa } from "@/components";
import { CATEGORIA_ATTIVITA_PREDEFINITA } from "@/domain/types";
import { validaOre } from "@/domain/consuntivi";
import type { PropostaCalendarioClient } from "@/lib/attivita-contract";
import { formattaNumeroOre, formattaOre } from "@/lib/formattazione";
import type { LetturaProposteCalendario } from "../proposte-calendario-del-giorno";

/** Scintilla: segnala un suggerimento arrivato dall'AI. */
function IconaSuggerimento({ className }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor" className={className}>
      <path d="M12 2.5l1.9 5.2a3 3 0 0 0 1.8 1.8l5.2 1.9-5.2 1.9a3 3 0 0 0-1.8 1.8L12 20.3l-1.9-5.2a3 3 0 0 0-1.8-1.8L3.1 11.4l5.2-1.9a3 3 0 0 0 1.8-1.8z" />
      <path d="M19 15.5l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7z" />
    </svg>
  );
}

interface SezioneProposteCalendarioProps {
  data: string;
  /** Proposte del giorno, con pannello e ritocchi conservati nel layout */
  lettura: LetturaProposteCalendario;
  /** Proposta aperta nel form riga: non compare nell'elenco */
  eventoNelForm: string | null;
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
 * Descrizione e ore di ogni proposta sono campi: si ritoccano sul posto
 * (es. 1 → 1,25), «Conferma» crea la riga con i valori scritti e il form riga
 * li riceve già ritoccati.
 *
 * Con proposte la sezione è un avviso in evidenza: dice quante sono pronte da
 * confermare e quante da completare, e le apre con «Mostra proposte». L'elenco
 * parte chiuso e, aperto, scorre entro un'altezza massima: così il form resta
 * dov'è. Un segno accanto all'orario distingue le proposte con cliente e
 * offerta riconosciuti dall'AI (pieno) da quelle da completare (tratteggiato).
 * Lettura in corso, errore e assenza di proposte restano una striscia discreta.
 *
 * Gli impegni che le indicazioni del collaboratore chiedono di non proporre non
 * spariscono: una riga discreta li conta e li mostra, e «Proponilo comunque» li
 * porta tra le proposte, nel caso le indicazioni siano state fraintese.
 */
export function SezioneProposteCalendario({
  data,
  lettura,
  eventoNelForm,
  onRigaCreata,
  onModifica,
}: SezioneProposteCalendarioProps) {
  const { stato, ritocchi, pannelloAperto: aperto } = lettura;
  const onPropostaGestita = lettura.rimuovi;
  const proposte = lettura.proposte.filter((p) => p.eventoId !== eventoNelForm);
  const [inAttesaId, setInAttesaId] = useState<string | null>(null);
  const [errori, setErrori] = useState<Record<string, string>>({});
  const [nonProposteVisibili, setNonProposteVisibili] = useState(false);
  const { nonProposte } = lettura;

  const validaOreProposta = useCallback(
    (proposta: PropostaCalendarioClient) =>
      validaOre(ritocchi[proposta.eventoId]?.ore ?? formattaNumeroOre(proposta.ore)),
    [ritocchi]
  );
  // Il titolo dell'evento è la descrizione proposta, finché non la si riscrive.
  const descrizioneProposta = useCallback(
    (proposta: PropostaCalendarioClient) =>
      ritocchi[proposta.eventoId]?.descrizione ?? proposta.titolo,
    [ritocchi]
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
      fd.append("nota", descrizioneProposta(proposta).trim());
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
    [data, descrizioneProposta, impostaErrore, onPropostaGestita, onRigaCreata, validaOreProposta]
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

  const classePulsantePrincipale =
    "inline-flex h-10 items-center gap-1.5 rounded-lg bg-zinc-900 px-3 text-sm font-medium text-white transition-colors hover:bg-zinc-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rose-600 sm:h-8 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-white";

  // Pronte: cliente e offerta riconosciuti dall'AI, basta confermare.
  const pronte = proposte.filter((p) => p.cliente !== null && p.offerta !== null).length;
  const daCompletare = proposte.length - pronte;
  const sintesi = [
    pronte > 0 && `${pronte} ${pronte === 1 ? "pronta" : "pronte"} da confermare`,
    daCompletare > 0 && `${daCompletare} da completare`,
  ]
    .filter(Boolean)
    .join(" · ");

  const classeCampo = (valido: boolean) =>
    valido
      ? "border-zinc-200 focus:border-rose-500 focus:ring-rose-500 dark:border-zinc-700"
      : "border-red-300 focus:border-red-500 focus:ring-red-500 dark:border-red-500/50";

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
              {sintesi}
            </p>
          </div>
          {/* Pattern disclosure: il pulsante apre e chiude l'elenco, che parte chiuso. */}
          <button
            type="button"
            aria-expanded={aperto}
            aria-controls="elenco-proposte-calendario"
            onClick={() => lettura.impostaPannelloAperto(!aperto)}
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
        // Altezza massima: l'elenco scorre dentro il pannello fino ai suoi bordi,
        // e la sfumatura in fondo dice che c'è altro da scorrere.
        <ul
          id="elenco-proposte-calendario"
          hidden={!aperto}
          className="-mx-4 mt-3 max-h-[min(25.5rem,58vh)] divide-y divide-rose-200 overflow-y-auto overscroll-contain border-t border-rose-200 px-4 pb-5 [mask-image:linear-gradient(to_bottom,black_calc(100%-1.25rem),transparent)] sm:-mx-5 sm:px-5 dark:divide-rose-500/20 dark:border-rose-500/30"
        >
          {proposte.map((proposta) => {
            const associata = proposta.cliente !== null && proposta.offerta !== null;
            const inAttesa = inAttesaId === proposta.eventoId;
            const ore = validaOreProposta(proposta);
            const descrizione = descrizioneProposta(proposta);
            const idCampoOre = `ore-proposta-${proposta.eventoId}`;
            return (
              <li
                key={proposta.eventoId}
                data-testid="proposta-calendario"
                data-pronta={associata ? "true" : "false"}
                aria-label={`Proposta ${proposta.titolo}`}
                className="py-3"
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-1.5 text-xs tabular-nums text-testo-metadati">
                    {/* Pieno: pronta da confermare. Tratteggiato: da completare. */}
                    {associata ? (
                      <span
                        role="img"
                        aria-label="Cliente e offerta riconosciuti dall'AI"
                        title="Cliente e offerta riconosciuti dall'AI"
                        className="h-2 w-2 flex-none rounded-full bg-rose-600 dark:bg-rose-400"
                      />
                    ) : (
                      <span
                        aria-hidden="true"
                        className="h-[9px] w-[9px] flex-none rounded-full border-[1.5px] border-dashed border-amber-600 dark:border-amber-400"
                      />
                    )}
                    {proposta.inizio}–{proposta.fine}
                  </div>
                  <div className="flex flex-none items-center gap-1.5">
                    {/* La durata del calendario resta visibile quando le ore sono state ritoccate. */}
                    {ore.valore !== proposta.ore && (
                      <span className="whitespace-nowrap text-xs text-testo-metadati">
                        calendario: {formattaOre(proposta.ore)}
                      </span>
                    )}
                    <input
                      id={idCampoOre}
                      type="text"
                      inputMode="decimal"
                      aria-label={`Ore da registrare per ${proposta.titolo}`}
                      value={ritocchi[proposta.eventoId]?.ore ?? formattaNumeroOre(proposta.ore)}
                      onChange={(e) => lettura.ritocca(proposta.eventoId, "ore", e.target.value)}
                      aria-invalid={ore.valido ? undefined : true}
                      aria-describedby={ore.valido ? undefined : `${idCampoOre}-errore`}
                      className={`h-10 w-16 rounded-lg border bg-white px-2 text-right text-[15px] font-medium tabular-nums text-testo-principale focus:outline-none focus:ring-1 sm:h-8 dark:bg-zinc-900 ${classeCampo(ore.valido)}`}
                    />
                    <span aria-hidden="true" className="text-[13px] text-testo-secondario">
                      h
                    </span>
                  </div>
                </div>

                {/* Descrizione modificabile sul posto: sembra testo, il filetto
                    tratteggiato dice che si può scrivere; cresce con il contenuto. */}
                <textarea
                  rows={1}
                  aria-label={`Descrizione dell'attività per ${proposta.titolo}`}
                  value={descrizione}
                  onChange={(e) => lettura.ritocca(proposta.eventoId, "descrizione", e.target.value)}
                  className="-ml-1.5 mt-1 block field-sizing-content w-[calc(100%+0.375rem)] resize-none rounded-md border border-dashed border-transparent border-b-rose-300 bg-transparent px-1.5 py-0.5 text-sm font-medium text-testo-principale hover:border-solid hover:border-zinc-300 hover:bg-white focus:border-solid focus:border-rose-500 focus:bg-white focus:outline-none focus:ring-1 focus:ring-rose-500 max-sm:min-h-10 max-sm:py-2 dark:border-b-rose-500/40 dark:hover:border-zinc-600 dark:hover:bg-zinc-900 dark:focus:border-rose-500 dark:focus:bg-zinc-900"
                />

                <div className="mt-1 text-[13px] text-testo-secondario [overflow-wrap:anywhere]">
                  {associata ? (
                    <>
                      {proposta.cliente!.ragioneSociale}
                      {" · "}
                      {[proposta.offerta!.codice, proposta.offerta!.descrizione].filter(Boolean).join(" — ")}
                    </>
                  ) : (
                    <span className="text-amber-800 dark:text-amber-300">
                      Cliente e offerta da scegliere
                    </span>
                  )}
                </div>

                {!ore.valido && (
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
                      className={classePulsantePrincipale}
                    >
                      Conferma
                    </PulsanteAttesa>
                  )}
                  {/* Senza cliente e offerta il form riga è l'unica strada: è l'azione principale. */}
                  <PulsanteAttesa
                    type="button"
                    attesaEsterna={inAttesa}
                    onClick={() =>
                      onModifica({
                        ...proposta,
                        titolo: descrizione,
                        ore: ore.valore ?? proposta.ore,
                      })
                    }
                    className={associata ? classePulsante : classePulsantePrincipale}
                  >
                    {associata ? "Modifica" : "Scegli cliente e offerta"}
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

      {stato === "COLLEGATO" && nonProposte.length > 0 && (
        <div className="mt-2">
          <button
            type="button"
            aria-expanded={nonProposteVisibili}
            aria-controls="elenco-impegni-non-proposti"
            onClick={() => setNonProposteVisibili(!nonProposteVisibili)}
            className="cursor-pointer py-1 text-left text-[13px] text-testo-metadati underline-offset-2 hover:text-testo-principale hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rose-600"
          >
            {nonProposte.length === 1
              ? "1 impegno non proposto per le tue indicazioni"
              : `${nonProposte.length} impegni non proposti per le tue indicazioni`}
            {" · "}
            {nonProposteVisibili ? "Nascondi" : "Mostra"}
          </button>
          <ul
            id="elenco-impegni-non-proposti"
            hidden={!nonProposteVisibili}
            className="mt-1 divide-y divide-zinc-200 dark:divide-zinc-800"
          >
            {nonProposte.map((impegno) => (
              <li
                key={impegno.eventoId}
                aria-label={`Impegno non proposto ${impegno.titolo}`}
                className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2"
              >
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-testo-principale [overflow-wrap:anywhere]">
                    {impegno.titolo}
                  </p>
                  <p className="text-xs tabular-nums text-testo-metadati">
                    {impegno.inizio}–{impegno.fine} · {formattaOre(impegno.ore)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => lettura.proponiComunque(impegno.eventoId)}
                  className={`${classePulsante} cursor-pointer`}
                >
                  Proponilo comunque
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
