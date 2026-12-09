import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  creaRiga,
  modificaRiga,
  eliminaRiga,
  rimuoviRimborsoTrasferta,
  duplicaRigaSuGiorni,
  annullaIncolla,
} from "@/lib/actions/righe-attivita";

// ── Mock di Prisma ──────────────────────────────────────────────

const mockRigaAttivita = vi.hoisted(() => ({
  create: vi.fn(),
  createMany: vi.fn(),
  createManyAndReturn: vi.fn(),
  findMany: vi.fn(),
  deleteMany: vi.fn(),
  update: vi.fn(),
  delete: vi.fn(),
  findUnique: vi.fn(),
}));

const mockVoceRimborsoTrasferta = vi.hoisted(() => ({
  findUnique: vi.fn(),
}));

const mockOfferta = vi.hoisted(() => ({
  findUnique: vi.fn(),
}));

const mockAbilitazioneOfferta = vi.hoisted(() => ({
  findUnique: vi.fn(),
}));

const mockEventoCalendarioGestito = vi.hoisted(() => ({
  create: vi.fn(),
}));

const mockTransaction = vi.hoisted(() => vi.fn());

vi.mock("@/lib/db", () => ({
  db: {
    rigaAttivita: mockRigaAttivita,
    voceRimborsoTrasferta: mockVoceRimborsoTrasferta,
    offerta: mockOfferta,
    abilitazioneOfferta: mockAbilitazioneOfferta,
    eventoCalendarioGestito: mockEventoCalendarioGestito,
    $transaction: mockTransaction,
  },
}));

// ── Mock del DAL ────────────────────────────────────────────────

const mockRisolviProfiloCollaboratoreCorrente = vi.hoisted(() => vi.fn());
const mockRichiediCollaboratoreCorrente = vi.hoisted(() => vi.fn());

vi.mock("@/lib/dal", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/dal")>();
  return {
    ...actual,
    risolviProfiloCollaboratoreCorrente: mockRisolviProfiloCollaboratoreCorrente,
    richiediCollaboratoreCorrente: mockRichiediCollaboratoreCorrente,
  };
});

// ── Mock della lettura della giornata restituita alla riuscita ────

const mockRigheDelGiorno = vi.hoisted(() =>
  vi.fn(async (data: string, collaboratoreId: string) => ({ data, collaboratoreId, righe: [] })),
);

vi.mock("@/lib/attivita", () => ({
  righeDelGiornoPerCollaboratoreAutorizzato: mockRigheDelGiorno,
}));

// ── Mock di revalidatePath ──────────────────────────────────────

const mockRevalidatePath = vi.hoisted(() => vi.fn());

vi.mock("next/cache", () => ({
  revalidatePath: mockRevalidatePath,
}));

// ═══════════════════════════════════════════════════════════════
// Helper: contratto di invalidazione dopo una scrittura riuscita
// ═══════════════════════════════════════════════════════════════

/**
 * US-052 — ogni mutazione riuscita invalida il giorno, il riepilogo e il
 * percorso server del calendario mensile. `/attivita` protegge il rendering
 * SSR/RSC; la cache client del calendario ha un'invalidazione propria,
 * applicata dal dettaglio giornata, e le due non si sostituiscono.
 */
function aspettatiPercorsiInvalidati(dataStr: string): void {
  expect(mockRevalidatePath).toHaveBeenCalledWith(`/attivita/${dataStr}`);
  expect(mockRevalidatePath).toHaveBeenCalledWith("/attivita/riepilogo");
  expect(mockRevalidatePath).toHaveBeenCalledWith("/attivita");
}

/** Nessuna invalidazione: l'esito non ha modificato il database. */
function aspettataNessunaInvalidazione(): void {
  expect(mockRevalidatePath).not.toHaveBeenCalled();
}

// ═══════════════════════════════════════════════════════════════
// Helper: FormData builder
// ═══════════════════════════════════════════════════════════════

function creaFormData(campi: Record<string, string>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(campi)) {
    fd.append(k, v);
  }
  return fd;
}

// ═══════════════════════════════════════════════════════════════
// Helpers: risposte mock
// ═══════════════════════════════════════════════════════════════

function collaboratoreMock() {
  return {
    id: "collab-giulia",
    userId: "user-giulia",
    nome: "Giulia",
    cognome: "Conti",
    partitaIva: "IT12345678901",
    attivo: true,
    createdAt: new Date(),
    updatedAt: new Date(),
  };
}

beforeEach(() => {
  mockRichiediCollaboratoreCorrente.mockResolvedValue(collaboratoreMock());
});

// ═══════════════════════════════════════════════════════════════
// Test
// ═══════════════════════════════════════════════════════════════

describe("creaRiga", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Mock offerta valida per tutte le chiamate (necessario per verificaOffertaCliente)
    mockOfferta.findUnique.mockResolvedValue({
      clienteId: "cliente-1",
      attiva: true,
    });
    // Voce di rimborso disponibile per la fotografia (quando selezionata)
    mockVoceRimborsoTrasferta.findUnique.mockResolvedValue({
      id: "voce-1",
      etichetta: "Trasferta fuori provincia",
      importo: { toString: () => "85.00" },
    });
  });

  it("crea un record con tutti i campi corretti", async () => {
    mockRisolviProfiloCollaboratoreCorrente.mockResolvedValue({
      stato: "ATTIVO",
      collaboratore: collaboratoreMock(),
    });
    mockRigaAttivita.create.mockResolvedValue({ id: "riga-1" });

    const fd = creaFormData({
      clienteId: "cliente-1",
      offertaId: "offerta-1",
      ore: "8",
      nota: "Analisi requisiti",
      data: "2026-07-01",
    });
    fd.append("categoria", "NON_FATTURABILE");

    const result = await creaRiga(fd);

    expect(result.success).toBe(true);
    // La giornata aggiornata torna nella stessa risposta: niente seconda rilettura.
    expect(result.giornata).toEqual({ data: "2026-07-01", collaboratoreId: "collab-giulia", righe: [] });
    expect(mockRigaAttivita.create).toHaveBeenCalledTimes(1);

    const chiamata = mockRigaAttivita.create.mock.calls[0][0];
    expect(chiamata.data.collaboratoreId).toBe("collab-giulia");
    expect(chiamata.data.clienteId).toBe("cliente-1");
    expect(chiamata.data.offertaId).toBe("offerta-1");
    expect(chiamata.data.ore).toBe(8);
    expect(chiamata.data.nota).toBe("Analisi requisiti");
    expect(chiamata.data.categoria).toBe("NON_FATTURABILE");
    expect(chiamata.data.rimborsoTrasfertaEtichetta).toBeNull();
    expect(chiamata.data.rimborsoTrasfertaImporto).toBeNull();

    aspettatiPercorsiInvalidati("2026-07-01");
  });

  it("da una proposta del calendario crea la riga e marca l'evento gestito nella stessa transazione (US-004 AC-1, AC-5)", async () => {
    mockRisolviProfiloCollaboratoreCorrente.mockResolvedValue({
      stato: "ATTIVO",
      collaboratore: collaboratoreMock(),
    });
    mockRigaAttivita.create.mockReturnValue("operazione-crea-riga");
    mockEventoCalendarioGestito.create.mockReturnValue("operazione-evento-gestito");
    mockTransaction.mockResolvedValue([]);

    const result = await creaRiga(
      creaFormData({
        clienteId: "cliente-1",
        offertaId: "offerta-1",
        ore: "1.5",
        nota: "Kickoff Acme",
        data: "2026-07-01",
        categoria: "FATTURABILE",
        voceRimborsoTrasfertaId: "",
        eventoCalendarioId: "evento-google-1",
      })
    );

    expect(result.success).toBe(true);
    expect(mockRigaAttivita.create.mock.calls[0][0].data).toMatchObject({
      collaboratoreId: "collab-giulia",
      ore: 1.5,
      nota: "Kickoff Acme",
      categoria: "FATTURABILE",
      rimborsoTrasfertaEtichetta: null,
    });
    expect(mockEventoCalendarioGestito.create).toHaveBeenCalledWith({
      data: { collaboratoreId: "collab-giulia", eventoCalendarioId: "evento-google-1" },
    });
    expect(mockTransaction).toHaveBeenCalledWith([
      "operazione-crea-riga",
      "operazione-evento-gestito",
    ]);
    aspettatiPercorsiInvalidati("2026-07-01");
  });

  it("da una proposta su offerta non attiva non crea la riga né marca l'evento (US-004 AC-1)", async () => {
    mockRisolviProfiloCollaboratoreCorrente.mockResolvedValue({
      stato: "ATTIVO",
      collaboratore: collaboratoreMock(),
    });
    mockOfferta.findUnique.mockResolvedValue({ clienteId: "cliente-1", attiva: false });

    const result = await creaRiga(
      creaFormData({
        clienteId: "cliente-1",
        offertaId: "offerta-1",
        ore: "1",
        data: "2026-07-01",
        eventoCalendarioId: "evento-google-1",
      })
    );

    expect(result.success).toBe(false);
    expect(mockTransaction).not.toHaveBeenCalled();
    expect(mockEventoCalendarioGestito.create).not.toHaveBeenCalled();
  });

  it("rifiuta la seconda conferma dello stesso evento senza creare una riga duplicata (US-004 AC-5)", async () => {
    mockRisolviProfiloCollaboratoreCorrente.mockResolvedValue({
      stato: "ATTIVO",
      collaboratore: collaboratoreMock(),
    });
    mockTransaction.mockRejectedValue(Object.assign(new Error("Unique"), { code: "P2002" }));

    const result = await creaRiga(
      creaFormData({
        clienteId: "cliente-1",
        offertaId: "offerta-1",
        ore: "1",
        data: "2026-07-01",
        eventoCalendarioId: "evento-google-1",
      })
    );

    expect(result).toEqual({
      success: false,
      error: "Questo impegno del calendario è già stato registrato",
    });
    aspettataNessunaInvalidazione();
  });

  it("fotografa etichetta e importo della voce selezionata (AC-4)", async () => {
    mockRisolviProfiloCollaboratoreCorrente.mockResolvedValue({
      stato: "ATTIVO",
      collaboratore: collaboratoreMock(),
    });
    mockRigaAttivita.create.mockResolvedValue({ id: "riga-1" });

    const fd = creaFormData({
      clienteId: "cliente-1",
      offertaId: "offerta-1",
      ore: "8",
      data: "2026-07-01",
      voceRimborsoTrasfertaId: "voce-1",
    });

    const result = await creaRiga(fd);

    expect(result.success).toBe(true);
    expect(mockVoceRimborsoTrasferta.findUnique).toHaveBeenCalledWith({
      where: { id: "voce-1" },
    });
    expect(mockRigaAttivita.create).toHaveBeenCalledTimes(1);

    const chiamata = mockRigaAttivita.create.mock.calls[0][0];
    expect(chiamata.data.rimborsoTrasfertaEtichetta).toBe("Trasferta fuori provincia");
    expect(chiamata.data.rimborsoTrasfertaImporto).toBe("85.00");
  });

  it("rifiuta una voce di rimborso non più disponibile", async () => {
    mockRisolviProfiloCollaboratoreCorrente.mockResolvedValue({
      stato: "ATTIVO",
      collaboratore: collaboratoreMock(),
    });
    mockVoceRimborsoTrasferta.findUnique.mockResolvedValue(null);

    const fd = creaFormData({
      clienteId: "cliente-1",
      offertaId: "offerta-1",
      ore: "8",
      data: "2026-07-01",
      voceRimborsoTrasfertaId: "voce-cancellata",
    });

    const result = await creaRiga(fd);

    expect(result).toEqual({
      success: false,
      error: "La voce di rimborso selezionata non è più disponibile",
    });
    expect(mockRigaAttivita.create).not.toHaveBeenCalled();
    aspettataNessunaInvalidazione();
  });

  it("crea una riga Fatturabile quando la categoria non è indicata", async () => {
    mockRisolviProfiloCollaboratoreCorrente.mockResolvedValue({
      stato: "ATTIVO",
      collaboratore: collaboratoreMock(),
    });
    mockRigaAttivita.create.mockResolvedValue({ id: "riga-2" });

    const fd = creaFormData({
      clienteId: "cliente-1",
      offertaId: "offerta-1",
      ore: "4",
      data: "2026-07-02",
    });

    const result = await creaRiga(fd);

    expect(result.success).toBe(true);
    const chiamata = mockRigaAttivita.create.mock.calls[0][0];
    expect(chiamata.data.categoria).toBe("FATTURABILE");
  });

  it("rifiuta una categoria non valida senza creare la riga", async () => {
    mockRisolviProfiloCollaboratoreCorrente.mockResolvedValue({
      stato: "ATTIVO",
      collaboratore: collaboratoreMock(),
    });

    const result = await creaRiga(
      creaFormData({
        clienteId: "cliente-1",
        offertaId: "offerta-1",
        ore: "4",
        data: "2026-07-02",
        categoria: "GRATIS",
      })
    );

    expect(result).toEqual({
      success: false,
      error: "Categoria attività non valida",
    });
    expect(mockRigaAttivita.create).not.toHaveBeenCalled();
  });

  it("rifiuta ore non valide con messaggio di errore", async () => {
    mockRisolviProfiloCollaboratoreCorrente.mockResolvedValue({
      stato: "ATTIVO",
      collaboratore: collaboratoreMock(),
    });

    const fd = creaFormData({
      clienteId: "cliente-1",
      offertaId: "offerta-1",
      ore: "0",
      data: "2026-07-01",
    });

    const result = await creaRiga(fd);

    expect(result.success).toBe(false);
    expect(result.error).toBeDefined();
    expect(mockRigaAttivita.create).not.toHaveBeenCalled();
  });

  it("rifiuta ore negative", async () => {
    mockRisolviProfiloCollaboratoreCorrente.mockResolvedValue({
      stato: "ATTIVO",
      collaboratore: collaboratoreMock(),
    });

    const fd = creaFormData({
      clienteId: "cliente-1",
      offertaId: "offerta-1",
      ore: "-3",
      data: "2026-07-01",
    });

    const result = await creaRiga(fd);

    expect(result.success).toBe(false);
    expect(result.error).toBeDefined();
  });

  it("rifiuta ore testuali", async () => {
    mockRisolviProfiloCollaboratoreCorrente.mockResolvedValue({
      stato: "ATTIVO",
      collaboratore: collaboratoreMock(),
    });

    const fd = creaFormData({
      clienteId: "cliente-1",
      offertaId: "offerta-1",
      ore: "abc",
      data: "2026-07-01",
    });

    const result = await creaRiga(fd);

    expect(result.success).toBe(false);
    expect(result.error).toBeDefined();
  });

  it("rifiuta campi obbligatori mancanti", async () => {
    mockRisolviProfiloCollaboratoreCorrente.mockResolvedValue({
      stato: "ATTIVO",
      collaboratore: collaboratoreMock(),
    });

    const fd = creaFormData({
      // clienteId mancante
      offertaId: "offerta-1",
      ore: "8",
      data: "2026-07-01",
    });

    const result = await creaRiga(fd);

    expect(result.success).toBe(false);
    expect(result.error).toBe("Compila tutti i campi obbligatori");
  });

  it("rifiuta una riga senza offerta: l'offerta è obbligatoria", async () => {
    mockRisolviProfiloCollaboratoreCorrente.mockResolvedValue({
      stato: "ATTIVO",
      collaboratore: collaboratoreMock(),
    });

    const result = await creaRiga(
      creaFormData({ clienteId: "cliente-1", offertaId: "", ore: "4", data: "2026-07-01" })
    );

    expect(result).toEqual({ success: false, error: "L'offerta è obbligatoria" });
    expect(mockRigaAttivita.create).not.toHaveBeenCalled();
    aspettataNessunaInvalidazione();
  });

  it("rifiuta una riga senza il campo offerta", async () => {
    mockRisolviProfiloCollaboratoreCorrente.mockResolvedValue({
      stato: "ATTIVO",
      collaboratore: collaboratoreMock(),
    });

    const result = await creaRiga(
      creaFormData({ clienteId: "cliente-1", ore: "4", data: "2026-07-01" })
    );

    expect(result).toEqual({ success: false, error: "L'offerta è obbligatoria" });
    expect(mockRigaAttivita.create).not.toHaveBeenCalled();
  });

  it("rifiuta offerta non appartenente al cliente", async () => {
    mockRisolviProfiloCollaboratoreCorrente.mockResolvedValue({
      stato: "ATTIVO",
      collaboratore: collaboratoreMock(),
    });
    mockOfferta.findUnique.mockResolvedValue({
      clienteId: "cliente-altro",
      attiva: true,
    });

    const fd = creaFormData({
      clienteId: "cliente-1",
      offertaId: "offerta-altrui",
      ore: "8",
      data: "2026-07-01",
    });

    const result = await creaRiga(fd);

    expect(result.success).toBe(false);
    expect(result.error).toContain("appartiene");
    expect(mockRigaAttivita.create).not.toHaveBeenCalled();
  });

  it("crea la riga su un'offerta attiva a cui il collaboratore non è abilitato, senza consultare l'abilitazione", async () => {
    mockRisolviProfiloCollaboratoreCorrente.mockResolvedValue({
      stato: "ATTIVO",
      collaboratore: collaboratoreMock(),
    });
    mockRigaAttivita.create.mockResolvedValue({ id: "riga-1" });

    const result = await creaRiga(
      creaFormData({ clienteId: "cliente-1", offertaId: "offerta-1", ore: "8", data: "2026-07-01" })
    );

    expect(result.success).toBe(true);
    expect(mockAbilitazioneOfferta.findUnique).not.toHaveBeenCalled();
    expect(mockRigaAttivita.create.mock.calls[0][0].data.offertaId).toBe("offerta-1");
  });

  it("rifiuta un'offerta non più attiva", async () => {
    mockRisolviProfiloCollaboratoreCorrente.mockResolvedValue({
      stato: "ATTIVO",
      collaboratore: collaboratoreMock(),
    });
    mockOfferta.findUnique.mockResolvedValue({ clienteId: "cliente-1", attiva: false });

    const result = await creaRiga(
      creaFormData({ clienteId: "cliente-1", offertaId: "offerta-1", ore: "8", data: "2026-07-01" })
    );

    expect(result).toEqual({ success: false, error: "L'offerta non è più attiva" });
    expect(mockRigaAttivita.create).not.toHaveBeenCalled();
  });

  it("scrive l'attività dell'amministratore sul suo profilo collegato", async () => {
    mockRisolviProfiloCollaboratoreCorrente.mockResolvedValue({
      stato: "ATTIVO",
      collaboratore: { ...collaboratoreMock(), id: "collab-admin", userId: "admin-1" },
    });
    mockRigaAttivita.create.mockResolvedValue({ id: "riga-admin" });

    const result = await creaRiga(creaFormData({
      clienteId: "cliente-1",
      offertaId: "offerta-1",
      ore: "8",
      data: "2026-07-01",
    }));

    expect(result.success).toBe(true);
    expect(mockRigaAttivita.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ collaboratoreId: "collab-admin" }),
      })
    );
  });

  it.each([
    ["assente", { stato: "ASSENTE" }, "non ha un profilo"],
    ["disattivato", { stato: "DISATTIVATO" }, "è disattivato"],
  ])("non scrive né interroga dati attività con profilo %s", async (_stato, profilo, messaggio) => {
    mockRisolviProfiloCollaboratoreCorrente.mockResolvedValue(profilo);

    const result = await creaRiga(creaFormData({
      clienteId: "cliente-1",
      offertaId: "offerta-1",
      ore: "8",
      data: "2026-07-01",
    }));

    expect(result).toEqual(expect.objectContaining({ success: false, error: expect.stringContaining(messaggio) }));
    expect(mockRigaAttivita.create).not.toHaveBeenCalled();
    expect(mockOfferta.findUnique).not.toHaveBeenCalled();
    expect(mockVoceRimborsoTrasferta.findUnique).not.toHaveBeenCalled();
  });
});

// ═══════════════════════════════════════════════════════════════

describe("modificaRiga", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockVoceRimborsoTrasferta.findUnique.mockResolvedValue({
      id: "voce-1",
      etichetta: "Trasferta fuori provincia",
      importo: { toString: () => "85.00" },
    });
    // Mock offerta e abilitazione presente, usati solo quando cambia l'offerta della riga
    mockOfferta.findUnique.mockResolvedValue({
      clienteId: "cliente-1",
      attiva: true,
    });
    mockAbilitazioneOfferta.findUnique.mockResolvedValue({
      collaboratoreId: "collab-giulia",
      offertaId: "offerta-2",
    });
  });

  it("aggiorna i campi modificati", async () => {
    mockRisolviProfiloCollaboratoreCorrente.mockResolvedValue({
      stato: "ATTIVO",
      collaboratore: collaboratoreMock(),
    });
    mockRigaAttivita.findUnique.mockResolvedValue({
      collaboratoreId: "collab-giulia",
    });
    mockRigaAttivita.update.mockResolvedValue({ id: "riga-1" });

    const fd = creaFormData({
      rigaId: "riga-1",
      ore: "6.5",
      nota: "Nota aggiornata",
      data: "2026-07-01",
    });
    fd.append("categoria", "INVESTIMENTO");

    const result = await modificaRiga(fd);

    expect(result.success).toBe(true);
    expect(mockRigaAttivita.update).toHaveBeenCalledTimes(1);

    const chiamata = mockRigaAttivita.update.mock.calls[0][0];
    expect(chiamata.where.id).toBe("riga-1");
    expect(chiamata.data.ore).toBe(6.5);
    expect(chiamata.data.nota).toBe("Nota aggiornata");
    expect(chiamata.data.categoria).toBe("INVESTIMENTO");

    aspettatiPercorsiInvalidati("2026-07-01");
  });

  it("rifiuta la modifica con una categoria non valida", async () => {
    mockRisolviProfiloCollaboratoreCorrente.mockResolvedValue({
      stato: "ATTIVO",
      collaboratore: collaboratoreMock(),
    });
    mockRigaAttivita.findUnique.mockResolvedValue({
      collaboratoreId: "collab-giulia",
    });

    const result = await modificaRiga(
      creaFormData({ rigaId: "riga-1", categoria: "GRATIS" })
    );

    expect(result).toEqual({
      success: false,
      error: "Categoria attività non valida",
    });
    expect(mockRigaAttivita.update).not.toHaveBeenCalled();
  });

  it("rifotografa la voce selezionata quando cambia la selezione (AC-4)", async () => {
    mockRisolviProfiloCollaboratoreCorrente.mockResolvedValue({
      stato: "ATTIVO",
      collaboratore: collaboratoreMock(),
    });
    mockRigaAttivita.findUnique.mockResolvedValue({
      collaboratoreId: "collab-giulia",
    });
    mockRigaAttivita.update.mockResolvedValue({ id: "riga-1" });

    const fd = creaFormData({
      rigaId: "riga-1",
      voceRimborsoTrasfertaId: "voce-1",
      data: "2026-07-01",
    });

    const result = await modificaRiga(fd);

    expect(result.success).toBe(true);
    const chiamata = mockRigaAttivita.update.mock.calls[0][0];
    expect(chiamata.data.rimborsoTrasfertaEtichetta).toBe("Trasferta fuori provincia");
    expect(chiamata.data.rimborsoTrasfertaImporto).toBe("85.00");
  });

  it("azzera il rimborso quando la selezione è inviata vuota", async () => {
    mockRisolviProfiloCollaboratoreCorrente.mockResolvedValue({
      stato: "ATTIVO",
      collaboratore: collaboratoreMock(),
    });
    mockRigaAttivita.findUnique.mockResolvedValue({
      collaboratoreId: "collab-giulia",
    });
    mockRigaAttivita.update.mockResolvedValue({ id: "riga-1" });

    const fd = creaFormData({
      rigaId: "riga-1",
      voceRimborsoTrasfertaId: "",
      data: "2026-07-01",
    });

    const result = await modificaRiga(fd);

    expect(result.success).toBe(true);
    expect(mockVoceRimborsoTrasferta.findUnique).not.toHaveBeenCalled();
    const chiamata = mockRigaAttivita.update.mock.calls[0][0];
    expect(chiamata.data.rimborsoTrasfertaEtichetta).toBeNull();
    expect(chiamata.data.rimborsoTrasfertaImporto).toBeNull();
  });

  it("lascia invariato il rimborso già fotografato quando il form non contiene la selezione (AC-4)", async () => {
    mockRisolviProfiloCollaboratoreCorrente.mockResolvedValue({
      stato: "ATTIVO",
      collaboratore: collaboratoreMock(),
    });
    mockRigaAttivita.findUnique.mockResolvedValue({
      collaboratoreId: "collab-giulia",
    });
    mockRigaAttivita.update.mockResolvedValue({ id: "riga-1" });

    const fd = creaFormData({
      rigaId: "riga-1",
      ore: "7",
      data: "2026-07-01",
    });

    const result = await modificaRiga(fd);

    expect(result.success).toBe(true);
    const chiamata = mockRigaAttivita.update.mock.calls[0][0];
    expect(chiamata.data).not.toHaveProperty("rimborsoTrasfertaEtichetta");
    expect(chiamata.data).not.toHaveProperty("rimborsoTrasfertaImporto");
  });

  it("a parità di offerta aggiorna le ore senza consultare l'abilitazione (AC-4)", async () => {
    mockRisolviProfiloCollaboratoreCorrente.mockResolvedValue({
      stato: "ATTIVO",
      collaboratore: collaboratoreMock(),
    });
    mockRigaAttivita.findUnique.mockResolvedValue({
      collaboratoreId: "collab-giulia",
      offertaId: "offerta-1",
      clienteId: "cliente-1",
    });
    mockRigaAttivita.update.mockResolvedValue({ id: "riga-1" });

    const fd = creaFormData({
      rigaId: "riga-1",
      offertaId: "offerta-1",
      ore: "5",
      data: "2026-07-01",
    });

    const result = await modificaRiga(fd);

    expect(result.success).toBe(true);
    expect(mockOfferta.findUnique).not.toHaveBeenCalled();
    expect(mockAbilitazioneOfferta.findUnique).not.toHaveBeenCalled();
    expect(mockRigaAttivita.update).toHaveBeenCalledTimes(1);
  });

  it("rifiuta l'aggiornamento del clienteId quando l'offerta resta la stessa ma non gli appartiene (fix regressione)", async () => {
    mockRisolviProfiloCollaboratoreCorrente.mockResolvedValue({
      stato: "ATTIVO",
      collaboratore: collaboratoreMock(),
    });
    mockRigaAttivita.findUnique.mockResolvedValue({
      collaboratoreId: "collab-giulia",
      offertaId: "offerta-1",
      clienteId: "cliente-1",
    });

    const fd = creaFormData({
      rigaId: "riga-1",
      offertaId: "offerta-1",
      clienteId: "cliente-2",
      data: "2026-07-01",
    });

    const result = await modificaRiga(fd);

    expect(result).toEqual({
      success: false,
      error: "L'offerta non appartiene al cliente selezionato",
    });
    expect(mockRigaAttivita.update).not.toHaveBeenCalled();
    aspettataNessunaInvalidazione();
  });

  it("aggiorna il clienteId quando corrisponde al reale proprietario dell'offerta invariata", async () => {
    mockRisolviProfiloCollaboratoreCorrente.mockResolvedValue({
      stato: "ATTIVO",
      collaboratore: collaboratoreMock(),
    });
    mockRigaAttivita.findUnique.mockResolvedValue({
      collaboratoreId: "collab-giulia",
      offertaId: "offerta-1",
      clienteId: "cliente-2",
    });
    mockRigaAttivita.update.mockResolvedValue({ id: "riga-1" });

    const fd = creaFormData({
      rigaId: "riga-1",
      offertaId: "offerta-1",
      clienteId: "cliente-1",
      data: "2026-07-01",
    });

    const result = await modificaRiga(fd);

    expect(result.success).toBe(true);
    expect(mockAbilitazioneOfferta.findUnique).not.toHaveBeenCalled();
    const chiamata = mockRigaAttivita.update.mock.calls[0][0];
    expect(chiamata.data.clienteId).toBe("cliente-1");
  });

  it("aggiorna quando cambia verso un'offerta abilitata del cliente", async () => {
    mockRisolviProfiloCollaboratoreCorrente.mockResolvedValue({
      stato: "ATTIVO",
      collaboratore: collaboratoreMock(),
    });
    mockRigaAttivita.findUnique.mockResolvedValue({
      collaboratoreId: "collab-giulia",
      offertaId: "offerta-1",
      clienteId: "cliente-1",
    });
    mockRigaAttivita.update.mockResolvedValue({ id: "riga-1" });

    const fd = creaFormData({
      rigaId: "riga-1",
      offertaId: "offerta-2",
      data: "2026-07-01",
    });

    const result = await modificaRiga(fd);

    expect(result.success).toBe(true);
    const chiamata = mockRigaAttivita.update.mock.calls[0][0];
    expect(chiamata.data.offertaId).toBe("offerta-2");
  });

  it("rifiuta di riportare la riga a offerta da definire quando l'offerta è inviata vuota", async () => {
    mockRisolviProfiloCollaboratoreCorrente.mockResolvedValue({
      stato: "ATTIVO",
      collaboratore: collaboratoreMock(),
    });
    mockRigaAttivita.findUnique.mockResolvedValue({
      collaboratoreId: "collab-giulia",
      offertaId: "offerta-1",
      clienteId: "cliente-1",
    });

    const result = await modificaRiga(
      creaFormData({ rigaId: "riga-1", clienteId: "cliente-1", offertaId: "", data: "2026-07-01" })
    );

    expect(result).toEqual({ success: false, error: "L'offerta è obbligatoria" });
    expect(mockRigaAttivita.update).not.toHaveBeenCalled();
    aspettataNessunaInvalidazione();
  });

  it("assegna un'offerta a una riga che ne era priva", async () => {
    mockRisolviProfiloCollaboratoreCorrente.mockResolvedValue({
      stato: "ATTIVO",
      collaboratore: collaboratoreMock(),
    });
    mockRigaAttivita.findUnique.mockResolvedValue({
      collaboratoreId: "collab-giulia",
      offertaId: null,
      clienteId: "cliente-1",
    });
    mockRigaAttivita.update.mockResolvedValue({ id: "riga-1" });

    const result = await modificaRiga(
      creaFormData({ rigaId: "riga-1", clienteId: "cliente-1", offertaId: "offerta-2", data: "2026-07-01" })
    );

    expect(result.success).toBe(true);
    expect(mockOfferta.findUnique).toHaveBeenCalled();
    expect(mockRigaAttivita.update.mock.calls[0][0].data.offertaId).toBe("offerta-2");
  });

  it("rifiuta di salvare una riga storica senza offerta finché non le si assegna un'offerta", async () => {
    mockRisolviProfiloCollaboratoreCorrente.mockResolvedValue({
      stato: "ATTIVO",
      collaboratore: collaboratoreMock(),
    });
    mockRigaAttivita.findUnique.mockResolvedValue({
      collaboratoreId: "collab-giulia",
      offertaId: null,
      clienteId: "cliente-1",
    });

    const result = await modificaRiga(
      creaFormData({ rigaId: "riga-1", ore: "3", data: "2026-07-01" })
    );

    expect(result).toEqual({ success: false, error: "L'offerta è obbligatoria" });
    expect(mockRigaAttivita.update).not.toHaveBeenCalled();
  });

  it("consente il cambio verso un'offerta attiva non abilitata, senza consultare l'abilitazione", async () => {
    mockRisolviProfiloCollaboratoreCorrente.mockResolvedValue({
      stato: "ATTIVO",
      collaboratore: collaboratoreMock(),
    });
    mockRigaAttivita.findUnique.mockResolvedValue({
      collaboratoreId: "collab-giulia",
      offertaId: "offerta-1",
      clienteId: "cliente-1",
    });
    mockRigaAttivita.update.mockResolvedValue({ id: "riga-1" });

    const result = await modificaRiga(
      creaFormData({ rigaId: "riga-1", offertaId: "offerta-3", data: "2026-07-01" })
    );

    expect(result.success).toBe(true);
    expect(mockAbilitazioneOfferta.findUnique).not.toHaveBeenCalled();
    expect(mockRigaAttivita.update.mock.calls[0][0].data.offertaId).toBe("offerta-3");
  });

  it("rifiuta riga di altro collaboratore", async () => {
    mockRisolviProfiloCollaboratoreCorrente.mockResolvedValue({
      stato: "ATTIVO",
      collaboratore: collaboratoreMock(),
    });
    mockRigaAttivita.findUnique.mockResolvedValue({
      collaboratoreId: "collab-altro",
    });

    const fd = creaFormData({
      rigaId: "riga-altrui",
      ore: "8",
      data: "2026-07-01",
    });

    const result = await modificaRiga(fd);

    expect(result.success).toBe(false);
    expect(result.error).toContain("altro collaboratore");
    expect(mockRigaAttivita.update).not.toHaveBeenCalled();
  });

  it("rifiuta riga inesistente", async () => {
    mockRisolviProfiloCollaboratoreCorrente.mockResolvedValue({
      stato: "ATTIVO",
      collaboratore: collaboratoreMock(),
    });
    mockRigaAttivita.findUnique.mockResolvedValue(null);

    const fd = creaFormData({
      rigaId: "riga-inesistente",
      ore: "8",
      data: "2026-07-01",
    });

    const result = await modificaRiga(fd);

    expect(result.success).toBe(false);
    expect(result.error).toBe("Riga non trovata");
  });

  it("restituisce un messaggio per profilo assente", async () => {
    mockRisolviProfiloCollaboratoreCorrente.mockResolvedValue({ stato: "ASSENTE" });

    const fd = creaFormData({
      rigaId: "riga-1",
      ore: "8",
      data: "2026-07-01",
    });

    const result = await modificaRiga(fd);

    expect(result.success).toBe(false);
    expect(result.error).toContain("profilo Collaboratore");
  });
});

// ═══════════════════════════════════════════════════════════════

describe("eliminaRiga", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("cancella correttamente il record", async () => {
    mockRisolviProfiloCollaboratoreCorrente.mockResolvedValue({
      stato: "ATTIVO",
      collaboratore: collaboratoreMock(),
    });
    mockRigaAttivita.findUnique
      // Prima chiamata: caricaRigaDelCollaboratore
      .mockResolvedValueOnce({ collaboratoreId: "collab-giulia" })
      // Seconda chiamata: recupera la data per revalidate
      .mockResolvedValueOnce({ data: new Date(Date.UTC(2026, 6, 1)) });
    mockRigaAttivita.delete.mockResolvedValue({ id: "riga-1" });

    const result = await eliminaRiga("riga-1");

    expect(result.success).toBe(true);
    expect(result.giornata?.data).toBe("2026-07-01");
    expect(mockRigaAttivita.delete).toHaveBeenCalledWith({
      where: { id: "riga-1" },
    });
    aspettatiPercorsiInvalidati("2026-07-01");
  });

  it("elimina la riga anche se l'offerta non è più abilitata, senza consultare l'abilitazione (AC-4)", async () => {
    mockRisolviProfiloCollaboratoreCorrente.mockResolvedValue({
      stato: "ATTIVO",
      collaboratore: collaboratoreMock(),
    });
    mockRigaAttivita.findUnique
      // Prima chiamata: caricaRigaDelCollaboratore
      .mockResolvedValueOnce({
        collaboratoreId: "collab-giulia",
        offertaId: "offerta-1",
        clienteId: "cliente-1",
      })
      // Seconda chiamata: recupera la data per revalidate
      .mockResolvedValueOnce({ data: new Date(Date.UTC(2026, 6, 1)) });
    mockAbilitazioneOfferta.findUnique.mockResolvedValue(null);
    mockRigaAttivita.delete.mockResolvedValue({ id: "riga-1" });

    const result = await eliminaRiga("riga-1");

    expect(result.success).toBe(true);
    expect(mockRigaAttivita.delete).toHaveBeenCalledWith({
      where: { id: "riga-1" },
    });
    expect(mockAbilitazioneOfferta.findUnique).not.toHaveBeenCalled();
  });

  it("rifiuta riga di altro collaboratore", async () => {
    mockRisolviProfiloCollaboratoreCorrente.mockResolvedValue({
      stato: "ATTIVO",
      collaboratore: collaboratoreMock(),
    });
    mockRigaAttivita.findUnique.mockResolvedValue({
      collaboratoreId: "collab-altro",
    });

    const result = await eliminaRiga("riga-altrui");

    expect(result.success).toBe(false);
    expect(result.error).toContain("altro collaboratore");
    expect(mockRigaAttivita.delete).not.toHaveBeenCalled();
    aspettataNessunaInvalidazione();
  });

  it("rifiuta riga inesistente", async () => {
    mockRisolviProfiloCollaboratoreCorrente.mockResolvedValue({
      stato: "ATTIVO",
      collaboratore: collaboratoreMock(),
    });
    mockRigaAttivita.findUnique.mockResolvedValue(null);

    const result = await eliminaRiga("riga-inesistente");

    expect(result.success).toBe(false);
    expect(result.error).toBe("Riga non trovata");
  });

  it("restituisce un messaggio per profilo assente", async () => {
    mockRisolviProfiloCollaboratoreCorrente.mockResolvedValue({ stato: "ASSENTE" });

    const result = await eliminaRiga("riga-1");

    expect(result.success).toBe(false);
    expect(result.error).toContain("profilo Collaboratore");
  });
});

// ═══════════════════════════════════════════════════════════════

describe("rimuoviRimborsoTrasferta", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("azzera etichetta e importo fotografati sulla riga propria", async () => {
    mockRisolviProfiloCollaboratoreCorrente.mockResolvedValue({
      stato: "ATTIVO",
      collaboratore: collaboratoreMock(),
    });
    mockRigaAttivita.findUnique
      .mockResolvedValueOnce({ collaboratoreId: "collab-giulia" })
      .mockResolvedValueOnce({ data: new Date(Date.UTC(2026, 6, 1)) });
    mockRigaAttivita.update.mockResolvedValue({ id: "riga-1" });

    const result = await rimuoviRimborsoTrasferta("riga-1");

    expect(result.success).toBe(true);
    expect(mockRigaAttivita.update).toHaveBeenCalledWith({
      where: { id: "riga-1" },
      data: { rimborsoTrasfertaEtichetta: null, rimborsoTrasfertaImporto: null },
    });
    aspettatiPercorsiInvalidati("2026-07-01");
  });

  it("rifiuta riga di altro collaboratore", async () => {
    mockRisolviProfiloCollaboratoreCorrente.mockResolvedValue({
      stato: "ATTIVO",
      collaboratore: collaboratoreMock(),
    });
    mockRigaAttivita.findUnique.mockResolvedValue({
      collaboratoreId: "collab-altro",
    });

    const result = await rimuoviRimborsoTrasferta("riga-altrui");

    expect(result.success).toBe(false);
    expect(result.error).toContain("altro collaboratore");
    expect(mockRigaAttivita.update).not.toHaveBeenCalled();
    aspettataNessunaInvalidazione();
  });

  it("rifiuta riga inesistente", async () => {
    mockRisolviProfiloCollaboratoreCorrente.mockResolvedValue({
      stato: "ATTIVO",
      collaboratore: collaboratoreMock(),
    });
    mockRigaAttivita.findUnique.mockResolvedValue(null);

    const result = await rimuoviRimborsoTrasferta("riga-inesistente");

    expect(result.success).toBe(false);
    expect(result.error).toBe("Riga non trovata");
  });

  it("restituisce un messaggio per profilo assente", async () => {
    mockRisolviProfiloCollaboratoreCorrente.mockResolvedValue({ stato: "ASSENTE" });

    const result = await rimuoviRimborsoTrasferta("riga-1");

    expect(result.success).toBe(false);
    expect(result.error).toContain("profilo Collaboratore");
  });
});

// ═══════════════════════════════════════════════════════════════

describe("duplicaRigaSuGiorni", () => {
  /** Giorno civile della riga di origine usata da tutti gli scenari. */
  const GIORNO_ORIGINE = "2026-03-11";

  /**
   * Contenuto della riga sorgente: include la fotografia del rimborso
   * trasferta già congelata su di essa (US-045), che la duplicazione deve
   * propagare senza rileggere il catalogo.
   */
  function rigaSorgenteMock() {
    return {
      collaboratoreId: "collab-giulia",
      offertaId: "offerta-1",
      clienteId: "cliente-1",
      data: new Date(Date.UTC(2026, 2, 11, 12)),
      ore: "6.00",
      nota: "Coaching del team",
      categoria: "NON_FATTURABILE",
      rimborsoTrasfertaEtichetta: "Trasferta fuori provincia",
      rimborsoTrasfertaImporto: "85.00",
    };
  }

  /** Record atteso in `createManyAndReturn` per un giorno di destinazione. */
  function copiaAttesaPer(giorno: string) {
    const [anno, mese, giornoDelMese] = giorno.split("-").map(Number);
    return {
      collaboratoreId: "collab-giulia",
      clienteId: "cliente-1",
      offertaId: "offerta-1",
      data: new Date(Date.UTC(anno, mese - 1, giornoDelMese, 12)),
      ore: "6.00",
      nota: "Coaching del team",
      categoria: "NON_FATTURABILE",
      rimborsoTrasfertaEtichetta: "Trasferta fuori provincia",
      rimborsoTrasfertaImporto: "85.00",
    };
  }

  beforeEach(() => {
    vi.clearAllMocks();
    mockRisolviProfiloCollaboratoreCorrente.mockResolvedValue({
      stato: "ATTIVO",
      collaboratore: collaboratoreMock(),
    });
    mockRigaAttivita.findUnique.mockResolvedValue(rigaSorgenteMock());
    mockOfferta.findUnique.mockResolvedValue({
      clienteId: "cliente-1",
      attiva: true,
    });
    mockAbilitazioneOfferta.findUnique.mockResolvedValue({
      collaboratoreId: "collab-giulia",
      offertaId: "offerta-1",
    });
    mockRigaAttivita.createManyAndReturn.mockResolvedValue([
      { id: "copia-1" },
      { id: "copia-2" },
      { id: "copia-3" },
    ]);
  });

  it("copia integralmente la riga su ogni giorno scelto, anche in mesi diversi", async () => {
    const giorni = ["2026-03-17", "2026-03-24", "2026-04-07"];

    await duplicaRigaSuGiorni("riga-1", giorni);

    expect(mockRigaAttivita.createManyAndReturn).toHaveBeenCalledTimes(1);
    expect(mockRigaAttivita.createManyAndReturn).toHaveBeenCalledWith({
      select: { id: true },
      data: giorni.map(copiaAttesaPer),
    });
  });

  it("propaga la fotografia del rimborso senza rileggere il catalogo delle voci", async () => {
    await duplicaRigaSuGiorni("riga-1", [
      "2026-03-17",
      "2026-03-24",
      "2026-04-07",
    ]);

    // Oracolo della propagazione: se l'importo venisse rifotografato dal
    // catalogo, l'asserzione sui campi passerebbe comunque per coincidenza.
    expect(mockVoceRimborsoTrasferta.findUnique).not.toHaveBeenCalled();
  });

  it("restituisce il numero di giorni creati e invalida ciascuno di essi", async () => {
    const giorni = ["2026-03-17", "2026-03-24", "2026-04-07"];

    const result = await duplicaRigaSuGiorni("riga-1", giorni);

    expect(result).toEqual({
      success: true,
      giorniCreati: 3,
      righeIds: ["copia-1", "copia-2", "copia-3"],
    });
    for (const giorno of giorni) {
      aspettatiPercorsiInvalidati(giorno);
    }
  });

  it("deduplica i giorni ripetuti ed esclude il giorno di origine", async () => {
    const result = await duplicaRigaSuGiorni("riga-1", [
      "2026-03-17",
      "2026-03-17",
      GIORNO_ORIGINE,
    ]);

    expect(result.success).toBe(true);
    expect(result.giorniCreati).toBe(1);
    expect(mockRigaAttivita.createManyAndReturn).toHaveBeenCalledTimes(1);
    expect(mockRigaAttivita.createManyAndReturn).toHaveBeenCalledWith({
      select: { id: true },
      data: [copiaAttesaPer("2026-03-17")],
    });
  });

  it("registra per ogni giorno le ore scelte e, dove mancano, quelle della riga di origine", async () => {
    const giorni = ["2026-03-17", "2026-03-24", "2026-04-07"];

    const result = await duplicaRigaSuGiorni("riga-1", giorni, null, {
      "2026-03-17": 3,
      "2026-04-07": 2.25,
      // Un giorno che non è una destinazione viene ignorato.
      "2026-05-05": 8,
    });

    expect(result.success).toBe(true);
    expect(mockRigaAttivita.createManyAndReturn).toHaveBeenCalledWith({
      select: { id: true },
      data: [
        { ...copiaAttesaPer("2026-03-17"), ore: 3 },
        copiaAttesaPer("2026-03-24"),
        { ...copiaAttesaPer("2026-04-07"), ore: 2.25 },
      ],
    });
  });

  it.each([
    ["zero", 0],
    ["oltre le 24 ore", 24.5],
    ["con più di due decimali", 1.234],
    ["non numeriche", "3" as unknown as number],
    ["non finite", Number.NaN],
  ])("rifiuta ore %s su un giorno senza creare alcuna riga", async (_caso, ore) => {
    const result = await duplicaRigaSuGiorni("riga-1", ["2026-03-17", "2026-03-24"], null, {
      "2026-03-24": ore,
    });

    expect(result.success).toBe(false);
    expect(result.error).toContain("24/03/2026");
    expect(mockRigaAttivita.createManyAndReturn).not.toHaveBeenCalled();
    aspettataNessunaInvalidazione();
  });

  it("rifiuta ore per giorno che non siano un elenco di valori per data", async () => {
    const result = await duplicaRigaSuGiorni(
      "riga-1",
      ["2026-03-17"],
      null,
      [3] as unknown as Record<string, number>
    );

    expect(result.success).toBe(false);
    expect(mockRigaAttivita.createManyAndReturn).not.toHaveBeenCalled();
    aspettataNessunaInvalidazione();
  });

  it("rifiuta una lista di giorni vuota senza scrivere né invalidare", async () => {
    const result = await duplicaRigaSuGiorni("riga-1", []);

    expect(result.success).toBe(false);
    expect(result.error).toBeTruthy();
    expect(mockRigaAttivita.createManyAndReturn).not.toHaveBeenCalled();
    aspettataNessunaInvalidazione();
  });

  it("rifiuta una lista con il solo giorno di origine senza scrivere né invalidare", async () => {
    const result = await duplicaRigaSuGiorni("riga-1", [GIORNO_ORIGINE]);

    expect(result.success).toBe(false);
    expect(result.error).toBeTruthy();
    expect(mockRigaAttivita.createManyAndReturn).not.toHaveBeenCalled();
    aspettataNessunaInvalidazione();
  });

  it("rifiuta una data malformata senza scrivere né invalidare", async () => {
    const result = await duplicaRigaSuGiorni("riga-1", ["11/03/2026"]);

    expect(result.success).toBe(false);
    expect(result.error).toBeTruthy();
    expect(mockRigaAttivita.createManyAndReturn).not.toHaveBeenCalled();
    aspettataNessunaInvalidazione();
  });

  it("rifiuta la duplicazione di una riga con offerta da definire", async () => {
    mockRigaAttivita.findUnique.mockResolvedValue({ ...rigaSorgenteMock(), offertaId: null });

    const result = await duplicaRigaSuGiorni("riga-1", ["2026-03-17"]);

    expect(result).toEqual({
      success: false,
      error: "Assegna un'offerta alla riga prima di duplicarla",
    });
    expect(mockRigaAttivita.createManyAndReturn).not.toHaveBeenCalled();
    aspettataNessunaInvalidazione();
  });

  it("rifiuta la duplicazione quando l'offerta non è più attiva", async () => {
    mockOfferta.findUnique.mockResolvedValue({
      clienteId: "cliente-1",
      attiva: false,
    });

    const result = await duplicaRigaSuGiorni("riga-1", ["2026-03-17"]);

    expect(result.success).toBe(false);
    expect(result.error).toBe("L'offerta non è più attiva");
    expect(mockRigaAttivita.createManyAndReturn).not.toHaveBeenCalled();
    aspettataNessunaInvalidazione();
  });

  it("rifiuta la copia quando l'offerta non è più abilitata per il collaboratore, senza scrivere né invalidare", async () => {
    mockAbilitazioneOfferta.findUnique.mockResolvedValue(null);

    const result = await duplicaRigaSuGiorni("riga-1", ["2026-03-17", "2026-04-07"]);

    expect(result).toEqual({
      success: false,
      error: "L'offerta della riga non è più abilitata per te",
    });
    expect(mockAbilitazioneOfferta.findUnique).toHaveBeenCalledWith({
      where: {
        collaboratoreId_offertaId: {
          collaboratoreId: "collab-giulia",
          offertaId: "offerta-1",
        },
      },
      select: { id: true },
    });
    expect(mockRigaAttivita.createManyAndReturn).not.toHaveBeenCalled();
    aspettataNessunaInvalidazione();
  });

  it("rifiuta la riga di un altro collaboratore", async () => {
    mockRigaAttivita.findUnique.mockResolvedValue({
      ...rigaSorgenteMock(),
      collaboratoreId: "collab-altro",
    });

    const result = await duplicaRigaSuGiorni("riga-altrui", ["2026-03-17"]);

    expect(result.success).toBe(false);
    expect(result.error).toContain("altro collaboratore");
    expect(mockRigaAttivita.createManyAndReturn).not.toHaveBeenCalled();
    aspettataNessunaInvalidazione();
  });

  it("rifiuta la duplicazione con profilo collaboratore assente, senza leggere la riga", async () => {
    mockRisolviProfiloCollaboratoreCorrente.mockResolvedValue({ stato: "ASSENTE" });

    const result = await duplicaRigaSuGiorni("riga-1", ["2026-03-17"]);

    expect(result.success).toBe(false);
    expect(result.error).toContain("profilo Collaboratore");
    expect(mockRigaAttivita.findUnique).not.toHaveBeenCalled();
    expect(mockRigaAttivita.createManyAndReturn).not.toHaveBeenCalled();
    aspettataNessunaInvalidazione();
  });
});

// ═══════════════════════════════════════════════════════════════

describe("annullaIncolla", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRisolviProfiloCollaboratoreCorrente.mockResolvedValue({
      stato: "ATTIVO",
      collaboratore: collaboratoreMock(),
    });
    mockRigaAttivita.findMany.mockResolvedValue([
      { data: new Date(Date.UTC(2026, 2, 17)) },
      { data: new Date(Date.UTC(2026, 3, 7)) },
    ]);
    mockRigaAttivita.deleteMany.mockResolvedValue({ count: 2 });
  });

  it("rimuove con una sola cancellazione le sole righe indicate del collaboratore e invalida i giorni", async () => {
    const result = await annullaIncolla(["copia-1", "copia-2"]);

    const dove = { id: { in: ["copia-1", "copia-2"] }, collaboratoreId: "collab-giulia" };
    expect(mockRigaAttivita.deleteMany).toHaveBeenCalledTimes(1);
    expect(mockRigaAttivita.deleteMany).toHaveBeenCalledWith({ where: dove });
    expect(result).toEqual({ success: true, righeEliminate: 2 });
    aspettatiPercorsiInvalidati("2026-03-17");
    aspettatiPercorsiInvalidati("2026-04-07");
  });

  it("rifiuta una lista vuota senza cancellare né invalidare", async () => {
    const result = await annullaIncolla([]);

    expect(result.success).toBe(false);
    expect(mockRigaAttivita.deleteMany).not.toHaveBeenCalled();
    aspettataNessunaInvalidazione();
  });

  it("rifiuta con profilo collaboratore assente senza cancellare", async () => {
    mockRisolviProfiloCollaboratoreCorrente.mockResolvedValue({ stato: "ASSENTE" });

    const result = await annullaIncolla(["copia-1"]);

    expect(result.success).toBe(false);
    expect(mockRigaAttivita.deleteMany).not.toHaveBeenCalled();
    aspettataNessunaInvalidazione();
  });
});
