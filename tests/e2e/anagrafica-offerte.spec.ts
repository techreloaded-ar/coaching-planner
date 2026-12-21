import { randomUUID } from "node:crypto";

import type { Page } from "@playwright/test";

import { accediComeAdmin } from "./support/auth";
import { test, expect, type E2eDataFactory } from "./support/fixtures";

async function apriClienteProprio(page: Page, factory: E2eDataFactory) {
	const token = randomUUID().slice(0, 8);
	const cliente = await factory.createCliente({
		ragioneSociale: `E2E Offerte Cliente ${token}`,
	});

	await page.goto(`/anagrafiche/clienti/${cliente.id}`);
	await page.waitForURL(/\/anagrafiche\/clienti\/[^/]+$/);
	await expect(page.getByRole("link", { name: "Nuova offerta" })).toBeVisible();

	return cliente;
}

test.describe("Anagrafica offerte", () => {
	test.beforeEach(async ({ page }) => {
		await accediComeAdmin(page);
	});

	test("validazione di tariffa e giorni non positivi senza creazione", async ({
		page,
		factory,
	}) => {
		await apriClienteProprio(page, factory);
		await page.getByRole("link", { name: "Nuova offerta" }).click();
		await page.waitForURL(/\/offerte\/nuova$/);

		await page.getByLabel("Codice").fill(`OFF-VAL-${randomUUID().slice(0, 8)}`);
		await page.getByLabel("Descrizione").fill("Offerta di test validazione");
		await page.getByLabel("Tariffa giornaliera").fill("0");
		await page.getByLabel("Giorni previsti").fill("0");
		await page.getByRole("button", { name: "Crea offerta" }).click();

		await expect(
			page.getByText("La tariffa giornaliera deve essere maggiore di zero"),
		).toBeVisible();
		await expect(
			page.getByText("I giorni previsti devono essere maggiori di zero"),
		).toBeVisible();
		await expect(page).toHaveURL(/\/offerte\/nuova$/);
	});

	test("codice progressivo proposto e ricontrollato al salvataggio", async ({
		page,
		factory,
	}) => {
		await apriClienteProprio(page, factory);
		await page.getByRole("link", { name: "Nuova offerta" }).click();
		await page.waitForURL(/\/offerte\/nuova$/);

		const campoCodice = page.getByLabel("Codice");
		await expect(campoCodice).toHaveValue(/^OFF-\d{4}\.\d{3,}$/);
		const proposto = await campoCodice.inputValue();
		const numeroProposto = proposto.split(".")[1];

		// Un collega usa lo stesso numero mentre il form è aperto.
		await factory.createOfferta({ codice: proposto });

		await campoCodice.fill(`${proposto}-BIS`);
		await page.getByLabel("Descrizione").fill("Offerta con progressivo");
		await page.getByLabel("Tariffa giornaliera").fill("650,00");
		await page.getByLabel("Giorni previsti").fill("5");
		await page.getByRole("button", { name: "Crea offerta" }).click();

		const conferma = page.getByText(
			new RegExp(
				`^Offerta creata con codice OFF-\\d{4}\\.\\d{3,}-BIS \\(il numero ${numeroProposto} era già stato usato nel frattempo\\)$`,
			),
		);
		await expect(conferma).toBeVisible();
		const assegnato = /OFF-\d{4}\.(\d+)-BIS/.exec((await conferma.textContent()) ?? "");
		expect(Number(assegnato?.[1])).toBeGreaterThan(Number(numeroProposto));
	});

	test("codice duplicato per lo stesso cliente rifiutato con messaggio sul campo", async ({
		page,
		factory,
	}) => {
		await apriClienteProprio(page, factory);
		const codice = `OFF-DUP-${randomUUID().slice(0, 8)}`;

		await page.getByRole("link", { name: "Nuova offerta" }).click();
		await page.getByLabel("Codice").fill(codice);
		await page.getByLabel("Descrizione").fill("Offerta originale");
		await page.getByLabel("Tariffa giornaliera").fill("650,00");
		await page.getByLabel("Giorni previsti").fill("5");
		await page.getByRole("button", { name: "Crea offerta" }).click();

		await page.waitForURL(/\?esito=offerta-creata$/);

		await page.getByRole("link", { name: "Nuova offerta" }).click();
		await page.getByLabel("Codice").fill(codice);
		await page.getByLabel("Descrizione").fill("Offerta duplicata");
		await page.getByLabel("Tariffa giornaliera").fill("700,00");
		await page.getByLabel("Giorni previsti").fill("8");
		await page.getByRole("button", { name: "Crea offerta" }).click();

		await expect(
			page.getByText(
				"Esiste già un'offerta con questo codice per questo cliente",
			),
		).toBeVisible();
		await expect(page).toHaveURL(/\/offerte\/nuova$/);
	});

	test("modifica persistita dopo reload", async ({ page, factory }) => {
		await apriClienteProprio(page, factory);
		const codice = `OFF-MOD-${randomUUID().slice(0, 8)}`;
		await page.getByRole("link", { name: "Nuova offerta" }).click();
		await page.getByLabel("Codice").fill(codice);
		await page.getByLabel("Descrizione").fill("Offerta da modificare");
		await page.getByLabel("Tariffa giornaliera").fill("600,00");
		await page.getByLabel("Giorni previsti").fill("4");
		await page.getByRole("button", { name: "Crea offerta" }).click();

		await page.waitForURL(/\?esito=offerta-creata$/);

		const rigaOfferta = page
			.locator("table[aria-label='Offerte del cliente'] tbody tr")
			.filter({ hasText: codice })
			.first();
		await rigaOfferta.getByRole("link", { name: "Modifica" }).click();

		await page.waitForURL(/\/offerte\/.+$/);
		await page.getByLabel("Descrizione").fill("Offerta aggiornata");
		await page.getByLabel("Tariffa giornaliera").fill("725,50");
		await page.getByRole("button", { name: "Salva offerta" }).click();

		await page.waitForURL(/\?esito=offerta-salvata$/);
		await expect(page.getByText("Offerta aggiornata")).toBeVisible();
		await expect(page.getByText(/725,50\s*€/)).toBeVisible();

		await page.reload();
		await expect(page.getByText("Offerta aggiornata")).toBeVisible();
		await expect(page.getByText(/725,50\s*€/)).toBeVisible();
	});

	test("crea un'offerta su un cliente non attivo, che torna attivo", async ({
		page,
		factory,
	}) => {
		const token = randomUUID().slice(0, 8);
		const cliente = await factory.createCliente({
			ragioneSociale: `E2E Offerte Cliente Non Attivo ${token}`,
		});
		await factory.createOfferta({ cliente, attiva: false });
		const codice = `OFF-NA-${token}`.toUpperCase();

		await page.goto(`/anagrafiche/clienti/${cliente.id}`);
		const titolo = page.getByRole("heading", { level: 1, name: cliente.ragioneSociale });
		await expect(titolo).toContainText("1 chiusa");

		await page.getByRole("link", { name: "Nuova offerta" }).click();
		await page.waitForURL(/\/offerte\/nuova$/);
		await expect(page.getByText(/non puoi creare/)).toHaveCount(0);
		await page.getByLabel("Codice").fill(codice);
		await page.getByLabel("Descrizione").fill("Offerta su cliente non attivo");
		await page.getByLabel("Tariffa giornaliera").fill("650,00");
		await page.getByLabel("Giorni previsti").fill("3");
		await page.getByRole("button", { name: "Crea offerta" }).click();

		await page.waitForURL(/\?esito=offerta-creata$/);
		await expect(
			page.getByRole("table", { name: "Offerte del cliente" }).getByText(codice, { exact: true }),
		).toBeVisible();
		await expect(titolo).toContainText("1 attiva");
	});

	test("elenco offerte con codice, descrizione, tariffa e giorni", async ({
		page,
		clienteConOfferta,
	}) => {
		await page.goto(`/anagrafiche/clienti/${clienteConOfferta.cliente.id}`);
		await page.waitForURL(/\/anagrafiche\/clienti\/[^/]+$/);

		await expect(
			page.getByRole("table", { name: "Offerte del cliente" }),
		).toBeVisible();
		await expect(page.getByRole("columnheader", { name: "Codice" })).toBeVisible();
		await expect(
			page.getByRole("columnheader", { name: "Descrizione" }),
		).toBeVisible();
		await expect(
			page.getByRole("columnheader", { name: "Tariffa giornaliera" }),
		).toBeVisible();
		await expect(
			page.getByRole("columnheader", { name: "Giorni erogati" }),
		).toBeVisible();
		await expect(
			page
				.locator("table[aria-label='Offerte del cliente'] tbody tr")
				.filter({ hasText: clienteConOfferta.offerta.codice })
				.first(),
		).toBeVisible();
	});
});
