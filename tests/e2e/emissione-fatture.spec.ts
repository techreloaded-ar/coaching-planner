import type { Locator, Page } from "@playwright/test";

import { accediComeAdmin, accediComeCollaboratore } from "./support/auth";
import { meseRiservato, mesiIndietroPerTentativo } from "./support/date";
import { test, expect } from "./support/fixtures";
import { creaDatasetReportFatturazioneClienti } from "./support/report-data";

/**
 * Emissione fatture: fatture da emettere raccolte per mese, create a mano o
 * clonate da «Anteprima emissione fatture», con stato, split di una riga,
 * riordino ed eliminazione.
 *
 * La clonazione usa uno slot di mese esclusivo: «Clona tutte le fatture»
 * copia ogni scheda del mese e il test asserisce il numero di fatture create.
 * La creazione a mano usa un cliente della factory e asserisce solo sulle sue
 * schede.
 */

const CODICE_SPEC_CLONA = "EMISSIONE-FATTURE-CLONA-DALL-ANTEPRIMA";
const CODICE_SPEC_MANUALE = "EMISSIONE-FATTURE-CREATA-A-MANO";

const formattatoreEuro = new Intl.NumberFormat("it-IT", {
  useGrouping: "always",
  style: "currency",
  currency: "EUR",
});

function euro(valore: number): string {
  return formattatoreEuro.format(valore);
}

function ultimoGiornoItaliano(mese: string): string {
  const [anno, numeroMese] = mese.split("-").map(Number);
  const giorno = new Date(Date.UTC(anno, numeroMese, 0)).getUTCDate();
  return `${String(giorno).padStart(2, "0")}/${String(numeroMese).padStart(2, "0")}/${anno}`;
}

async function apriEmissioneFatture(page: Page, mese: string): Promise<Locator> {
  await page.goto(`/report/emissione-fatture?mese=${mese}`);
  const elenco = page.getByTestId("elenco-fatture");
  await expect(elenco).toHaveAttribute("data-idratata", "true");
  return elenco;
}

function totaliSchede(page: Page): Locator {
  return page.getByTestId(/^fattura-.+-totale$/);
}

test.describe("Emissione fatture", () => {
  test("clona dall'anteprima, segnala il doppione, fa lo split, cambia stato, riordina ed elimina", async ({
    page,
    factory,
  }) => {
    const dataset = await creaDatasetReportFatturazioneClienti(factory, {
      codiceSpec: CODICE_SPEC_CLONA,
      mesiIndietro: mesiIndietroPerTentativo(test.info()),
    });
    const cliente = dataset.cliente.ragioneSociale;
    // 12 ore = 1,5 giornate × 640 €; 3 giorni di trasferta × 80 €
    const manodopera = 960;
    const trasferte = 240;

    await accediComeAdmin(page);
    await page.goto(`/report/fatturazione-clienti?mese=${dataset.mese}`);
    await expect(page.getByRole("heading", { name: "Anteprima emissione fatture" })).toBeVisible();
    await expect(page.getByRole("region", { name: /^Report di / })).toHaveAttribute("data-idratata", "true");

    // ── «Clona tutte le fatture»: l'unica scheda del mese esclusivo ──
    await page.getByRole("button", { name: "Clona tutte le fatture", exact: true }).click();
    await expect(page.getByRole("status")).toContainText(
      `Fattura clonata in «Emissione fatture» come incompleta, datata ${ultimoGiornoItaliano(dataset.mese)}.`,
    );

    // ── «Clona fattura» sulla stessa scheda: accodata con avviso ──
    await page.getByRole("button", { name: `Clona fattura di ${cliente}`, exact: true }).click();
    const avvisoDoppione = page.getByRole("alert").filter({ hasText: "Esiste già una fattura" });
    await expect(avvisoDoppione).toContainText(`Esiste già una fattura per ${cliente} a `);
    await expect(avvisoDoppione).toContainText("questa è stata accodata.");

    await page.getByRole("link", { name: /^Apri Emissione fatture di / }).click();
    await page.waitForURL(`**/report/emissione-fatture?mese=${dataset.mese}`);
    const elenco = page.getByTestId("elenco-fatture");
    await expect(elenco).toHaveAttribute("data-idratata", "true");

    const schede = page.getByRole("article", { name: cliente, exact: true });
    await expect(schede).toHaveCount(2);
    const prima = schede.first();
    await expect(prima.getByRole("combobox", { name: `Stato della fattura di ${cliente}` })).toHaveValue("INCOMPLETA");
    await expect(prima).toContainText("ordine —");
    await expect(prima).toContainText("clonata dall'anteprima");
    await expect(prima).toContainText("Note: nessuna nota");
    const rigaOfferta = prima.getByRole("row").filter({ hasText: dataset.offerta.descrizione });
    await expect(rigaOfferta.getByRole("cell")).toHaveText([
      dataset.offerta.codice,
      dataset.offerta.descrizione,
      "1,5",
      euro(640),
      euro(manodopera),
      "⇱ Split",
    ]);
    const rigaTrasferte = prima.getByRole("row").filter({ hasText: "Trasferte forfettarie" });
    await expect(rigaTrasferte.getByRole("cell")).toHaveText([
      dataset.offerta.codice,
      "Trasferte forfettarie",
      "3",
      euro(80),
      euro(trasferte),
      "⇱ Split",
    ]);
    await expect(totaliSchede(page)).toHaveText([euro(1200), euro(1200)]);
    await expect(page.getByTestId("totale-mese")).toHaveText(euro(2400));

    // ── Split della riga trasferte: nuova fattura subito sotto ──
    await prima.getByRole("button", { name: "Split della riga Trasferte forfettarie", exact: true }).click();
    await expect(schede).toHaveCount(3);
    await expect(totaliSchede(page)).toHaveText([euro(manodopera), euro(trasferte), euro(1200)]);
    await expect(schede.nth(1)).toContainText("da split");
    await expect(schede.nth(1).getByRole("button", { name: /^Split della riga/ })).toHaveCount(0);
    await expect(page.getByTestId("totale-mese")).toHaveText(euro(2400));

    // ── Stato cambiato a mano e conservato ──
    await schede
      .first()
      .getByRole("combobox", { name: `Stato della fattura di ${cliente}` })
      .selectOption({ label: "Bozza" });
    await expect(schede.first().getByRole("combobox", { name: `Stato della fattura di ${cliente}` })).toHaveValue("BOZZA");

    // ── Riordino: trascinamento della terza scheda in cima ──
    const idTerza = (await schede.nth(2).getAttribute("data-testid"))!.replace("fattura-", "");
    const idPrima = (await schede.first().getAttribute("data-testid"))!.replace("fattura-", "");
    await page.getByTestId(`trascina-fattura-${idTerza}`).dragTo(page.getByTestId(`fattura-${idPrima}`));
    await expect(totaliSchede(page)).toHaveText([euro(1200), euro(manodopera), euro(trasferte)]);

    // ── Riordino da tastiera: «Sposta giù» sulla prima ──
    await schede.first().getByRole("button", { name: `Sposta giù la fattura di ${cliente}` }).click();
    await expect(totaliSchede(page)).toHaveText([euro(manodopera), euro(1200), euro(trasferte)]);

    await apriEmissioneFatture(page, dataset.mese);
    await expect(totaliSchede(page)).toHaveText([euro(manodopera), euro(1200), euro(trasferte)]);
    await expect(schede.first().getByRole("combobox", { name: `Stato della fattura di ${cliente}` })).toHaveValue("BOZZA");

    // ── Eliminazione con conferma ──
    await schede.nth(1).getByRole("button", { name: "Elimina", exact: true }).click();
    const conferma = page.getByRole("dialog", { name: "Eliminare la fattura?" });
    await expect(conferma).toContainText(euro(1200));
    await conferma.getByRole("button", { name: "Elimina", exact: true }).click();
    await page.waitForURL(/\/report\/emissione-fatture\?mese=.+&esito=eliminata/);
    await expect(page.getByText("Fattura eliminata.", { exact: true })).toBeVisible();
    await expect(totaliSchede(page)).toHaveText([euro(manodopera), euro(trasferte)]);
    await expect(page.getByTestId("totale-mese")).toHaveText(euro(1200));
  });

  test("crea a mano una fattura con riga a quantità e riga a solo importo, scegliendo le offerte del cliente", async ({
    page,
    factory,
  }) => {
    const mese = meseRiservato(CODICE_SPEC_MANUALE);
    const cliente = await factory.createCliente();
    const offerta = await factory.createOfferta({ cliente });
    const offertaChiusa = await factory.createOfferta({ cliente, attiva: false });
    const annoCorrente = new Date().getFullYear();

    await accediComeAdmin(page);
    await apriEmissioneFatture(page, mese);
    await page.getByRole("link", { name: "Nuova fattura", exact: true }).click();
    await page.waitForURL(`**/report/emissione-fatture/nuova?mese=${mese}`);
    await expect(page.getByTestId("modulo-fattura")).toHaveAttribute("data-idratata", "true");

    const [anno, numeroMese] = mese.split("-").map(Number);
    const ultimo = new Date(Date.UTC(anno, numeroMese, 0)).getUTCDate();
    await expect(page.getByLabel("Data di emissione")).toHaveValue(`${mese}-${String(ultimo).padStart(2, "0")}`);
    await expect(page.getByLabel("Anno di competenza")).toHaveValue(String(annoCorrente));
    await expect(page.getByLabel("Stato")).toHaveValue("INCOMPLETA");

    await page.getByLabel("Cliente").selectOption({ label: cliente.ragioneSociale });

    // Riga con quantità: l'offerta si sceglie tra quelle del cliente, anche non attive
    await page.getByRole("button", { name: "+ Aggiungi riga con quantità" }).click();
    const offertaRiga1 = page.getByLabel("Offerta della riga 1");
    await expect(offertaRiga1.getByRole("option")).toHaveText([
      "Nessuna offerta",
      `${offerta.codice} — ${offerta.descrizione}`,
      `${offertaChiusa.codice} — ${offertaChiusa.descrizione} (non attiva)`,
    ]);
    await offertaRiga1.selectOption({ label: `${offerta.codice} — ${offerta.descrizione}` });
    await page.getByLabel("Descrizione della riga 1").fill("Coaching di dicembre");
    await page.getByLabel("Quantità della riga 1").fill("2,5");
    await page.getByLabel("Prezzo unitario della riga 1").fill("400");
    await expect(page.getByTestId("importo-riga-1")).toHaveText(euro(1000));

    // Riga con il solo importo: quantità e prezzo non previsti
    await page.getByRole("button", { name: "+ Aggiungi riga con il solo importo" }).click();
    await expect(page.getByLabel("Quantità della riga 2")).toBeDisabled();
    await expect(page.getByLabel("Prezzo unitario della riga 2")).toBeDisabled();
    await page.getByLabel("Offerta della riga 2").selectOption({ label: `${offertaChiusa.codice} — ${offertaChiusa.descrizione} (non attiva)` });
    await page.getByLabel("Descrizione della riga 2").fill("Acconto progetto");
    await page.getByLabel("Importo della riga 2").fill("1500,50");
    await expect(page.getByTestId("totale-fattura")).toHaveText(euro(2500.5));

    const nota = `Nota e2e ${cliente.id.slice(0, 8)}`;
    await page.getByLabel("Ordine").fill("PO-E2E-1");
    await page.getByLabel("Note").fill(nota);
    await page.getByRole("button", { name: "Salva", exact: true }).click();
    await page.waitForURL(/\/report\/emissione-fatture\?mese=.+&esito=creata/);

    const scheda = page.getByRole("article", { name: cliente.ragioneSociale, exact: true });
    await expect(scheda).toHaveCount(1);
    await expect(scheda).toContainText(`Note: ${nota}`);
    await expect(scheda).toContainText("ordine PO-E2E-1");
    await expect(scheda).toContainText("creata a mano");
    await expect(scheda).toContainText(`competenza ${annoCorrente}`);
    await expect(scheda.getByTestId(/^fattura-.+-totale$/)).toHaveText(euro(2500.5));
    await expect(scheda.getByRole("row").filter({ hasText: "Acconto progetto" }).getByRole("cell")).toHaveText([
      offertaChiusa.codice,
      "Acconto progetto",
      "—",
      "—",
      euro(1500.5),
      "⇱ Split",
    ]);

    // ── Modifica: anno di competenza dell'anno precedente ──
    await expect(page.getByTestId("elenco-fatture")).toHaveAttribute("data-idratata", "true");
    await scheda.getByRole("link", { name: "Modifica", exact: true }).click();
    await page.waitForURL(/\/report\/emissione-fatture\/[0-9a-f-]+$/);
    await expect(page.getByTestId("modulo-fattura")).toHaveAttribute("data-idratata", "true");
    await expect(page.getByLabel("Importo della riga 2")).toHaveValue("1500,50");
    await page.getByLabel("Anno di competenza").fill(String(annoCorrente - 1));
    await page.getByRole("button", { name: "Salva", exact: true }).click();
    await page.waitForURL(/\/report\/emissione-fatture\?mese=.+&esito=salvata/);
    await expect(scheda).toContainText(`competenza ${annoCorrente - 1}`);

    // ── Split dal modulo: salva le modifiche e separa la riga dell'acconto ──
    await expect(page.getByTestId("elenco-fatture")).toHaveAttribute("data-idratata", "true");
    await scheda.getByRole("link", { name: "Modifica", exact: true }).click();
    await page.waitForURL(/\/report\/emissione-fatture\/[0-9a-f-]+$/);
    await expect(page.getByTestId("modulo-fattura")).toHaveAttribute("data-idratata", "true");
    await page.getByLabel("Ordine").fill("PO-E2E-2");
    await page.getByRole("button", { name: "Split della riga 2", exact: true }).click();
    await page.waitForURL(/\/report\/emissione-fatture\/[0-9a-f-]+\?esito=split$/);
    await expect(page.getByRole("status").filter({ hasText: "la riga è diventata una fattura separata" })).toBeVisible();
    await expect(page.getByLabel("Descrizione della riga 1")).toHaveValue("Coaching di dicembre");
    await expect(page.getByLabel("Descrizione della riga 2")).toHaveCount(0);

    await apriEmissioneFatture(page, mese);
    await expect(scheda).toHaveCount(2);
    await expect(scheda.getByTestId(/^fattura-.+-totale$/)).toHaveText([euro(1000), euro(1500.5)]);
    await expect(scheda.nth(1)).toContainText("da split");
    await expect(scheda.nth(1)).toContainText("ordine PO-E2E-2");
  });

  test("il collaboratore non vede la voce e non apre la pagina", async ({ page, collaboratore }) => {
    await accediComeCollaboratore(page, collaboratore.utente.email);
    await expect(page.getByRole("link", { name: "Emissione fatture", exact: true })).toHaveCount(0);

    await page.goto("/report/emissione-fatture");
    await expect(page).toHaveURL(/\/attivita/);
  });
});
