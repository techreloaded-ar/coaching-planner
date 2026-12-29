import "server-only";

import { randomUUID } from "node:crypto";
import { db } from "@/lib/db";
import { richiediPermessoApi } from "@/lib/dal";
import { reportFatturazioneClientiMese } from "@/lib/report";
import { giornoPerFiltroData, parseTokenMese } from "@/domain/calendario";
import {
  dataIsoDaDb,
  dataPerDb,
  numeriProgressivi,
  righeDaSchedaAnteprima,
  sommaImporti,
  tokenMeseDellaData,
  ultimoGiornoDelMese,
  type OrigineFattura,
  type RigaFatturaDati,
  type StatoFattura,
  type TestataFatturaDati,
  type TipoDocumento,
  type TipoRigaFattura,
  tokenMeseCorrenteDaData,
  ultimoGiornoDelMeseSuccessivo,
} from "@/domain/emissione-fatture";
import type { Prisma } from "@/generated/prisma/client";

// ── Tipi serializzabili per le pagine ───────────────────────────

export interface RigaFatturaVista {
  id: string;
  tipo: TipoRigaFattura;
  offertaId: string | null;
  offertaCodice: string | null;
  descrizione: string;
  /** Stringhe decimali come salvate ("12.5", "800.00"); null per le righe a solo importo */
  quantita: string | null;
  prezzoUnitario: string | null;
  importo: string;
}

export interface FatturaVista {
  id: string;
  clienteId: string;
  clienteRagioneSociale: string;
  /** "YYYY-MM-DD" */
  dataEmissione: string;
  numero: string | null;
  annoCompetenza: number;
  ordine: string | null;
  note: string | null;
  stato: StatoFattura;
  tipo: TipoDocumento;
  origine: OrigineFattura;
  /** Solo note di credito clonate da una fattura */
  fatturaOrigine: RiferimentoFatturaOrigine | null;
  /** Totale imponibile: somma degli importi delle righe */
  totale: string;
  righe: RigaFatturaVista[];
}

/** Fattura da cui è nata una nota di credito: dati attuali se esiste ancora, altrimenti quelli fotografati. */
export interface RiferimentoFatturaOrigine {
  /** null se la fattura d'origine è stata eliminata */
  id: string | null;
  numero: string | null;
  /** "YYYY-MM-DD" */
  dataEmissione: string | null;
}

export interface OffertaSelezionabile {
  id: string;
  codice: string;
  descrizione: string;
  attiva: boolean;
}

export interface ClienteSelezionabile {
  id: string;
  ragioneSociale: string;
  offerte: OffertaSelezionabile[];
}

export interface EsitoClonazione {
  /** Mese delle fatture create (quello dell'anteprima) */
  mese: string;
  fatturaIds: string[];
  /** Clienti che avevano già una fattura in quel mese prima della clonazione */
  clientiGiaPresenti: string[];
}

// ── Lettura ─────────────────────────────────────────────────────

const INCLUDE_VISTA = {
  cliente: { select: { ragioneSociale: true } },
  fatturaOrigine: { select: { id: true, numero: true, dataEmissione: true } },
  righe: {
    orderBy: { posizione: "asc" },
    include: { offerta: { select: { codice: true } } },
  },
} satisfies Prisma.FatturaEmissioneInclude;

type FatturaConRighe = Prisma.FatturaEmissioneGetPayload<{ include: typeof INCLUDE_VISTA }>;

/** Decimale Prisma senza zeri finali superflui per la quantità ("12.50000" → "12.5"). */
function quantitaVista(valore: Prisma.Decimal | null): string | null {
  return valore === null ? null : valore.toString();
}

function inVista(fattura: FatturaConRighe): FatturaVista {
  const righe: RigaFatturaVista[] = fattura.righe.map((riga) => ({
    id: riga.id,
    tipo: riga.tipo,
    offertaId: riga.offertaId,
    offertaCodice: riga.offerta?.codice ?? null,
    descrizione: riga.descrizione,
    quantita: quantitaVista(riga.quantita),
    prezzoUnitario: riga.prezzoUnitario?.toFixed(2) ?? null,
    importo: riga.importo.toFixed(2),
  }));
  return {
    id: fattura.id,
    clienteId: fattura.clienteId,
    clienteRagioneSociale: fattura.cliente.ragioneSociale,
    dataEmissione: dataIsoDaDb(fattura.dataEmissione),
    numero: fattura.numero,
    annoCompetenza: fattura.annoCompetenza,
    ordine: fattura.ordine,
    note: fattura.note,
    stato: fattura.stato,
    tipo: fattura.tipo,
    origine: fattura.origine,
    fatturaOrigine: riferimentoOrigine(fattura),
    totale: sommaImporti(righe.map((riga) => riga.importo)).toFixed(2),
    righe,
  };
}

function riferimentoOrigine(fattura: FatturaConRighe): RiferimentoFatturaOrigine | null {
  if (fattura.tipo !== "NOTA_DI_CREDITO") return null;
  if (fattura.fatturaOrigine) {
    return {
      id: fattura.fatturaOrigine.id,
      numero: fattura.fatturaOrigine.numero,
      dataEmissione: dataIsoDaDb(fattura.fatturaOrigine.dataEmissione),
    };
  }
  if (fattura.numeroFatturaOrigine === null && fattura.dataFatturaOrigine === null) return null;
  return {
    id: null,
    numero: fattura.numeroFatturaOrigine,
    dataEmissione: fattura.dataFatturaOrigine ? dataIsoDaDb(fattura.dataFatturaOrigine) : null,
  };
}

/** Intervallo `@db.Date` del mese del token: [primo giorno, primo giorno del mese successivo). */
function intervalloMese(token: string): { gte: Date; lt: Date } | null {
  const parsed = parseTokenMese(token);
  if (!parsed) return null;
  return {
    gte: giornoPerFiltroData(parsed.anno, parsed.mese, 1),
    lt: giornoPerFiltroData(parsed.anno, parsed.mese + 1, 1),
  };
}

async function guardia(): Promise<void> {
  await richiediPermessoApi("GESTIRE_EMISSIONE_FATTURE");
}

/** Fatture del mese, nell'ordine scelto dall'amministratore. */
export async function elencoFattureMese(token: string): Promise<FatturaVista[]> {
  await guardia();
  const intervallo = intervalloMese(token);
  if (!intervallo) return [];
  const fatture = await db.fatturaEmissione.findMany({
    where: { dataEmissione: intervallo },
    include: INCLUDE_VISTA,
    orderBy: [{ posizione: "asc" }, { createdAt: "asc" }, { id: "asc" }],
  });
  return fatture.map(inVista);
}

export async function leggiFattura(id: string): Promise<FatturaVista | null> {
  await guardia();
  const fattura = await db.fatturaEmissione.findUnique({ where: { id }, include: INCLUDE_VISTA });
  return fattura ? inVista(fattura) : null;
}

/** Clienti con tutte le loro offerte (anche non attive), per il modulo della fattura. */
export async function clientiSelezionabili(): Promise<ClienteSelezionabile[]> {
  await guardia();
  const clienti = await db.cliente.findMany({
    orderBy: { ragioneSociale: "asc" },
    select: {
      id: true,
      ragioneSociale: true,
      offerte: {
        orderBy: [{ attiva: "desc" }, { codice: "asc" }],
        select: { id: true, codice: true, descrizione: true, attiva: true },
      },
    },
  });
  return clienti;
}

/** Id delle offerte del cliente, per validare le righe. */
export async function offerteDelCliente(clienteId: string): Promise<Set<string>> {
  await guardia();
  const offerte = await db.offerta.findMany({ where: { clienteId }, select: { id: true } });
  return new Set(offerte.map((offerta) => offerta.id));
}

// ── Scrittura ───────────────────────────────────────────────────

type Transazione = Prisma.TransactionClient;

/** Prossima posizione in fondo al mese della data indicata. */
async function posizioneInFondo(tx: Transazione, dataEmissione: string): Promise<number> {
  const intervallo = intervalloMese(tokenMeseDellaData(dataEmissione))!;
  const ultima = await tx.fatturaEmissione.aggregate({
    where: { dataEmissione: intervallo },
    _max: { posizione: true },
  });
  return (ultima._max.posizione ?? -1) + 1;
}

function datiRighe(righe: readonly RigaFatturaDati[]) {
  return righe.map((riga, posizione) => ({
    posizione,
    tipo: riga.tipo,
    offertaId: riga.offertaId,
    descrizione: riga.descrizione,
    quantita: riga.quantita,
    prezzoUnitario: riga.prezzoUnitario,
    importo: riga.importo,
  }));
}

/** Nuova fattura o nota di credito creata a mano, in fondo al suo mese. */
export async function creaFattura(
  testata: TestataFatturaDati,
  righe: readonly RigaFatturaDati[],
  tipo: TipoDocumento = "FATTURA",
): Promise<string> {
  await guardia();
  return db.$transaction(async (tx) => {
    const fattura = await tx.fatturaEmissione.create({
      data: {
        clienteId: testata.clienteId,
        dataEmissione: dataPerDb(testata.dataEmissione),
        numero: testata.numero,
        annoCompetenza: testata.annoCompetenza,
        ordine: testata.ordine,
        note: testata.note,
        stato: testata.stato,
        tipo,
        origine: "MANUALE",
        posizione: await posizioneInFondo(tx, testata.dataEmissione),
        righe: { create: datiRighe(righe) },
      },
      select: { id: true },
    });
    return fattura.id;
  });
}

/**
 * Salva testata e righe (le righe sono sostituite nell'ordine del modulo).
 * Se la data passa a un altro mese la fattura va in fondo al nuovo mese.
 * Restituisce false se la fattura non esiste più.
 */
export async function aggiornaFattura(
  id: string,
  testata: TestataFatturaDati,
  righe: readonly RigaFatturaDati[],
): Promise<boolean> {
  await guardia();
  return db.$transaction(async (tx) => {
    // Blocca la fattura prima di leggerla: un salvataggio sovrapposto aspetta
    // qui e poi sostituisce le righe già salvate, invece di aggiungerci le sue.
    await tx.$queryRaw`SELECT "id" FROM "FatturaEmissione" WHERE "id" = ${id} FOR UPDATE`;
    const attuale = await tx.fatturaEmissione.findUnique({ where: { id }, select: { dataEmissione: true } });
    if (!attuale) return false;
    const cambiaMese = tokenMeseDellaData(dataIsoDaDb(attuale.dataEmissione)) !== tokenMeseDellaData(testata.dataEmissione);
    await tx.rigaFatturaEmissione.deleteMany({ where: { fatturaId: id } });
    await tx.fatturaEmissione.update({
      where: { id },
      data: {
        clienteId: testata.clienteId,
        dataEmissione: dataPerDb(testata.dataEmissione),
        numero: testata.numero,
        annoCompetenza: testata.annoCompetenza,
        ordine: testata.ordine,
        note: testata.note,
        stato: testata.stato,
        ...(cambiaMese ? { posizione: await posizioneInFondo(tx, testata.dataEmissione) } : {}),
        righe: { create: datiRighe(righe) },
      },
    });
    return true;
  });
}

export async function eliminaFattura(id: string): Promise<void> {
  await guardia();
  await db.fatturaEmissione.deleteMany({ where: { id } });
}

export async function cambiaStatoFattura(id: string, stato: StatoFattura): Promise<void> {
  await guardia();
  await db.fatturaEmissione.updateMany({ where: { id }, data: { stato } });
}

/**
 * Salva l'ordine delle fatture del mese: `ids` è l'elenco completo nell'ordine
 * voluto. Gli id di altri mesi sono ignorati; le fatture del mese assenti
 * dall'elenco (create nel frattempo) finiscono in fondo.
 */
export async function riordinaFattureMese(token: string, ids: readonly string[]): Promise<void> {
  await guardia();
  const intervallo = intervalloMese(token);
  if (!intervallo) return;
  await db.$transaction(async (tx) => {
    const delMese = await tx.fatturaEmissione.findMany({
      where: { dataEmissione: intervallo },
      orderBy: [{ posizione: "asc" }, { createdAt: "asc" }, { id: "asc" }],
      select: { id: true },
    });
    const presenti = new Set(delMese.map((fattura) => fattura.id));
    const ordinati = ids.filter((id) => presenti.has(id));
    const scelti = new Set(ordinati);
    const ordine = [...ordinati, ...delMese.map((fattura) => fattura.id).filter((id) => !scelti.has(id))];
    // Una sola query per tutto il mese: la durata non cresce con le fatture.
    await tx.$executeRaw`
      UPDATE "FatturaEmissione" AS fattura
      SET "posizione" = nuova.posizione, "updatedAt" = ${new Date()}
      FROM unnest(${ordine}::text[], ${ordine.map((_, posizione) => posizione)}::int[]) AS nuova(id, posizione)
      WHERE fattura."id" = nuova.id
    `;
  });
}

type TestataDb = Prisma.FatturaEmissioneGetPayload<object>;

/** Tutti i campi della testata, senza identità, posizione e date di sistema. */
function copiaTestata(originale: TestataDb) {
  return {
    clienteId: originale.clienteId,
    dataEmissione: originale.dataEmissione,
    numero: originale.numero,
    annoCompetenza: originale.annoCompetenza,
    ordine: originale.ordine,
    note: originale.note,
    stato: originale.stato,
    tipo: originale.tipo,
    origine: originale.origine,
    fatturaOrigineId: originale.fatturaOrigineId,
    numeroFatturaOrigine: originale.numeroFatturaOrigine,
    dataFatturaOrigine: originale.dataFatturaOrigine,
  };
}

/** Righe da copiare in un'altra fattura, nello stesso ordine. */
function copiaRighe(righe: readonly Prisma.RigaFatturaEmissioneGetPayload<object>[]) {
  return righe.map((riga) => ({
    posizione: riga.posizione,
    tipo: riga.tipo,
    offertaId: riga.offertaId,
    descrizione: riga.descrizione,
    quantita: riga.quantita,
    prezzoUnitario: riga.prezzoUnitario,
    importo: riga.importo,
  }));
}

/** Copia identica della fattura (testata, stato, origine e righe), subito dopo l'originale. */
export async function clonaFattura(id: string): Promise<string | null> {
  await guardia();
  return db.$transaction(async (tx) => {
    const originale = await tx.fatturaEmissione.findUnique({
      where: { id },
      include: { righe: { orderBy: { posizione: "asc" } } },
    });
    if (!originale) return null;
    const intervallo = intervalloMese(tokenMeseDellaData(dataIsoDaDb(originale.dataEmissione)))!;
    await tx.fatturaEmissione.updateMany({
      where: { dataEmissione: intervallo, posizione: { gt: originale.posizione } },
      data: { posizione: { increment: 1 } },
    });
    const copia = await tx.fatturaEmissione.create({
      data: {
        ...copiaTestata(originale),
        posizione: originale.posizione + 1,
        righe: { create: copiaRighe(originale.righe) },
      },
      select: { id: true },
    });
    return copia.id;
  });
}

export interface EsitoNotaDiCredito {
  id: string;
  /** Mese della nota di credito creata (il mese corrente) */
  mese: string;
}

/**
 * Nota di credito da una fattura: nel mese corrente, in fondo all'elenco,
 * datata all'ultimo giorno del mese, incompleta e senza numero. Copia cliente,
 * righe, ordine, note e anno di competenza e ricorda la fattura d'origine.
 */
export async function creaNotaDiCreditoDaFattura(id: string, oggi: Date): Promise<EsitoNotaDiCredito | null> {
  await guardia();
  const mese = tokenMeseCorrenteDaData(oggi);
  const dataEmissione = ultimoGiornoDelMese(mese)!;
  return db.$transaction(async (tx) => {
    const originale = await tx.fatturaEmissione.findUnique({
      where: { id },
      include: { righe: { orderBy: { posizione: "asc" } } },
    });
    if (!originale || originale.tipo !== "FATTURA") return null;
    const nota = await tx.fatturaEmissione.create({
      data: {
        clienteId: originale.clienteId,
        dataEmissione: dataPerDb(dataEmissione),
        annoCompetenza: originale.annoCompetenza,
        ordine: originale.ordine,
        note: originale.note,
        stato: "INCOMPLETA",
        tipo: "NOTA_DI_CREDITO",
        origine: originale.origine,
        fatturaOrigineId: originale.id,
        numeroFatturaOrigine: originale.numero,
        dataFatturaOrigine: originale.dataEmissione,
        posizione: await posizioneInFondo(tx, dataEmissione),
        righe: { create: copiaRighe(originale.righe) },
      },
      select: { id: true },
    });
    return { id: nota.id, mese };
  });
}

/** Rimanda la fattura all'ultimo giorno del mese successivo, in fondo a quel mese. Restituisce il nuovo mese. */
export async function spostaAlMeseSuccessivo(id: string): Promise<string | null> {
  await guardia();
  return db.$transaction(async (tx) => {
    const fattura = await tx.fatturaEmissione.findUnique({ where: { id }, select: { dataEmissione: true } });
    if (!fattura) return null;
    const nuovaData = ultimoGiornoDelMeseSuccessivo(dataIsoDaDb(fattura.dataEmissione));
    await tx.fatturaEmissione.update({
      where: { id },
      data: { dataEmissione: dataPerDb(nuovaData), posizione: await posizioneInFondo(tx, nuovaData) },
    });
    return tokenMeseDellaData(nuovaData);
  });
}

/** Numeri progressivi da `partenza` a tutte le fatture e note di credito del mese, nell'ordine dell'elenco. */
export async function renumeraMese(token: string, partenza: number): Promise<number> {
  await guardia();
  const intervallo = intervalloMese(token);
  if (!intervallo) return 0;
  return db.$transaction(async (tx) => {
    const delMese = await tx.fatturaEmissione.findMany({
      where: { dataEmissione: intervallo },
      orderBy: [{ posizione: "asc" }, { createdAt: "asc" }, { id: "asc" }],
      select: { id: true },
    });
    const numeri = numeriProgressivi(delMese.map((fattura) => fattura.id), partenza);
    await tx.$executeRaw`
      UPDATE "FatturaEmissione" AS fattura
      SET "numero" = nuova.numero, "updatedAt" = ${new Date()}
      FROM unnest(${[...numeri.keys()]}::text[], ${[...numeri.values()]}::text[]) AS nuova(id, numero)
      WHERE fattura."id" = nuova.id
    `;
    return delMese.length;
  });
}

export type EsitoSplit =
  | { ok: true; fatturaId: string; nuovaFatturaId: string }
  | { ok: false; errore: string };

/**
 * Toglie la riga dalla sua fattura e ne fa una fattura separata subito sotto
 * l'originale, con tutti i campi della testata originale (tipo, numero, stato,
 * note, ordine, riferimento alla fattura d'origine…); l'origine diventa «da split».
 */
export async function splitRiga(rigaId: string): Promise<EsitoSplit> {
  await guardia();
  return db.$transaction(async (tx): Promise<EsitoSplit> => {
    const riga = await tx.rigaFatturaEmissione.findUnique({
      where: { id: rigaId },
      include: { fattura: { include: { _count: { select: { righe: true } } } } },
    });
    if (!riga) return { ok: false, errore: "La riga non esiste più: ricarica la pagina." };
    const originale = riga.fattura;
    if (originale._count.righe < 2) {
      return { ok: false, errore: "Lo split è possibile solo in una fattura con più righe." };
    }
    const intervallo = intervalloMese(tokenMeseDellaData(dataIsoDaDb(originale.dataEmissione)))!;
    await tx.fatturaEmissione.updateMany({
      where: { dataEmissione: intervallo, posizione: { gt: originale.posizione } },
      data: { posizione: { increment: 1 } },
    });
    const nuova = await tx.fatturaEmissione.create({
      data: { ...copiaTestata(originale), origine: "SPLIT", posizione: originale.posizione + 1 },
      select: { id: true },
    });
    await tx.rigaFatturaEmissione.update({
      where: { id: rigaId },
      data: { fatturaId: nuova.id, posizione: 0 },
    });
    return { ok: true, fatturaId: originale.id, nuovaFatturaId: nuova.id };
  });
}

/** Split della riga in quella posizione della fattura (dal modulo, dopo il salvataggio). */
export async function splitRigaInPosizione(fatturaId: string, posizione: number): Promise<EsitoSplit> {
  await guardia();
  const riga = await db.rigaFatturaEmissione.findFirst({ where: { fatturaId, posizione }, select: { id: true } });
  return riga ? splitRiga(riga.id) : { ok: false, errore: "La riga non esiste più: ricarica la pagina." };
}

/**
 * Clona in «Emissione fatture» le schede dell'anteprima del mese: quelle dei
 * clienti indicati, oppure tutte con `clienteIds` null. Ogni fattura è una
 * copia ferma, incompleta, datata all'ultimo giorno del mese, con l'anno di
 * competenza corrente e l'ordine vuoto. Non si blocca mai sui doppioni: li
 * segnala in `clientiGiaPresenti`.
 */
export async function clonaDaAnteprima(
  mese: string,
  clienteIds: readonly string[] | null,
  annoCompetenza: number,
): Promise<EsitoClonazione> {
  await guardia();
  const dataEmissione = ultimoGiornoDelMese(mese);
  if (!dataEmissione) return { mese, fatturaIds: [], clientiGiaPresenti: [] };

  const report = await reportFatturazioneClientiMese(mese);
  const schede = report.perCliente.filter(
    (scheda) => clienteIds === null || clienteIds.includes(scheda.clienteId),
  );
  if (schede.length === 0) return { mese, fatturaIds: [], clientiGiaPresenti: [] };

  const intervallo = intervalloMese(mese)!;
  return db.$transaction(async (tx) => {
    const esistenti = await tx.fatturaEmissione.findMany({
      where: { dataEmissione: intervallo, clienteId: { in: schede.map((scheda) => scheda.clienteId) } },
      select: { clienteId: true },
      distinct: ["clienteId"],
    });
    const giaPresenti = new Set(esistenti.map((fattura) => fattura.clienteId));
    const primaPosizione = await posizioneInFondo(tx, dataEmissione);
    // Id assegnati qui: fatture e righe si inseriscono con due sole query.
    const nuove = schede.map((scheda) => ({ id: randomUUID(), scheda }));
    await tx.fatturaEmissione.createMany({
      data: nuove.map(({ id, scheda }, indice) => ({
        id,
        clienteId: scheda.clienteId,
        dataEmissione: dataPerDb(dataEmissione),
        annoCompetenza,
        stato: "INCOMPLETA" as const,
        origine: "ANTEPRIMA" as const,
        posizione: primaPosizione + indice,
      })),
    });
    await tx.rigaFatturaEmissione.createMany({
      data: nuove.flatMap(({ id, scheda }) =>
        datiRighe(righeDaSchedaAnteprima(scheda)).map((riga) => ({ ...riga, fatturaId: id })),
      ),
    });
    return {
      mese,
      fatturaIds: nuove.map(({ id }) => id),
      clientiGiaPresenti: schede
        .filter((scheda) => giaPresenti.has(scheda.clienteId))
        .map((scheda) => scheda.clienteRagioneSociale),
    };
  });
}
