import { describe, it, expect } from "vitest";

import {
	annoCorrente,
	formattaCodiceProgressivo,
	leggiCodiceProgressivo,
	messaggioOffertaCreata,
	prossimoNumeroProgressivo,
	proponiCodiceProgressivo,
	risolviCodiceProgressivo,
} from "@/domain/anagrafiche/codice-progressivo-offerta";

describe("leggiCodiceProgressivo", () => {
	it("riconosce anno, numero e testo dopo il numero", () => {
		expect(leggiCodiceProgressivo("OFF-2026.976")).toEqual({
			anno: 2026,
			numero: 976,
			suffisso: "",
		});
		expect(leggiCodiceProgressivo("off-2025.0042-BIS")).toEqual({
			anno: 2025,
			numero: 42,
			suffisso: "-BIS",
		});
		expect(leggiCodiceProgressivo("OFF-2026.976 COACHING")?.suffisso).toBe(" COACHING");
	});

	it("ignora i codici in altri formati", () => {
		for (const codice of [
			"TS-2025-01",
			"OFF-2026-001",
			"OFF-CORPO-1234",
			"OFF-26.976",
			"X-OFF-2026.976",
			"OFF-2026.",
			"OFF-2026.1234567890123456",
		]) {
			expect(leggiCodiceProgressivo(codice)).toBeNull();
		}
	});
});

describe("formattazione e prossimo numero", () => {
	it("scrive il numero con almeno 3 cifre", () => {
		expect(formattaCodiceProgressivo(2026, 9)).toBe("OFF-2026.009");
		expect(formattaCodiceProgressivo(2026, 124)).toBe("OFF-2026.124");
		expect(formattaCodiceProgressivo(2027, 1000, "-BIS")).toBe("OFF-2027.1000-BIS");
	});

	it("prende il numero più alto di qualsiasi anno, più uno", () => {
		expect(
			prossimoNumeroProgressivo([
				"OFF-2024.975",
				"OFF-2026.012",
				"OFF-2025.0300-BIS",
				"TS-2026-999",
			]),
		).toBe(976);
	});

	it("parte da 001 se non ci sono codici progressivi", () => {
		expect(proponiCodiceProgressivo(["TS-2025-01"], 2026)).toBe("OFF-2026.001");
	});

	it("propone l'anno corrente col contatore che prosegue", () => {
		expect(proponiCodiceProgressivo(["OFF-2026.976"], 2027)).toBe("OFF-2027.977");
	});
});

describe("risolviCodiceProgressivo", () => {
	it("lascia il codice com'è se il numero è libero", () => {
		expect(risolviCodiceProgressivo("OFF-2026.976", ["OFF-2026.975"], 2026)).toEqual({
			codice: "OFF-2026.976",
			numeroOccupato: null,
		});
	});

	it("passa al primo numero libero se il numero è già usato", () => {
		expect(
			risolviCodiceProgressivo("OFF-2026.976", ["OFF-2026.975", "OFF-2026.976"], 2026),
		).toEqual({ codice: "OFF-2026.977", numeroOccupato: "976" });
	});

	it("conserva il testo scritto dopo il numero", () => {
		expect(
			risolviCodiceProgressivo("OFF-2026.976-BIS", ["OFF-2026.976"], 2026),
		).toEqual({ codice: "OFF-2026.977-BIS", numeroOccupato: "976" });
	});

	it("considera usato il numero anche con altro anno o testo", () => {
		expect(
			risolviCodiceProgressivo("OFF-2026.005", ["OFF-2024.005 PILOTA", "OFF-2025.980"], 2026),
		).toEqual({ codice: "OFF-2026.981", numeroOccupato: "005" });
	});

	it("rinumera con l'anno corrente", () => {
		expect(
			risolviCodiceProgressivo("OFF-2026.976", ["OFF-2026.976"], 2027).codice,
		).toBe("OFF-2027.977");
	});

	it("non tocca i codici in altri formati", () => {
		expect(risolviCodiceProgressivo("TS-2026-01", ["TS-2026-01"], 2026)).toEqual({
			codice: "TS-2026-01",
			numeroOccupato: null,
		});
	});
});

describe("annoCorrente", () => {
	it("usa il fuso italiano a cavallo di capodanno", () => {
		expect(annoCorrente(new Date("2026-12-31T23:30:00Z"))).toBe(2027);
		expect(annoCorrente(new Date("2026-12-31T22:30:00Z"))).toBe(2026);
	});
});

describe("messaggioOffertaCreata", () => {
	it("riporta il codice assegnato se il numero è cambiato", () => {
		expect(messaggioOffertaCreata("OFF-2026.977", "976")).toBe(
			"Offerta creata con codice OFF-2026.977 (il numero 976 era già stato usato nel frattempo)",
		);
	});

	it("usa il messaggio standard senza parametri o con parametri non validi", () => {
		expect(messaggioOffertaCreata()).toBe("Offerta creata correttamente");
		expect(messaggioOffertaCreata("Testo qualsiasi", "976")).toBe("Offerta creata correttamente");
		expect(messaggioOffertaCreata("OFF-2026.977", "abc")).toBe("Offerta creata correttamente");
	});
});
