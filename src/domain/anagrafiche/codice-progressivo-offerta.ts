// Progressivo dei codici offerta `OFF-<anno>.<numero>` (funzioni pure, ADR-006).
//
// Il numero è un contatore unico che prosegue negli anni: l'anno indica solo
// quando l'offerta è stata creata. Il prossimo numero è il più alto presente
// tra i codici che iniziano con `OFF-AAAA.n`, più uno.

/** Fuso su cui si calcola l'anno corrente del codice proposto. */
export const FUSO_CODICE_OFFERTA = "Europe/Rome";

/** Cifre minime del numero progressivo: `OFF-2026.009`. */
const CIFRE_MINIME_PROGRESSIVO = 3;

/** Oltre questa lunghezza il numero non è più rappresentabile con esattezza. */
const CIFRE_MASSIME_PROGRESSIVO = 15;

const RE_CODICE_PROGRESSIVO = /^OFF-(\d{4})\.(\d+)([\s\S]*)$/i;

export interface CodiceProgressivoOfferta {
	anno: number;
	numero: number;
	/** Testo scritto dopo il numero (es. "-BIS"), conservato in caso di rinumerazione. */
	suffisso: string;
}

/**
 * Legge anno, numero e testo successivo da un codice che inizia con
 * `OFF-AAAA.n`; `null` per i codici in qualsiasi altro formato.
 */
export function leggiCodiceProgressivo(
	codice: string,
): CodiceProgressivoOfferta | null {
	const corrispondenza = RE_CODICE_PROGRESSIVO.exec(codice.trim());
	if (!corrispondenza) return null;
	const [, anno, numero, suffisso] = corrispondenza;
	if (numero.length > CIFRE_MASSIME_PROGRESSIVO) return null;
	return { anno: Number(anno), numero: Number(numero), suffisso };
}

/** Numero con le cifre minime: 9 → "009", 1000 → "1000". */
export function formattaNumeroProgressivo(numero: number): string {
	return String(numero).padStart(CIFRE_MINIME_PROGRESSIVO, "0");
}

/** `OFF-<anno>.<numero a 3 cifre><suffisso>`, es. `OFF-2026.976-BIS`. */
export function formattaCodiceProgressivo(
	anno: number,
	numero: number,
	suffisso = "",
): string {
	return `OFF-${anno}.${formattaNumeroProgressivo(numero)}${suffisso}`;
}

/** Il più alto numero presente tra i codici progressivi, più uno (1 se nessuno). */
export function prossimoNumeroProgressivo(codiciEsistenti: readonly string[]): number {
	let massimo = 0;
	for (const codice of codiciEsistenti) {
		const letto = leggiCodiceProgressivo(codice);
		if (letto && letto.numero > massimo) massimo = letto.numero;
	}
	return massimo + 1;
}

/** Anno solare corrente nel fuso italiano. */
export function annoCorrente(ora: Date = new Date()): number {
	return Number(
		new Intl.DateTimeFormat("en-CA", {
			timeZone: FUSO_CODICE_OFFERTA,
			year: "numeric",
		}).format(ora),
	);
}

/** Codice proposto all'apertura del form di una nuova offerta. */
export function proponiCodiceProgressivo(
	codiciEsistenti: readonly string[],
	anno: number,
): string {
	return formattaCodiceProgressivo(anno, prossimoNumeroProgressivo(codiciEsistenti));
}

export interface EsitoCodiceProgressivo {
	/** Codice da salvare. */
	codice: string;
	/**
	 * Numero richiesto, a 3 cifre, che era già usato da un'altra offerta;
	 * `null` se il codice è salvato così com'è.
	 */
	numeroOccupato: string | null;
}

/**
 * Ricontrollo al salvataggio di una nuova offerta. Un codice che inizia con
 * `OFF-AAAA.n` il cui numero è già usato da un'altra offerta (qualsiasi anno o
 * testo successivo) prende il primo numero libero con l'anno corrente,
 * conservando il testo scritto dopo il numero. Ogni altro codice resta com'è.
 */
export function risolviCodiceProgressivo(
	codiceRichiesto: string,
	codiciEsistenti: readonly string[],
	anno: number,
): EsitoCodiceProgressivo {
	const richiesto = leggiCodiceProgressivo(codiceRichiesto);
	if (!richiesto) return { codice: codiceRichiesto, numeroOccupato: null };

	const numeroGiaUsato = codiciEsistenti.some(
		(codice) => leggiCodiceProgressivo(codice)?.numero === richiesto.numero,
	);
	if (!numeroGiaUsato) return { codice: codiceRichiesto, numeroOccupato: null };

	return {
		codice: formattaCodiceProgressivo(
			anno,
			prossimoNumeroProgressivo(codiciEsistenti),
			richiesto.suffisso,
		),
		numeroOccupato: formattaNumeroProgressivo(richiesto.numero),
	};
}

/**
 * Messaggio di conferma dopo la creazione. I parametri arrivano dall'URL:
 * se non hanno la forma attesa si mostra il messaggio standard.
 */
export function messaggioOffertaCreata(
	codiceAssegnato?: string,
	numeroOccupato?: string,
): string {
	if (
		codiceAssegnato &&
		numeroOccupato &&
		leggiCodiceProgressivo(codiceAssegnato) &&
		/^\d{1,15}$/.test(numeroOccupato)
	) {
		return `Offerta creata con codice ${codiceAssegnato} (il numero ${numeroOccupato} era già stato usato nel frattempo)`;
	}
	return "Offerta creata correttamente";
}
