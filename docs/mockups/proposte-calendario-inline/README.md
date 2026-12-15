# Proposte dal calendario: elenco contenuto e modifica inline

Mockup isolato del pannello «Proposte dal calendario» nel dettaglio giornata
(`/attivita/[data]`). Nessun file di `src/` è toccato: `index.html` si apre
direttamente nel browser ed è un prototipo interattivo (conferma, modifica,
rifiuta, aggiungi riga).

## Decisioni rappresentate

- **Altezza massima**: l'elenco scorre dentro il pannello (circa tre proposte e
  mezza a vista), l'avviso con il numero e il form restano fermi.
- **Niente chip «Suggerito dall'AI»**: l'AI resta nominata una sola volta, nella
  sintesi dell'avviso («5 pronte da confermare · 3 da completare»).
- **Descrizione e ore modificabili sul posto**, su ogni proposta; «Conferma» usa
  i valori scritti, «Modifica» li porta nel form.
- Sulle proposte senza cliente e offerta l'azione principale diventa
  **«Scegli cliente e offerta»** (apre il form, come l'attuale «Modifica»).
- **«Aggiungi riga» non chiude il pannello e non rilegge il calendario**: il
  contatore nella barra del mockup resta a 1 e lo scorrimento non si muove.

## Varianti (barra in alto)

Scelta e sviluppata la **variante B**; A e C restano nel prototipo come confronto.

| Variante | Come distingue pronte e da completare |
| --- | --- |
| A · Due gruppi | Due sezioni con intestazione che resta in vista; si perde l'ordine cronologico unico. |
| B · Segno a margine | Ordine cronologico; pallino pieno accanto all'orario per le pronte, anello tratteggiato ambra per le altre. |
| C · Superficie | Ordine cronologico; scheda bianca piena per le pronte, contorno tratteggiato per le bozze da completare. |

La barra permette anche di passare da 8 a 3 proposte e al tema scuro.
