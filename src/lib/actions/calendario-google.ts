"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { richiediCollaboratoreCorrente } from "@/lib/dal";
import { LUNGHEZZA_MASSIMA_INDICAZIONI_PROPOSTE } from "@/domain/calendario-google";

/**
 * Scollega il calendario Google del collaboratore corrente rimuovendo il token
 * di rinnovo salvato. Gli eventi già confermati o rifiutati restano gestiti.
 */
export async function scollegaCalendarioGoogle(): Promise<void> {
  const collaboratore = await richiediCollaboratoreCorrente();
  if (!collaboratore) return;

  await db.collegamentoCalendarioGoogle.deleteMany({
    where: { collaboratoreId: collaboratore.id },
  });

  // Lo stato del connettore arriva alla modale Impostazioni dalla struttura
  // dell'applicazione, comune a tutte le aree: si rinnova dal layout radice.
  revalidatePath("/", "layout");
}

/**
 * Salva le indicazioni personali del collaboratore corrente per le proposte
 * dal calendario. Spazi iniziali e finali sono tolti; un testo vuoto le cancella.
 */
export async function salvaIndicazioniProposteCalendario(
  indicazioni: string
): Promise<{ success: boolean; error?: string }> {
  const collaboratore = await richiediCollaboratoreCorrente();
  if (!collaboratore) {
    return { success: false, error: "Profilo collaboratore non operativo" };
  }
  if (typeof indicazioni !== "string") {
    return { success: false, error: "Indicazioni non valide" };
  }
  const testo = indicazioni.trim();
  if (testo.length > LUNGHEZZA_MASSIMA_INDICAZIONI_PROPOSTE) {
    return {
      success: false,
      error: `Le indicazioni possono avere al massimo ${LUNGHEZZA_MASSIMA_INDICAZIONI_PROPOSTE} caratteri`,
    };
  }

  await db.collaboratore.update({
    where: { id: collaboratore.id },
    data: { indicazioniProposteCalendario: testo || null },
  });

  // Come per lo scollegamento: la modale riceve il valore dalla struttura comune.
  revalidatePath("/", "layout");
  return { success: true };
}

/**
 * Rifiuta la proposta di un evento del calendario: l'evento non viene più
 * proposto al collaboratore corrente e nessuna riga viene creata.
 */
export async function rifiutaPropostaCalendario(
  eventoCalendarioId: string
): Promise<{ success: boolean; error?: string }> {
  const collaboratore = await richiediCollaboratoreCorrente();
  if (!collaboratore) {
    return { success: false, error: "Profilo collaboratore non operativo" };
  }

  if (typeof eventoCalendarioId !== "string" || eventoCalendarioId.trim() === "") {
    return { success: false, error: "Evento non valido" };
  }

  await db.eventoCalendarioGestito.createMany({
    data: [{ collaboratoreId: collaboratore.id, eventoCalendarioId }],
    skipDuplicates: true,
  });

  return { success: true };
}
