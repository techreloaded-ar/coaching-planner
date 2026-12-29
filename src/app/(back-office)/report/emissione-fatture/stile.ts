// Classi condivise tra elenco e modulo di «Emissione fatture».

import type { StatoFattura } from "@/domain/emissione-fatture";

export const CLASSE_PULSANTE_NEUTRO =
  "inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-[10px] border border-zinc-200 bg-white text-sm font-medium text-testo-secondario shadow-sm transition-colors hover:bg-zinc-50 hover:text-zinc-800 disabled:cursor-not-allowed disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-800 dark:hover:bg-zinc-700 dark:hover:text-zinc-100";

export const CLASSE_PULSANTE_PRIMARIO =
  "inline-flex cursor-pointer items-center justify-center gap-2 rounded-[10px] bg-indigo-600 px-3 text-sm font-medium text-white shadow-sm transition-colors hover:bg-indigo-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500 disabled:cursor-not-allowed disabled:opacity-60";

export const CLASSE_PULSANTE_SECONDARIO =
  "inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-[9px] border border-indigo-200 bg-indigo-50 px-2.5 text-sm font-medium text-indigo-700 transition-colors hover:bg-indigo-100 disabled:cursor-not-allowed disabled:opacity-60 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300 dark:hover:bg-indigo-900/60";

export const CLASSE_PULSANTE_PERICOLO =
  "inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-[9px] border border-red-200 bg-white px-2.5 text-sm font-medium text-red-700 transition-colors hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-60 dark:border-red-900 dark:bg-zinc-800 dark:text-red-400 dark:hover:bg-red-950/40";

export const CLASSE_INTESTAZIONE =
  "border-b border-zinc-200 px-4 py-2 text-xs font-medium whitespace-nowrap text-testo-metadati dark:border-zinc-700";

export const CLASSE_CELLA =
  "border-b border-zinc-100 px-4 py-2.5 align-middle tabular-nums dark:border-zinc-700/50 [tr:last-child_&]:border-b-0";

export const CLASSE_CAMPO =
  "h-9 w-full rounded-[9px] border border-zinc-300 bg-white px-2.5 text-sm text-testo-principale shadow-sm outline-none transition focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 disabled:cursor-not-allowed disabled:border-dashed disabled:bg-zinc-100 disabled:text-zinc-400 dark:border-zinc-600 dark:bg-zinc-900 dark:focus:ring-indigo-900 dark:disabled:bg-zinc-800";

export const CLASSE_CAMPO_ERRORE = "border-red-400 focus:border-red-500 focus:ring-red-100 dark:border-red-500";

export const CLASSE_ETICHETTA = "mb-1.5 block text-xs font-semibold text-testo-secondario";

/** Colore del badge di ogni stato, dal grigio al verde dell'inviata. */
export const CLASSE_STATO: Record<StatoFattura, string> = {
  INCOMPLETA: "border-orange-200 bg-orange-50 text-orange-800 dark:border-orange-800 dark:bg-orange-950/60 dark:text-orange-300",
  DA_FARE: "border-zinc-300 bg-zinc-100 text-zinc-700 dark:border-zinc-600 dark:bg-zinc-800 dark:text-zinc-200",
  BOZZA: "border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-800 dark:bg-blue-950/60 dark:text-blue-300",
  DA_INVIARE: "border-purple-200 bg-purple-50 text-purple-700 dark:border-purple-800 dark:bg-purple-950/60 dark:text-purple-300",
  INVIATA: "border-green-200 bg-green-50 text-green-700 dark:border-green-800 dark:bg-green-950/60 dark:text-green-300",
};
