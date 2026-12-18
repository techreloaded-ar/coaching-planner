"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { usePathname } from "next/navigation";
import type {
  PropostaCalendarioClient,
  ProposteCalendarioGiornata,
} from "@/lib/attivita-contract";

/**
 * Proposte dal calendario del giorno aperto nel dettaglio giornata.
 *
 * Vivono nel layout dell'area attività, accanto alle cache della scheda e agli
 * appunti del copia e incolla, perché dopo un cambio giorno scritto con la
 * History API la prima Server Action («Aggiungi riga», «Conferma») rimonta
 * l'isola della giornata: tenute nel dettaglio, le proposte verrebbero rilette
 * — una richiesta a Jev per impegno — e il pannello tornerebbe chiuso, insieme
 * a ore e descrizioni già ritoccate.
 *
 * Si conserva un solo giorno: aprirne un altro lo sostituisce, e uscire dal
 * dettaglio giornata lo dimentica, così ogni nuova apertura di una giornata
 * rilegge il calendario.
 */

/** Ore e descrizione scritte in una proposta; assenti finché non si toccano. */
export interface RitocchiProposta {
  ore?: string;
  descrizione?: string;
}

interface ProposteCalendarioDelGiorno {
  /** Giorno YYYY-MM-DD a cui appartengono le proposte. */
  data: string;
  stato: ProposteCalendarioGiornata["stato"];
  proposte: PropostaCalendarioClient[];
  /** Impegni esclusi dalle indicazioni del collaboratore, visibili a richiesta. */
  nonProposte: PropostaCalendarioClient[];
  pannelloAperto: boolean;
  /** Ritocchi per id evento. */
  ritocchi: Record<string, RitocchiProposta>;
}

interface ApiProposteCalendarioDelGiorno {
  delGiorno: ProposteCalendarioDelGiorno | null;
  /** Registra l'esito della lettura di un giorno, sostituendo quello conservato. */
  imposta(delGiorno: ProposteCalendarioDelGiorno): void;
  /** Modifica le proposte conservate, solo se sono ancora quelle del giorno indicato. */
  aggiorna(
    data: string,
    modifica: (correnti: ProposteCalendarioDelGiorno) => ProposteCalendarioDelGiorno
  ): void;
}

const ContestoProposteCalendario = createContext<ApiProposteCalendarioDelGiorno | null>(null);

const PATHNAME_DETTAGLIO_GIORNATA = /^\/attivita\/\d{4}-\d{2}-\d{2}$/;

export function ProposteCalendarioProvider({ children }: { children: ReactNode }) {
  const [delGiorno, setDelGiorno] = useState<ProposteCalendarioDelGiorno | null>(null);

  // Fuori dal dettaglio giornata non c'è un giorno aperto: l'allineamento
  // avviene durante il render, come per le altre prop che cambiano.
  const pathname = usePathname();
  if (delGiorno && !PATHNAME_DETTAGLIO_GIORNATA.test(pathname)) {
    setDelGiorno(null);
  }

  // Stabile: chi l'ha catturata prima di un rimontaggio scrive comunque qui.
  const aggiorna = useCallback<ApiProposteCalendarioDelGiorno["aggiorna"]>(
    (data, modifica) =>
      setDelGiorno((correnti) => (correnti?.data === data ? modifica(correnti) : correnti)),
    []
  );

  const api = useMemo<ApiProposteCalendarioDelGiorno>(
    () => ({ delGiorno, imposta: setDelGiorno, aggiorna }),
    [delGiorno, aggiorna]
  );

  return (
    <ContestoProposteCalendario.Provider value={api}>{children}</ContestoProposteCalendario.Provider>
  );
}

export type StatoProposteCalendario = ProposteCalendarioGiornata["stato"] | "CARICAMENTO";

export interface LetturaProposteCalendario {
  stato: StatoProposteCalendario;
  proposte: PropostaCalendarioClient[];
  nonProposte: PropostaCalendarioClient[];
  pannelloAperto: boolean;
  ritocchi: Record<string, RitocchiProposta>;
  /** Toglie una proposta gestita (confermata, salvata dal form o rifiutata). */
  rimuovi(eventoId: string): void;
  /** Porta tra le proposte un impegno escluso dalle indicazioni e apre l'elenco. */
  proponiComunque(eventoId: string): void;
  impostaPannelloAperto(aperto: boolean): void;
  /** Registra il testo scritto nel campo ore o descrizione di una proposta. */
  ritocca(eventoId: string, campo: keyof RitocchiProposta, testo: string): void;
}

/**
 * Proposte dal calendario della giornata, lette una volta per apertura.
 *
 * Ogni apertura di una giornata produce una sola lettura (e al più una
 * richiesta a Jev per impegno): un rimontaggio del dettaglio sullo stesso
 * giorno ritrova le proposte già lette. Una lettura fallita viene ritentata al
 * montaggio successivo. Senza calendario collegato non parte alcuna richiesta.
 */
export function useProposteCalendario(
  data: string,
  calendarioCollegato: boolean
): LetturaProposteCalendario {
  const api = useContext(ContestoProposteCalendario);
  if (!api) {
    throw new Error("useProposteCalendario richiede ProposteCalendarioProvider");
  }
  const { imposta, aggiorna } = api;
  const delGiorno = api.delGiorno?.data === data ? api.delGiorno : null;
  const giaLette = delGiorno !== null && delGiorno.stato !== "ERRORE";

  useEffect(() => {
    if (!calendarioCollegato || giaLette) return;
    const controller = new AbortController();
    const esito = (
      stato: ProposteCalendarioGiornata["stato"],
      proposte: PropostaCalendarioClient[],
      nonProposte: PropostaCalendarioClient[] = []
    ) => imposta({ data, stato, proposte, nonProposte, pannelloAperto: false, ritocchi: {} });

    fetch(`/api/attivita/proposte-calendario?data=${encodeURIComponent(data)}`, {
      headers: { Accept: "application/json" },
      credentials: "same-origin",
      signal: controller.signal,
    })
      .then(async (risposta) => {
        if (!risposta.ok) throw new Error(`HTTP ${risposta.status}`);
        const dati = (await risposta.json()) as ProposteCalendarioGiornata;
        esito(dati.stato, dati.proposte, dati.nonProposte);
      })
      .catch(() => {
        if (!controller.signal.aborted) esito("ERRORE", []);
      });

    return () => controller.abort();
  }, [data, calendarioCollegato, giaLette, imposta]);

  const rimuovi = useCallback(
    (eventoId: string) =>
      aggiorna(data, (correnti) => ({
        ...correnti,
        proposte: correnti.proposte.filter((p) => p.eventoId !== eventoId),
      })),
    [aggiorna, data]
  );

  const proponiComunque = useCallback(
    (eventoId: string) =>
      aggiorna(data, (correnti) => {
        const impegno = correnti.nonProposte.find((p) => p.eventoId === eventoId);
        if (!impegno) return correnti;
        return {
          ...correnti,
          proposte: [...correnti.proposte, impegno].sort((a, b) => a.inizio.localeCompare(b.inizio)),
          nonProposte: correnti.nonProposte.filter((p) => p.eventoId !== eventoId),
          pannelloAperto: true,
        };
      }),
    [aggiorna, data]
  );

  const impostaPannelloAperto = useCallback(
    (aperto: boolean) => aggiorna(data, (correnti) => ({ ...correnti, pannelloAperto: aperto })),
    [aggiorna, data]
  );

  const ritocca = useCallback(
    (eventoId: string, campo: keyof RitocchiProposta, testo: string) =>
      aggiorna(data, (correnti) => ({
        ...correnti,
        ritocchi: {
          ...correnti.ritocchi,
          [eventoId]: { ...correnti.ritocchi[eventoId], [campo]: testo },
        },
      })),
    [aggiorna, data]
  );

  return {
    stato: !calendarioCollegato ? "NON_COLLEGATO" : (delGiorno?.stato ?? "CARICAMENTO"),
    proposte: delGiorno?.proposte ?? [],
    nonProposte: delGiorno?.nonProposte ?? [],
    pannelloAperto: delGiorno?.pannelloAperto ?? false,
    ritocchi: delGiorno?.ritocchi ?? {},
    rimuovi,
    proponiComunque,
    impostaPannelloAperto,
    ritocca,
  };
}
