import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/lib/db";
import {
  aggiornaFattura,
  clonaDaAnteprima,
  creaFattura,
  elencoFattureMese,
  leggiFattura,
  renumeraMese,
  riordinaFattureMese,
} from "@/lib/emissione-fatture";
import type { RigaFatturaDati, TestataFatturaDati } from "@/domain/emissione-fatture";

vi.mock("@/lib/dal", () => ({ richiediPermessoApi: vi.fn() }));
vi.mock("@/lib/report", () => ({ reportFatturazioneClientiMese: vi.fn() }));
import { reportFatturazioneClientiMese } from "@/lib/report";

const MESE = "2031-05";
let clienteId: string;

function testata(extra: Partial<TestataFatturaDati> = {}): TestataFatturaDati {
  return {
    clienteId,
    dataEmissione: `${MESE}-31`,
    numero: null,
    annoCompetenza: 2031,
    ordine: null,
    note: null,
    stato: "INCOMPLETA",
    ...extra,
  };
}

function soloImporto(importo: number, descrizione = "Riga"): RigaFatturaDati {
  return { tipo: "SOLO_IMPORTO", offertaId: null, descrizione, quantita: null, prezzoUnitario: null, importo };
}

beforeEach(async () => {
  clienteId = (await db.cliente.create({ data: { ragioneSociale: `Cliente fatture ${randomUUID()}` } })).id;
});
afterEach(async () => {
  await db.fatturaEmissione.deleteMany({ where: { clienteId } });
  await db.cliente.delete({ where: { id: clienteId } });
});
afterAll(async () => {
  await db.$disconnect();
});

describe("emissione fatture su database reale", () => {
  it("i salvataggi sovrapposti non sommano le righe: restano quelle di uno solo", async () => {
    const id = await creaFattura(testata(), [soloImporto(1000)]);

    for (let ripetizione = 0; ripetizione < 10; ripetizione += 1) {
      const esiti = await Promise.all(
        ["A", "B", "C", "D"].map((autore) =>
          aggiornaFattura(id, testata({ note: autore }), [soloImporto(400, autore), soloImporto(600, autore)]),
        ),
      );
      expect(esiti).toEqual([true, true, true, true]);
      const fattura = (await leggiFattura(id))!;
      expect(fattura.totale).toBe("1000.00");
      expect(fattura.righe.map((riga) => riga.descrizione)).toEqual([fattura.note, fattura.note]);
    }
  });

  it("il salvataggio di una fattura eliminata restituisce false", async () => {
    expect(await aggiornaFattura(randomUUID(), testata(), [])).toBe(false);
  });

  it("riordina e renumera tutto il mese, accodando le fatture assenti dall'elenco", async () => {
    const ids: string[] = [];
    for (let indice = 0; indice < 4; indice += 1) ids.push(await creaFattura(testata(), []));
    const [prima, seconda, terza, quarta] = ids;
    const inizio = Date.now();

    await riordinaFattureMese(MESE, [terza, "inesistente", prima, seconda]);
    expect((await elencoFattureMese(MESE)).map((fattura) => fattura.id)).toEqual([terza, prima, seconda, quarta]);

    expect(await renumeraMese(MESE, 98)).toBe(4);
    expect((await elencoFattureMese(MESE)).map((fattura) => fattura.numero)).toEqual(["98", "99", "100", "101"]);

    const { updatedAt } = await db.fatturaEmissione.findUniqueOrThrow({ where: { id: quarta } });
    expect(Math.abs(updatedAt.getTime() - inizio)).toBeLessThan(60_000);
  });

  it("riordina e renumera un mese vuoto senza errori", async () => {
    await riordinaFattureMese(MESE, []);
    expect(await renumeraMese(MESE, 1)).toBe(0);
  });

  it("«Porta in emissione tutte» accoda ogni scheda con le sue righe e segnala i doppioni", async () => {
    const esistente = await creaFattura(testata(), []);
    const scheda = (descrizione: string, giornate: number) => ({
      clienteId,
      clienteRagioneSociale: "Cliente",
      perOfferta: [
        {
          offertaId: null,
          offertaDescrizione: descrizione,
          giornateFatturabili: giornate,
          tariffaGiornaliera: "800.00",
          giorniTrasferta: 2,
          importoTrasfertaForfettaria: "50.00",
        },
      ],
    });
    vi.mocked(reportFatturazioneClientiMese).mockResolvedValue({
      perCliente: [scheda("Prima", 1.5), scheda("Seconda", 2)],
    } as never);

    const esito = await clonaDaAnteprima(MESE, null, 2032);

    expect(esito.clientiGiaPresenti).toEqual(["Cliente", "Cliente"]);
    const elenco = await elencoFattureMese(MESE);
    expect(elenco.map((fattura) => fattura.id)).toEqual([esistente, ...esito.fatturaIds]);
    expect(elenco.slice(1).map((fattura) => [fattura.totale, fattura.stato, fattura.origine, fattura.tipo])).toEqual([
      ["1300.00", "INCOMPLETA", "ANTEPRIMA", "FATTURA"],
      ["1700.00", "INCOMPLETA", "ANTEPRIMA", "FATTURA"],
    ]);
    expect(elenco[1]).toMatchObject({ annoCompetenza: 2032, dataEmissione: `${MESE}-31`, numero: null });
    expect(elenco[1].righe.map((riga) => riga.descrizione)).toEqual(["Prima", "Trasferte forfettarie"]);
  });
});
