import type { Page } from "@playwright/test";

import {
	attendiOfferteCaricate,
	labelOffertaTest,
} from "./demo__inserimento-righe-attivita.helpers";
import { accediComeAdmin, accediComeCollaboratore } from "./support/auth";
import {
	apriCategoriaImpostazioni,
	apriImpostazioni,
	modaleImpostazioni,
	voceCategoriaImpostazioni,
} from "./support/menu-account";
import { dataNelMese, meseRiservato } from "./support/date";
import { test, expect } from "./support/fixtures";
import { attendiRigheConfermate } from "./support/giornata";

/**
 * Proposta automatica delle ore dal calendario Google (EP-001).
 *
 * Google Calendar e Jev sono simulati dal server in E2E_TEST_MODE:
 * - `/api/e2e-test/calendario-google` collega al collaboratore un calendario
 *   con gli eventi forniti (formato Calendar API v3) o un calendario in errore;
 * - l'analisi di Jev, solo tra le offerte abilitate, precompila le offerte
 *   attive il cui codice o cliente è citato in titolo o descrizione, o il cui
 *   cliente è riconoscibile da un dominio esterno degli invitati; la sola
 *   descrizione dell'offerta non basta, e i titoli con pranzo, palestra,
 *   medico, dentista o personale sono non lavorativi.
 */

const MESE = meseRiservato("INC-CALENDARIO-GOOGLE");

type EventoSimulato = {
	id: string;
	summary: string;
	eventType?: string;
	start: { dateTime?: string; date?: string };
	end: { dateTime?: string; date?: string };
	attendees?: { email?: string; self?: boolean; responseStatus?: string }[];
};

/** Evento di `durataMinuti` che inizia alle `oraUtc` del giorno indicato. */
function eventoDelGiorno(
	data: string,
	id: string,
	summary: string,
	oraUtc: string,
	durataMinuti: number,
): EventoSimulato {
	const inizio = new Date(`${data}T${oraUtc}:00Z`);
	const fine = new Date(inizio.getTime() + durataMinuti * 60000);
	return {
		id,
		summary,
		start: { dateTime: inizio.toISOString() },
		end: { dateTime: fine.toISOString() },
	};
}

async function collegaCalendarioSimulato(
	page: Page,
	email: string,
	contenuto: { eventi?: EventoSimulato[]; errore?: boolean },
): Promise<void> {
	const risposta = await page.request.post("/api/e2e-test/calendario-google", {
		data: { email, ...contenuto },
	});
	expect(risposta.ok()).toBe(true);
}

/**
 * Proposta di un impegno. Il titolo è il valore del campo descrizione, non un
 * testo: la proposta si riconosce dal nome accessibile, che resta quello
 * dell'impegno anche dopo aver riscritto la descrizione.
 */
function proposta(page: Page, titolo: string) {
	return page.getByRole("listitem", { name: `Proposta ${titolo}`, includeHidden: true });
}

/** Campo della descrizione di una proposta, precompilato con il titolo dell'impegno. */
function campoDescrizione(page: Page, titolo: string) {
	return proposta(page, titolo).getByRole("textbox", { name: /^Descrizione dell'attività per / });
}

/** Campo delle ore di una proposta confermabile. */
function campoOre(page: Page, titolo: string) {
	return proposta(page, titolo).getByRole("textbox", { name: /^Ore da registrare per / });
}

/** Sezione delle proposte: un avviso in evidenza solo quando ce ne sono. */
function sezioneProposte(page: Page) {
	return page.getByRole("region", { name: /propost[ae] dal calendario$/i });
}

/** Titolo dell'avviso, con il numero delle proposte ancora da gestire. */
function titoloProposte(page: Page, numero: number) {
	return page.getByRole("heading", {
		name: numero === 1 ? "1 proposta dal calendario" : `${numero} proposte dal calendario`,
		exact: true,
	});
}

function pulsantePannelloProposte(page: Page) {
	return page.getByRole("button", { name: /^(Mostra|Nascondi) proposte$/ });
}

/** Apre il pannello delle proposte, chiuso all'apertura della giornata. */
async function apriProposte(page: Page, numeroAtteso: number): Promise<void> {
	await expect(titoloProposte(page, numeroAtteso)).toBeVisible();
	await expect(sezioneProposte(page)).toHaveAttribute("data-in-evidenza", "true");
	const pulsante = pulsantePannelloProposte(page);
	await expect(pulsante).toHaveAccessibleName("Mostra proposte");
	await expect(pulsante).toHaveAttribute("aria-expanded", "false");
	await pulsante.click();
	await expect(pulsante).toHaveAttribute("aria-expanded", "true");
	await expect(pulsante).toHaveAccessibleName("Nascondi proposte");
}

/** Riquadro del connettore Google Calendar nella sezione Connettori delle Impostazioni. */
function connettoreCalendario(page: Page) {
	return page.getByRole("group", { name: "Calendario Google", exact: true });
}

/** Indicatore discreto dello stato del collegamento nella pagina attività. */
function indicatoreCalendario(page: Page) {
	return page.getByRole("link", { name: /^Google Calendar (non )?collegato$/ });
}

test.describe("Google Calendar nelle Impostazioni", () => {
	test("il collaboratore collega e scollega il proprio calendario dalle Impostazioni", async ({
		page,
		factory,
	}) => {
		const collaboratore = await factory.createCollaboratore();
		await accediComeCollaboratore(page, collaboratore.utente.email);
		await apriImpostazioni(page);
		await apriCategoriaImpostazioni(page, "Connettori");
		await expect(connettoreCalendario(page)).toContainText("Calendario Google non collegato");
		await connettoreCalendario(page).getByRole("link", { name: "Collega Google Calendar" }).click();
		await page.waitForURL("**/e2e-test/consenso-calendario**");
		await expect(
			page.getByRole("radio", { name: `${collaboratore.utente.email} (account di accesso)` }),
		).toBeChecked();
		await page.getByRole("button", { name: "Autorizza" }).click();

		// Il ritorno dal consenso riapre la modale sulle attività; i parametri escono dall'URL.
		await page.waitForURL("**/attivita");
		await expect(voceCategoriaImpostazioni(page, "Connettori")).toHaveAttribute("aria-current", "true");
		await expect(page.getByText("Calendario Google collegato", { exact: true })).toBeVisible();

		await connettoreCalendario(page).getByRole("button", { name: "Scollega" }).click();
		await expect(page.getByText("Calendario Google non collegato")).toBeVisible();
		await expect(
			connettoreCalendario(page).getByRole("link", { name: "Collega Google Calendar" }),
		).toBeVisible();
	});

	test("un consenso negato torna alle Impostazioni con il calendario non collegato e un messaggio", async ({
		page,
		factory,
	}) => {
		const collaboratore = await factory.createCollaboratore();
		await accediComeCollaboratore(page, collaboratore.utente.email);
		await page.goto("/impostazioni/connettori");

		await page.getByRole("link", { name: "Collega Google Calendar" }).click();
		await page.waitForURL("**/e2e-test/consenso-calendario**");
		await page.getByRole("link", { name: "Nega il consenso" }).click();

		// Il ritorno dal consenso riapre la modale sulle attività; i parametri escono dall'URL.
		await page.waitForURL("**/attivita");
		await expect(voceCategoriaImpostazioni(page, "Connettori")).toHaveAttribute("aria-current", "true");
		await expect(
			page.getByRole("alert").filter({ hasText: "Collegamento non completato" }),
		).toBeVisible();
		await expect(page.getByText("Calendario Google non collegato")).toBeVisible();
	});

	test("ogni collaboratore vede solo il proprio collegamento", async ({
		page,
		browser,
		factory,
	}) => {
		const collegato = await factory.createCollaboratore();
		const altro = await factory.createCollaboratore();
		await collegaCalendarioSimulato(page, collegato.utente.email, { eventi: [] });

		await accediComeCollaboratore(page, collegato.utente.email);
		await page.goto("/impostazioni/connettori");
		await expect(page.getByText("Calendario Google collegato", { exact: true })).toBeVisible();

		const altroContesto = await browser.newContext();
		const altraPagina = await altroContesto.newPage();
		try {
			await accediComeCollaboratore(altraPagina, altro.utente.email);
			await altraPagina.goto("/impostazioni/connettori");
			await expect(altraPagina.getByText("Calendario Google non collegato")).toBeVisible();
		} finally {
			await altroContesto.close();
		}
	});

	test("senza profilo collaboratore il connettore non è disponibile e non offre azioni", async ({
		page,
		factory,
	}) => {
		const amministratore = await factory.createUtente({ ruolo: "AMMINISTRATORE" });
		await accediComeAdmin(page, amministratore.email);
		await page.goto("/impostazioni/connettori");

		await expect(connettoreCalendario(page)).toContainText("Calendario Google non disponibile");
		await expect(connettoreCalendario(page).getByRole("link")).toHaveCount(0);
		await expect(connettoreCalendario(page).getByRole("button")).toHaveCount(0);
	});
});

test.describe("Verifica dell'account Google al collegamento", () => {
	test("un account Google diverso da quello di accesso non viene collegato", async ({
		page,
		factory,
	}) => {
		const collaboratore = await factory.createCollaboratore();
		await accediComeCollaboratore(page, collaboratore.utente.email);
		await page.goto("/impostazioni/connettori");

		// Nel consenso simulato si sceglie di autorizzare un altro account.
		await page.getByRole("link", { name: "Collega Google Calendar" }).click();
		await page.waitForURL("**/e2e-test/consenso-calendario**");
		await page.getByRole("radio", { name: "Un altro account" }).check();
		await page
			.getByRole("textbox", { name: "Email dell'altro account" })
			.fill("altro-account@esempio.test");
		await page.getByRole("button", { name: "Autorizza" }).click();

		// Il ritorno dal consenso riapre la modale sulle attività; i parametri escono dall'URL.
		await page.waitForURL("**/attivita");
		await expect(voceCategoriaImpostazioni(page, "Connettori")).toHaveAttribute("aria-current", "true");
		await expect(
			page.getByRole("alert").filter({ hasText: "account Google diverso" }),
		).toContainText(collaboratore.utente.email);
		await expect(page.getByText("Calendario Google non collegato")).toBeVisible();
	});
});

test.describe("Indicatore discreto nella pagina attività", () => {
	test("mostra solo lo stato del collegamento e porta alle Impostazioni", async ({
		page,
		factory,
	}) => {
		const collaboratore = await factory.createCollaboratore();
		await collegaCalendarioSimulato(page, collaboratore.utente.email, { eventi: [] });
		await accediComeCollaboratore(page, collaboratore.utente.email);

		await expect(indicatoreCalendario(page)).toHaveAccessibleName("Google Calendar collegato");
		await expect(page.getByRole("link", { name: "Collega Google Calendar" })).toHaveCount(0);
		await expect(page.getByRole("button", { name: "Scollega" })).toHaveCount(0);
		await expect(page.getByRole("group", { name: "Calendario Google" })).toHaveCount(0);

		await indicatoreCalendario(page).click();
		await expect(modaleImpostazioni(page)).toBeVisible();
		await expect(voceCategoriaImpostazioni(page, "Connettori")).toHaveAttribute("aria-current", "true");
		await connettoreCalendario(page).getByRole("button", { name: "Scollega" }).click();
		await expect(page.getByText("Calendario Google non collegato")).toBeVisible();

		await page.keyboard.press("Escape");
		await expect(modaleImpostazioni(page)).toHaveCount(0);
		await expect(indicatoreCalendario(page)).toHaveAccessibleName("Google Calendar non collegato");
		await expect(page.getByRole("link", { name: "Collega Google Calendar" })).toHaveCount(0);
		await expect(indicatoreCalendario(page)).toHaveAttribute("href", "/impostazioni/connettori");
	});

	test("sta in fondo alla barra del mese, con pallino di stato e tooltip immediato", async ({ page, factory }) => {
		const collaboratore = await factory.createCollaboratore();
		await accediComeCollaboratore(page, collaboratore.utente.email);
		const pallino = page.getByTestId("stato-calendario");
		const tooltip = page.getByText("Google Calendar non collegato", { exact: true });

		for (const vista of ["calendario", "elenco"]) {
			await page.goto(vista === "elenco" ? "/attivita?vista=elenco" : "/attivita");
			const meseCorrente = page.getByRole("main").getByRole("link", { name: "Mese corrente" }).or(page.getByRole("main").getByRole("button", { name: "Mese corrente" }));
			const barra = (await meseCorrente.boundingBox())!;
			const indicatore = (await indicatoreCalendario(page).boundingBox())!;
			// Stessa riga della barra del mese, all'estremità destra.
			expect(Math.abs(indicatore.y + indicatore.height / 2 - (barra.y + barra.height / 2))).toBeLessThanOrEqual(2);
			const interruttoreVista = (await page.getByRole("navigation", { name: "Vista delle attività" }).boundingBox())!;
			expect(indicatore.x).toBeGreaterThanOrEqual(interruttoreVista.x + interruttoreVista.width);
			await expect(pallino).toHaveAttribute("data-collegato", "false");

			// Dopo il cambio di vista il mouse è ancora sopra l'icona: lo si allontana.
			await page.mouse.move(0, 0);
			await expect(tooltip).toBeHidden();
			await indicatoreCalendario(page).hover();
			await expect(tooltip).toBeVisible();
		}

		await collegaCalendarioSimulato(page, collaboratore.utente.email, { eventi: [] });
		await page.goto("/attivita");
		await expect(pallino).toHaveAttribute("data-collegato", "true");
		await indicatoreCalendario(page).hover();
		await expect(page.getByText("Google Calendar collegato", { exact: true })).toBeVisible();
	});

	test("gli esiti del consenso non compaiono più nella pagina attività", async ({ page, factory }) => {
		const collaboratore = await factory.createCollaboratore();
		await accediComeCollaboratore(page, collaboratore.utente.email);

		for (const esito of ["negato", "account-diverso"]) {
			await page.goto(`/attivita?calendario=${esito}`);
			await expect(indicatoreCalendario(page)).toBeVisible();
			await expect(page.getByRole("alert").filter({ hasText: "Collegamento non completato" })).toHaveCount(0);
		}
	});
});

test.describe("US-002/US-003 Proposte dagli impegni del calendario", () => {
	test("propone solo gli impegni validi del giorno, associati a cliente e offerta quando riconosciuti", async ({
		page,
		factory,
	}) => {
		const data = dataNelMese(MESE, 10);
		const collaboratore = await factory.createCollaboratore();
		const abilitata = await factory.createClienteConOfferta();
		const nonAbilitata = await factory.createClienteConOfferta();
		await factory.createAbilitazioneOfferta({
			collaboratore,
			offerta: abilitata.offerta,
		});

		await collegaCalendarioSimulato(page, collaboratore.utente.email, {
			eventi: [
				eventoDelGiorno(data, "ev-riunione", `Riunione ${abilitata.offerta.codice}`, "07:00", 90),
				eventoDelGiorno(data, "ev-workshop", "Workshop interno", "12:00", 180),
				eventoDelGiorno(data, "ev-altrui", `Call ${nonAbilitata.offerta.codice}`, "16:00", 60),
				{
					id: "ev-intera-giornata",
					summary: "Ferie",
					start: { date: data },
					end: { date: data },
				},
				{
					...eventoDelGiorno(data, "ev-rifiutato", "Evento rifiutato", "09:00", 60),
					attendees: [{ self: true, responseStatus: "declined" }],
				},
				{
					...eventoDelGiorno(data, "ev-fuori-sede", "Fuori sede", "10:00", 120),
					eventType: "outOfOffice",
				},
				eventoDelGiorno(data, "ev-pranzo", "Pranzo con la famiglia", "11:00", 60),
			],
		});

		await accediComeCollaboratore(page, collaboratore.utente.email);
		await page.goto(`/attivita/${data}?mese=${MESE}`);

		await apriProposte(page, 3);
		await expect(page.getByTestId("proposta-calendario")).toHaveCount(3);
		await expect(page.getByText("Ferie")).toHaveCount(0);
		await expect(page.getByText("Evento rifiutato")).toHaveCount(0);
		// «Fuori sede» e impegni palesemente non lavorativi non sono proposti.
		await expect(proposta(page, "Fuori sede")).toHaveCount(0);
		await expect(proposta(page, "Pranzo")).toHaveCount(0);

		const riunione = proposta(page, "Riunione");
		await expect(campoOre(page, "Riunione")).toHaveValue("1,5");
		await expect(riunione).toContainText(abilitata.cliente.ragioneSociale);
		await expect(riunione).toContainText(labelOffertaTest(abilitata));

		const workshop = proposta(page, "Workshop interno");
		await expect(campoOre(page, "Workshop interno")).toHaveValue("3");
		await expect(workshop).toContainText("Cliente e offerta da scegliere");

		// Un'offerta non abilitata per il collaboratore non è mai proposta.
		const altrui = proposta(page, "Call");
		await expect(altrui).toContainText("Cliente e offerta da scegliere");
		await expect(altrui).not.toContainText(nonAbilitata.cliente.ragioneSociale);
	});

	test("senza calendario collegato la giornata resta quella di sempre", async ({
		page,
		factory,
	}) => {
		const data = dataNelMese(MESE, 11);
		const collaboratore = await factory.createCollaboratore();
		await accediComeCollaboratore(page, collaboratore.utente.email);
		await page.goto(`/attivita/${data}?mese=${MESE}`);

		await expect(page.getByRole("heading", { name: "Nuova riga attività" })).toBeVisible();
		await expect(sezioneProposte(page)).toHaveCount(0);
	});

	test("un calendario illeggibile mostra l'avviso e lascia disponibile l'inserimento manuale", async ({
		page,
		factory,
	}) => {
		const data = dataNelMese(MESE, 12);
		const collaboratore = await factory.createCollaboratore();
		await collegaCalendarioSimulato(page, collaboratore.utente.email, { errore: true });

		await accediComeCollaboratore(page, collaboratore.utente.email);
		await page.goto(`/attivita/${data}?mese=${MESE}`);

		await expect(
			page.getByRole("alert").filter({
				hasText: "Impossibile leggere il calendario, prova a ricollegarlo",
			}),
		).toBeVisible();
		await expect(page.getByRole("link", { name: "ricollegarlo" })).toHaveAttribute(
			"href",
			"/api/calendario-google/collega",
		);
		await expect(page.getByRole("heading", { name: "Nuova riga attività" })).toBeVisible();
		await expect(page.getByRole("button", { name: "Aggiungi riga" })).toBeVisible();
	});
});

test.describe("US-004 Conferma, modifica o rifiuto delle proposte", () => {
	test("conferma, modifica e rifiuta le proposte, aggiunge una riga a mano e non ritrova proposte residue", async ({
		page,
		factory,
	}) => {
		const data = dataNelMese(MESE, 15);
		const collaboratore = await factory.createCollaboratore();
		const clienteConOfferta = await factory.createClienteConOfferta();
		await factory.createAbilitazioneOfferta({
			collaboratore,
			offerta: clienteConOfferta.offerta,
		});
		const codice = clienteConOfferta.offerta.codice;

		await collegaCalendarioSimulato(page, collaboratore.utente.email, {
			eventi: [
				eventoDelGiorno(data, "ev-kickoff", `Kickoff ${codice}`, "07:00", 60),
				eventoDelGiorno(data, "ev-workshop", `Workshop ${codice}`, "09:00", 180),
				eventoDelGiorno(data, "ev-allineamento", "Allineamento interno", "11:00", 60),
			],
		});

		await accediComeCollaboratore(page, collaboratore.utente.email);
		await page.goto(`/attivita/${data}?mese=${MESE}`);
		await apriProposte(page, 3);
		await expect(page.getByTestId("proposta-calendario")).toHaveCount(3);
		const righe = page.getByTestId("activity-row");

		// Conferma: la proposta diventa riga e sparisce dalle proposte.
		await proposta(page, "Kickoff").getByRole("button", { name: "Conferma" }).click();
		await expect(righe.filter({ hasText: `Kickoff ${codice}` })).toContainText("1 h");
		await expect(proposta(page, "Kickoff")).toHaveCount(0);

		// Modifica: form precompilato, ore cambiate prima del salvataggio.
		await proposta(page, "Workshop").getByRole("button", { name: "Modifica" }).click();
		await expect(
			page.getByRole("heading", { name: "Nuova riga dalla proposta del calendario" }),
		).toBeVisible();
		await expect(page.locator("#cliente")).toHaveValue(clienteConOfferta.cliente.id);
		await attendiOfferteCaricate(page.locator("#offerta"));
		await expect(page.locator("#offerta")).toHaveValue(clienteConOfferta.offerta.id);
		await expect(page.locator("#ore")).toHaveValue("3");
		await expect(page.locator("#nota")).toHaveValue(`Workshop ${codice}`);
		await page.locator("#ore").fill("2,5");
		await page.getByRole("button", { name: "Aggiungi riga" }).click();
		await expect(righe.filter({ hasText: `Workshop ${codice}` })).toContainText("2,5 h");
		await expect(proposta(page, "Workshop")).toHaveCount(0);

		// Rifiuta: nessuna riga creata.
		await proposta(page, "Allineamento interno").getByRole("button", { name: "Rifiuta" }).click();
		await expect(proposta(page, "Allineamento interno")).toHaveCount(0);
		await expect(page.getByText("Nessun impegno da proporre per questa giornata.")).toBeVisible();
		// Senza proposte la sezione torna discreta: nessun avviso, nessun pulsante.
		await expect(sezioneProposte(page)).toHaveAttribute("data-in-evidenza", "false");
		await expect(pulsantePannelloProposte(page)).toHaveCount(0);

		// L'inserimento manuale resta disponibile accanto alle proposte.
		const notaManuale = `Riga manuale ${codice}`;
		await page.locator("#cliente").selectOption(clienteConOfferta.cliente.id);
		await attendiOfferteCaricate(page.locator("#offerta"));
		await page.locator("#offerta").selectOption(clienteConOfferta.offerta.id);
		await page.locator("#ore").fill("1");
		await page.locator("#nota").fill(notaManuale);
		await page.getByRole("button", { name: "Aggiungi riga" }).click();
		await expect(righe.filter({ hasText: notaManuale })).toBeVisible();
		await attendiRigheConfermate(page);

		// Riaprendo la giornata: tre righe salvate, nessuna proposta residua.
		await page.reload();
		await expect(righe).toHaveCount(3);
		await expect(page.getByText("Nessun impegno da proporre per questa giornata.")).toBeVisible();
		await expect(page.getByTestId("proposta-calendario")).toHaveCount(0);
		// Ore totali e ore fatturabili: tutte le righe sono fatturabili.
		await expect(page.getByText("4,5 h", { exact: true })).toHaveCount(2);
	});
});

test.describe("Proposte conservate dopo una scrittura", () => {
	test("dopo un cambio giorno, «Aggiungi riga» lascia il pannello aperto e non rilegge il calendario", async ({
		page,
		factory,
	}) => {
		const giornoDiPartenza = dataNelMese(MESE, 24);
		const data = dataNelMese(MESE, 25);
		const collaboratore = await factory.createCollaboratore();
		const clienteConOfferta = await factory.createClienteConOfferta();
		await factory.createAbilitazioneOfferta({
			collaboratore,
			offerta: clienteConOfferta.offerta,
		});
		const codice = clienteConOfferta.offerta.codice;

		await collegaCalendarioSimulato(page, collaboratore.utente.email, {
			eventi: [
				eventoDelGiorno(data, "ev-kickoff", `Kickoff ${codice}`, "07:00", 60),
				eventoDelGiorno(data, "ev-workshop", `Workshop ${codice}`, "09:00", 180),
				eventoDelGiorno(data, "ev-allineamento", "Allineamento interno", "11:00", 60),
			],
		});

		// Ogni lettura delle proposte del giorno costa una richiesta a Jev per impegno.
		let lettureDelGiorno = 0;
		page.on("request", (richiesta) => {
			if (richiesta.url().includes(`/api/attivita/proposte-calendario?data=${data}`)) {
				lettureDelGiorno += 1;
			}
		});

		await accediComeCollaboratore(page, collaboratore.utente.email);
		await page.goto(`/attivita/${giornoDiPartenza}?mese=${MESE}`);
		await expect(page.getByText("Nessun impegno da proporre per questa giornata.")).toBeVisible();

		// Cambio giorno dalla freccia: è il caso in cui la prima scrittura rimonta la giornata.
		await page.getByRole("button", { name: "Giorno successivo" }).click();
		await expect(page).toHaveURL(new RegExp(`/attivita/${data}`));
		await apriProposte(page, 3);

		await proposta(page, "Workshop").getByRole("button", { name: "Modifica" }).click();
		await attendiOfferteCaricate(page.locator("#offerta"));
		await page.getByRole("button", { name: "Aggiungi riga" }).click();
		await expect(
			page.getByTestId("activity-row").filter({ hasText: `Workshop ${codice}` }),
		).toBeVisible();
		await attendiRigheConfermate(page);

		// Il pannello resta aperto sulle proposte rimaste, senza una nuova lettura.
		await expect(titoloProposte(page, 2)).toBeVisible();
		await expect(pulsantePannelloProposte(page)).toHaveAttribute("aria-expanded", "true");
		await expect(proposta(page, "Kickoff")).toBeVisible();
		await expect(proposta(page, "Workshop")).toHaveCount(0);
		expect(lettureDelGiorno).toBe(1);

		// «Conferma» passa dalla stessa scrittura: stesso esito.
		await proposta(page, "Kickoff").getByRole("button", { name: "Conferma" }).click();
		await expect(
			page.getByTestId("activity-row").filter({ hasText: `Kickoff ${codice}` }),
		).toBeVisible();
		await expect(titoloProposte(page, 1)).toBeVisible();
		await expect(pulsantePannelloProposte(page)).toHaveAttribute("aria-expanded", "true");
		await expect(proposta(page, "Allineamento interno")).toBeVisible();
		expect(lettureDelGiorno).toBe(1);
	});
});

test.describe("Incremento: suggerimenti a confidenza alta e pannello chiuso", () => {
	test("suggerisce cliente e offerta dai domini dei partecipanti solo a confidenza alta", async ({
		page,
		factory,
	}) => {
		const data = dataNelMese(MESE, 18);
		const collaboratore = await factory.createCollaboratore();
		const pippo = await factory.createClienteConOfferta();
		await factory.createAbilitazioneOfferta({ collaboratore, offerta: pippo.offerta });
		// Dominio ricavato dalla ragione sociale, come «pippo.com» per «Pippo».
		const dominioCliente = `${pippo.cliente.ragioneSociale.toLowerCase().replace(/[^a-z0-9]/g, "")}.example`;

		await collegaCalendarioSimulato(page, collaboratore.utente.email, {
			eventi: [
				{
					...eventoDelGiorno(data, "ev-sync", "Sync settimanale", "07:00", 60),
					attendees: [
						{ email: collaboratore.utente.email, self: true, responseStatus: "accepted" },
						{ email: `referente@${dominioCliente}`, responseStatus: "accepted" },
					],
				},
				// Cita solo la descrizione dell'offerta: confidenza bassa.
				eventoDelGiorno(data, "ev-ambiguo", `Lavoro su ${pippo.offerta.descrizione}`, "09:00", 60),
			],
		});

		await accediComeCollaboratore(page, collaboratore.utente.email);
		await page.goto(`/attivita/${data}?mese=${MESE}`);
		// L'avviso dice quante proposte sono pronte e quante da completare.
		await expect(page.getByTestId("sintesi-proposte")).toHaveText(
			"1 pronta da confermare · 1 da completare",
		);
		await apriProposte(page, 2);

		const sync = proposta(page, "Sync settimanale");
		await expect(sync).toContainText(pippo.cliente.ragioneSociale);
		await expect(sync).toContainText(labelOffertaTest(pippo));
		// Niente chip: un segno accanto all'orario distingue le proposte pronte.
		const segnoRiconosciuta = { name: "Cliente e offerta riconosciuti dall'AI" };
		await expect(sync).toHaveAttribute("data-pronta", "true");
		await expect(sync.getByRole("img", segnoRiconosciuta)).toBeVisible();
		await expect(sync).not.toContainText("Suggerito dall'AI");
		await expect(sync.getByRole("button", { name: "Conferma" })).toBeVisible();

		const ambiguo = proposta(page, "Lavoro su");
		await expect(ambiguo).toContainText("Cliente e offerta da scegliere");
		await expect(ambiguo).toHaveAttribute("data-pronta", "false");
		await expect(ambiguo.getByRole("img", segnoRiconosciuta)).toHaveCount(0);
		await expect(ambiguo.getByRole("button", { name: "Conferma" })).toHaveCount(0);
		await expect(ambiguo.getByRole("button", { name: "Scegli cliente e offerta" })).toBeVisible();
		await expect(ambiguo.getByRole("button", { name: "Rifiuta" })).toBeVisible();
	});

	test("il pannello parte chiuso, si apre da tastiera e il numero scende con le proposte gestite", async ({
		page,
		factory,
	}) => {
		const data = dataNelMese(MESE, 19);
		const collaboratore = await factory.createCollaboratore();
		await collegaCalendarioSimulato(page, collaboratore.utente.email, {
			eventi: [
				eventoDelGiorno(data, "ev-uno", "Riunione uno", "07:00", 60),
				eventoDelGiorno(data, "ev-due", "Riunione due", "09:00", 60),
				eventoDelGiorno(data, "ev-tre", "Riunione tre", "11:00", 60),
			],
		});

		await accediComeCollaboratore(page, collaboratore.utente.email);
		await page.goto(`/attivita/${data}?mese=${MESE}`);

		const pulsante = pulsantePannelloProposte(page);
		await expect(titoloProposte(page, 3)).toBeVisible();
		await expect(page.getByTestId("sintesi-proposte")).toHaveText("3 da completare");
		await expect(pulsante).toHaveAccessibleName("Mostra proposte");
		await expect(pulsante).toHaveAttribute("aria-expanded", "false");
		await expect(page.getByTestId("proposta-calendario").first()).toBeHidden();

		await pulsante.focus();
		await page.keyboard.press("Enter");
		await expect(pulsante).toHaveAttribute("aria-expanded", "true");
		await expect(page.getByTestId("proposta-calendario")).toHaveCount(3);
		await expect(proposta(page, "Riunione uno")).toBeVisible();

		await proposta(page, "Riunione uno").getByRole("button", { name: "Rifiuta" }).click();
		await expect(titoloProposte(page, 2)).toBeVisible();

		await pulsante.focus();
		await page.keyboard.press("Space");
		await expect(pulsante).toHaveAttribute("aria-expanded", "false");
		await expect(proposta(page, "Riunione due")).toBeHidden();
	});
});

test.describe("Incremento: ore e descrizione della proposta modificabili prima della conferma", () => {
	test("ore e descrizione ritoccate nella proposta diventano la riga confermata o precompilano il form", async ({
		page,
		factory,
	}) => {
		const data = dataNelMese(MESE, 22);
		const collaboratore = await factory.createCollaboratore();
		const clienteConOfferta = await factory.createClienteConOfferta();
		await factory.createAbilitazioneOfferta({
			collaboratore,
			offerta: clienteConOfferta.offerta,
		});
		const codice = clienteConOfferta.offerta.codice;

		await collegaCalendarioSimulato(page, collaboratore.utente.email, {
			eventi: [
				eventoDelGiorno(data, "ev-coaching", `Coaching ${codice}`, "07:00", 60),
				eventoDelGiorno(data, "ev-retro", `Retro ${codice}`, "09:00", 60),
				eventoDelGiorno(data, "ev-interno", "Allineamento interno", "11:00", 30),
			],
		});

		await accediComeCollaboratore(page, collaboratore.utente.email);
		await page.goto(`/attivita/${data}?mese=${MESE}`);
		await apriProposte(page, 3);
		const righe = page.getByTestId("activity-row");

		// Senza cliente e offerta non c'è nulla da confermare, ma ore e descrizione si ritoccano lo stesso.
		const interno = proposta(page, "Allineamento interno");
		await expect(campoOre(page, "Allineamento interno")).toHaveValue("0,5");
		await expect(campoDescrizione(page, "Allineamento interno")).toHaveValue("Allineamento interno");
		await expect(interno.getByRole("button", { name: "Conferma" })).toHaveCount(0);

		// Il campo parte dalle ore del calendario, senza la nota della durata originale.
		const coaching = proposta(page, "Coaching");
		await expect(campoOre(page, "Coaching")).toHaveValue("1");
		await expect(coaching.getByText("calendario: 1 h")).toHaveCount(0);

		// Un valore non valido blocca la conferma e lo spiega.
		await campoOre(page, "Coaching").fill("0");
		await expect(campoOre(page, "Coaching")).toHaveAttribute("aria-invalid", "true");
		await expect(coaching.getByText("Inserisci un numero maggiore di zero")).toBeVisible();
		await expect(coaching.getByRole("button", { name: "Conferma" })).toBeDisabled();

		// Ore e descrizione ritoccate: resta visibile la durata del calendario e la
		// riga nasce con i valori scritti.
		const descrizioneCoaching = `Coaching con il team ${codice}`;
		await expect(campoDescrizione(page, "Coaching")).toHaveValue(`Coaching ${codice}`);
		await campoOre(page, "Coaching").fill("1,25");
		await campoDescrizione(page, "Coaching").fill(descrizioneCoaching);
		await expect(coaching.getByText("calendario: 1 h")).toBeVisible();
		await coaching.getByRole("button", { name: "Conferma" }).click();
		await expect(righe.filter({ hasText: descrizioneCoaching })).toContainText("1,25 h");
		await expect(proposta(page, "Coaching")).toHaveCount(0);

		// «Modifica» porta nel form le ore e la descrizione già ritoccate.
		const descrizioneRetro = `Retrospettiva ${codice}`;
		await campoOre(page, "Retro").fill("1.5");
		await campoDescrizione(page, "Retro").fill(descrizioneRetro);
		await proposta(page, "Retro").getByRole("button", { name: "Modifica" }).click();
		await expect(
			page.getByRole("heading", { name: "Nuova riga dalla proposta del calendario" }),
		).toBeVisible();
		await expect(page.locator("#ore")).toHaveValue("1,5");
		await expect(page.locator("#nota")).toHaveValue(descrizioneRetro);

		// «Annulla» rimette la proposta nell'elenco con i ritocchi fatti.
		await page.getByRole("button", { name: "Annulla" }).click();
		await expect(campoDescrizione(page, "Retro")).toHaveValue(descrizioneRetro);
		await expect(campoOre(page, "Retro")).toHaveValue("1.5");

		await page.reload();
		await expect(righe.filter({ hasText: descrizioneCoaching })).toContainText("1,25 h");
	});
});

/** Indicazioni personali per le proposte, sotto il calendario collegato nelle Impostazioni. */
function indicazioniProposte(page: Page) {
	return connettoreCalendario(page).getByRole("group", { name: "Indicazioni per le proposte", exact: true });
}

/** Scrive e salva le indicazioni dalla categoria Connettori, a calendario collegato. */
async function salvaIndicazioni(page: Page, testo: string): Promise<void> {
	await apriImpostazioni(page);
	await apriCategoriaImpostazioni(page, "Connettori");
	await indicazioniProposte(page).getByRole("textbox", { name: "Indicazioni per le proposte" }).fill(testo);
	await indicazioniProposte(page).getByRole("button", { name: "Salva", exact: true }).click();
	await expect(indicazioniProposte(page).getByRole("status")).toHaveText("✓ Salvate");
}

test.describe("Indicazioni personali per le proposte dal calendario", () => {
	test("si scrivono sotto il calendario collegato e restano salvate anche scollegandolo", async ({
		page,
		factory,
	}) => {
		const collaboratore = await factory.createCollaboratore();
		await collegaCalendarioSimulato(page, collaboratore.utente.email, { eventi: [] });
		await accediComeCollaboratore(page, collaboratore.utente.email);

		await salvaIndicazioni(page, "TS = TechSolutions");
		const campo = indicazioniProposte(page).getByRole("textbox", { name: "Indicazioni per le proposte" });
		await expect(indicazioniProposte(page)).toContainText("18 / 1000");
		await expect(indicazioniProposte(page).getByRole("button", { name: "Salva", exact: true })).toBeDisabled();
		// L'impostazione parla a chi non è tecnico: niente Jev né AI.
		await expect(modaleImpostazioni(page)).not.toContainText(/Jev|\bAI\b|intelligenza artificiale/);

		await page.reload();
		await apriImpostazioni(page);
		await apriCategoriaImpostazioni(page, "Connettori");
		await expect(campo).toHaveValue("TS = TechSolutions");

		// Scollegato il calendario le indicazioni non si vedono, ma ricompaiono al nuovo collegamento.
		await connettoreCalendario(page).getByRole("button", { name: "Scollega" }).click();
		await expect(connettoreCalendario(page)).toContainText("Calendario Google non collegato");
		await expect(indicazioniProposte(page)).toHaveCount(0);

		await collegaCalendarioSimulato(page, collaboratore.utente.email, { eventi: [] });
		await page.reload();
		await apriImpostazioni(page);
		await apriCategoriaImpostazioni(page, "Connettori");
		await expect(campo).toHaveValue("TS = TechSolutions");
	});

	test("guidano l'abbinamento e gli impegni esclusi restano a portata di mano", async ({
		page,
		factory,
	}) => {
		const data = dataNelMese(MESE, 18);
		const collaboratore = await factory.createCollaboratore();
		const abilitata = await factory.createClienteConOfferta();
		await factory.createAbilitazioneOfferta({ collaboratore, offerta: abilitata.offerta });
		await collegaCalendarioSimulato(page, collaboratore.utente.email, {
			eventi: [
				eventoDelGiorno(data, "ev-sigla", "Sync ZQX", "07:00", 60),
				eventoDelGiorno(data, "ev-escluso", "Steering da saltare", "09:00", 60),
			],
		});
		await accediComeCollaboratore(page, collaboratore.utente.email);
		await salvaIndicazioni(
			page,
			`ZQX = ${abilitata.cliente.ragioneSociale}\nNon propormi gli impegni «Steering da saltare»`,
		);

		await page.goto(`/attivita/${data}?mese=${MESE}`);
		await apriProposte(page, 1);
		await expect(proposta(page, "Sync ZQX")).toContainText(abilitata.cliente.ragioneSociale);
		await expect(proposta(page, "Steering da saltare")).toHaveCount(0);

		const nonProposti = page.getByRole("button", {
			name: "1 impegno non proposto per le tue indicazioni · Mostra",
			exact: true,
		});
		await nonProposti.click();
		const escluso = page.getByRole("listitem", { name: "Impegno non proposto Steering da saltare" });
		await expect(escluso).toBeVisible();
		await escluso.getByRole("button", { name: "Proponilo comunque" }).click();

		await expect(titoloProposte(page, 2)).toBeVisible();
		await expect(proposta(page, "Steering da saltare")).toContainText("Cliente e offerta da scegliere");
		await expect(page.getByRole("button", { name: /impegn[oi] non propost/ })).toHaveCount(0);
	});
});
