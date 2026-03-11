#!/usr/bin/env python3
"""
Nuzlocke Tracker - Live Server
================================
Liest Emulator-Speicher (mGBA / RetroArch) und sendet
Team/Encounter-Updates per WebSocket an den Browser-Tracker.

Unterstützte Spiele:
  - FireRed / LeafGreen  (GBA)
  - Emerald              (GBA)
  - HeartGold/SoulSilver (NDS, via DeSmuME/melonDS)
  - Platin               (NDS)

Start:
  pip install -r requirements.txt
  python server.py --game firered

Flags:
  --game firered|emerald|heartgold|platinum   (Pflicht)
  --emulator mgba|retroarch|desmume|melonds   (Standard: mgba)
  --port 8765                                  (WebSocket-Port)
  --poll 1.0                                   (Sekunden zwischen Polls)
  --debug                                      (Verbose Logging)
"""

import asyncio
import json
import logging
import argparse
import sys
import time

try:
    import websockets
except ImportError:
    print("Fehler: 'websockets' nicht installiert. Bitte: pip install websockets")
    sys.exit(1)

from memory_reader import MemoryReader, GameNotSupportedError

# ---- Logging ----
logging.basicConfig(
    level=logging.INFO,
    format='[%(asctime)s] %(levelname)s %(message)s',
    datefmt='%H:%M:%S',
)
log = logging.getLogger('nuzlocke')

# ---- Global State ----
clients        = set()
last_team      = []
last_encounter = None


async def broadcast(message: dict):
    """Sendet JSON an alle verbundenen Browser-Clients."""
    if not clients:
        return
    payload = json.dumps(message)
    disconnected = set()
    for ws in list(clients):
        try:
            await ws.send(payload)
        except Exception:
            disconnected.add(ws)
    clients.difference_update(disconnected)


async def handle_client(websocket):
    """Neuer Browser-Client verbunden."""
    clients.add(websocket)
    addr = websocket.remote_address
    log.info(f"Browser verbunden: {addr}")
    try:
        # Sofort aktuellen Stand senden
        if last_team:
            await websocket.send(json.dumps({'type': 'team_update', 'team': last_team}))
        await websocket.wait_closed()
    finally:
        clients.discard(websocket)
        log.info(f"Browser getrennt: {addr}")


async def poll_emulator(reader: MemoryReader, poll_interval: float):
    """Fragt regelmäßig den Emulator-Speicher ab und broadcastet Änderungen."""
    global last_team, last_encounter

    log.info("Emulator-Polling gestartet (Interval: %.1fs)", poll_interval)

    while True:
        try:
            team = reader.read_team()
            if team != last_team:
                log.info("Team-Update: %s", [(p['species_name'], p['level']) for p in team if p])
                last_team = team
                await broadcast({'type': 'team_update', 'team': team})

            enc = reader.read_wild_encounter()
            if enc and enc != last_encounter:
                log.info("Wild Encounter: %s in %s", enc.get('species_name'), enc.get('location'))
                last_encounter = enc
                await broadcast({'type': 'encounter', **enc})

        except Exception as e:
            log.warning("Polling-Fehler: %s", e)

        await asyncio.sleep(poll_interval)


async def main(args):
    log.info("Nuzlocke Live-Server startet...")
    log.info("Spiel: %s | Emulator: %s | Port: %d", args.game, args.emulator, args.port)

    # Memory Reader initialisieren
    try:
        reader = MemoryReader(game=args.game, emulator=args.emulator, debug=args.debug)
        reader.connect()
        log.info("Emulator gefunden (PID: %s)", reader.pid)
    except GameNotSupportedError as e:
        log.error("Spiel nicht unterstützt: %s", e)
        sys.exit(1)
    except RuntimeError as e:
        log.error("Emulator nicht gefunden: %s", e)
        log.error("Stelle sicher, dass %s läuft und das Spiel geladen ist.", args.emulator)
        sys.exit(1)

    # WebSocket-Server + Polling parallel starten
    async with websockets.serve(handle_client, '127.0.0.1', args.port):
        log.info("WebSocket-Server läuft auf ws://127.0.0.1:%d", args.port)
        log.info("Öffne index.html im Browser und klicke 'Verbinden'.")
        await poll_emulator(reader, args.poll)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description='Nuzlocke Live-Tracker Server')
    parser.add_argument('--game',     required=True,
                        choices=['firered', 'leafgreen', 'emerald', 'heartgold', 'soulsilver', 'platinum'],
                        help='Welches Pokémon-Spiel läuft')
    parser.add_argument('--emulator', default='mgba',
                        choices=['mgba', 'retroarch', 'desmume', 'melonds', 'bizhawk'],
                        help='Welcher Emulator wird benutzt')
    parser.add_argument('--port',     type=int, default=8765, help='WebSocket-Port (Standard: 8765)')
    parser.add_argument('--poll',     type=float, default=1.0, help='Poll-Interval in Sekunden')
    parser.add_argument('--debug',    action='store_true', help='Debug-Ausgaben anzeigen')
    args = parser.parse_args()

    if args.debug:
        logging.getLogger().setLevel(logging.DEBUG)

    try:
        asyncio.run(main(args))
    except KeyboardInterrupt:
        log.info("Server beendet.")
