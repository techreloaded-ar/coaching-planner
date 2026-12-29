import { beforeEach, describe, expect, it, vi } from "vitest";

const { richiediPermessoApi, cercaOfferte } = vi.hoisted(() => ({
  richiediPermessoApi: vi.fn(),
  cercaOfferte: vi.fn(),
}));
vi.mock("@/lib/dal", () => ({ richiediPermessoApi }));
vi.mock("@/lib/db", () => ({ db: { offerta: { findMany: cercaOfferte } } }));
vi.mock("@/lib/report", () => ({ reportFatturazioneClientiMese: vi.fn() }));

import { offerteDelCliente } from "@/lib/emissione-fatture";

describe("offerteDelCliente", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    cercaOfferte.mockResolvedValue([{ id: "off-1" }]);
  });

  it("senza permesso non legge le offerte", async () => {
    richiediPermessoApi.mockRejectedValue(new Error("Accesso negato"));

    await expect(offerteDelCliente("cliente-1")).rejects.toThrow("Accesso negato");
    expect(cercaOfferte).not.toHaveBeenCalled();
  });

  it("con il permesso restituisce gli id delle offerte del cliente", async () => {
    await expect(offerteDelCliente("cliente-1")).resolves.toEqual(new Set(["off-1"]));
    expect(richiediPermessoApi).toHaveBeenCalledWith("GESTIRE_EMISSIONE_FATTURE");
  });
});
