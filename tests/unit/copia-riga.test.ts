import { describe, expect, it } from "vitest";
import type { RigaAttivitaClient } from "@/lib/attivita-contract";
import {
  alternaGiorno,
  descriviGiorni,
  etichettaGiorni,
  mesiDeiGiorni,
  motivoNonCopiabile,
  oreDaIncollare,
  oreDeiGiorniScelti,
  oreDelGiorno,
  raggruppaPerMese,
} from "@/lib/copia-riga";

function riga(sovrascritture: Partial<RigaAttivitaClient> = {}): RigaAttivitaClient {
  return {
    id: "riga-1",
    data: "2026-11-11",
    ore: 6,
    nota: "Retrospettiva",
    categoria: "FATTURABILE",
    rimborsoTrasfertaEtichetta: null,
    rimborsoTrasfertaImporto: null,
    offerta: { id: "offerta-1", codice: "NWL-2026-03", descrizione: "Coaching", attiva: true },
    offertaNonAbilitata: false,
    cliente: { id: "cliente-1", ragioneSociale: "Nordwind Logistica" },
    ...sovrascritture,
  };
}

describe("motivoNonCopiabile", () => {
  it("considera copiabile una riga su offerta attiva e abilitata", () => {
    expect(motivoNonCopiabile(riga())).toBeNull();
  });

  it("spiega perché una riga non è copiabile", () => {
    expect(motivoNonCopiabile(riga({ offerta: null }))).toBe(
      "Offerta da definire: assegnala prima di copiare"
    );
    expect(
      motivoNonCopiabile(
        riga({ offerta: { id: "o", codice: "X", descrizione: "", attiva: false } })
      )
    ).toBe("Offerta non più attiva");
    expect(motivoNonCopiabile(riga({ offertaNonAbilitata: true }))).toBe(
      "Offerta non più abilitata"
    );
  });
});

describe("alternaGiorno", () => {
  const ORIGINE = "2026-11-11";

  it("un primo clic aggiunge il giorno, in ordine crescente", () => {
    expect(alternaGiorno(["2026-11-19"], "2026-11-04", ORIGINE)).toEqual({
      tipo: "aggiunto",
      giorni: ["2026-11-04", "2026-11-19"],
    });
  });

  it("un secondo clic lo toglie", () => {
    expect(alternaGiorno(["2026-11-04", "2026-11-19"], "2026-11-04", ORIGINE)).toEqual({
      tipo: "tolto",
      giorni: ["2026-11-19"],
    });
  });

  it("il giorno di origine non entra e lascia la selezione invariata", () => {
    expect(alternaGiorno(["2026-11-04"], ORIGINE, ORIGINE)).toEqual({
      tipo: "origine",
      giorni: ["2026-11-04"],
    });
  });
});

describe("raggruppamento delle destinazioni", () => {
  const giorni = ["2026-12-03", "2026-11-19", "2026-11-04", "2026-11-12"];

  it("raggruppa per mese in ordine crescente", () => {
    expect(raggruppaPerMese(giorni)).toEqual([
      { token: "2026-11", giorni: ["2026-11-04", "2026-11-12", "2026-11-19"] },
      { token: "2026-12", giorni: ["2026-12-03"] },
    ]);
    expect(mesiDeiGiorni(giorni)).toEqual(["2026-11", "2026-12"]);
  });

  it("descrive i giorni incollati per mese", () => {
    expect(descriviGiorni(giorni)).toBe("4, 12 e 19 novembre 2026 · 3 dicembre 2026");
    expect(descriviGiorni(["2026-11-04"])).toBe("4 novembre 2026");
  });

  it("conta i giorni al singolare e al plurale", () => {
    expect(etichettaGiorni(1)).toBe("1 giorno");
    expect(etichettaGiorni(3)).toBe("3 giorni");
  });
});

describe("oreDelGiorno", () => {
  it("propone le ore della riga copiata finché il campo del giorno non viene toccato", () => {
    expect(oreDelGiorno({}, "2026-11-17", 4)).toEqual({ valido: true, valore: 4 });
  });

  it("legge le ore scritte nel campo del giorno, con virgola o punto", () => {
    expect(oreDelGiorno({ "2026-11-17": "2,5" }, "2026-11-17", 4)).toEqual({
      valido: true,
      valore: 2.5,
    });
    expect(oreDelGiorno({ "2026-11-17": "3.25" }, "2026-11-17", 4).valore).toBe(3.25);
  });

  it("applica le regole di ogni riga alle ore scritte", () => {
    for (const testo of ["", "0", "25", "abc", "1,234"]) {
      const esito = oreDelGiorno({ "2026-11-17": testo }, "2026-11-17", 4);
      expect(esito.valido).toBe(false);
      expect(esito.errore).toBeTruthy();
    }
  });
});

describe("oreDeiGiorniScelti", () => {
  it("dimentica le ore scritte dei giorni tolti dalle destinazioni", () => {
    expect(
      oreDeiGiorniScelti({ "2026-11-17": "3", "2026-11-24": "2" }, ["2026-11-24", "2026-12-03"])
    ).toEqual({ "2026-11-24": "2" });
  });
});

describe("oreDaIncollare", () => {
  const GIORNI = ["2026-11-17", "2026-11-24", "2026-12-03"];

  it("senza ritocchi ogni giorno riceve le ore copiate e nulla va specificato al server", () => {
    expect(oreDaIncollare(GIORNI, {}, 4)).toEqual({
      orePerGiorno: {},
      errore: null,
      totale: 12,
      oreDiverse: false,
    });
  });

  it("riporta le sole ore diverse dalla riga copiata e somma tutti i giorni", () => {
    expect(
      oreDaIncollare(GIORNI, { "2026-11-17": "3", "2026-11-24": "2,25", "2026-12-03": "4" }, 4)
    ).toEqual({
      orePerGiorno: { "2026-11-17": 3, "2026-11-24": 2.25 },
      errore: null,
      totale: 9.25,
      oreDiverse: true,
    });
  });

  it("segnala il primo giorno, in ordine di data, con ore non valide", () => {
    const esito = oreDaIncollare(
      ["2026-12-03", "2026-11-17", "2026-11-24"],
      { "2026-12-03": "", "2026-11-24": "30" },
      4
    );
    expect(esito.errore).toEqual({
      giorno: "2026-11-24",
      messaggio: "Il valore non può superare 24 ore",
    });
    // Il totale conta i soli giorni validi.
    expect(esito.totale).toBe(4);
  });

  it("ignora le ore scritte per giorni che non sono fra le destinazioni", () => {
    expect(oreDaIncollare(["2026-11-17"], { "2026-11-24": "9" }, 4).orePerGiorno).toEqual({});
  });
});
