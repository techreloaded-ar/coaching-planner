"use client";

import Link from "next/link";
import { useActionState, useEffect, useRef, useState, type ReactNode, type Ref } from "react";
import { CampiPosizioneElenco, CampoNote, PulsanteAttesa, useValoriInviati } from "@/components";
import { parametriFiltroOfferte, type FiltriElencoOfferte } from "@/lib/elenco-offerte";
import { urlPosizioneElenco } from "@/lib/paginazione";
import {
  creaOfferta,
  aggiornaOfferta,
  type StatoActionOfferta,
} from "./actions";
import { LUNGHEZZA_MASSIMA_CODICE } from "@/domain/anagrafiche/valida-offerta";
import {
  isModalitaPrezzoOfferta,
  type GestioneTrasferta,
  type ModalitaPrezzoOfferta,
} from "@/domain/types";
import {
  centesimiDaTesto,
  centesimiInCampo,
  giorniDaTesto,
  importoTotaleCentesimi,
  tariffaACorpoCentesimi,
} from "@/domain/anagrafiche/prezzo-offerta";
import { formattaNumero } from "@/lib/formattazione";

interface OffertaFormProps {
  /**
   * Cliente fisso a cui è associata l'offerta. Presente quando il form è aperto
   * dalla scheda cliente (US-008) o in modifica dalla pagina offerte (cliente
   * non modificabile). In creazione dalla pagina offerte è assente e il cliente
   * si sceglie tramite la prop `clienti`.
   */
  cliente?: {
    id: string;
    ragioneSociale: string;
  };
  /**
   * Elenco dei clienti selezionabili. Quando presente, il form mostra una
   * select "Cliente" al posto del cliente fisso (creazione dalla pagina offerte).
   */
  clienti?: {
    id: string;
    ragioneSociale: string;
  }[];
  offerta?: {
    id: string;
    codice: string;
    descrizione: string;
    tariffaGiornaliera: string;
    giorniPrevisti: number | null;
    modalitaPrezzo: ModalitaPrezzoOfferta;
    /** Importo con virgola decimale; vuoto se l'offerta è a giornata */
    importoACorpo: string;
    gestioneTrasferta: GestioneTrasferta;
    /** Importo con virgola decimale; vuoto se la trasferta è inclusa */
    importoTrasfertaForfettaria: string;
    numeroOrdine: string | null;
    accountAgileReloaded: string | null;
    note: string | null;
  };
  /**
   * Origine della navigazione. Con "offerte" il form torna alla pagina
   * trasversale /offerte al termine dell'operazione.
   */
  origine?: string;
  filtriElenco?: FiltriElencoOfferte;
  /**
   * Codice progressivo `OFF-AAAA.nnn` proposto in creazione: precompila il
   * campo Codice, che resta modificabile e viene ricontrollato al salvataggio.
   */
  codiceProposto?: string;
}

const statoIniziale: StatoActionOfferta = { errori: {} };

export default function OffertaForm({
  cliente,
  clienti,
  offerta,
  origine,
  filtriElenco,
  codiceProposto,
}: OffertaFormProps) {
  const inModifica = !!offerta;
  const [stato, azione] = useActionState(
    inModifica ? aggiornaOfferta : creaOfferta,
    statoIniziale
  );

  // I campi restano non controllati: solo così quanto digitato prima
  // dell'idratazione sopravvive. I defaultValue sono ripopolati con i valori
  // dell'ultimo invio, che React 19 riapplica quando ripristina il form.
  const { azioneConMemoria, valoreIniziale } = useValoriInviati(azione);

  const provieneDaOfferte = origine === "offerte";
  const mostraSelectCliente = !!clienti;
  const linkRitorno = provieneDaOfferte
    ? urlPosizioneElenco(
        "/offerte",
        filtriElenco ?? { ricerca: "", pagina: 1 },
        parametriFiltroOfferte(filtriElenco?.soloDaPresidiare ?? false),
      )
    : `/anagrafiche/clienti/${cliente?.id ?? ""}`;
  const testoRitorno = provieneDaOfferte ? "Torna alle offerte" : "Torna al cliente";
  const briciole = provieneDaOfferte
    ? "Anagrafiche · Offerte"
    : "Anagrafiche · Clienti · Offerte";
  const titoloAzione = inModifica ? "Modifica offerta" : "Nuova offerta";
  const titolo =
    provieneDaOfferte || !cliente
      ? titoloAzione
      : `${cliente.ragioneSociale} — ${titoloAzione}`;
  const haErrori = Object.keys(stato.errori).length > 0;

  return (
    <div>
      <Link
        href={linkRitorno}
        className="mb-[14px] inline-flex items-center gap-[6px] text-sm font-medium text-testo-secondario no-underline transition hover:text-indigo-600 dark:hover:text-indigo-400"
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" className="h-[15px] w-[15px]" strokeWidth={2.2}>
          <path d="M19 12H5m6 6-6-6 6-6" />
        </svg>
        {testoRitorno}
      </Link>

      <div className="mb-[22px]">
        <div className="mb-1 text-xs font-medium text-testo-metadati">
          {briciole}
        </div>
        <h1 className="text-[23px] font-semibold tracking-tight text-testo-principale">
          {titolo}
        </h1>
        {cliente && (
          <div className="mt-[10px] inline-flex items-center gap-[9px] rounded-full border border-indigo-200 bg-indigo-50 px-[13px] py-[5px] text-sm font-medium text-indigo-600 dark:border-indigo-500/20 dark:bg-indigo-500/10 dark:text-indigo-400">
            <span className="flex h-6 w-6 items-center justify-center rounded-[7px] bg-indigo-500 text-xs font-medium text-white">
              {cliente.ragioneSociale
                .split(/\s+/)
                .map((parte) => parte[0])
                .join("")
                .toUpperCase()
                .slice(0, 2)}
            </span>
            {cliente.ragioneSociale}
            {provieneDaOfferte && (
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                className="h-[13px] w-[13px]"
                strokeWidth={2}
                aria-label="Cliente non modificabile"
              >
                <rect x="5" y="11" width="14" height="9" rx="2" />
                <path d="M8 11V8a4 4 0 0 1 8 0v3" />
              </svg>
            )}
          </div>
        )}
      </div>

      <form
        noValidate
        action={azioneConMemoria}
        className="max-w-[760px] rounded-[11px] border border-zinc-200 bg-white shadow-sm dark:border-zinc-800 dark:bg-zinc-900"
      >
        {!mostraSelectCliente && cliente && (
          <input type="hidden" name="clienteId" value={cliente.id} />
        )}
        {origine && <input type="hidden" name="origine" value={origine} />}
        {provieneDaOfferte && filtriElenco && (
          <>
            <CampiPosizioneElenco {...filtriElenco} />
            <input type="hidden" name="daPresidiare" value={filtriElenco.soloDaPresidiare ? "1" : ""} />
          </>
        )}
        {inModifica && <input type="hidden" name="id" value={offerta.id} />}

        <div className="px-7 pb-[10px] pt-[26px]">
          {haErrori && (
            <div className="mb-[18px] flex items-start gap-[9px] rounded-[11px] border border-red-200 bg-red-50 px-[13px] py-[11px] text-sm font-medium leading-[1.45] text-red-600 dark:border-red-500/20 dark:bg-red-500/10 dark:text-red-400">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" className="mt-[1.5px] h-[16px] w-[16px] shrink-0" strokeWidth={2}>
                <path d="M12 9v4.5M12 17h.01" />
                <path d="M10.3 3.9 2.6 17.4A2 2 0 0 0 4.3 20.4h15.4a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z" />
              </svg>
              <span>
                {stato.errori._form ??
                  "Controlla i campi evidenziati: alcuni dati mancano o non sono validi."}
              </span>
            </div>
          )}

          <div className="grid grid-cols-2 gap-x-[18px] gap-y-0 max-[920px]:grid-cols-1">
            {mostraSelectCliente && (
              <>
                <div className="col-span-2 mt-0 flex items-center gap-[8px] border-b border-zinc-100 pb-3 pt-[6px] text-xs font-medium text-testo-metadati dark:border-zinc-800 max-[920px]:col-span-1">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" className="h-[14px] w-[14px] text-indigo-500" strokeWidth={2}>
                    <circle cx="9" cy="8" r="3.4" />
                    <path d="M2.8 19.4a6.2 6.2 0 0 1 12.4 0" />
                    <circle cx="17.2" cy="9.4" r="2.6" />
                    <path d="M15.4 14.6a5 5 0 0 1 5.8 4.8" />
                  </svg>
                  Cliente
                </div>
                <SelectCliente
                  clienti={clienti!}
                  defaultValue={valoreIniziale("clienteId", "")}
                  errore={stato.errori.clienteId}
                />
              </>
            )}

            <div className="col-span-2 mt-0 flex items-center gap-[8px] border-b border-zinc-100 pb-3 pt-[6px] text-xs font-medium text-testo-metadati dark:border-zinc-800 max-[920px]:col-span-1">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" className="h-[14px] w-[14px] text-indigo-500" strokeWidth={2}>
                <path d="M4 19V5a2 2 0 0 1 2-2h9l5 5v11a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2Z" />
                <path d="M14 3v6h6M8 13h8M8 17h5" />
              </svg>
              Dati offerta
            </div>

            <Campo
              label="Codice"
              name="codice"
              placeholder="Es. OFF-2026.001"
              defaultValue={valoreIniziale("codice", offerta?.codice ?? codiceProposto ?? "")}
              errore={stato.errori.codice}
              obbligatorio
              uppercase
              maxLength={LUNGHEZZA_MASSIMA_CODICE}
            />

            <Campo
              label="Descrizione"
              name="descrizione"
              placeholder="Es. Percorso di coaching executive"
              defaultValue={valoreIniziale("descrizione", offerta?.descrizione ?? "")}
              errore={stato.errori.descrizione}
            />

            <Campo
              label="Numero d'ordine"
              name="numeroOrdine"
              placeholder="Es. PO-2026/0042"
              defaultValue={valoreIniziale("numeroOrdine", offerta?.numeroOrdine ?? "")}
              facoltativo
            />

            <Campo
              label="Account Agile Reloaded"
              name="accountAgileReloaded"
              placeholder="Chi in Agile Reloaded gestisce l'offerta"
              defaultValue={valoreIniziale("accountAgileReloaded", offerta?.accountAgileReloaded ?? "")}
              facoltativo
            />

            <CondizioniPrezzo
              modalitaIniziale={valoreIniziale("modalitaPrezzo", offerta?.modalitaPrezzo ?? "A_GIORNATA")}
              tariffaIniziale={valoreIniziale("tariffaGiornaliera", offerta?.tariffaGiornaliera ?? "")}
              giorniIniziali={valoreIniziale("giorniPrevisti", offerta?.giorniPrevisti?.toString() ?? "")}
              importoACorpoIniziale={valoreIniziale("importoACorpo", offerta?.importoACorpo ?? "")}
              errori={stato.errori}
            />

            <SceltaGestioneTrasferta
              defaultValue={valoreIniziale("gestioneTrasferta", offerta?.gestioneTrasferta ?? "INCLUSA")}
              errore={stato.errori.gestioneTrasferta}
            >
              <Campo
                label="Importo forfettario per giorno di trasferta"
                name="importoTrasfertaForfettaria"
                placeholder="Es. 80,00"
                defaultValue={valoreIniziale(
                  "importoTrasfertaForfettaria",
                  offerta?.importoTrasfertaForfettaria ?? ""
                )}
                errore={stato.errori.importoTrasfertaForfettaria}
                obbligatorio
                suffisso="€"
                hint="Fatturato al cliente per ogni collaboratore in trasferta, per ogni giorno"
              />
            </SceltaGestioneTrasferta>

            <CampoNote
              className="col-span-2"
              defaultValue={valoreIniziale("note", offerta?.note ?? "")}
            />
          </div>
        </div>

        <div className="flex items-center justify-end gap-[10px] rounded-b-[11px] border-t border-zinc-200 bg-zinc-50 px-7 py-4 dark:border-zinc-700 dark:bg-zinc-800/50">
          <Link
            href={linkRitorno}
            className="inline-flex items-center gap-[7px] rounded-[10px] border border-zinc-200 bg-white px-[15px] py-[9px] font-[inherit] text-sm font-medium text-testo-secondario shadow-sm no-underline transition hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-800"
          >
            Annulla
          </Link>
          <PulsanteAttesa
            etichettaAttesa={inModifica ? "Salvataggio…" : "Creazione…"}
            className="inline-flex items-center gap-[7px] rounded-[10px] border border-transparent bg-indigo-500 px-[15px] py-[9px] font-[inherit] text-sm font-medium text-white shadow-sm transition hover:bg-indigo-600"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" className="h-[16px] w-[16px]" strokeWidth={2}>
              <path d="M20 6 9 17l-5-5" />
            </svg>
            {inModifica ? "Salva offerta" : "Crea offerta"}
          </PulsanteAttesa>
        </div>
      </form>


    </div>
  );
}

const OPZIONI_MODALITA_PREZZO: { valore: ModalitaPrezzoOfferta; etichetta: string }[] = [
  { valore: "A_GIORNATA", etichetta: "A giornata" },
  { valore: "A_CORPO", etichetta: "A corpo" },
];

/** Centesimi mostrati in un campo calcolato, es. 975000n → "9.750,00". */
function formattaCentesimi(centesimi: bigint): string {
  return formattaNumero(Number(centesimi) / 100, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

interface CondizioniPrezzoProps {
  modalitaIniziale: string;
  tariffaIniziale: string;
  giorniIniziali: string;
  importoACorpoIniziale: string;
  errori: Record<string, string>;
}

/**
 * Sezione "Condizioni economiche": l'interruttore A giornata / A corpo decide
 * quale importo si inserisce e quale si calcola.
 * - A giornata: tariffa e giorni inseriti, importo totale = tariffa × giorni.
 * - A corpo: importo e giorni inseriti, tariffa = importo ÷ giorni al centesimo.
 * I campi inseriti restano non controllati (vedi `useValoriInviati`): lo stato
 * ne rispecchia il contenuto per calcolare il terzo valore e, al cambio di
 * modalità, precompila il campo che compare con il valore calcolato.
 */
function CondizioniPrezzo({
  modalitaIniziale,
  tariffaIniziale,
  giorniIniziali,
  importoACorpoIniziale,
  errori,
}: CondizioniPrezzoProps) {
  const [modalita, setModalita] = useState<ModalitaPrezzoOfferta>(
    isModalitaPrezzoOfferta(modalitaIniziale) ? modalitaIniziale : "A_GIORNATA",
  );
  const [tariffa, setTariffa] = useState(tariffaIniziale);
  const [giorni, setGiorni] = useState(giorniIniziali);
  const [importoACorpo, setImportoACorpo] = useState(importoACorpoIniziale);

  const refTariffa = useRef<HTMLInputElement>(null);
  const refGiorni = useRef<HTMLInputElement>(null);
  const refImporto = useRef<HTMLInputElement>(null);

  // Quanto digitato prima dell'idratazione è nei campi ma non nello stato.
  useEffect(() => {
    if (refTariffa.current) setTariffa(refTariffa.current.value);
    if (refGiorni.current) setGiorni(refGiorni.current.value);
    if (refImporto.current) setImportoACorpo(refImporto.current.value);
  }, []);

  const giorniValidi = giorniDaTesto(giorni);
  const tariffaCentesimi = centesimiDaTesto(tariffa);
  const importoCentesimi = centesimiDaTesto(importoACorpo);
  const importoTotale =
    tariffaCentesimi !== null && giorniValidi
      ? importoTotaleCentesimi(tariffaCentesimi, giorniValidi)
      : null;
  const tariffaCalcolata =
    importoCentesimi !== null && giorniValidi
      ? tariffaACorpoCentesimi(importoCentesimi, giorniValidi)
      : null;

  function cambiaModalita(nuova: ModalitaPrezzoOfferta) {
    if (nuova === modalita) return;
    if (nuova === "A_CORPO" && importoTotale !== null) {
      setImportoACorpo(centesimiInCampo(importoTotale));
    }
    if (nuova === "A_GIORNATA" && tariffaCalcolata !== null) {
      setTariffa(centesimiInCampo(tariffaCalcolata));
    }
    setModalita(nuova);
  }

  const aCorpo = modalita === "A_CORPO";

  return (
    <div className="col-span-2 max-[920px]:col-span-1">
      <div className="mt-2 mb-4 flex items-center gap-[8px] border-b border-zinc-100 pb-3 pt-[6px] text-xs font-medium text-testo-metadati dark:border-zinc-800">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" className="h-[14px] w-[14px] text-indigo-500" strokeWidth={2}>
          <circle cx="12" cy="12" r="9" />
          <path d="M14.8 8.6a3.4 3.4 0 0 0-5.6 2.6 3.4 3.4 0 0 0 5.6 2.6M7.6 10.4h4.6M7.6 13h4.6" />
        </svg>
        Condizioni economiche
        <div
          role="radiogroup"
          aria-label="Modalità di prezzo"
          className="ml-auto inline-flex rounded-[10px] border border-zinc-200 bg-zinc-50 p-[3px] dark:border-zinc-700 dark:bg-zinc-800"
        >
          {OPZIONI_MODALITA_PREZZO.map((opzione) => (
            <label
              key={opzione.valore}
              className="relative cursor-pointer rounded-[7px] px-3 py-[5px] text-[13px] font-medium text-testo-secondario transition has-[:checked]:bg-indigo-500 has-[:checked]:text-white has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-indigo-300"
            >
              <input
                type="radio"
                name="modalitaPrezzo"
                value={opzione.valore}
                checked={modalita === opzione.valore}
                onChange={() => cambiaModalita(opzione.valore)}
                className="absolute inset-0 m-0 cursor-pointer appearance-none rounded-[7px] opacity-0"
              />
              {opzione.etichetta}
            </label>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-3 gap-x-[18px] max-[920px]:grid-cols-1">
        {aCorpo ? (
          <Campo
            key="importoACorpo"
            label="Importo a corpo"
            name="importoACorpo"
            placeholder="Es. 10000,00"
            defaultValue={importoACorpo}
            inputRef={refImporto}
            onInput={setImportoACorpo}
            errore={errori.importoACorpo}
            suffisso="€"
            hint="Valore dell'offerta commerciale"
          />
        ) : (
          <Campo
            key="tariffaGiornaliera"
            label="Tariffa giornaliera"
            name="tariffaGiornaliera"
            placeholder="Es. 650,00"
            defaultValue={tariffa}
            inputRef={refTariffa}
            onInput={setTariffa}
            errore={errori.tariffaGiornaliera}
            suffisso="€"
            hint="Importo in euro, con virgola o punto"
          />
        )}

        <Campo
          label="Giorni previsti"
          name="giorniPrevisti"
          placeholder="Es. 10"
          defaultValue={giorni}
          inputRef={refGiorni}
          onInput={setGiorni}
          errore={errori.giorniPrevisti}
          suffisso="gg"
          hint="Numero intero di giornate"
        />

        {aCorpo ? (
          <CampoCalcolato
            id="tariffaCalcolata"
            label="Tariffa giornaliera"
            etichettaCalcolo="calcolata"
            valore={tariffaCalcolata}
            formula={
              tariffaCalcolata !== null
                ? `${formattaCentesimi(importoCentesimi!)} € ÷ ${giorniValidi} gg`
                : "Importo a corpo ÷ giorni previsti"
            }
          />
        ) : (
          <CampoCalcolato
            id="importoTotaleCalcolato"
            label="Importo totale"
            etichettaCalcolo="calcolato"
            valore={importoTotale}
            formula={
              importoTotale !== null
                ? `${formattaCentesimi(tariffaCentesimi!)} € × ${giorniValidi} gg`
                : "Tariffa giornaliera × giorni previsti"
            }
          />
        )}
      </div>
    </div>
  );
}

interface CampoCalcolatoProps {
  id: string;
  label: string;
  etichettaCalcolo: string;
  valore: bigint | null;
  formula: string;
}

/** Valore calcolato, non modificabile e non inviato con il form. */
function CampoCalcolato({ id, label, etichettaCalcolo, valore, formula }: CampoCalcolatoProps) {
  return (
    <div className="mb-[18px] flex min-w-0 flex-col gap-[6px] text-left">
      <label htmlFor={id} className="text-sm font-medium text-testo-secondario">
        {label}{" "}
        <span className="rounded-full border border-indigo-200 bg-indigo-50 px-2 py-px text-[11px] font-semibold text-indigo-600 dark:border-indigo-500/30 dark:bg-indigo-500/10 dark:text-indigo-400">
          {etichettaCalcolo}
        </span>
      </label>
      <div className="relative">
        <input
          id={id}
          readOnly
          tabIndex={-1}
          value={valore === null ? "—" : formattaCentesimi(valore)}
          className="w-full cursor-default rounded-[10px] border border-dashed border-zinc-300 bg-zinc-100 px-[13px] py-[10px] pr-11 font-[inherit] text-sm text-testo-secondario outline-none dark:border-zinc-700 dark:bg-zinc-800"
        />
        <span className="pointer-events-none absolute right-[13px] top-1/2 -translate-y-1/2 text-sm font-medium text-testo-metadati">
          €
        </span>
      </div>
      <span className="text-xs text-testo-metadati">{formula}</span>
    </div>
  );
}

const OPZIONI_GESTIONE_TRASFERTA: {
  valore: GestioneTrasferta;
  etichetta: string;
  descrizione: string;
}[] = [
  {
    valore: "INCLUSA",
    etichetta: "Inclusa nella tariffa",
    descrizione: "Nessuna trasferta addebitata in fattura",
  },
  {
    valore: "FORFETTARIA",
    etichetta: "Forfettaria",
    descrizione: "Importo fisso per ogni giorno di trasferta",
  },
];

interface SceltaGestioneTrasfertaProps {
  defaultValue: string;
  errore?: string;
  /** Campo importo, mostrato solo quando è scelta la trasferta forfettaria */
  children: ReactNode;
}

/**
 * Radio "Gestione trasferte". Il campo importo si mostra/nasconde via CSS
 * (`:has(:checked)`), così funziona anche prima dell'idratazione e i campi
 * restano non controllati. Se nascosto viene comunque inviato, ma l'action lo
 * ignora quando la trasferta è inclusa.
 */
function SceltaGestioneTrasferta({
  defaultValue,
  errore,
  children,
}: SceltaGestioneTrasfertaProps) {
  return (
    <div className="group/trasferta col-span-2 grid grid-cols-2 gap-x-[18px] max-[920px]:col-span-1 max-[920px]:grid-cols-1">
      <fieldset className="col-span-2 mb-[18px] flex min-w-0 flex-col gap-[6px] text-left max-[920px]:col-span-1">
        <legend className="mb-[6px] text-sm font-medium text-testo-secondario">
          Gestione trasferte <span className="font-semibold text-red-600 dark:text-red-400">*</span>
        </legend>
        <div className="grid grid-cols-2 gap-[10px] max-[920px]:grid-cols-1">
          {OPZIONI_GESTIONE_TRASFERTA.map((opzione) => (
            <label
              key={opzione.valore}
              className="flex cursor-pointer items-start gap-[10px] rounded-[10px] border border-zinc-200 px-[13px] py-[10px] transition has-[:checked]:border-indigo-300 has-[:checked]:bg-indigo-50 dark:border-zinc-700 dark:has-[:checked]:border-indigo-500/50 dark:has-[:checked]:bg-indigo-500/10"
            >
              <input
                type="radio"
                id={`gestioneTrasferta-${opzione.valore}`}
                name="gestioneTrasferta"
                value={opzione.valore}
                defaultChecked={defaultValue === opzione.valore}
                className="mt-[3px] accent-indigo-500"
              />
              <span className="flex flex-col gap-[2px]">
                <span className="text-sm font-medium text-testo-principale">
                  {opzione.etichetta}
                </span>
                <span className="text-xs text-testo-metadati">
                  {opzione.descrizione}
                </span>
              </span>
            </label>
          ))}
        </div>
        {errore && (
          <p className="m-0 inline-flex items-center gap-[5px] text-xs font-medium text-red-600 dark:text-red-400">
            {errore}
          </p>
        )}
      </fieldset>
      <div className="hidden group-has-[#gestioneTrasferta-FORFETTARIA:checked]/trasferta:block">
        {children}
      </div>
    </div>
  );
}

interface SelectClienteProps {
  clienti: { id: string; ragioneSociale: string }[];
  defaultValue: string;
  errore?: string;
}

function SelectCliente({ clienti, defaultValue, errore }: SelectClienteProps) {
  return (
    <div className="col-span-2 mb-[18px] flex min-w-0 flex-col gap-[6px] text-left max-[920px]:col-span-1">
      <label
        htmlFor="clienteId"
        className="text-sm font-medium text-testo-secondario"
      >
        Cliente <span className="font-semibold text-red-600 dark:text-red-400">*</span>
      </label>
      <select
        id="clienteId"
        name="clienteId"
        // React aggiorna il defaultValue di una select solo al mount: la key la
        // rimonta col cliente inviato, così sopravvive al reset del form.
        key={defaultValue}
        defaultValue={defaultValue}
        className={`w-full rounded-[10px] border bg-white px-[13px] py-[10px] font-[inherit] text-sm text-testo-principale outline-none transition dark:bg-zinc-900 ${
          errore
            ? "border-red-600 shadow-[0_0_0_3px_rgb(239_68_68_/_0.08)] dark:shadow-[0_0_0_3px_rgb(239_68_68_/_0.1)]"
            : "border-zinc-200 focus:border-indigo-300 focus:shadow-[0_0_0_3px_rgb(99_102_241_/_0.12)] dark:border-zinc-700 dark:focus:border-indigo-500/50"
        }`}
      >
        <option value="" disabled>
          Seleziona un cliente
        </option>
        {clienti.map((cliente) => (
          <option key={cliente.id} value={cliente.id}>
            {cliente.ragioneSociale}
          </option>
        ))}
      </select>
      {errore && (
        <p className="m-0 inline-flex items-center gap-[5px] text-xs font-medium text-red-600 dark:text-red-400">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" className="h-[13px] w-[13px] shrink-0" strokeWidth={2.2}>
            <circle cx="12" cy="12" r="9" />
            <path d="M12 8v5M12 16h.01" />
          </svg>
          {errore}
        </p>
      )}
    </div>
  );
}

interface CampoProps {
  label: string;
  name: string;
  placeholder?: string;
  defaultValue?: string;
  errore?: string;
  obbligatorio?: boolean;
  facoltativo?: boolean;
  uppercase?: boolean;
  suffisso?: string;
  hint?: string;
  maxLength?: number;
  inputRef?: Ref<HTMLInputElement>;
  onInput?: (valore: string) => void;
}

function Campo({
  label,
  name,
  placeholder,
  defaultValue,
  errore,
  obbligatorio,
  facoltativo,
  uppercase,
  suffisso,
  hint,
  maxLength,
  inputRef,
  onInput,
}: CampoProps) {
  return (
    <div className="mb-[18px] flex min-w-0 flex-col gap-[6px] text-left">
      <label htmlFor={name} className="text-sm font-medium text-testo-secondario">
        {label} {obbligatorio && <span className="font-semibold text-red-600 dark:text-red-400">*</span>}
        {facoltativo && (
          <span className="text-xs font-medium text-testo-metadati">(facoltativo)</span>
        )}
      </label>
      <div className="relative">
        <input
          id={name}
          name={name}
          ref={inputRef}
          defaultValue={defaultValue}
          onInput={onInput ? (evento) => onInput(evento.currentTarget.value) : undefined}
          placeholder={placeholder}
          maxLength={maxLength}
          className={`w-full rounded-[10px] border bg-white px-[13px] py-[10px] font-[inherit] text-sm text-testo-principale outline-none transition placeholder:text-zinc-400 dark:bg-zinc-900 ${
            suffisso ? "pr-11" : ""
          } ${
            errore
              ? "border-red-600 shadow-[0_0_0_3px_rgb(239_68_68_/_0.08)] dark:shadow-[0_0_0_3px_rgb(239_68_68_/_0.1)]"
              : "border-zinc-200 focus:border-indigo-300 focus:shadow-[0_0_0_3px_rgb(99_102_241_/_0.12)] dark:border-zinc-700 dark:focus:border-indigo-500/50"
          }`}
          style={uppercase ? { textTransform: "uppercase" } : undefined}
        />
        {suffisso && (
          <span className="pointer-events-none absolute right-[13px] top-1/2 -translate-y-1/2 text-sm font-medium text-testo-metadati">
            {suffisso}
          </span>
        )}
      </div>
      {errore && (
        <p className="m-0 inline-flex items-center gap-[5px] text-xs font-medium text-red-600 dark:text-red-400">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" className="h-[13px] w-[13px] shrink-0" strokeWidth={2.2}>
            <circle cx="12" cy="12" r="9" />
            <path d="M12 8v5M12 16h.01" />
          </svg>
          {errore}
        </p>
      )}
      {hint && <span className="text-xs text-testo-metadati">{hint}</span>}
    </div>
  );
}
