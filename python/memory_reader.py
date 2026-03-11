#!/usr/bin/env python3
"""
Nuzlocke Tracker - Memory Reader
==================================
Liest Pokémon-Teamdaten direkt aus dem laufenden Emulator-Prozess.

Unterstützte Plattformen:
  - Linux:   /proc/{pid}/mem
  - Windows: ReadProcessMemory (win32api)
  - macOS:   mach_vm_read (via ctypes)

GBA-Adressraum:
  0x02000000 - 0x0203FFFF  EWRAM (256 KB) - Haupt-RAM, hier liegt die Teamdaten
  0x03000000 - 0x03007FFF  IWRAM (32 KB)

NDS-Adressraum:
  0x02000000 - 0x023FFFFF  Main RAM (4 MB)
"""

import os
import sys
import struct
import ctypes
import logging
import platform
import re
from typing import Optional, List, Dict, Any

log = logging.getLogger('nuzlocke.memory')


class GameNotSupportedError(Exception):
    pass


# ---- Pokémon Name Tables (Spiel-interne IDs → Name) ----
# Nur häufig angetroffene Pokémon für FireRed/Emerald/HGSS/Platin
# (Vollständige Tabellen sind in games/*.py)

GEN3_SPECIES = {
    1:'Bisasam',2:'Bisaknosp',3:'Bisaflor',4:'Glumanda',5:'Glutexo',6:'Glurak',
    7:'Schiggy',8:'Schillok',9:'Turtok',10:'Raupy',11:'Safcon',12:'Smettbo',
    13:'Hornliu',14:'Kokuna',15:'Bibor',16:'Taubsi',17:'Tauboga',18:'Tauboss',
    19:'Rattfratz',20:'Rattikarl',21:'Habitak',22:'Ibitak',23:'Ekan',24:'Arbok',
    25:'Pikachu',26:'Raichu',27:'Sandan',28:'Sandamer',29:'Nidoran♀',30:'Nidorina',
    31:'Nidoqueen',32:'Nidoran♂',33:'Nidorino',34:'Nidoking',35:'Piepi',36:'Pixi',
    37:'Vulpix',38:'Ninetales',39:'Pummeluff',40:'Knuddeluff',41:'Zubat',42:'Golbat',
    43:'Myrapla',44:'Duflor',45:'Giflor',46:'Paras',47:'Parasek',48:'Bluzuk',49:'Omot',
    50:'Digda',51:'Digdri',52:'Mauzi',53:'Snobilikat',54:'Enton',55:'Entoron',
    56:'Menki',57:'Rasaff',58:'Fukano',59:'Arkani',60:'Quapsel',61:'Quaputzi',62:'Quappo',
    63:'Abra',64:'Kadabra',65:'Simsala',66:'Machollo',67:'Maschock',68:'Machomei',
    69:'Knofensa',70:'Ultrigaria',71:'Sarzenia',72:'Tentacha',73:'Tentoxa',
    74:'Kleinstein',75:'Georok',76:'Geowaz',77:'Ponita',78:'Rapidash',
    79:'Flegmon',80:'Lahmus',81:'Magnetilo',82:'Magneton',83:'Porenta',
    84:'Dodu',85:'Dodri',86:'Jurob',87:'Jugong',88:'Sleima',89:'Sleimok',
    90:'Muschas',91:'Austos',92:'Nebulak',93:'Alpollo',94:'Gengar',95:'Onix',
    96:'Traumato',97:'Hypno',98:'Krabby',99:'Kingler',100:'Voltobal',101:'Lektrobal',
    102:'Owei',103:'Kokowei',104:'Tragosso',105:'Knogga',106:'Kicklee',107:'Nockchan',
    108:'Schlurp',109:'Smogon',110:'Smogmog',111:'Rihorn',112:'Rizeros',113:'Chaneira',
    114:'Tangela',115:'Kangama',116:'Seeper',117:'Seemon',118:'Goldini',119:'Golking',
    120:'Sterndu',121:'Starmie',122:'Pantimos',123:'Scherox',124:'Rossana',
    125:'Elektek',126:'Magmar',127:'Pinsir',128:'Tauros',129:'Karpador',130:'Garados',
    131:'Lapras',132:'Ditto',133:'Evoli',134:'Aquana',135:'Blitza',136:'Flamara',
    137:'Porygon',138:'Amonitas',139:'Amoroso',140:'Kabuto',141:'Kabutops',
    142:'Aerodactyl',143:'Relaxo',144:'Arktos',145:'Zapdos',146:'Lavados',
    147:'Dratini',148:'Dragonir',149:'Dragoran',150:'Mewtu',151:'Mew',
    # Gen 3 neue
    252:'Geckarbor',253:'Reptain',254:'Gewaldro',255:'Flemmli',256:'Jungglut',257:'Lohgock',
    258:'Hydropi',259:'Moorabbel',260:'Sumpex',277:'Pelipper',280:'Trasla',282:'Guardevoir',
    287:'Bummelz',289:'Letarking',304:'Stollrak',306:'Aggron',
}

GEN4_SPECIES = {
    # Gen 4 Pokémon haben andere interne IDs
    # Einfachheitshalber: NDS-Spiele nutzen Nationaldex-Nummer direkt
    387:'Chelast',388:'Chelcarain',389:'Chelterrar',
    390:'Panflam',391:'Panpyro',392:'Panferno',
    393:'Plinfa',394:'Pliprin',395:'Impoleon',
    396:'Staralili',397:'Staravia',398:'Staraptor',
    399:'Bidiza',400:'Bidifas',
    **{i: f'#{i}' for i in range(1, 387)},  # Gen 1-3 mit Nationaldex
}


# ---- Speicher-Adressen pro Spiel ----
# Alle Adressen sind GBA-/NDS-Adressen (nicht Host-Prozessadressen)

GAME_CONFIGS = {
    'firered': {
        'platform': 'gba',
        'team_count_addr': 0x02024284,      # Anzahl Pokémon im Team (u32)
        'team_data_addr':  0x02024288,      # Array von Pokémon-Strukturen
        'pokemon_size':    100,             # Bytes pro Pokémon-Slot
        'wild_battle_flag':0x020241E4,      # 1 = Wildkampf aktiv
        'species_table':   GEN3_SPECIES,
        # Offsets innerhalb einer Pokémon-Struktur (verschlüsselt in Gen 3!)
        # Wir lesen die entschlüsselte "Box"-Form
        'offset_species': 0x00,  # u16
        'offset_level':   0x54,  # u8 (im Kampf-Bereich)
        'offset_hp':      0x56,  # u16 (aktuell)
        'offset_maxhp':   0x58,  # u16
        'offset_status':  0x50,  # u32 (0=gesund, sonst Status)
        'offset_nickname_raw': 0x08,  # 10 Bytes, GBA-Zeichensatz
    },
    'leafgreen': {
        'platform': 'gba',
        'team_count_addr': 0x02024284,
        'team_data_addr':  0x02024288,
        'pokemon_size':    100,
        'wild_battle_flag':0x020241E4,
        'species_table':   GEN3_SPECIES,
        'offset_species': 0x00,
        'offset_level':   0x54,
        'offset_hp':      0x56,
        'offset_maxhp':   0x58,
        'offset_status':  0x50,
        'offset_nickname_raw': 0x08,
    },
    'emerald': {
        'platform': 'gba',
        'team_count_addr': 0x020244EC,
        'team_data_addr':  0x020244F0,
        'pokemon_size':    100,
        'wild_battle_flag':0x02022B4C,
        'species_table':   GEN3_SPECIES,
        'offset_species': 0x00,
        'offset_level':   0x54,
        'offset_hp':      0x56,
        'offset_maxhp':   0x58,
        'offset_status':  0x50,
        'offset_nickname_raw': 0x08,
    },
    'heartgold': {
        'platform': 'nds',
        'team_count_addr': 0x02234E28,
        'team_data_addr':  0x02234E2C,
        'pokemon_size':    220,
        'wild_battle_flag':0x02200000,  # Vereinfacht
        'species_table':   {i: f'#{i}' for i in range(1, 500)},  # NDS: direkte Nationaldex-ID
        'offset_species': 0x08,  # u16
        'offset_level':   0x74,
        'offset_hp':      0x8E,  # u16
        'offset_maxhp':   0x90,
        'offset_status':  0x88,
    },
    'soulsilver': {
        'platform': 'nds',
        'team_count_addr': 0x02234E28,
        'team_data_addr':  0x02234E2C,
        'pokemon_size':    220,
        'wild_battle_flag':0x02200000,
        'species_table':   {i: f'#{i}' for i in range(1, 500)},
        'offset_species': 0x08,
        'offset_level':   0x74,
        'offset_hp':      0x8E,
        'offset_maxhp':   0x90,
        'offset_status':  0x88,
    },
    'platinum': {
        'platform': 'nds',
        'team_count_addr': 0x022349C8,
        'team_data_addr':  0x022349CC,
        'pokemon_size':    220,
        'wild_battle_flag':0x02200000,
        'species_table':   GEN4_SPECIES,
        'offset_species': 0x08,
        'offset_level':   0x74,
        'offset_hp':      0x8E,
        'offset_maxhp':   0x90,
        'offset_status':  0x88,
    },
}

# GBA-Zeichensatz für Nicknames
GBA_CHARSET = {
    0xBB: 'A',0xBC: 'B',0xBD: 'C',0xBE: 'D',0xBF: 'E',0xC0: 'F',0xC1: 'G',
    0xC2: 'H',0xC3: 'I',0xC4: 'J',0xC5: 'K',0xC6: 'L',0xC7: 'M',0xC8: 'N',
    0xC9: 'O',0xCA: 'P',0xCB: 'Q',0xCC: 'R',0xCD: 'S',0xCE: 'T',0xCF: 'U',
    0xD0: 'V',0xD1: 'W',0xD2: 'X',0xD3: 'Y',0xD4: 'Z',
    0xD5: 'a',0xD6: 'b',0xD7: 'c',0xD8: 'd',0xD9: 'e',0xDA: 'f',0xDB: 'g',
    0xDC: 'h',0xDD: 'i',0xDE: 'j',0xDF: 'k',0xE0: 'l',0xE1: 'm',0xE2: 'n',
    0xE3: 'o',0xE4: 'p',0xE5: 'q',0xE6: 'r',0xE7: 's',0xE8: 't',0xE9: 'u',
    0xEA: 'v',0xEB: 'w',0xEC: 'x',0xED: 'y',0xEE: 'z',
    0x00: ' ',0x01: 'À',0xAD: '-',0xAE: '.',0xFF: '',  # 0xFF = Ende
}


class MemoryReader:
    """
    Liest Emulator-Speicher plattformübergreifend.
    Unterstützt: Linux (/proc/mem), Windows (ReadProcessMemory), macOS (mach_vm_read)
    """

    def __init__(self, game: str, emulator: str = 'mgba', debug: bool = False):
        if game not in GAME_CONFIGS:
            raise GameNotSupportedError(f"Spiel '{game}' nicht unterstützt. Verfügbar: {list(GAME_CONFIGS.keys())}")

        self.game      = game
        self.emulator  = emulator
        self.config    = GAME_CONFIGS[game]
        self.debug     = debug
        self.pid       = None
        self.os        = platform.system()

        # Emulator-Prozessnamen
        self._process_names = {
            'mgba':      ['mgba', 'mgba-qt', 'mGBA'],
            'retroarch': ['retroarch', 'RetroArch'],
            'desmume':   ['desmume', 'DeSmuME'],
            'melonds':   ['melonDS'],
            'bizhawk':   ['EmuHawk', 'BizHawk'],
        }.get(emulator, [emulator])

        # Platform-spezifische Handles
        self._mem_file   = None   # Linux
        self._proc_handle = None  # Windows
        self._wram_base  = None   # Host-Adresse des GBA-WRAMs

    def connect(self):
        """Findet den Emulator-Prozess und öffnet Speicherzugriff."""
        self.pid = self._find_pid()
        if not self.pid:
            raise RuntimeError(f"Kein laufender Emulator gefunden ({self._process_names})")

        if self.os == 'Linux':
            self._connect_linux()
        elif self.os == 'Windows':
            self._connect_windows()
        elif self.os == 'Darwin':
            self._connect_macos()
        else:
            raise RuntimeError(f"Betriebssystem nicht unterstützt: {self.os}")

        self._wram_base = self._find_wram_base()
        if self._wram_base is None:
            raise RuntimeError("WRAM-Adresse nicht gefunden. Spiel geladen?")

        log.debug("WRAM-Basisadresse: 0x%X", self._wram_base)

    def _find_pid(self) -> Optional[int]:
        """Findet PID des Emulators."""
        if self.os == 'Linux':
            return self._find_pid_linux()
        elif self.os == 'Windows':
            return self._find_pid_windows()
        elif self.os == 'Darwin':
            return self._find_pid_macos()
        return None

    def _find_pid_linux(self) -> Optional[int]:
        try:
            for entry in os.listdir('/proc'):
                if not entry.isdigit():
                    continue
                try:
                    with open(f'/proc/{entry}/comm') as f:
                        comm = f.read().strip()
                    if any(name.lower() in comm.lower() for name in self._process_names):
                        return int(entry)
                except (IOError, PermissionError):
                    pass
        except Exception as e:
            log.debug("PID-Suche fehlgeschlagen: %s", e)
        return None

    def _find_pid_windows(self) -> Optional[int]:
        try:
            import subprocess
            out = subprocess.check_output(['tasklist', '/FO', 'CSV', '/NH'], text=True)
            for line in out.strip().splitlines():
                parts = line.strip('"').split('","')
                if len(parts) >= 2:
                    name = parts[0]
                    pid  = int(parts[1])
                    if any(n.lower() in name.lower() for n in self._process_names):
                        return pid
        except Exception as e:
            log.debug("Windows PID-Suche: %s", e)
        return None

    def _find_pid_macos(self) -> Optional[int]:
        try:
            import subprocess
            out = subprocess.check_output(['pgrep', '-f', '|'.join(self._process_names)], text=True)
            pid = int(out.strip().splitlines()[0])
            return pid
        except Exception as e:
            log.debug("macOS PID-Suche: %s", e)
        return None

    def _connect_linux(self):
        try:
            self._mem_file = open(f'/proc/{self.pid}/mem', 'rb')
            log.debug("Linux /proc/%d/mem geöffnet", self.pid)
        except PermissionError:
            raise RuntimeError(
                f"Keine Berechtigung zum Lesen von /proc/{self.pid}/mem.\n"
                f"Versuche: sudo python server.py  ODER  sudo setcap cap_sys_ptrace+eip $(which python3)"
            )

    def _connect_windows(self):
        try:
            import ctypes
            PROCESS_VM_READ     = 0x0010
            PROCESS_QUERY_INFO  = 0x0400
            self._proc_handle = ctypes.windll.kernel32.OpenProcess(
                PROCESS_VM_READ | PROCESS_QUERY_INFO, False, self.pid)
            if not self._proc_handle:
                raise RuntimeError("OpenProcess fehlgeschlagen")
        except ImportError:
            raise RuntimeError("ctypes nicht verfügbar")

    def _connect_macos(self):
        # macOS: mach_vm_read über ctypes
        # Komplexer - hier nur Stub
        raise RuntimeError("macOS-Support ist experimentell. Bitte nutze die Lua-Alternative.")

    def _find_wram_base(self) -> Optional[int]:
        """
        Findet die Host-Prozessadresse, wo der GBA/NDS-WRAM gemappt ist.
        Strategie: Lese /proc/{pid}/maps und suche nach einer Mapping-Region
        mit der richtigen Größe (GBA EWRAM = 256KB, NDS Main RAM = 4MB).
        """
        if self.os == 'Linux':
            return self._find_wram_linux()
        elif self.os == 'Windows':
            return self._find_wram_windows()
        return None

    def _find_wram_linux(self) -> Optional[int]:
        """
        Liest /proc/{pid}/maps und sucht nach anonymen Mappings passender Größe.
        mGBA mappt GBA-EWRAM als 256KB-Bereich (+ Spiegel).
        """
        platform_ram_sizes = {
            'gba': 0x40000,    # GBA EWRAM: 256 KB
            'nds': 0x400000,   # NDS Main RAM: 4 MB
        }
        target_size = platform_ram_sizes[self.config['platform']]

        try:
            with open(f'/proc/{self.pid}/maps') as f:
                maps = f.read()
        except Exception as e:
            log.warning("maps lesen fehlgeschlagen: %s", e)
            return None

        candidates = []
        for line in maps.splitlines():
            parts = line.split()
            if len(parts) < 5:
                continue
            addr_range = parts[0]
            perms      = parts[1]
            pathname   = parts[-1] if len(parts) >= 6 else ''

            # Nur read+write, anonymous (kein Dateiname) oder Emulator-eigene mappings
            if 'r' not in perms or 'w' not in perms:
                continue

            start_s, end_s = addr_range.split('-')
            start = int(start_s, 16)
            end   = int(end_s,   16)
            size  = end - start

            if size == target_size or size == target_size * 2:
                candidates.append(start)
                log.debug("WRAM-Kandidat: 0x%X (Größe: 0x%X)", start, size)

        if len(candidates) == 1:
            return candidates[0]
        elif len(candidates) > 1:
            # Mehrere Kandidaten: Versuche zu validieren (lese Team-Count-Addr)
            for cand in candidates:
                try:
                    val = self._read_host_u32(cand + (self.config['team_count_addr'] - 0x02000000))
                    if 0 <= val <= 6:
                        log.debug("WRAM validiert: 0x%X (Team-Count = %d)", cand, val)
                        return cand
                except Exception:
                    pass
            return candidates[0]  # Fallback: erster Kandidat

        log.warning("WRAM nicht gefunden. Manuelle Suche läuft...")
        return self._scan_for_wram_linux()

    def _scan_for_wram_linux(self) -> Optional[int]:
        """Brute-Force-Scan: Suche nach typischen Pokémon-Werten im Speicher."""
        try:
            with open(f'/proc/{self.pid}/maps') as f:
                maps_content = f.read()
        except Exception:
            return None

        for line in maps_content.splitlines():
            parts = line.split()
            if len(parts) < 2:
                continue
            if 'r' not in parts[1] or 'w' not in parts[1]:
                continue
            start_s, end_s = parts[0].split('-')
            start = int(start_s, 16)
            end   = int(end_s,   16)
            size  = end - start

            if size < 0x10000 or size > 0x1000000:
                continue

            # Teste: Team-Count zwischen 0 und 6
            offset = self.config['team_count_addr'] - 0x02000000
            if offset >= size:
                continue

            try:
                val = self._read_host_u32(start + offset)
                if 1 <= val <= 6:
                    log.info("WRAM durch Scan gefunden: 0x%X (Team-Count=%d)", start, val)
                    return start
            except Exception:
                pass

        return None

    def _find_wram_windows(self) -> Optional[int]:
        """Windows: Enumeriert Speicherseiten via VirtualQueryEx."""
        try:
            import ctypes
            MEM_COMMIT  = 0x1000
            PAGE_RDRW   = 0x04

            class MEMORY_BASIC_INFORMATION(ctypes.Structure):
                _fields_ = [
                    ('BaseAddress',       ctypes.c_void_p),
                    ('AllocationBase',    ctypes.c_void_p),
                    ('AllocationProtect', ctypes.c_ulong),
                    ('RegionSize',        ctypes.c_size_t),
                    ('State',             ctypes.c_ulong),
                    ('Protect',           ctypes.c_ulong),
                    ('Type',              ctypes.c_ulong),
                ]

            target_size = 0x40000 if self.config['platform'] == 'gba' else 0x400000
            mbi = MEMORY_BASIC_INFORMATION()
            addr = 0

            while ctypes.windll.kernel32.VirtualQueryEx(
                    self._proc_handle, ctypes.c_void_p(addr),
                    ctypes.byref(mbi), ctypes.sizeof(mbi)):
                if (mbi.State == MEM_COMMIT and
                        mbi.Protect in (PAGE_RDRW, 0x20, 0x40) and
                        mbi.RegionSize in (target_size, target_size * 2)):
                    # Validieren
                    offset = self.config['team_count_addr'] - 0x02000000
                    try:
                        val = self._read_host_u32(mbi.BaseAddress + offset)
                        if 0 <= val <= 6:
                            return mbi.BaseAddress
                    except Exception:
                        pass
                addr = (mbi.BaseAddress or 0) + (mbi.RegionSize or 0x1000)

        except Exception as e:
            log.debug("Windows WRAM-Suche fehlgeschlagen: %s", e)
        return None

    # ---- Roher Speicherzugriff ----

    def _gba_to_host(self, gba_addr: int) -> int:
        """Konvertiert GBA-Adresse → Host-Prozessadresse."""
        return self._wram_base + (gba_addr - 0x02000000)

    def _read_bytes(self, gba_addr: int, size: int) -> bytes:
        host_addr = self._gba_to_host(gba_addr)
        if self.os == 'Linux':
            return self._read_linux(host_addr, size)
        elif self.os == 'Windows':
            return self._read_windows(host_addr, size)
        raise RuntimeError("Nicht implementiert")

    def _read_linux(self, host_addr: int, size: int) -> bytes:
        self._mem_file.seek(host_addr)
        return self._mem_file.read(size)

    def _read_windows(self, host_addr: int, size: int) -> bytes:
        import ctypes
        buf = ctypes.create_string_buffer(size)
        read = ctypes.c_size_t(0)
        ctypes.windll.kernel32.ReadProcessMemory(
            self._proc_handle, ctypes.c_void_p(host_addr),
            buf, size, ctypes.byref(read))
        return buf.raw

    def _read_host_u32(self, host_addr: int) -> int:
        if self.os == 'Linux':
            data = self._read_linux(host_addr, 4)
        elif self.os == 'Windows':
            data = self._read_windows(host_addr, 4)
        else:
            raise RuntimeError("Nicht implementiert")
        return struct.unpack_from('<I', data)[0]

    def read_u8 (self, gba_addr: int) -> int: return self._read_bytes(gba_addr, 1)[0]
    def read_u16(self, gba_addr: int) -> int: return struct.unpack_from('<H', self._read_bytes(gba_addr, 2))[0]
    def read_u32(self, gba_addr: int) -> int: return struct.unpack_from('<I', self._read_bytes(gba_addr, 4))[0]

    # ---- Pokémon-Daten lesen ----

    def read_team(self) -> List[Optional[Dict[str, Any]]]:
        """Liest alle 6 Team-Slots und gibt Liste zurück."""
        cfg = self.config
        try:
            count = self.read_u32(cfg['team_count_addr'])
            count = max(0, min(count, 6))
        except Exception as e:
            log.debug("Team-Count Lesefehler: %s", e)
            return []

        team = []
        for i in range(count):
            base = cfg['team_data_addr'] + i * cfg['pokemon_size']
            try:
                slot = self._read_pokemon_slot(base)
                team.append(slot)
            except Exception as e:
                log.debug("Slot %d Lesefehler: %s", i, e)
                team.append(None)

        return team

    def _read_pokemon_slot(self, base_addr: int) -> Dict[str, Any]:
        cfg = self.config
        species_id = self.read_u16(base_addr + cfg['offset_species'])
        level      = self.read_u8 (base_addr + cfg['offset_level'])
        hp         = self.read_u16(base_addr + cfg['offset_hp'])
        max_hp     = self.read_u16(base_addr + cfg['offset_maxhp'])
        status     = self.read_u32(base_addr + cfg['offset_status'])
        is_fainted = (hp == 0)

        species_name = cfg['species_table'].get(species_id, f'#{species_id}')

        # Nickname lesen (nur GBA)
        nickname = None
        if 'offset_nickname_raw' in cfg:
            try:
                raw = self._read_bytes(base_addr + cfg['offset_nickname_raw'], 10)
                nickname = self._decode_gba_string(raw)
            except Exception:
                pass

        return {
            'species_id':   species_id,
            'species_name': species_name,
            'nickname':     nickname,
            'level':        level,
            'hp':           hp,
            'max_hp':       max_hp,
            'is_fainted':   is_fainted,
            'status':       status,
        }

    def _decode_gba_string(self, raw: bytes) -> Optional[str]:
        """Dekodiert GBA-internen Zeichensatz zu UTF-8."""
        result = []
        for byte in raw:
            if byte == 0xFF:
                break
            result.append(GBA_CHARSET.get(byte, '?'))
        s = ''.join(result).strip()
        return s if s else None

    def read_wild_encounter(self) -> Optional[Dict[str, Any]]:
        """
        Erkennt ob gerade ein Wildkampf stattfindet.
        Gibt Encounter-Info zurück oder None.
        """
        cfg = self.config
        if 'wild_battle_flag' not in cfg:
            return None
        try:
            flag = self.read_u32(cfg['wild_battle_flag'])
            if flag == 0:
                return None
            # Im Kampf: Wilder Pokémon-Slot lesen (bei GBA: separate Adresse)
            # Vereinfacht: Gibt nur "Kampf aktiv" zurück
            return {'type': 'encounter', 'species_name': 'Unbekannt', 'location': '?'}
        except Exception:
            return None
