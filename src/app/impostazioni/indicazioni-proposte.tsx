"use client";

import { useState, useTransition } from "react";
import { PulsanteAttesa } from "@/components";
import { salvaIndicazioniProposteCalendario } from "@/lib/actions/calendario-google";
import { LUNGHEZZA_MASSIMA_INDICAZIONI_PROPOSTE } from "@/domain/calendario-google";

/**
 * Indicazioni personali per le proposte dal calendario, sotto il connettore
 * collegato: testo libero che accompagna ogni analisi degli impegni del
 * collaboratore. Il linguaggio non nomina l'AI: è per chi non è tecnico.
 */
export default function IndicazioniProposte({ iniziali }: { iniziali: string }) {
  const [testo, setTesto] = useState(iniziali);
  const [salvate, setSalvate] = useState(iniziali);
  const [esito, setEsito] = useState<{ ok: true } | { ok: false; errore: string } | null>(null);
  const [inAttesa, avvia] = useTransition();
  const modificate = testo.trim() !== salvate;

  function salva() {
    avvia(async () => {
      try {
        const risultato = await salvaIndicazioniProposteCalendario(testo);
        if (!risultato.success) {
          setEsito({ ok: false, errore: risultato.error ?? "Salvataggio non riuscito" });
          return;
        }
        setSalvate(testo.trim());
        setEsito({ ok: true });
      } catch {
        setEsito({ ok: false, errore: "Salvataggio non riuscito, riprova" });
      }
    });
  }

  return (
    <div
      role="group"
      aria-labelledby="titolo-indicazioni-proposte"
      className="border-t border-zinc-100 px-4 pt-3.5 pb-4 dark:border-zinc-800"
    >
      {/* «(opzionale)» resta fuori dal titolo: il nome del gruppo e del campo non cambia. */}
      <div className="flex items-baseline gap-2">
        <h4 id="titolo-indicazioni-proposte" className="text-sm font-semibold text-testo-principale">
          Indicazioni per le proposte
        </h4>
        <span className="text-xs text-testo-metadati">(opzionale)</span>
      </div>
      <p id="descrizione-indicazioni-proposte" className="text-[13px] text-testo-metadati">
        Qui puoi dare qualche indicazione in più: ad esempio quali sigle usi per identificare i
        clienti o quali impegni non vuoi vedere proposti.
      </p>
      <textarea
        aria-labelledby="titolo-indicazioni-proposte"
        aria-describedby="descrizione-indicazioni-proposte"
        value={testo}
        maxLength={LUNGHEZZA_MASSIMA_INDICAZIONI_PROPOSTE}
        onChange={(evento) => {
          setTesto(evento.target.value);
          setEsito(null);
        }}
        className="mt-3 block min-h-[140px] w-full resize-y rounded-[11px] border border-zinc-200 bg-white px-3 py-2.5 text-sm leading-relaxed text-testo-principale focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 dark:border-zinc-700 dark:bg-zinc-900"
      />
      <div className="mt-2 flex items-center gap-2.5">
        <span className="text-xs tabular-nums text-testo-metadati">
          {testo.length} / {LUNGHEZZA_MASSIMA_INDICAZIONI_PROPOSTE}
        </span>
        <span className="flex-1" />
        {esito?.ok && !modificate && (
          <span role="status" className="text-[13px] text-emerald-600 dark:text-emerald-400">
            ✓ Salvate
          </span>
        )}
        <PulsanteAttesa
          type="button"
          attesaEsterna={inAttesa}
          disabled={!modificate}
          onClick={salva}
          className="inline-flex items-center gap-1.5 rounded-[10px] bg-indigo-600 px-3.5 py-1.5 text-sm font-medium text-white transition hover:bg-indigo-700"
        >
          Salva
        </PulsanteAttesa>
      </div>
      {esito && !esito.ok && (
        <p role="alert" className="mt-2 text-xs font-medium text-red-600 dark:text-red-400">
          {esito.errore}
        </p>
      )}
      <p className="mt-3 text-xs text-testo-metadati">
        Le indicazioni le vedi solo tu e servono solo a preparare le tue proposte.
      </p>
    </div>
  );
}
