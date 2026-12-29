"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import {
  aggiornaFattura,
  cambiaStatoFattura,
  clonaDaAnteprima,
  clonaFattura,
  creaNotaDiCreditoDaFattura,
  renumeraMese,
  spostaAlMeseSuccessivo,
  creaFattura,
  eliminaFattura,
  offerteDelCliente,
  riordinaFattureMese,
  splitRiga,
  splitRigaInPosizione,
  type EsitoClonazione,
  type EsitoSplit,
} from "@/lib/emissione-fatture";
import {
  isStatoFattura,
  leggiNumeroPartenza,
  tokenMeseDellaData,
  validaFattura,
  type ErroriFattura,
  type RigaFatturaModulo,
  type TestataFatturaModulo,
} from "@/domain/emissione-fatture";
import { parseTokenMese } from "@/domain/calendario";
import { annoCorrente } from "@/domain/anagrafiche/codice-progressivo-offerta";

const PERCORSO = "/report/emissione-fatture";

function urlMese(mese: string, esito?: string): string {
  const parametri = new URLSearchParams({ mese });
  if (esito) parametri.set("esito", esito);
  return `${PERCORSO}?${parametri.toString()}`;
}

// ── Modulo della fattura ────────────────────────────────────────

export interface StatoModuloFattura {
  errori: ErroriFattura;
  messaggio?: string;
}

function testo(formData: FormData, nome: string): string {
  const valore = formData.get(nome);
  return typeof valore === "string" ? valore : "";
}

function leggiRighe(formData: FormData): RigaFatturaModulo[] | null {
  try {
    const grezze: unknown = JSON.parse(testo(formData, "righe") || "[]");
    if (!Array.isArray(grezze)) return null;
    return grezze.map((riga: Record<string, unknown>) => ({
      tipo: riga.tipo === "SOLO_IMPORTO" ? "SOLO_IMPORTO" : "QUANTITA",
      offertaId: String(riga.offertaId ?? ""),
      descrizione: String(riga.descrizione ?? ""),
      quantita: String(riga.quantita ?? ""),
      prezzoUnitario: String(riga.prezzoUnitario ?? ""),
      importo: String(riga.importo ?? ""),
    }));
  } catch {
    return null;
  }
}

/**
 * Crea o aggiorna una fattura dal modulo. Con `operazione` = "split:<indice>"
 * salva le modifiche e poi fa della riga indicata una fattura separata.
 */
export async function salvaFattura(
  _stato: StatoModuloFattura,
  formData: FormData,
): Promise<StatoModuloFattura> {
  const id = testo(formData, "id");
  const testata: TestataFatturaModulo = {
    clienteId: testo(formData, "clienteId"),
    dataEmissione: testo(formData, "dataEmissione"),
    numero: testo(formData, "numero"),
    annoCompetenza: testo(formData, "annoCompetenza"),
    ordine: testo(formData, "ordine"),
    note: testo(formData, "note"),
    stato: testo(formData, "stato"),
  };
  const righe = leggiRighe(formData);
  if (!righe) return { errori: {}, messaggio: "Le righe della fattura non sono leggibili: ricarica la pagina." };

  const offerte = testata.clienteId ? await offerteDelCliente(testata.clienteId) : new Set<string>();
  const esito = validaFattura(testata, righe, offerte);
  if (!esito.ok) {
    return { errori: esito.errori, messaggio: "Controlla i campi evidenziati." };
  }

  const operazione = testo(formData, "operazione");
  const indiceSplit = operazione.startsWith("split:") ? Number(operazione.slice(6)) : null;

  let fatturaId = id;
  if (id) {
    const trovata = await aggiornaFattura(id, esito.testata, esito.righe);
    if (!trovata) return { errori: {}, messaggio: "La fattura non esiste più: è stata eliminata." };
  } else {
    const tipo = testo(formData, "tipo") === "NOTA_DI_CREDITO" ? "NOTA_DI_CREDITO" : "FATTURA";
    fatturaId = await creaFattura(esito.testata, esito.righe, tipo);
  }

  const mese = tokenMeseDellaData(esito.testata.dataEmissione);
  revalidatePath(PERCORSO);

  if (indiceSplit !== null && Number.isInteger(indiceSplit)) {
    const split = await splitRigaInPosizione(fatturaId, indiceSplit);
    if (!split.ok) {
      redirect(`${PERCORSO}/${fatturaId}?esito=split-non-riuscito`);
    }
    redirect(`${PERCORSO}/${fatturaId}?esito=split`);
  }

  redirect(urlMese(mese, id ? "salvata" : "creata"));
}

// ── Azioni dall'elenco del mese ─────────────────────────────────

export async function eliminaFatturaAzione(id: string, mese: string): Promise<void> {
  await eliminaFattura(id);
  revalidatePath(PERCORSO);
  if (parseTokenMese(mese)) redirect(urlMese(mese, "eliminata"));
  redirect(PERCORSO);
}

export async function cambiaStatoAzione(id: string, stato: string): Promise<void> {
  if (!isStatoFattura(stato)) return;
  await cambiaStatoFattura(id, stato);
  revalidatePath(PERCORSO);
}

export async function riordinaAzione(mese: string, ids: string[]): Promise<void> {
  await riordinaFattureMese(mese, ids);
  revalidatePath(PERCORSO);
}

/**
 * «Clona»: `come` = "copia" crea una copia identica subito dopo l'originale;
 * "nota-di-credito" crea una nota di credito nel mese corrente, in fondo.
 * Restituisce il mese in cui è finito il nuovo documento.
 */
export async function clonaAzione(
  id: string,
  come: "copia" | "nota-di-credito",
): Promise<{ ok: true; mese: string | null } | { ok: false; errore: string }> {
  if (come === "nota-di-credito") {
    const nota = await creaNotaDiCreditoDaFattura(id, new Date());
    revalidatePath(PERCORSO);
    return nota ? { ok: true, mese: nota.mese } : { ok: false, errore: "La fattura non esiste più o non è una fattura." };
  }
  const copia = await clonaFattura(id);
  revalidatePath(PERCORSO);
  return copia ? { ok: true, mese: null } : { ok: false, errore: "La fattura non esiste più: ricarica la pagina." };
}

/** Rimanda la fattura all'ultimo giorno del mese successivo. */
export async function spostaAzione(id: string): Promise<{ ok: true; mese: string } | { ok: false; errore: string }> {
  const mese = await spostaAlMeseSuccessivo(id);
  revalidatePath(PERCORSO);
  return mese ? { ok: true, mese } : { ok: false, errore: "La fattura non esiste più: ricarica la pagina." };
}

/** Numera progressivamente le fatture e note di credito del mese a partire dal numero indicato. */
export async function renumeraAzione(
  mese: string,
  partenza: string,
): Promise<{ ok: true; numerate: number } | { ok: false; errore: string }> {
  const numero = leggiNumeroPartenza(partenza);
  if (numero === null) return { ok: false, errore: "Indica un numero intero da 1 in su." };
  const numerate = await renumeraMese(mese, numero);
  revalidatePath(PERCORSO);
  return { ok: true, numerate };
}

export async function splitRigaAzione(rigaId: string): Promise<EsitoSplit> {
  const esito = await splitRiga(rigaId);
  revalidatePath(PERCORSO);
  return esito;
}

// ── Clonazione dall'anteprima ───────────────────────────────────

/** `clienteId` null: «Porta in emissione tutte le fatture» del mese dell'anteprima. */
export async function clonaFattureAzione(mese: string, clienteId: string | null): Promise<EsitoClonazione> {
  const esito = await clonaDaAnteprima(mese, clienteId === null ? null : [clienteId], annoCorrente());
  revalidatePath(PERCORSO);
  return esito;
}
