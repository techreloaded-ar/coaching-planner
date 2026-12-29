// Emissione fatture: regole pure delle fatture da emettere.
// Modulo di dominio: nessuna dipendenza da framework, database o cookie.

import type { VoceClienteReport } from "@/domain/consuntivi";
import { formattaTokenMese, meseSuccessivo, parseTokenMese } from "@/domain/calendario";

// ── Stati, origini e tipi di riga ───────────────────────────────

/** Stati nell'ordine del lavoro in Aruba; si cambiano solo a mano. */
export const STATI_FATTURA = ["INCOMPLETA", "DA_FARE", "BOZZA", "DA_INVIARE", "INVIATA"] as const;
export type StatoFattura = (typeof STATI_FATTURA)[number];

export const ETICHETTA_STATO_FATTURA: Record<StatoFattura, string> = {
  INCOMPLETA: "Incompleta",
  DA_FARE: "Da fare",
  BOZZA: "Bozza",
  DA_INVIARE: "Da inviare",
  INVIATA: "Inviata",
};

export type OrigineFattura = "MANUALE" | "ANTEPRIMA" | "SPLIT";

export const ETICHETTA_ORIGINE_FATTURA: Record<OrigineFattura, string> = {
  MANUALE: "creata a mano",
  ANTEPRIMA: "clonata dall'anteprima",
  SPLIT: "da split",
};

export type TipoRigaFattura = "QUANTITA" | "SOLO_IMPORTO";

/** Fattura o nota di credito: identiche in tutto, cambia solo il documento emesso. */
export type TipoDocumento = "FATTURA" | "NOTA_DI_CREDITO";

export const ETICHETTA_TIPO_DOCUMENTO: Record<TipoDocumento, string> = {
  FATTURA: "Fattura",
  NOTA_DI_CREDITO: "Nota di credito",
};

export function isStatoFattura(valore: unknown): valore is StatoFattura {
  return typeof valore === "string" && (STATI_FATTURA as readonly string[]).includes(valore);
}

// ── Date ────────────────────────────────────────────────────────

/** Ultimo giorno del mese del token "YYYY-MM", come "YYYY-MM-DD"; null se il token non è valido. */
export function ultimoGiornoDelMese(token: string): string | null {
  const parsed = parseTokenMese(token);
  if (!parsed) return null;
  const giorno = new Date(Date.UTC(parsed.anno, parsed.mese, 0)).getUTCDate();
  return `${token}-${String(giorno).padStart(2, "0")}`;
}

/** Token "YYYY-MM" del mese di `oggi` (ora locale, come il mese corrente del calendario). */
export function tokenMeseCorrenteDaData(oggi: Date): string {
  return formattaTokenMese(oggi.getFullYear(), oggi.getMonth() + 1);
}

/** Ultimo giorno del mese successivo a quello della data "YYYY-MM-DD" (sposta al mese successivo). */
export function ultimoGiornoDelMeseSuccessivo(data: string): string {
  return ultimoGiornoDelMese(meseSuccessivo(tokenMeseDellaData(data)))!;
}

/** Data "YYYY-MM-DD" valida di calendario (anni 1900–2100). */
export function isDataValida(data: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(data);
  if (!match) return false;
  const [anno, mese, giorno] = [Number(match[1]), Number(match[2]), Number(match[3])];
  if (anno < 1900 || anno > 2100) return false;
  const d = new Date(Date.UTC(anno, mese - 1, giorno));
  return d.getUTCFullYear() === anno && d.getUTCMonth() === mese - 1 && d.getUTCDate() === giorno;
}

/** Token "YYYY-MM" del mese di una data "YYYY-MM-DD". */
export function tokenMeseDellaData(data: string): string {
  return data.slice(0, 7);
}

/** Data "YYYY-MM-DD" di un valore `@db.Date` letto da Prisma (mezzanotte UTC). */
export function dataIsoDaDb(data: Date): string {
  return data.toISOString().slice(0, 10);
}

/** Valore per una colonna `@db.Date`: mezzanotte UTC del giorno indicato. */
export function dataPerDb(data: string): Date {
  return new Date(`${data}T00:00:00.000Z`);
}

// ── Numeri e importi ────────────────────────────────────────────

const DECIMALI_QUANTITA = 5;
const DECIMALI_IMPORTO = 2;
/** Primi valori che non entrano nelle colonne del database: Decimal(14,5) e Decimal(12,2). */
const LIMITE_QUANTITA = 1_000_000_000;
const LIMITE_IMPORTO = 10_000_000_000;

/**
 * Legge un numero scritto dall'amministratore: virgola o punto decimale,
 * senza separatore delle migliaia. Stringa vuota → null; testo non numerico,
 * con troppi decimali o che raggiunge il limite (anche in negativo) → NaN.
 */
export function leggiNumero(testo: string, decimaliMassimi: number, limite: number): number | null {
  const pulito = testo.trim().replace(/\s/g, "");
  if (pulito === "") return null;
  const normalizzato = pulito.replace(",", ".");
  const match = /^-?\d+(?:\.(\d+))?$/.exec(normalizzato);
  if (!match || (match[1]?.length ?? 0) > decimaliMassimi) return Number.NaN;
  const numero = Number(normalizzato);
  return Math.abs(numero) < limite ? numero : Number.NaN;
}

export function leggiQuantita(testo: string): number | null {
  return leggiNumero(testo, DECIMALI_QUANTITA, LIMITE_QUANTITA);
}

export function leggiImporto(testo: string): number | null {
  return leggiNumero(testo, DECIMALI_IMPORTO, LIMITE_IMPORTO);
}

/** Intero scalato di 10^decimali, arrotondato: nessun errore di virgola mobile nei prodotti. */
function scalato(valore: number, decimali: number): bigint {
  return BigInt(Math.round(valore * 10 ** decimali));
}

/** Importo di una riga a quantità: quantità × prezzo unitario, arrotondato al centesimo (metà per eccesso). */
export function importoRigaQuantita(quantita: number, prezzoUnitario: number): number {
  const prodotto = scalato(quantita, DECIMALI_QUANTITA) * scalato(prezzoUnitario, DECIMALI_IMPORTO);
  const zero = BigInt(0);
  const due = BigInt(2);
  const divisore = BigInt(10) ** BigInt(DECIMALI_QUANTITA);
  const negativo = prodotto < zero;
  const assoluto = negativo ? -prodotto : prodotto;
  const centesimi = (assoluto * due + divisore) / (due * divisore);
  return Number(negativo ? -centesimi : centesimi) / 100;
}

/** Somma di importi al centesimo, in centesimi interi. */
export function sommaImporti(importi: readonly (number | string)[]): number {
  const centesimi = importi.reduce<number>((totale, importo) => totale + Math.round(Number(importo) * 100), 0);
  return centesimi / 100;
}

/** Arrotonda la quantità ai decimali ammessi (le giornate ricavate dalle ore sono ore ÷ 8). */
export function arrotondaQuantita(quantita: number): number {
  return Number(quantita.toFixed(DECIMALI_QUANTITA));
}

// ── Righe e validazione ─────────────────────────────────────────

/** Riga normalizzata, pronta per il salvataggio. */
export interface RigaFatturaDati {
  tipo: TipoRigaFattura;
  offertaId: string | null;
  descrizione: string;
  quantita: number | null;
  prezzoUnitario: number | null;
  importo: number;
}

/** Riga come arriva dal modulo: testi da validare. */
export interface RigaFatturaModulo {
  tipo: TipoRigaFattura;
  offertaId: string;
  descrizione: string;
  quantita: string;
  prezzoUnitario: string;
  importo: string;
}

export interface TestataFatturaModulo {
  clienteId: string;
  dataEmissione: string;
  numero: string;
  annoCompetenza: string;
  ordine: string;
  note: string;
  stato: string;
}

export interface TestataFatturaDati {
  clienteId: string;
  dataEmissione: string;
  numero: string | null;
  annoCompetenza: number;
  ordine: string | null;
  note: string | null;
  stato: StatoFattura;
}

export interface ErroriFattura {
  clienteId?: string;
  dataEmissione?: string;
  annoCompetenza?: string;
  stato?: string;
  /** Errori per indice di riga */
  righe?: Record<number, string>;
}

export type EsitoValidazioneFattura =
  | { ok: true; testata: TestataFatturaDati; righe: RigaFatturaDati[] }
  | { ok: false; errori: ErroriFattura };

function testoFacoltativo(testo: string): string | null {
  const pulito = testo.trim();
  return pulito === "" ? null : pulito;
}

/**
 * Valida testata e righe del modulo. `offerteDelCliente` sono gli id delle
 * offerte del cliente scelto: un'offerta di un altro cliente non è ammessa.
 * Righe a quantità senza quantità o prezzo valgono zero: la fattura può
 * restare incompleta, lo stato è un promemoria e non un controllo.
 */
export function validaFattura(
  testata: TestataFatturaModulo,
  righe: readonly RigaFatturaModulo[],
  offerteDelCliente: ReadonlySet<string>,
): EsitoValidazioneFattura {
  const errori: ErroriFattura = {};
  const erroriRighe: Record<number, string> = {};

  if (!testata.clienteId) errori.clienteId = "Scegli il cliente";
  if (!isDataValida(testata.dataEmissione)) errori.dataEmissione = "Indica una data di emissione valida";
  const anno = Number(testata.annoCompetenza);
  if (!/^\d{4}$/.test(testata.annoCompetenza.trim()) || anno < 2000 || anno > 2100) {
    errori.annoCompetenza = "Indica un anno di quattro cifre";
  }
  if (!isStatoFattura(testata.stato)) errori.stato = "Stato non valido";

  const righeDati: RigaFatturaDati[] = [];
  righe.forEach((riga, indice) => {
    const offertaId = riga.offertaId || null;
    if (offertaId !== null && !offerteDelCliente.has(offertaId)) {
      erroriRighe[indice] = "L'offerta non appartiene al cliente della fattura";
      return;
    }
    const descrizione = riga.descrizione.trim();
    if (riga.tipo === "SOLO_IMPORTO") {
      const importo = leggiImporto(riga.importo);
      if (importo === null || Number.isNaN(importo)) {
        erroriRighe[indice] = "Indica l'importo (al massimo due decimali, meno di 10 miliardi)";
        return;
      }
      righeDati.push({ tipo: "SOLO_IMPORTO", offertaId, descrizione, quantita: null, prezzoUnitario: null, importo });
      return;
    }
    const quantita = leggiQuantita(riga.quantita);
    const prezzo = leggiImporto(riga.prezzoUnitario);
    if (Number.isNaN(quantita)) {
      erroriRighe[indice] = "Quantità non valida (al massimo cinque decimali, meno di un miliardo)";
      return;
    }
    if (Number.isNaN(prezzo)) {
      erroriRighe[indice] = "Prezzo unitario non valido (al massimo due decimali, meno di 10 miliardi)";
      return;
    }
    const importo = quantita !== null && prezzo !== null ? importoRigaQuantita(quantita, prezzo) : 0;
    if (Math.abs(importo) >= LIMITE_IMPORTO) {
      erroriRighe[indice] = "Quantità × prezzo troppo grande: l'importo deve restare sotto i 10 miliardi";
      return;
    }
    righeDati.push({ tipo: "QUANTITA", offertaId, descrizione, quantita, prezzoUnitario: prezzo, importo });
  });

  if (Object.keys(erroriRighe).length > 0) errori.righe = erroriRighe;
  if (Object.keys(errori).length > 0) return { ok: false, errori };

  return {
    ok: true,
    testata: {
      clienteId: testata.clienteId,
      dataEmissione: testata.dataEmissione,
      numero: testoFacoltativo(testata.numero),
      annoCompetenza: anno,
      ordine: testoFacoltativo(testata.ordine),
      note: testoFacoltativo(testata.note),
      stato: testata.stato as StatoFattura,
    },
    righe: righeDati,
  };
}

// ── Clonazione dall'anteprima ───────────────────────────────────

export const DESCRIZIONE_RIGA_TRASFERTE = "Trasferte forfettarie";

/**
 * Righe della fattura clonata dalla scheda di un cliente dell'anteprima: una
 * riga a quantità per offerta (giornate × tariffa giornaliera) e, per le
 * offerte con trasferta forfettaria, una riga trasferte (giorni × forfait).
 * Anche le voci a importo zero diventano righe, da completare a mano.
 */
export function righeDaSchedaAnteprima(voce: VoceClienteReport): RigaFatturaDati[] {
  const righe: RigaFatturaDati[] = [];
  for (const offerta of voce.perOfferta) {
    const quantita = arrotondaQuantita(offerta.giornateFatturabili);
    const prezzo = offerta.tariffaGiornaliera === null ? 0 : Number(offerta.tariffaGiornaliera);
    righe.push({
      tipo: "QUANTITA",
      offertaId: offerta.offertaId,
      descrizione: offerta.offertaDescrizione,
      quantita,
      prezzoUnitario: prezzo,
      importo: importoRigaQuantita(quantita, prezzo),
    });
    if (offerta.importoTrasfertaForfettaria !== null && offerta.giorniTrasferta > 0) {
      const forfait = Number(offerta.importoTrasfertaForfettaria);
      righe.push({
        tipo: "QUANTITA",
        offertaId: offerta.offertaId,
        descrizione: DESCRIZIONE_RIGA_TRASFERTE,
        quantita: offerta.giorniTrasferta,
        prezzoUnitario: forfait,
        importo: importoRigaQuantita(offerta.giorniTrasferta, forfait),
      });
    }
  }
  return righe;
}

// ── Totali del mese ─────────────────────────────────────────────

export interface TotaliMese {
  fatture: number;
  noteDiCredito: number;
  /** Fatture meno note di credito */
  netto: number;
}

/** Totali del mese: le note di credito si sottraggono dalle fatture. */
export function totaliMese(documenti: readonly { tipo: TipoDocumento; totale: string | number }[]): TotaliMese {
  const fatture = sommaImporti(documenti.filter((d) => d.tipo === "FATTURA").map((d) => d.totale));
  const noteDiCredito = sommaImporti(documenti.filter((d) => d.tipo === "NOTA_DI_CREDITO").map((d) => d.totale));
  return { fatture, noteDiCredito, netto: (Math.round(fatture * 100) - Math.round(noteDiCredito * 100)) / 100 };
}

// ── Renumerazione ───────────────────────────────────────────────

/** Numero di partenza della renumerazione: intero da 1 in su, altrimenti null. */
export function leggiNumeroPartenza(testo: string): number | null {
  const pulito = testo.trim();
  if (!/^\d{1,9}$/.test(pulito)) return null;
  const numero = Number(pulito);
  return numero >= 1 ? numero : null;
}

/** Numeri progressivi per i documenti nell'ordine dato, a partire da `partenza`. */
export function numeriProgressivi(ids: readonly string[], partenza: number): Map<string, string> {
  return new Map(ids.map((id, indice) => [id, String(partenza + indice)]));
}

// ── Reset dell'importazione ─────────────────────────────────────

/**
 * Motivo per cui il reset completo dell'importazione non può partire, o null se
 * non ci sono documenti. Fatture e note di credito non sono nel foglio: il
 * reset, che cancella i clienti, le perderebbe senza poterle ricreare.
 */
export function motivoBloccoReset(documentiEmissione: number): string | null {
  if (documentiEmissione === 0) return null;
  const presenti =
    documentiEmissione === 1
      ? "è presente 1 documento (fattura o nota di credito)"
      : `sono presenti ${documentiEmissione} documenti (fatture o note di credito)`;
  return `Reset annullato: in «Emissione fatture» ${presenti} che l'importazione non può ricreare. Eliminali da lì prima di ripetere il reset; nessun dato è stato modificato.`;
}

// ── Ordine nel mese ─────────────────────────────────────────────

/** Sposta l'elemento `id` di `delta` posizioni (−1 su, +1 giù); restituisce l'ordine invariato ai bordi. */
export function spostaInOrdine(ordine: readonly string[], id: string, delta: number): string[] {
  const indice = ordine.indexOf(id);
  const destinazione = indice + delta;
  if (indice < 0 || destinazione < 0 || destinazione >= ordine.length) return [...ordine];
  const risultato = [...ordine];
  risultato.splice(indice, 1);
  risultato.splice(destinazione, 0, id);
  return risultato;
}

/** Porta `id` nella posizione di `bersaglio` (trascinamento): prima del bersaglio se sale, dopo se scende. */
export function trascinaInOrdine(ordine: readonly string[], id: string, bersaglio: string): string[] {
  const da = ordine.indexOf(id);
  const a = ordine.indexOf(bersaglio);
  if (da < 0 || a < 0 || da === a) return [...ordine];
  const risultato = [...ordine];
  risultato.splice(da, 1);
  risultato.splice(a, 0, id);
  return risultato;
}
