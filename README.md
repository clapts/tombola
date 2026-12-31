# Tombola

Tombola da festa per telefoni. I giocatori aprono il sito, scrivono il nome e mostrano un QR. Il master lo scansiona, dà le cartelle e conduce la partita da `/master`. Nessun account e nessun pagamento: gli importi servono solo a pesare i premi.

## Mettere online con Coolify

1. **New Resource → Public Repository**, incolla l'URL di questa repo, build pack **Dockerfile**.
2. **Ports Exposes**: `3000`. **Domains**: `https://tombola.ddone.it` (serve https, altrimenti i telefoni non danno la fotocamera).
3. **Environment Variables**: `MASTER_CODE` con le 6 cifre del master. Senza, nessuno può entrare come master.
4. **Persistent Storage**: un volume montato su `/data`, così un nuovo deploy non cancella la partita.
5. Tieni **una sola replica**: la partita vive nella memoria di un processo.

Il record DNS di `tombola.ddone.it` deve puntare alla VPS. `https://tombola.ddone.it/healthz` dice se il server è in piedi e se riesce a salvare.

| Variabile | Predefinito | |
|---|---|---|
| `MASTER_CODE` | nessuno | Codice del master, obbligatorio |
| `PORT` | `3000` | |
| `DATA_DIR` | `/data` (Docker) | Dove viene salvata la partita |
| `PUBLIC_URL` | dal proxy | Indirizzo scritto nei QR, se quello rilevato fosse sbagliato |

## In locale

```
cp .env.example .env
npm install
npm start
```

- `npm test` controlla cartelle, regole e premi.
- `npm run demo` gioca una partita con 30 giocatori simulati e misura i pacchetti (`-- --giocatori 300` per il carico).
- `npm run demo -- --resta` lascia 30 giocatori collegati, mentre la partita la conduci tu.

## Codici

- **Giocatore**: 4 cifre con il cancelletto, `K #4821`. Resta lo stesso finché il telefono è lo stesso, anche se cambia nome o ricarica. Chi rientra da un altro browser riceve un codice nuovo.
- **Cartella**: 4 cifre, nuove a ogni partita. Un codice non indica mai sia una persona sia una cartella.

## Regole

- Cartelle a serie di 6 che coprono i numeri da 1 a 90: 3 righe da 5 numeri, da 1 a 3 numeri per colonna. Ogni serie valida ha la stessa probabilità. Cartelle ed estrazioni usano `crypto.randomInt`.
- Ogni premio esce una volta sola. Se più righe lo completano con lo stesso numero, si divide.
- Una riga che ha vinto non può vincere altri premi di riga. La tombola vale sempre.
- Quote predefinite: ambo 10%, terno 15%, quaterna 20%, cinquina 25%, tombola 30%. Si cambiano prima di ogni partita.
- Le quote dei premi spenti vanno agli altri in proporzione. I premi rimasti senza vincitore si sommano alla tombola.
- La partita si ferma a ogni vincita finché il master non preme Riprendi.

## Pacchetti

Una connessione WebSocket per telefono, messaggi binari ([public/proto.js](public/proto.js)). Un numero estratto è 1 byte di contenuto, una cartella 17. Le croci restano sul telefono e non passano dal server.
