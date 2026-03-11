# Nuzlocke Tracker

Ein vollständiger Pokémon Nuzlocke-Tracker mit **manuellem Tracking** im Browser
und **Live-Tracking** über Emulator-Speicher (mGBA, RetroArch, DeSmuME).

---

## Features

### Web-App (Browser)
- **13+ Spiele** unterstützt: FireRed/LeafGreen, HeartGold/SoulSilver, Platin, Schwarz/Weiß, X/Y, ORAS, Sonne/Mond, Schwert/Schild, Karmesin/Purpur
- **Encounter-Tracking** pro Gebiet (gefangen / verpasst / übersprungen)
- **Team-Anzeige** mit Sprites, Typen, Level
- **Friedhof & Box** für verstorbene / gebox-te Pokémon
- **Statistiken**: Tode, Team-Größe, Fortschritt
- **Auto-Complete** für Pokémon-Namen (Gen 1–8)
- **Export/Import** als JSON
- **Offline-Speicherung** via localStorage
- **Live-Modus** (WebSocket zu Python-Server)

### Python Live-Server
- Liest Emulator-Speicher direkt (Linux + Windows)
- Unterstützt: **FireRed, LeafGreen, Emerald, HeartGold, SoulSilver, Platin**
- Sendet Updates per **WebSocket** an den Browser
- Erkennt Teamveränderungen & Tode automatisch

### mGBA Lua Script (Alternative)
- Läuft direkt in mGBA ohne Python
- Zeigt Team-Info als **On-Screen Display**
- Kann optional TCP-Daten an Python senden

---

## Schnellstart

### 1. Web-App öffnen (manueller Modus)
```bash
# Einfach index.html im Browser öffnen:
xdg-open index.html        # Linux
open index.html            # macOS
start index.html           # Windows
```
→ "Neuer Run" klicken → Spiel wählen → Los!

---

### 2. Live-Tracking (Emulator)

#### Option A: Python-Server (empfohlen)

**Voraussetzungen:**
```bash
cd python/
pip install -r requirements.txt
```

**Server starten:**
```bash
# FireRed in mGBA:
python server.py --game firered --emulator mgba

# Emerald in RetroArch:
python server.py --game emerald --emulator retroarch

# HeartGold in DeSmuME:
python server.py --game heartgold --emulator desmume

# Platin mit Debug-Ausgaben:
python server.py --game platinum --emulator desmume --debug
```

**Linux: Berechtigungen** (falls Fehler bei /proc/mem):
```bash
sudo python server.py --game firered
# ODER einmalig:
sudo setcap cap_sys_ptrace+eip $(which python3)
```

**Browser verbinden:**
1. `index.html` öffnen
2. ⚙ → WebSocket-URL: `ws://localhost:8765` → "Verbinden"
3. Grüner Punkt = verbunden ✓

---

#### Option B: mGBA Lua-Script

1. mGBA öffnen, Spiel laden
2. **Tools → Scripting → Neues Skript**
3. `lua/nuzlocke_tracker.lua` auswählen
4. Oben im Skript `CONFIG.GAME` anpassen (z.B. `"emerald"`)
5. Ausführen → Team erscheint als OSD im Emulator-Fenster

Für Browser-Integration:
```lua
CONFIG.USE_SOCKET = true   -- Zeile 18 im Lua-Skript
```
→ Python-Server muss laufen

---

## Unterstützte Spiele & Emulator-Kombis

| Spiel              | mGBA | RetroArch | DeSmuME | melonDS |
|--------------------|------|-----------|---------|---------|
| FireRed/LeafGreen  | ✓    | ✓         | -       | -       |
| Emerald            | ✓    | ✓         | -       | -       |
| HeartGold/SS       | -    | ✓         | ✓       | ✓       |
| Platin             | -    | ✓         | ✓       | ✓       |

---

## Projektstruktur

```
Nuzlocke/
├── index.html              # Web-App (einfach öffnen!)
├── css/
│   └── style.css           # Dark-Theme Styling
├── js/
│   ├── data.js             # Pokémon-Daten (Gen 1-8) + Spielrouten
│   └── app.js              # App-Logik
├── python/
│   ├── server.py           # WebSocket-Server + Emulator-Koordination
│   ├── memory_reader.py    # Speicher-Leser (Linux/Windows)
│   └── requirements.txt
├── lua/
│   └── nuzlocke_tracker.lua # mGBA Lua Script
└── README.md
```

---

## Nuzlocke-Regeln (zur Erinnerung)

1. **Erster Encounter pro Gebiet** → das einzige fangbare Pokémon
2. **Ohnmacht = Tod** → sofort in den Friedhof
3. **Alle Pokémon benennen** (Nickname-Zwang)
4. **Optionale Klauseln**: Duplikaten-Klausel, Shiny-Klausel, etc.

---

## Troubleshooting

**Python-Server findet Emulator nicht:**
- Stelle sicher, dass mGBA/DeSmuME **geöffnet** und **ein Spiel geladen** ist
- Unter Linux: `ps aux | grep mgba` um PID zu prüfen

**Speicher-Adressen stimmen nicht:**
- Die Adressen können je nach ROM-Version leicht abweichen
- US-Versionen sind primär getestet (EUR/JPN können andere Adressen haben)
- Issue melden mit: Spiel-Version, Emulator, Symptom

**Browser verbindet nicht:**
- Python-Server muss **zuerst** gestartet werden
- URL muss `ws://localhost:8765` sein (nicht `http://`)
- Firewall prüfen (Port 8765)
