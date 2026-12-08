# Mosaico — PWA

Il gioco Android originale riscritto per il web (HTML + Canvas + JavaScript), senza librerie né build.

## Provarlo in locale

```bash
cd mosaico-pwa
python3 -m http.server 8000
# apri http://localhost:8000
```

Si può anche aprire `index.html` con un doppio clic per una prova veloce, ma installazione e gioco offline funzionano solo da un server (anche `localhost`).

## Pubblicarlo

Basta caricare la cartella così com'è su un hosting statico con HTTPS, ad esempio GitHub Pages, Netlify o Cloudflare Pages. I percorsi sono tutti relativi, quindi funziona anche in una sottocartella (es. `utente.github.io/mosaico/`).

Una volta aperto da telefono:
- **Android / Chrome**: menu ⋮ → *Installa app* (o *Aggiungi a schermata Home*)
- **iPhone / Safari**: Condividi → *Aggiungi alla schermata Home*

Dopo la prima apertura funziona anche offline.

## Struttura

| File | Contenuto |
|---|---|
| `index.html`, `style.css` | splash, scelta livelli, schermo di gioco |
| `game.js` | tutta la logica (porting di MainGamePanel, Coord, Timer, SceltaLivelli, Particle, Sounds) |
| `sw.js` | service worker: cache di tutti i file per il gioco offline |
| `manifest.webmanifest`, `icons/` | installazione come app |
| `img/levels/` | 60 immagini dei livelli (convertite in WebP) |
| `img/thumbs/` | 60 miniature |
| `audio.js` | i 4 suoni originali (mp3 incorporati) |
| `img/ui/`, `fonts/` | grafica e font originali |

## Aggiornare il gioco

Se modifichi dei file, cambia `VERSION` in `sw.js` (es. `mosaico-v2`), altrimenti chi l'ha già installato continua a vedere la versione in cache. Se aggiungi dei file, aggiungili anche all'elenco `ASSETS`.

## Differenze rispetto all'APK

- Il salvataggio dei livelli sbloccati usa `localStorage` invece di un file interno.
- C'è un pulsante "‹" per tornare ai livelli (su Android funziona anche il tasto indietro di sistema).
- Su schermi molto allungati l'immagine riempie lo schermo ritagliando un po' i lati invece di deformarsi. Su tablet e desktop resta centrata.
- Lo splash si può saltare con un tocco.
- Se la finestra del gioco viene nascosta (un'altra app sopra, schermo spento) la partita va in **pausa** invece di tornare alla scelta livelli; si riprende con un tocco.
- Lo sfondo a strisce blu della scelta livelli è vettoriale (`img/ui/bk.svg`, 33 KB), nitido a qualsiasi risoluzione.
- Su iPhone, con l'interruttore silenzioso attivo, il gioco è muto.
- I livelli sono 60, il timer è di 40 secondi e ci sono i due schemi di tasselli: come nell'originale.
