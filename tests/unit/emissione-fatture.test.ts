import { describe, it, expect } from "vitest";
import {
  importoRigaQuantita,
  isDataValida,
  leggiImporto,
  leggiQuantita,
  righeDaSchedaAnteprima,
  sommaImporti,
  spostaInOrdine,
  trascinaInOrdine,
  ultimoGiornoDelMese,
  validaFattura,
  type RigaFatturaModulo,
  type TestataFatturaModulo,
} from "@/domain/emissione-fatture";
import type { VoceClienteReport } from "@/domain/consuntivi";

const testataValida: TestataFatturaModulo = {
  clienteId: "cliente-1",
  dataEmissione: "2026-11-30",
  numero: "",
  annoCompetenza: "2026",
  ordine: "  ",
  note: "",
  stato: "INCOMPLETA",
};

function riga(parziale: Partial<RigaFatturaModulo>): RigaFatturaModulo {
  return { tipo: "QUANTITA", offertaId: "", descrizione: "", quantita: "", prezzoUnitario: "", importo: "", ...parziale };
}

describe("date della fattura", () => {
  it("propone l'ultimo giorno del mese, anche a febbraio bisestile", () => {
    expect(ultimoGiornoDelMese("2026-11")).toBe("2026-11-30");
    expect(ultimoGiornoDelMese("2028-02")).toBe("2028-02-29");
    expect(ultimoGiornoDelMese("2026-13")).toBeNull();
  });

  it("riconosce solo date di calendario esistenti", () => {
    expect(isDataValida("2026-12-31")).toBe(true);
    expect(isDataValida("2026-02-30")).toBe(false);
    expect(isDataValida("31/12/2026")).toBe(false);
  });
});

describe("numeri e importi", () => {
  it("legge virgola o punto e rifiuta troppi decimali", () => {
    expect(leggiQuantita("12,5")).toBe(12.5);
    expect(leggiImporto("800.00")).toBe(800);
    expect(leggiImporto("")).toBeNull();
    expect(leggiImporto("1,234")).toBeNaN();
    expect(leggiImporto("abc")).toBeNaN();
  });

  it("calcola quantità × prezzo al centesimo senza errori di virgola mobile", () => {
    expect(importoRigaQuantita(12.5, 800)).toBe(10000);
    expect(importoRigaQuantita(0.1, 0.7)).toBe(0.07);
    // giornate da ore: 9 ore = 1,125 giornate × 333,33 = 374,99625 → 375,00
    expect(importoRigaQuantita(1.125, 333.33)).toBe(375);
    expect(importoRigaQuantita(3, -150)).toBe(-450);
  });

  it("somma gli importi in centesimi", () => {
    expect(sommaImporti(["0.10", "0.20", 0.3])).toBe(0.6);
  });
});

describe("validaFattura", () => {
  it("normalizza testata e righe dei due tipi", () => {
    const esito = validaFattura(
      testataValida,
      [
        riga({ offertaId: "off-1", descrizione: " Coaching ", quantita: "12,5", prezzoUnitario: "800" }),
        riga({ tipo: "SOLO_IMPORTO", descrizione: "Acconto", importo: "5000", quantita: "3" }),
      ],
      new Set(["off-1"]),
    );

    expect(esito.ok).toBe(true);
    if (!esito.ok) return;
    expect(esito.testata).toMatchObject({ ordine: null, numero: null, annoCompetenza: 2026, stato: "INCOMPLETA" });
    expect(esito.righe).toEqual([
      { tipo: "QUANTITA", offertaId: "off-1", descrizione: "Coaching", quantita: 12.5, prezzoUnitario: 800, importo: 10000 },
      { tipo: "SOLO_IMPORTO", offertaId: null, descrizione: "Acconto", quantita: null, prezzoUnitario: null, importo: 5000 },
    ]);
  });

  it("una riga a quantità ancora vuota vale zero: la fattura può restare incompleta", () => {
    const esito = validaFattura(testataValida, [riga({})], new Set());
    expect(esito.ok && esito.righe[0].importo).toBe(0);
  });

  it("rifiuta cliente mancante, anno non valido, offerte di altri clienti e importo mancante", () => {
    const esito = validaFattura(
      { ...testataValida, clienteId: "", annoCompetenza: "26", stato: "PAGATA" },
      [riga({ offertaId: "off-altrui" }), riga({ tipo: "SOLO_IMPORTO", importo: "" })],
      new Set(["off-1"]),
    );

    expect(esito.ok).toBe(false);
    if (esito.ok) return;
    expect(Object.keys(esito.errori).sort()).toEqual(["annoCompetenza", "clienteId", "righe", "stato"]);
    expect(Object.keys(esito.errori.righe!)).toEqual(["0", "1"]);
  });
});

describe("righeDaSchedaAnteprima", () => {
  const scheda: VoceClienteReport = {
    clienteId: "cliente-1",
    clienteRagioneSociale: "TechSolutions S.r.l.",
    trasferteForfettarie: "450.00",
    imponibileManodopera: "11950.00",
    importoTotale: "12400.00",
    perOfferta: [
      {
        offertaId: "off-14",
        offertaCodice: "OFF-2026.014",
        offertaDescrizione: "Coaching team prodotto",
        tariffaGiornaliera: "800.00",
        tariffaCalcolata: false,
        oreFatturabili: 100,
        giornateFatturabili: 12.5,
        imponibile: "10000.00",
        giorniTrasferta: 3,
        importoTrasfertaForfettaria: "150.00",
        importoTrasferte: "450.00",
        perCollaboratore: [],
      },
      {
        offertaId: "off-21",
        offertaCodice: "OFF-2026.021",
        offertaDescrizione: "Facilitazione retrospettive",
        tariffaGiornaliera: "650.00",
        tariffaCalcolata: false,
        oreFatturabili: 24,
        giornateFatturabili: 3,
        imponibile: "1950.00",
        giorniTrasferta: 0,
        importoTrasfertaForfettaria: null,
        importoTrasferte: "0.00",
        perCollaboratore: [],
      },
      {
        offertaId: "off-99",
        offertaCodice: "OFF-2026.099",
        offertaDescrizione: "Senza tariffa",
        tariffaGiornaliera: null,
        tariffaCalcolata: false,
        oreFatturabili: 8,
        giornateFatturabili: 1,
        imponibile: "0.00",
        giorniTrasferta: 0,
        importoTrasfertaForfettaria: null,
        importoTrasferte: "0.00",
        perCollaboratore: [],
      },
    ],
  };

  it("una riga per offerta, una per le trasferte forfettarie, voci a zero comprese", () => {
    const righe = righeDaSchedaAnteprima(scheda);

    expect(righe.map((r) => [r.offertaId, r.descrizione, r.quantita, r.prezzoUnitario, r.importo])).toEqual([
      ["off-14", "Coaching team prodotto", 12.5, 800, 10000],
      ["off-14", "Trasferte forfettarie", 3, 150, 450],
      ["off-21", "Facilitazione retrospettive", 3, 650, 1950],
      ["off-99", "Senza tariffa", 1, 0, 0],
    ]);
    expect(righe.every((r) => r.tipo === "QUANTITA")).toBe(true);
    expect(sommaImporti(righe.map((r) => r.importo))).toBe(Number(scheda.importoTotale));
  });
});

describe("ordine delle fatture nel mese", () => {
  it("sposta su e giù senza uscire dai bordi", () => {
    expect(spostaInOrdine(["a", "b", "c"], "c", -1)).toEqual(["a", "c", "b"]);
    expect(spostaInOrdine(["a", "b", "c"], "a", -1)).toEqual(["a", "b", "c"]);
  });

  it("trascinando porta la fattura al posto del bersaglio", () => {
    expect(trascinaInOrdine(["a", "b", "c", "d"], "d", "a")).toEqual(["d", "a", "b", "c"]);
    expect(trascinaInOrdine(["a", "b", "c", "d"], "a", "c")).toEqual(["b", "c", "a", "d"]);
  });
});
