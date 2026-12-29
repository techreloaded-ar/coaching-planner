import { describe, it, expect } from "vitest";
import {
  importoRigaQuantita,
  isDataValida,
  leggiImporto,
  leggiNumeroPartenza,
  leggiQuantita,
  motivoBloccoReset,
  numeriProgressivi,
  tokenMeseCorrenteDaData,
  totaliMese,
  ultimoGiornoDelMeseSuccessivo,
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

  it("rifiuta i valori che non entrano nelle colonne del database", () => {
    expect(leggiImporto("9999999999,99")).toBe(9999999999.99);
    expect(leggiImporto("10000000000")).toBeNaN();
    expect(leggiImporto("-10000000000")).toBeNaN();
    expect(leggiImporto("9".repeat(400))).toBeNaN();
    expect(leggiQuantita("999999999,99999")).toBe(999999999.99999);
    expect(leggiQuantita("1000000000")).toBeNaN();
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

describe("importi troppo grandi", () => {
  it("segnala la riga invece di far fallire il salvataggio, anche quando è troppo grande solo il prodotto", () => {
    const esito = validaFattura(
      testataValida,
      [
        riga({ tipo: "SOLO_IMPORTO", importo: "10000000000" }),
        riga({ quantita: "1", prezzoUnitario: "10000000000" }),
        riga({ quantita: "1000000000", prezzoUnitario: "1" }),
        riga({ quantita: "100000", prezzoUnitario: "100000" }),
        riga({ quantita: "-100000", prezzoUnitario: "100000" }),
        riga({ quantita: "1", prezzoUnitario: "9999999999,99" }),
      ],
      new Set(),
    );

    expect(esito.ok).toBe(false);
    if (esito.ok) return;
    expect(Object.keys(esito.errori.righe!)).toEqual(["0", "1", "2", "3", "4"]);
    expect(esito.errori.righe![0]).toContain("meno di 10 miliardi");
    expect(esito.errori.righe![3]).toContain("troppo grande");
  });
});

describe("reset dell'importazione", () => {
  it("si blocca solo se ci sono fatture o note di credito, dicendo quante sono", () => {
    expect(motivoBloccoReset(0)).toBeNull();
    expect(motivoBloccoReset(1)).toContain("è presente 1 documento");
    expect(motivoBloccoReset(12)).toContain("sono presenti 12 documenti");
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

describe("sposta al mese successivo", () => {
  it("porta la data all'ultimo giorno del mese successivo, anche a cavallo d'anno", () => {
    expect(ultimoGiornoDelMeseSuccessivo("2026-11-30")).toBe("2026-12-31");
    expect(ultimoGiornoDelMeseSuccessivo("2026-12-15")).toBe("2027-01-31");
    expect(ultimoGiornoDelMeseSuccessivo("2028-01-31")).toBe("2028-02-29");
  });

  it("il mese corrente si legge dalla data di oggi", () => {
    expect(tokenMeseCorrenteDaData(new Date(2027, 1, 15))).toBe("2027-02");
  });
});

describe("totali del mese con note di credito", () => {
  it("sottrae le note di credito dalle fatture", () => {
    expect(
      totaliMese([
        { tipo: "FATTURA", totale: "8960.00" },
        { tipo: "FATTURA", totale: "0.10" },
        { tipo: "NOTA_DI_CREDITO", totale: "1600.20" },
      ]),
    ).toEqual({ fatture: 8960.1, noteDiCredito: 1600.2, netto: 7359.9 });
  });
});

describe("renumerazione", () => {
  it("accetta solo interi da 1 in su", () => {
    expect(leggiNumeroPartenza(" 101 ")).toBe(101);
    expect(leggiNumeroPartenza("0")).toBeNull();
    expect(leggiNumeroPartenza("1,5")).toBeNull();
    expect(leggiNumeroPartenza("")).toBeNull();
  });

  it("assegna numeri progressivi nell'ordine dato", () => {
    expect([...numeriProgressivi(["b", "a", "c"], 15)]).toEqual([
      ["b", "15"],
      ["a", "16"],
      ["c", "17"],
    ]);
  });
});
