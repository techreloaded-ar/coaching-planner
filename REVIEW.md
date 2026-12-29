# Istruzioni per la code review

Scrivi commenti e riepilogo in italiano.

Questa è una review **tecnica**: sicurezza, integrità dei dati, performance, architettura e
manutenibilità. Non valutare se la funzionalità corrisponde alla richiesta, i testi
dell'interfaccia o le scelte di UX: li verifica una persona.

## Cosa è Important

Riserva Important ai problemi che vale la pena correggere prima del merge:

- accesso a dati o operazioni senza il permesso corretto, oppure dati privati o segreti esposti;
- perdita, duplicazione o corruzione di dati, comprese le race condition;
- importi calcolati o arrotondati in modo errato;
- migrazioni che perdono dati o non sono compatibili con la versione dell'app ancora in esercizio;
- query o elaborazioni il cui costo cresce con lo storico delle attività, su una pagina o una route
  di uso quotidiano;
- errori tecnici che causano crash, blocchi o stati incoerenti;
- violazioni dei confini architetturali descritti sotto.

Tutto il resto è al massimo Nit. Riporta **al massimo cinque Nit** per review, scegliendo quelli con
più impatto sulla manutenibilità.

## Prove richieste

- Ogni rilievo cita `file:riga` e descrive uno scenario concreto: quale input o stato porta a quale
  conseguenza. Se non riesci a descriverlo, non riportarlo.
- Prima di segnalare un controllo mancante, segui la chiamata: la guardia può trovarsi nella funzione
  di `src/lib` invocata, non nella route (per esempio `reportFatturazioneClientiMese`).
- Per le performance indica che cosa fa crescere il costo (righe, offerte, collaboratori, mesi).
  Non segnalare micro-ottimizzazioni.
- Se lo stesso problema si ripete, fai un solo commento ed elenca gli altri punti.
- Per una vulnerabilità descrivi causa e correzione, senza istruzioni per sfruttarla.

## Sicurezza

- **Ogni Server Action esportata è un endpoint pubblico.** Deve verificare il permesso prima di
  leggere o scrivere dati, con `richiediPermessoApi`, `richiediAlmenoUnPermessoApi` o una guardia che
  le richiama. Il controllo nella pagina, nel layout o in `src/proxy.ts` non basta: il proxy verifica
  solo la sessione, non i permessi. Se prima della guardia c'è solo una lettura che non espone dati
  significativi, il rilievo è Nit.
- Il permesso richiesto è quello dell'area giusta in `src/domain/permessi.ts`. Segnala le nuove
  **autorizzazioni** decise sul ruolo (`ruolo === "AMMINISTRATORE"`) invece che sul permesso. Il
  confronto sul ruolo è corretto quando il ruolo è il dato gestito: anagrafica utenti, etichette,
  protezione dell'ultimo amministratore.
- Un id arrivato dal browser è solo una richiesta. Il collaboratore di un foglio attività si ottiene
  da `src/lib/foglio-attivita.ts` o da `src/lib/dal.ts`; le funzioni `...PerCollaboratoreAutorizzato`
  non ricevono mai un id preso direttamente da URL, form o body.
- Le modifiche a una riga verificano che appartenga al collaboratore autorizzato.
- I valori di `FormData`, query string e JSON sono validati sul server. I tipi TypeScript e i cast
  `as string` non sono una validazione. I valori derivati, come tariffe e totali, si ricalcolano sul
  server.
- Le route che restituiscono dati personali o economici usano `rispostaDatiPrivati` o
  `INTESTAZIONI_DATI_PRIVATI`, e non rimandano al client i dettagli degli errori interni.
- Nuove eccezioni in `classificaRichiesta` (`src/proxy.ts`) sono Important, salvo che la route
  verifichi da sé l'accesso.
- Il codice attivo con `E2E_TEST_MODE` rifiuta le richieste quando la variabile non vale `"true"` e
  non indebolisce il percorso di produzione.
- Token OAuth: i nuovi salvataggi passano da `src/lib/cifratura-token.ts`; nessun token arriva al
  client.
- Nei log non compaiono token, segreti, email, contenuti del calendario o note delle attività.
- SQL grezzo solo con template parametrizzati (`Prisma.sql`, `$executeRaw` con template), mai
  `$queryRawUnsafe` o `$executeRawUnsafe` con valori esterni.
- Dati inviati a servizi esterni (Jev/OpenRouter, Google, SMTP): segnala ogni nuovo campo personale
  rispetto a quanto documentato in `src/lib/jev.ts`.
- Le variabili `NEXT_PUBLIC_*` finiscono nel browser: non devono contenere segreti.

## Integrità dei dati e concorrenza

- Più scritture che devono riuscire insieme stanno in una `$transaction`.
- Una scrittura che dipende da una lettura precedente (progressivi, limiti, «almeno un
  amministratore») è protetta da vincolo univoco, advisory lock o isolamento `Serializable`. Le
  transazioni `Serializable` sulle richieste degli utenti passano da
  `eseguiConRetrySerializzazione`.
- Una transazione da sola non impedisce le sovrapposizioni: con l'isolamento predefinito, chi sostituisce
  le righe figlie (cancella e ricrea) deve prima bloccare la riga padre, per esempio aggiornandola.
- Dentro una transazione, o un callback che può essere ritentato, non ci sono chiamate di rete, email,
  `redirect` o `revalidatePath`.
- Le query dentro `$transaction(async (tx) => ...)` usano `tx`, non `db`.
- Gli invii automatici e i job in `src/app/api/cron` possono essere ripetuti senza produrre doppioni.
- Gli importi digitati si convertono in centesimi o in `Decimal`, senza `parseFloat`.
  L'arrotondamento al centesimo è esplicito e coerente con le funzioni di `src/domain`.
- Le date civili usano gli helper di `src/domain/calendario`. Segnala i calcoli che dipendono dal fuso
  del server.

## Migrazioni Prisma

- Ogni modifica a `prisma/schema.prisma` ha la migrazione corrispondente. Le migrazioni già presenti
  sul branch di base non si modificano.
- Colonne obbligatorie su tabelle esistenti hanno un default o un backfill.
- `DROP`, rinomine e cambi di tipo: verifica che i dati siano conservati e che la versione precedente
  dell'app continui a funzionare durante il rilascio.
- Una nuova relazione dichiara un `onDelete` adatto: attività e documenti economici non spariscono per
  una cancellazione a cascata.
- Una nuova foreign key può bloccare cancellazioni già esistenti. Cerca `delete` e `deleteMany` sulla
  tabella referenziata anche nei file non toccati dalla PR, compresi il reset di
  `src/lib/importer-legacy/servizio.ts` e quello di `scripts/importa-storico/index.ts`.
- PostgreSQL non crea indici sulle foreign key. Se una nuova query filtra, unisce o ordina su una
  tabella che cresce nel tempo, verifica che esista un indice adatto.

## Performance

- Nessuna query dentro cicli, `map` o componenti ripetuti: si usano `in`, `include`/`select`,
  `groupBy` o una sola lettura con una `Map`.
- Somme, conteggi e filtri su `RigaAttivita` e sulle altre tabelle che crescono si fanno nel database
  (`groupBy`, `aggregate`, `count`). Il dettaglio si legge solo per gli elementi mostrati.
- Le letture di tabelle che crescono hanno un limite: intervallo di date, id o paginazione
  (`src/lib/paginazione.ts`). Una `findMany` senza limite su una piccola tabella anagrafica è
  accettabile.
- `select` invece di `include` completo quando servono pochi campi di relazioni ripetute su molte righe.
- Letture indipendenti in parallelo con `Promise.all`; nessuna cascata evitabile di richieste, né sul
  server né sul client.
- Le chiamate di rete dal server hanno un timeout (`AbortSignal.timeout`) e un comportamento definito
  in caso di errore. Quelle ripetute hanno un limite di parallelismo.
- `"use client"` sta il più in basso possibile. Segnala librerie pesanti o grandi quantità di dati
  spostate nel browser senza motivo.
- Dopo una scrittura si invalidano solo i percorsi che mostrano quei dati, ma tutti quelli
  necessari.

## Architettura

- `src/domain`: regole e calcoli puri. Non importa Next.js, React, `src/lib`, `src/app` o
  `src/components`; da Prisma accetta solo `import type`.
- `src/lib`: accesso ai dati, autorizzazione e integrazioni. I moduli che usano database, segreti o
  sessione importano `server-only`. Non dipende da `src/app` né, per le nuove modifiche, da
  `src/components`.
- `src/app`: pagine, route e action sottili. Segnala regole di business o calcoli economici scritti
  in componenti, route o action invece che in `src/domain`.
- I Client Component non importano codice Prisma eseguibile né `src/lib/db.ts`, e ricevono solo dati
  serializzabili: niente `Decimal`.
- Il client Prisma è solo `db` da `src/lib/db.ts`: nessun nuovo `PrismaClient` nell'applicazione.
- Segnala la duplicazione di una regola o di un helper già esistente, citando quello da riusare.
- Il progetto usa una versione di Next.js con API diverse da quelle più diffuse: prima di segnalare
  un'API come errata, verifica in `AGENTS.md` e nel codice esistente.

## Codice difficile da mantenere

Sono Nit, salvo che nascondano un errore concreto:

- componenti o funzioni che la PR crea o fa crescere molto mescolando più responsabilità: proponi una
  divisione precisa. La sola lunghezza del file non è un motivo sufficiente;
- `any`, cast e `!` che nascondono un caso reale, errori ignorati con un `catch` vuoto;
- `useEffect` usati per derivare stato calcolabile durante il render;
- codice morto, astrazioni con un solo utilizzo, nuove dipendenze per compiti già coperti;
- nomi ambigui: il progetto preferisce nomi parlanti, in italiano, a nomi brevi.

## Test

Segnala l'assenza di test solo quando la PR introduce o modifica permessi, calcoli economici,
concorrenza o migrazioni con trasformazione dei dati. Indica il caso preciso da coprire.

## Non segnalare

- Quello che la CI verifica già: lint, formattazione, errori di tipo, test falliti.
- Preferenze di stile e differenze di formattazione tra file.
- `src/generated/`, `package-lock.json`, `docs/`, `.archetipo/`, `.agents/`, `.claude/`, `.plans/`.
- In `tests/`, `prisma/seed*.ts` e `scripts/`: solo problemi gravi e quasi certi, come segreti reali,
  dati reali di persone o clienti, operazioni distruttive sul database sbagliato.
- Problemi già presenti nel codice non toccato dalla PR, salvo che siano Important e che la modifica
  li renda raggiungibili o li aggravi.
