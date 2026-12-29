"use client";

import Link from "next/link";
import { useActionState, useRef, useState, useTransition } from "react";
import { PulsanteAttesa, useIdratata } from "@/components";
import {
  ETICHETTA_STATO_FATTURA,
  STATI_FATTURA,
  importoRigaQuantita,
  leggiImporto,
  leggiQuantita,
  sommaImporti,
  tokenMeseDellaData,
  type StatoFattura,
  type TipoDocumento,
  type TipoRigaFattura,
} from "@/domain/emissione-fatture";
import type { ClienteSelezionabile, FatturaVista } from "@/lib/emissione-fatture";
import { formattaEuro } from "@/lib/formattazione";
import { eliminaFatturaAzione, salvaFattura, type StatoModuloFattura } from "./actions";
import {
  CLASSE_CAMPO,
  CLASSE_CAMPO_ERRORE,
  CLASSE_ETICHETTA,
  CLASSE_INTESTAZIONE,
  CLASSE_PULSANTE_NEUTRO,
  CLASSE_PULSANTE_PERICOLO,
  CLASSE_PULSANTE_PRIMARIO,
  CLASSE_PULSANTE_SECONDARIO,
  CLASSE_STATO,
} from "./stile";

const PERCORSO = "/report/emissione-fatture";

/** Riga in modifica: i numeri restano testo finché non si salva. */
interface RigaInModifica {
  chiave: string;
  tipo: TipoRigaFattura;
  offertaId: string;
  descrizione: string;
  quantita: string;
  prezzoUnitario: string;
  importo: string;
}

/** "12.5" → "12,5": i numeri si scrivono con la virgola. */
function conVirgola(valore: string | null): string {
  return valore === null ? "" : valore.replace(".", ",");
}

let progressivoChiavi = 0;
function nuovaChiave(): string {
  progressivoChiavi += 1;
  return `nuova-${progressivoChiavi}`;
}

function rigaVuota(tipo: TipoRigaFattura): RigaInModifica {
  return { chiave: nuovaChiave(), tipo, offertaId: "", descrizione: "", quantita: "", prezzoUnitario: "", importo: "" };
}

/** Importo della riga mentre la si scrive; null se i numeri non sono validi. */
function importoCalcolato(riga: RigaInModifica): number | null {
  if (riga.tipo === "SOLO_IMPORTO") {
    const importo = leggiImporto(riga.importo);
    return importo === null || Number.isNaN(importo) ? null : importo;
  }
  const quantita = leggiQuantita(riga.quantita);
  const prezzo = leggiImporto(riga.prezzoUnitario);
  if (Number.isNaN(quantita) || Number.isNaN(prezzo)) return null;
  if (quantita === null || prezzo === null) return 0;
  return importoRigaQuantita(quantita, prezzo);
}

interface ModuloFatturaProps {
  clienti: ClienteSelezionabile[];
  /** Assente: nuova fattura */
  fattura?: FatturaVista;
  /** Tipo di un nuovo documento (per una fattura esistente vale il suo) */
  tipoNuovo?: TipoDocumento;
  /** Valori proposti per una nuova fattura */
  dataProposta: string;
  annoProposto: number;
  messaggio?: string | null;
}

const statoIniziale: StatoModuloFattura = { errori: {} };

export default function ModuloFattura({
  clienti,
  fattura,
  tipoNuovo = "FATTURA",
  dataProposta,
  annoProposto,
  messaggio,
}: ModuloFatturaProps) {
  const tipo: TipoDocumento = fattura?.tipo ?? tipoNuovo;
  const notaDiCredito = tipo === "NOTA_DI_CREDITO";
  const origine = fattura?.fatturaOrigine ?? null;
  const [stato, azione] = useActionState(salvaFattura, statoIniziale);
  const idratata = useIdratata();
  const [eliminazioneInCorso, avviaEliminazione] = useTransition();
  const finestraElimina = useRef<HTMLDialogElement>(null);

  // Campi controllati: React 19 svuota i campi non controllati dopo l'azione,
  // e un errore di validazione non deve far perdere quanto scritto.
  const [clienteId, setClienteId] = useState(fattura?.clienteId ?? "");
  const [dataEmissione, setDataEmissione] = useState(fattura?.dataEmissione ?? dataProposta);
  const [numero, setNumero] = useState(fattura?.numero ?? "");
  const [annoCompetenza, setAnnoCompetenza] = useState(String(fattura?.annoCompetenza ?? annoProposto));
  const [ordine, setOrdine] = useState(fattura?.ordine ?? "");
  const [note, setNote] = useState(fattura?.note ?? "");
  const [statoFattura, setStatoFattura] = useState<StatoFattura>(fattura?.stato ?? "INCOMPLETA");
  const [righe, setRighe] = useState<RigaInModifica[]>(
    () =>
      fattura?.righe.map((riga) => ({
        chiave: riga.id,
        tipo: riga.tipo,
        offertaId: riga.offertaId ?? "",
        descrizione: riga.descrizione,
        quantita: conVirgola(riga.quantita),
        prezzoUnitario: conVirgola(riga.prezzoUnitario),
        importo: riga.tipo === "SOLO_IMPORTO" ? conVirgola(riga.importo) : "",
      })) ?? [],
  );

  const offerte = clienti.find((cliente) => cliente.id === clienteId)?.offerte ?? [];
  const importi = righe.map(importoCalcolato);
  const totale = sommaImporti(importi.map((importo) => importo ?? 0));
  const errori = stato.errori;
  const meseRitorno = tokenMeseDellaData(fattura?.dataEmissione ?? dataProposta);

  function aggiornaRiga(chiave: string, modifiche: Partial<RigaInModifica>) {
    setRighe((attuali) => attuali.map((riga) => (riga.chiave === chiave ? { ...riga, ...modifiche } : riga)));
  }

  function cambiaCliente(nuovoClienteId: string) {
    setClienteId(nuovoClienteId);
    // Le offerte scelte appartengono al cliente precedente.
    setRighe((attuali) => attuali.map((riga) => ({ ...riga, offertaId: "" })));
  }

  function confermaEliminazione() {
    finestraElimina.current?.close();
    if (!fattura) return;
    avviaEliminazione(async () => {
      await eliminaFatturaAzione(fattura.id, tokenMeseDellaData(fattura.dataEmissione));
    });
  }

  const righeJson = JSON.stringify(
    righe.map(({ tipo, offertaId, descrizione, quantita, prezzoUnitario, importo }) => ({
      tipo,
      offertaId,
      descrizione,
      quantita,
      prezzoUnitario,
      importo,
    })),
  );

  return (
    <div data-testid="modulo-fattura" data-idratata={idratata ? "true" : "false"}>
      <Link
        href={`${PERCORSO}?mese=${meseRitorno}`}
        className="mb-[14px] inline-flex items-center gap-[6px] text-sm font-medium text-testo-secondario no-underline transition hover:text-indigo-600 dark:hover:text-indigo-400"
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" className="h-[15px] w-[15px]" strokeWidth={2.2}>
          <path d="M19 12H5m6 6-6-6 6-6" />
        </svg>
        Torna a Emissione fatture
      </Link>

      <div className="mb-5">
        <div className="mb-1 text-xs font-medium text-testo-metadati">Reportistica · Emissione fatture</div>
        <h1 className="flex flex-wrap items-center gap-3 text-[23px] font-semibold tracking-tight text-testo-principale">
          {notaDiCredito && (
            <span className="rounded-md bg-red-600 px-2 py-0.5 text-xs font-bold tracking-wide text-white">NOTA DI CREDITO</span>
          )}
          {fattura
            ? `${notaDiCredito ? "Nota di credito" : "Fattura"} di ${fattura.clienteRagioneSociale}`
            : notaDiCredito
              ? "Nuova nota di credito"
              : "Nuova fattura"}
        </h1>
        {origine && (
          <p data-testid="riferimento-fattura-origine" className="mt-1.5 text-sm text-red-700 dark:text-red-400">
            Creata da fattura{" "}
            {origine.id && origine.dataEmissione ? (
              <Link
                href={`${PERCORSO}?mese=${tokenMeseDellaData(origine.dataEmissione)}#fattura-${origine.id}`}
                className="font-semibold text-indigo-700 underline underline-offset-2 dark:text-indigo-300"
              >
                N. {origine.numero ?? "—"} del {origine.dataEmissione.split("-").reverse().join("/")}
              </Link>
            ) : (
              <>N. {origine.numero ?? "—"}</>
            )}
          </p>
        )}
      </div>

      {(messaggio || stato.messaggio) && (
        <div
          role={stato.messaggio ? "alert" : "status"}
          className={`mb-4 rounded-xl border px-4 py-2.5 text-sm font-medium ${
            stato.messaggio
              ? "border-red-200 bg-red-50 text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300"
              : "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200"
          }`}
        >
          {stato.messaggio ?? messaggio}
        </div>
      )}

      <form noValidate action={azione}>
        {/* Pulsante predefinito: Invio in un campo salva, non fa lo split della prima riga. */}
        <button type="submit" name="operazione" value="salva" tabIndex={-1} aria-hidden="true" className="sr-only">
          Salva
        </button>
        {fattura && <input type="hidden" name="id" value={fattura.id} />}
        {!fattura && <input type="hidden" name="tipo" value={tipo} />}
        <input type="hidden" name="righe" value={righeJson} />

        {/* ── Testata ── */}
        <section
          aria-label="Testata della fattura"
          className={`rounded-xl border border-zinc-200 bg-white px-5 py-4 shadow-sm dark:border-zinc-700 dark:bg-zinc-800 ${
            notaDiCredito ? "border-l-[6px] border-l-red-600 dark:border-l-red-500" : ""
          }`}
        >
          <div className="grid grid-cols-4 gap-x-4 gap-y-3 max-md:grid-cols-2 max-sm:grid-cols-1">
            <div className="col-span-2 max-sm:col-span-1">
              <label htmlFor="clienteId" className={CLASSE_ETICHETTA}>
                Cliente <span aria-hidden="true">*</span>
              </label>
              <select
                id="clienteId"
                name="clienteId"
                value={clienteId}
                onChange={(evento) => cambiaCliente(evento.target.value)}
                aria-invalid={!!errori.clienteId}
                aria-describedby={errori.clienteId ? "errore-clienteId" : undefined}
                className={`${CLASSE_CAMPO} ${errori.clienteId ? CLASSE_CAMPO_ERRORE : ""}`}
              >
                <option value="">Scegli il cliente…</option>
                {clienti.map((cliente) => (
                  <option key={cliente.id} value={cliente.id}>
                    {cliente.ragioneSociale}
                  </option>
                ))}
              </select>
              {errori.clienteId && <p id="errore-clienteId" className="mt-1 text-xs text-red-600 dark:text-red-400">{errori.clienteId}</p>}
            </div>
            <div>
              <label htmlFor="dataEmissione" className={CLASSE_ETICHETTA}>Data di emissione</label>
              <input
                id="dataEmissione"
                name="dataEmissione"
                type="date"
                value={dataEmissione}
                onChange={(evento) => setDataEmissione(evento.target.value)}
                aria-invalid={!!errori.dataEmissione}
                className={`${CLASSE_CAMPO} ${errori.dataEmissione ? CLASSE_CAMPO_ERRORE : ""}`}
              />
              {errori.dataEmissione ? (
                <p className="mt-1 text-xs text-red-600 dark:text-red-400">{errori.dataEmissione}</p>
              ) : (
                !fattura && <p className="mt-1 text-xs text-testo-metadati">Proposta: ultimo giorno del mese</p>
              )}
            </div>
            <div>
              <label htmlFor="annoCompetenza" className={CLASSE_ETICHETTA}>Anno di competenza</label>
              <input
                id="annoCompetenza"
                name="annoCompetenza"
                inputMode="numeric"
                maxLength={4}
                value={annoCompetenza}
                onChange={(evento) => setAnnoCompetenza(evento.target.value)}
                aria-invalid={!!errori.annoCompetenza}
                className={`${CLASSE_CAMPO} tabular-nums ${errori.annoCompetenza ? CLASSE_CAMPO_ERRORE : ""}`}
              />
              {errori.annoCompetenza && <p className="mt-1 text-xs text-red-600 dark:text-red-400">{errori.annoCompetenza}</p>}
            </div>
            <div>
              <label htmlFor="numero" className={CLASSE_ETICHETTA}>{notaDiCredito ? "Numero della nota di credito" : "Numero di fattura"}</label>
              <input
                id="numero"
                name="numero"
                value={numero}
                onChange={(evento) => setNumero(evento.target.value)}
                placeholder="Da Aruba, quando assegnato"
                className={CLASSE_CAMPO}
              />
            </div>
            <div>
              <label htmlFor="stato" className={CLASSE_ETICHETTA}>Stato</label>
              <select
                id="stato"
                name="stato"
                value={statoFattura}
                onChange={(evento) => setStatoFattura(evento.target.value as StatoFattura)}
                className={`${CLASSE_CAMPO} font-semibold ${CLASSE_STATO[statoFattura]}`}
              >
                {STATI_FATTURA.map((voce) => (
                  <option key={voce} value={voce}>
                    {ETICHETTA_STATO_FATTURA[voce]}
                  </option>
                ))}
              </select>
            </div>
            <div className="col-span-2 max-sm:col-span-1">
              <label htmlFor="ordine" className={CLASSE_ETICHETTA}>Ordine</label>
              <input
                id="ordine"
                name="ordine"
                value={ordine}
                onChange={(evento) => setOrdine(evento.target.value)}
                placeholder="Numero d'ordine del cliente"
                className={CLASSE_CAMPO}
              />
            </div>
            <div className="col-span-4 max-md:col-span-2 max-sm:col-span-1">
              <label htmlFor="note" className={CLASSE_ETICHETTA}>Note</label>
              <textarea
                id="note"
                name="note"
                rows={2}
                value={note}
                onChange={(evento) => setNote(evento.target.value)}
                placeholder="Note libere"
                className={`${CLASSE_CAMPO} h-auto py-2`}
              />
            </div>
          </div>
        </section>

        {/* ── Righe ── */}
        <section aria-label="Righe della fattura" className="mt-4 overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-sm dark:border-zinc-700 dark:bg-zinc-800">
          <h2 className="border-b border-zinc-200 px-5 py-3 text-sm font-semibold text-testo-principale dark:border-zinc-700">Righe</h2>
          {righe.length === 0 ? (
            <p className="px-5 py-4 text-sm text-testo-metadati">Nessuna riga: aggiungine una con i pulsanti qui sotto.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] border-collapse text-sm">
                <thead>
                  <tr className="bg-zinc-50 dark:bg-zinc-900/30">
                    <th className={CLASSE_INTESTAZIONE + " w-[20%] text-left"}>Offerta</th>
                    <th className={CLASSE_INTESTAZIONE + " text-left"}>Descrizione</th>
                    <th className={CLASSE_INTESTAZIONE + " w-[12%] text-right"}>Quantità</th>
                    <th className={CLASSE_INTESTAZIONE + " w-[13%] text-right"}>Prezzo unitario</th>
                    <th className={CLASSE_INTESTAZIONE + " w-[14%] text-right"}>Importo</th>
                    <th className={CLASSE_INTESTAZIONE + " w-[1%]"}>
                      <span className="sr-only">Azioni riga</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {righe.map((riga, indice) => {
                    const numeroRiga = indice + 1;
                    const erroreRiga = errori.righe?.[indice];
                    const importo = importi[indice];
                    return (
                      <tr key={riga.chiave} data-testid={`riga-modulo-${numeroRiga}`} className="align-top">
                        <td className="border-b border-zinc-100 px-3 py-2 dark:border-zinc-700/50">
                          <select
                            aria-label={`Offerta della riga ${numeroRiga}`}
                            value={riga.offertaId}
                            onChange={(evento) => aggiornaRiga(riga.chiave, { offertaId: evento.target.value })}
                            disabled={!clienteId}
                            className={CLASSE_CAMPO}
                          >
                            <option value="">{clienteId ? "Nessuna offerta" : "Scegli prima il cliente"}</option>
                            {offerte.map((offerta) => (
                              <option key={offerta.id} value={offerta.id}>
                                {offerta.codice} — {offerta.descrizione}
                                {offerta.attiva ? "" : " (non attiva)"}
                              </option>
                            ))}
                          </select>
                          <span
                            className={`mt-1 inline-block rounded px-1.5 text-[10.5px] font-semibold ${
                              riga.tipo === "QUANTITA"
                                ? "bg-zinc-100 text-zinc-600 dark:bg-zinc-700 dark:text-zinc-300"
                                : "bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-300"
                            }`}
                          >
                            {riga.tipo === "QUANTITA" ? "con quantità" : "solo importo"}
                          </span>
                        </td>
                        <td className="border-b border-zinc-100 px-3 py-2 dark:border-zinc-700/50">
                          <input
                            aria-label={`Descrizione della riga ${numeroRiga}`}
                            value={riga.descrizione}
                            onChange={(evento) => aggiornaRiga(riga.chiave, { descrizione: evento.target.value })}
                            className={CLASSE_CAMPO}
                          />
                          {erroreRiga && <p className="mt-1 text-xs text-red-600 dark:text-red-400">{erroreRiga}</p>}
                        </td>
                        <td className="border-b border-zinc-100 px-3 py-2 dark:border-zinc-700/50">
                          <input
                            aria-label={`Quantità della riga ${numeroRiga}`}
                            inputMode="decimal"
                            value={riga.tipo === "QUANTITA" ? riga.quantita : ""}
                            placeholder={riga.tipo === "QUANTITA" ? "" : "non previsto"}
                            disabled={riga.tipo === "SOLO_IMPORTO"}
                            onChange={(evento) => aggiornaRiga(riga.chiave, { quantita: evento.target.value })}
                            className={`${CLASSE_CAMPO} text-right tabular-nums placeholder:text-xs`}
                          />
                        </td>
                        <td className="border-b border-zinc-100 px-3 py-2 dark:border-zinc-700/50">
                          <input
                            aria-label={`Prezzo unitario della riga ${numeroRiga}`}
                            inputMode="decimal"
                            value={riga.tipo === "QUANTITA" ? riga.prezzoUnitario : ""}
                            placeholder={riga.tipo === "QUANTITA" ? "" : "non previsto"}
                            disabled={riga.tipo === "SOLO_IMPORTO"}
                            onChange={(evento) => aggiornaRiga(riga.chiave, { prezzoUnitario: evento.target.value })}
                            className={`${CLASSE_CAMPO} text-right tabular-nums placeholder:text-xs`}
                          />
                        </td>
                        <td className="border-b border-zinc-100 px-3 py-2 text-right dark:border-zinc-700/50">
                          {riga.tipo === "SOLO_IMPORTO" ? (
                            <input
                              aria-label={`Importo della riga ${numeroRiga}`}
                              inputMode="decimal"
                              value={riga.importo}
                              onChange={(evento) => aggiornaRiga(riga.chiave, { importo: evento.target.value })}
                              className={`${CLASSE_CAMPO} border-indigo-300 text-right tabular-nums`}
                            />
                          ) : (
                            <span data-testid={`importo-riga-${numeroRiga}`} className="inline-block pt-2 tabular-nums">
                              {importo === null ? "—" : formattaEuro(importo)}
                            </span>
                          )}
                        </td>
                        <td className="border-b border-zinc-100 px-3 py-2 dark:border-zinc-700/50">
                          <div className="flex items-center justify-end gap-1.5 pt-1">
                            {righe.length > 1 && (
                              <PulsanteAttesa
                                name="operazione"
                                value={`split:${indice}`}
                                mostraRotellina={false}
                                aria-label={`Split della riga ${numeroRiga}`}
                                title="Salva e fai di questa riga una fattura separata"
                                className={CLASSE_PULSANTE_SECONDARIO + " h-7 whitespace-nowrap px-2 text-xs"}
                              >
                                ⇱ Split
                              </PulsanteAttesa>
                            )}
                            <button
                              type="button"
                              onClick={() => setRighe((attuali) => attuali.filter((voce) => voce.chiave !== riga.chiave))}
                              aria-label={`Elimina la riga ${numeroRiga}`}
                              title="Elimina la riga"
                              className="cursor-pointer rounded p-1 text-zinc-400 hover:bg-zinc-100 hover:text-red-600 dark:hover:bg-zinc-700"
                            >
                              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} className="h-4 w-4">
                                <path d="M6 6l12 12M18 6 6 18" />
                              </svg>
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-zinc-200 bg-zinc-50 px-5 py-3 dark:border-zinc-700 dark:bg-zinc-900/30">
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setRighe((attuali) => [...attuali, rigaVuota("QUANTITA")])}
                className={CLASSE_PULSANTE_SECONDARIO + " h-8 font-semibold"}
              >
                + Aggiungi riga con quantità
              </button>
              <button
                type="button"
                onClick={() => setRighe((attuali) => [...attuali, rigaVuota("SOLO_IMPORTO")])}
                className={CLASSE_PULSANTE_SECONDARIO + " h-8 font-semibold"}
              >
                + Aggiungi riga con il solo importo
              </button>
            </div>
            <div className="flex items-baseline gap-3">
              <span className="text-sm text-testo-metadati">Totale imponibile</span>
              <span data-testid="totale-fattura" className="text-xl font-semibold tabular-nums text-indigo-600 dark:text-indigo-400">
                {formattaEuro(totale)}
              </span>
            </div>
          </div>
        </section>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <PulsanteAttesa name="operazione" value="salva" etichettaAttesa="Salvataggio…" className={CLASSE_PULSANTE_PRIMARIO + " h-9 px-4"}>
            Salva
          </PulsanteAttesa>
          <Link href={`${PERCORSO}?mese=${meseRitorno}`} className={CLASSE_PULSANTE_NEUTRO + " h-9 px-3"}>
            Annulla
          </Link>
          <span className="flex-1" />
          {fattura && (
            <button
              type="button"
              onClick={() => finestraElimina.current?.showModal()}
              disabled={eliminazioneInCorso}
              className={CLASSE_PULSANTE_PERICOLO + " h-9"}
            >
              Elimina fattura
            </button>
          )}
        </div>
      </form>

      {fattura && (
        <dialog
          ref={finestraElimina}
          aria-labelledby="titolo-elimina-fattura"
          className="m-auto w-[min(440px,92vw)] rounded-xl border border-zinc-200 bg-white p-6 text-testo-principale shadow-xl backdrop:bg-zinc-900/40 dark:border-zinc-700 dark:bg-zinc-800"
        >
          <h2 id="titolo-elimina-fattura" className="mb-2 text-base font-semibold">Eliminare la fattura?</h2>
          <p className="mb-5 text-sm text-testo-metadati">
            La fattura di {fattura.clienteRagioneSociale} sarà eliminata con tutte le sue righe.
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
      )}
    </div>
  );
}
