import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import {
	annoCorrente,
	leggiCodiceProgressivo,
	proponiCodiceProgressivo,
	risolviCodiceProgressivo,
	type EsitoCodiceProgressivo,
} from "@/domain/anagrafiche/codice-progressivo-offerta";

type ClientOfferte = Pick<Prisma.TransactionClient, "offerta">;

/** Codici di tutte le offerte (qualsiasi cliente o stato) che iniziano con `OFF-`. */
async function codiciConPrefissoOff(client: ClientOfferte): Promise<string[]> {
	const offerte = await client.offerta.findMany({
		where: { codice: { startsWith: "OFF-", mode: "insensitive" } },
		select: { codice: true },
	});
	return offerte.map((offerta) => offerta.codice);
}

/**
 * Codice proposto all'apertura di «Nuova offerta». Non riserva il numero:
 * chi abbandona il form non lascia buchi, il ricontrollo avviene al salvataggio.
 */
export async function proponiCodiceOfferta(ora: Date = new Date()): Promise<string> {
	return proponiCodiceProgressivo(await codiciConPrefissoOff(db), annoCorrente(ora));
}

/**
 * Crea l'offerta ricontrollando il progressivo: se il numero del codice
 * `OFF-AAAA.n` è già stato usato nel frattempo passa al primo libero.
 * Lettura e inserimento avvengono sotto un advisory lock di transazione, così
 * due salvataggi contemporanei non ottengono lo stesso numero.
 */
export async function creaOffertaConCodiceProgressivo(
	dati: Prisma.OffertaUncheckedCreateInput,
	ora: Date = new Date(),
): Promise<EsitoCodiceProgressivo> {
	if (!leggiCodiceProgressivo(dati.codice)) {
		await db.offerta.create({ data: dati });
		return { codice: dati.codice, numeroOccupato: null };
	}

	return db.$transaction(async (tx) => {
		// Advisory lock di transazione (chiave fissa del progressivo offerte):
		// serializza l'assegnazione del numero tra salvataggi concorrenti e si
		// rilascia da solo al commit o al rollback.
		await tx.$executeRaw`SELECT pg_advisory_xact_lock(20260976::bigint)`;
		const esito = risolviCodiceProgressivo(
			dati.codice,
			await codiciConPrefissoOff(tx),
			annoCorrente(ora),
		);
		await tx.offerta.create({ data: { ...dati, codice: esito.codice } });
		return esito;
	});
}
