import { describe, it, expect, vi, beforeEach } from "vitest";

const mockOfferta = vi.hoisted(() => ({
	findMany: vi.fn(),
	findUnique: vi.fn(),
	create: vi.fn(),
	update: vi.fn(),
}));

const { mockExecuteRaw, mockTransaction } = vi.hoisted(() => ({
	mockExecuteRaw: vi.fn(),
	mockTransaction: vi.fn(),
}));

vi.mock("@/lib/db", () => ({
	db: { offerta: mockOfferta, $transaction: mockTransaction },
}));

const { mockRichiediPermessoApi, mockRichiediAlmenoUnPermessoApi } = vi.hoisted(() => ({
	mockRichiediPermessoApi: vi.fn(),
	mockRichiediAlmenoUnPermessoApi: vi.fn(),
}));

vi.mock("@/lib/dal", () => ({
	richiediPermessoApi: mockRichiediPermessoApi,
	richiediAlmenoUnPermessoApi: mockRichiediAlmenoUnPermessoApi,
}));

const { mockRevalidatePath } = vi.hoisted(() => ({
	mockRevalidatePath: vi.fn(),
}));

vi.mock("next/cache", () => ({
	revalidatePath: mockRevalidatePath,
}));

const { mockRedirect } = vi.hoisted(() => ({
	mockRedirect: vi.fn(),
}));

vi.mock("next/navigation", () => ({
	redirect: mockRedirect,
}));

const { mockClientePerId } = vi.hoisted(() => ({
	mockClientePerId: vi.fn(),
}));

vi.mock("@/lib/clienti", () => ({
	clientePerId: mockClientePerId,
}));

const { mockValidaOfferta, mockNormalizzaTariffa } = vi.hoisted(() => ({
	mockValidaOfferta: vi.fn(),
	mockNormalizzaTariffa: vi.fn(),
}));

vi.mock("@/domain/anagrafiche/valida-offerta", async (importOriginal) => ({
	modalitaPrezzoDaInput: (
		await importOriginal<typeof import("@/domain/anagrafiche/valida-offerta")>()
	).modalitaPrezzoDaInput,
	validaOfferta: mockValidaOfferta,
	normalizzaTariffaGiornaliera: mockNormalizzaTariffa,
}));

import { offertaPerId } from "@/lib/offerte";
import {
	creaOfferta,
	aggiornaOfferta,
} from "@/app/(back-office)/anagrafiche/clienti/[id]/offerte/actions";

describe("DAL offerte", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mockRichiediAlmenoUnPermessoApi.mockResolvedValue(undefined);
	});

	it("restituisce un'offerta per id con il cliente incluso", async () => {
		const offerta = {
			id: "off-1",
			codice: "OFF-001",
			descrizione: "Analisi",
			clienteId: "cli-1",
			tariffaGiornaliera: "650.00",
			giorniPrevisti: 10,
			attiva: true,
			createdAt: new Date(),
			updatedAt: new Date(),
			cliente: {
				id: "cli-1",
				ragioneSociale: "Cliente demo",
				attivo: true,
			},
		};
		mockOfferta.findUnique.mockResolvedValue(offerta);

		const result = await offertaPerId("off-1");

		expect(mockRichiediAlmenoUnPermessoApi).toHaveBeenCalledWith([
			"GESTIRE_OFFERTE",
			"GESTIRE_ABILITAZIONI",
		]);
		expect(mockOfferta.findUnique).toHaveBeenCalledWith({
			where: { id: "off-1" },
			include: { cliente: true },
		});
		expect(result).toEqual(offerta);
	});
});

describe("Server Actions offerte", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mockRichiediPermessoApi.mockResolvedValue(undefined);
		mockValidaOfferta.mockReturnValue({});
		mockNormalizzaTariffa.mockReturnValue({
			valore: "650.00",
			centesimi: BigInt(65000),
		});
		mockClientePerId.mockResolvedValue({
			id: "cli-1",
			ragioneSociale: "Cliente demo",
			stato: { tipo: "ATTIVO", numeroOfferte: 1 },
		});
		mockOfferta.create.mockResolvedValue(undefined);
		mockOfferta.update.mockResolvedValue(undefined);
		mockOfferta.findMany.mockResolvedValue([]);
		mockExecuteRaw.mockResolvedValue(0);
		mockTransaction.mockImplementation(
			async (fn: (tx: unknown) => Promise<unknown>) =>
				fn({ offerta: mockOfferta, $executeRaw: mockExecuteRaw }),
		);
	});

	function formNuovaOffertaProgressiva(codice: string): FormData {
		const formData = new FormData();
		formData.set("clienteId", "cli-1");
		formData.set("codice", codice);
		formData.set("descrizione", "Coaching");
		formData.set("tariffaGiornaliera", "650,00");
		formData.set("giorniPrevisti", "5");
		formData.set("gestioneTrasferta", "INCLUSA");
		return formData;
	}

	it("salva il codice progressivo libero così com'è, sotto lock", async () => {
		mockOfferta.findMany.mockResolvedValue([{ codice: "OFF-2026.975" }]);

		await creaOfferta({ errori: {} }, formNuovaOffertaProgressiva("off-2026.976"));

		expect(mockExecuteRaw).toHaveBeenCalledTimes(1);
		expect(mockOfferta.findMany).toHaveBeenCalledWith({
			where: { codice: { startsWith: "OFF-", mode: "insensitive" } },
			select: { codice: true },
		});
		expect(mockOfferta.create).toHaveBeenCalledWith({
			data: expect.objectContaining({ codice: "OFF-2026.976" }),
		});
		expect(mockRedirect).toHaveBeenCalledWith(
			"/anagrafiche/clienti/cli-1?esito=offerta-creata",
		);
	});

	it("se il numero è stato usato nel frattempo passa al successivo, conserva il testo e lo segnala", async () => {
		const annoInCorso = Number(
			new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Rome", year: "numeric" }).format(new Date()),
		);
		mockOfferta.findMany.mockResolvedValue([
			{ codice: "OFF-2026.975" },
			{ codice: "OFF-2026.976" },
		]);

		await creaOfferta({ errori: {} }, formNuovaOffertaProgressiva("OFF-2026.976-BIS"));

		const atteso = `OFF-${annoInCorso}.977-BIS`;
		expect(mockOfferta.create).toHaveBeenCalledWith({
			data: expect.objectContaining({ codice: atteso }),
		});
		expect(mockRedirect).toHaveBeenCalledWith(
			`/anagrafiche/clienti/cli-1?${new URLSearchParams({
				esito: "offerta-creata",
				codiceAssegnato: atteso,
				numeroOccupato: "976",
			})}`,
		);
	});

	it("con origine=offerte porta il codice assegnato nell'elenco", async () => {
		mockOfferta.findMany.mockResolvedValue([{ codice: "OFF-2026.976" }]);
		const formData = formNuovaOffertaProgressiva("OFF-2026.976");
		formData.set("origine", "offerte");

		await creaOfferta({ errori: {} }, formData);

		const url = String(mockRedirect.mock.calls[0][0]);
		expect(url.startsWith("/offerte?")).toBe(true);
		const parametri = new URL(url, "http://localhost").searchParams;
		expect(parametri.get("esito")).toBe("offerta-creata");
		expect(parametri.get("codiceAssegnato")).toMatch(/^OFF-\d{4}\.977$/);
		expect(parametri.get("numeroOccupato")).toBe("976");
	});

	it("i codici in altri formati non passano dalla transazione del progressivo", async () => {
		await creaOfferta({ errori: {} }, formNuovaOffertaProgressiva("TS-2026-01"));

		expect(mockTransaction).not.toHaveBeenCalled();
		expect(mockOfferta.create).toHaveBeenCalledWith({
			data: expect.objectContaining({ codice: "TS-2026-01" }),
		});
	});

	it("con dati invalidi non scrive a DB e restituisce gli errori", async () => {
		mockValidaOfferta.mockReturnValue({
			tariffaGiornaliera: "La tariffa giornaliera è obbligatoria",
		});

		const formData = new FormData();
		formData.set("clienteId", "cli-1");
		formData.set("codice", "OFF-001");

		const result = await creaOfferta({ errori: {} }, formData);

		expect(result.errori.tariffaGiornaliera).toBe(
			"La tariffa giornaliera è obbligatoria",
		);
		expect(mockOfferta.create).not.toHaveBeenCalled();
	});

	it("consente la creazione su un cliente senza offerte attive", async () => {
		mockClientePerId.mockResolvedValue({
			id: "cli-1",
			ragioneSociale: "Cliente demo",
			stato: { tipo: "NON_ATTIVO", numeroOfferte: 2 },
		});

		const formData = new FormData();
		formData.set("clienteId", "cli-1");
		formData.set("codice", "OFF-001");
		formData.set("descrizione", "Analisi");
		formData.set("tariffaGiornaliera", "650,00");
		formData.set("giorniPrevisti", "5");

		await creaOfferta({ errori: {} }, formData);

		expect(mockRichiediPermessoApi).toHaveBeenCalledWith("GESTIRE_OFFERTE");
		expect(mockOfferta.create).toHaveBeenCalledWith({
			data: expect.objectContaining({ clienteId: "cli-1", attiva: true }),
		});
	});

	it("traduce il P2002 in errore sul campo codice", async () => {
		const errore = new Error("duplicate") as Error & { code: string };
		errore.code = "P2002";
		mockOfferta.create.mockRejectedValue(errore);

		const formData = new FormData();
		formData.set("clienteId", "cli-1");
		formData.set("codice", "OFF-001");
		formData.set("descrizione", "Analisi");
		formData.set("tariffaGiornaliera", "650,00");
		formData.set("giorniPrevisti", "5");

		const result = await creaOfferta({ errori: {} }, formData);

		expect(result.errori.codice).toBe(
			"Esiste già un'offerta con questo codice per questo cliente",
		);
	});

	it("crea l'offerta e rivalida i path", async () => {
		const formData = new FormData();
		formData.set("clienteId", "cli-1");
		formData.set("codice", "OFF-001");
		formData.set("descrizione", "Analisi");
		formData.set("tariffaGiornaliera", "650,00");
		formData.set("giorniPrevisti", "5");
		formData.set("gestioneTrasferta", "INCLUSA");
		formData.set("importoTrasfertaForfettaria", "80,00");
		formData.set("numeroOrdine", " PO-2026/0042 ");
		formData.set("accountAgileReloaded", "Stefano Marello");
		formData.set("note", "Rinnovo previsto a settembre\nReferente HR");

		await creaOfferta({ errori: {} }, formData);

		expect(mockOfferta.create).toHaveBeenCalledWith({
			data: {
				clienteId: "cli-1",
				codice: "OFF-001",
				descrizione: "Analisi",
				modalitaPrezzo: "A_GIORNATA",
				tariffaGiornaliera: "650.00",
				importoACorpo: null,
				giorniPrevisti: 5,
				gestioneTrasferta: "INCLUSA",
				importoTrasfertaForfettaria: null,
				numeroOrdine: "PO-2026/0042",
				accountAgileReloaded: "Stefano Marello",
				note: "Rinnovo previsto a settembre\nReferente HR",
				attiva: true,
			},
		});
		expect(mockRevalidatePath).toHaveBeenCalledWith("/anagrafiche/clienti");
		expect(mockRevalidatePath).toHaveBeenCalledWith(
			"/anagrafiche/clienti/cli-1",
		);
		expect(mockRedirect).toHaveBeenCalledWith(
			"/anagrafiche/clienti/cli-1?esito=offerta-creata",
		);
	});

	it("aggiorna l'offerta e rivalida i path", async () => {
		const formData = new FormData();
		formData.set("id", "off-1");
		formData.set("clienteId", "cli-1");
		formData.set("codice", "OFF-002");
		formData.set("descrizione", "Delivery");
		formData.set("tariffaGiornaliera", "700,00");
		formData.set("giorniPrevisti", "8");
		formData.set("gestioneTrasferta", "FORFETTARIA");
		formData.set("importoTrasfertaForfettaria", "80,00");
		mockNormalizzaTariffa.mockImplementation((valore: string) => ({
			valore: valore.replace(",", "."),
		}));

		await aggiornaOfferta({ errori: {} }, formData);

		expect(mockOfferta.update).toHaveBeenCalledWith({
			where: { id: "off-1" },
			data: {
				codice: "OFF-002",
				descrizione: "Delivery",
				modalitaPrezzo: "A_GIORNATA",
				tariffaGiornaliera: "700.00",
				importoACorpo: null,
				giorniPrevisti: 8,
				gestioneTrasferta: "FORFETTARIA",
				importoTrasfertaForfettaria: "80.00",
				numeroOrdine: null,
				accountAgileReloaded: null,
				note: null,
			},
		});
		expect(mockRedirect).toHaveBeenCalledWith(
			"/anagrafiche/clienti/cli-1?esito=offerta-salvata",
		);
	});

	it("a corpo salva l'importo e calcola la tariffa al centesimo, ignorando quella inviata", async () => {
		const formData = new FormData();
		formData.set("clienteId", "cli-1");
		formData.set("codice", "OFF-003");
		formData.set("modalitaPrezzo", "A_CORPO");
		formData.set("importoACorpo", "10000,00");
		formData.set("tariffaGiornaliera", "1,00");
		formData.set("giorniPrevisti", "15");
		formData.set("gestioneTrasferta", "INCLUSA");

		await creaOfferta({ errori: {} }, formData);

		expect(mockOfferta.create).toHaveBeenCalledWith({
			data: expect.objectContaining({
				modalitaPrezzo: "A_CORPO",
				importoACorpo: "10000.00",
				tariffaGiornaliera: "666.67",
				giorniPrevisti: 15,
			}),
		});
	});

	it("a corpo senza giorni salva l'importo e lascia vuota la tariffa", async () => {
		const formData = new FormData();
		formData.set("id", "off-1");
		formData.set("clienteId", "cli-1");
		formData.set("codice", "OFF-003");
		formData.set("modalitaPrezzo", "A_CORPO");
		formData.set("importoACorpo", "10000");
		formData.set("giorniPrevisti", "");
		formData.set("gestioneTrasferta", "INCLUSA");

		await aggiornaOfferta({ errori: {} }, formData);

		expect(mockOfferta.update).toHaveBeenCalledWith({
			where: { id: "off-1" },
			data: expect.objectContaining({
				modalitaPrezzo: "A_CORPO",
				importoACorpo: "10000.00",
				tariffaGiornaliera: null,
				giorniPrevisti: null,
			}),
		});
	});

	it("a giornata azzera l'importo a corpo eventualmente inviato", async () => {
		const formData = new FormData();
		formData.set("id", "off-1");
		formData.set("clienteId", "cli-1");
		formData.set("codice", "OFF-003");
		formData.set("modalitaPrezzo", "A_GIORNATA");
		formData.set("importoACorpo", "10000,00");
		formData.set("tariffaGiornaliera", "650,00");
		formData.set("giorniPrevisti", "15");
		formData.set("gestioneTrasferta", "INCLUSA");

		await aggiornaOfferta({ errori: {} }, formData);

		expect(mockOfferta.update).toHaveBeenCalledWith({
			where: { id: "off-1" },
			data: expect.objectContaining({
				modalitaPrezzo: "A_GIORNATA",
				importoACorpo: null,
				tariffaGiornaliera: "650.00",
			}),
		});
	});

	it("traduce il P2002 anche in aggiornamento", async () => {
		const errore = new Error("duplicate") as Error & { code: string };
		errore.code = "P2002";
		mockOfferta.update.mockRejectedValue(errore);

		const formData = new FormData();
		formData.set("id", "off-1");
		formData.set("clienteId", "cli-1");
		formData.set("codice", "OFF-002");
		formData.set("descrizione", "Delivery");
		formData.set("tariffaGiornaliera", "700,00");
		formData.set("giorniPrevisti", "8");

		const result = await aggiornaOfferta({ errori: {} }, formData);

		expect(result.errori.codice).toBe(
			"Esiste già un'offerta con questo codice per questo cliente",
		);
	});

	it("con origine=offerte la creazione rivalida /offerte e vi redirige", async () => {
		// In produzione redirect() interrompe l'esecuzione lanciando; lo simuliamo
		// per verificare che il codice non "cada" anche nel redirect al dettaglio
		// cliente quando origine=offerte.
		mockRedirect.mockImplementationOnce(() => {
			throw new Error("NEXT_REDIRECT");
		});

		const formData = new FormData();
		formData.set("clienteId", "cli-1");
		formData.set("codice", "OFF-001");
		formData.set("descrizione", "Analisi");
		formData.set("tariffaGiornaliera", "650,00");
		formData.set("giorniPrevisti", "5");
		formData.set("origine", "offerte");

		await expect(creaOfferta({ errori: {} }, formData)).rejects.toThrow(
			"NEXT_REDIRECT",
		);

		expect(mockOfferta.create).toHaveBeenCalled();
		expect(mockRevalidatePath).toHaveBeenCalledWith("/offerte");
		expect(mockRedirect).toHaveBeenCalledWith(
			"/offerte?esito=offerta-creata",
		);
	});

	it("con origine=offerte l'aggiornamento rivalida /offerte e vi redirige", async () => {
		mockRedirect.mockImplementationOnce(() => {
			throw new Error("NEXT_REDIRECT");
		});

		const formData = new FormData();
		formData.set("id", "off-1");
		formData.set("clienteId", "cli-1");
		formData.set("codice", "OFF-002");
		formData.set("descrizione", "Delivery");
		formData.set("tariffaGiornaliera", "700,00");
		formData.set("giorniPrevisti", "8");
		formData.set("origine", "offerte");

		await expect(aggiornaOfferta({ errori: {} }, formData)).rejects.toThrow(
			"NEXT_REDIRECT",
		);

		expect(mockOfferta.update).toHaveBeenCalled();
		expect(mockRevalidatePath).toHaveBeenCalledWith("/offerte");
		expect(mockRedirect).toHaveBeenCalledWith(
			"/offerte?esito=offerta-salvata",
		);
		expect(mockRedirect).toHaveBeenCalledTimes(1);
	});

	it("senza origine la creazione redirige al dettaglio cliente e non rivalida /offerte", async () => {
		const formData = new FormData();
		formData.set("clienteId", "cli-1");
		formData.set("codice", "OFF-001");
		formData.set("descrizione", "Analisi");
		formData.set("tariffaGiornaliera", "650,00");
		formData.set("giorniPrevisti", "5");

		await creaOfferta({ errori: {} }, formData);

		expect(mockRedirect).toHaveBeenCalledWith(
			"/anagrafiche/clienti/cli-1?esito=offerta-creata",
		);
		expect(mockRevalidatePath).not.toHaveBeenCalledWith("/offerte");
	});

	it("senza origine l'aggiornamento redirige al dettaglio cliente e non rivalida /offerte", async () => {
		const formData = new FormData();
		formData.set("id", "off-1");
		formData.set("clienteId", "cli-1");
		formData.set("codice", "OFF-002");
		formData.set("descrizione", "Delivery");
		formData.set("tariffaGiornaliera", "700,00");
		formData.set("giorniPrevisti", "8");

		await aggiornaOfferta({ errori: {} }, formData);

		expect(mockRedirect).toHaveBeenCalledWith(
			"/anagrafiche/clienti/cli-1?esito=offerta-salvata",
		);
		expect(mockRevalidatePath).not.toHaveBeenCalledWith("/offerte");
	});

	it("applica la guardia di permesso su DAL e actions", async () => {
		mockRichiediAlmenoUnPermessoApi.mockRejectedValue(new Error("Accesso negato"));
		mockRichiediPermessoApi.mockRejectedValue(new Error("Accesso negato"));

		await expect(offertaPerId("off-1")).rejects.toThrow("Accesso negato");

		const formData = new FormData();
		formData.set("clienteId", "cli-1");

		await expect(creaOfferta({ errori: {} }, formData)).rejects.toThrow(
			"Accesso negato",
		);
		expect(mockOfferta.create).not.toHaveBeenCalled();
	});
});
