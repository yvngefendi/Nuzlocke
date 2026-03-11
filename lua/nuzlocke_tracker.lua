-- ============================================================
-- Nuzlocke Tracker - mGBA Lua Script
-- ============================================================
-- Dieses Skript läuft direkt in mGBA (Tools → Scripting → Laden)
-- und sendet Team-/Encounter-Daten über einen Socket an den
-- Python-Server (oder direkt als JSON in die Konsole).
--
-- Kompatibel mit: FireRed, LeafGreen, Emerald
--
-- Setup:
--   1. mGBA öffnen, Spiel laden
--   2. Tools → Scripting → Neues Skript
--   3. Diese Datei wählen und ausführen
--   4. python/server.py starten (optional, für Browser-Integration)
-- ============================================================

-- Konfiguration
local CONFIG = {
    GAME          = "firered",   -- "firered", "leafgreen", "emerald"
    POLL_FRAMES   = 60,          -- Alle 60 Frames (= ~1 Sek) Team prüfen
    SERVER_HOST   = "127.0.0.1",
    SERVER_PORT   = 8765,
    USE_SOCKET    = false,       -- true = TCP zu Python-Server; false = nur Konsole
    SHOW_OSD      = true,        -- On-Screen-Display in mGBA
}

-- ---- Speicher-Adressen ----
local ADDR = {}

if CONFIG.GAME == "firered" or CONFIG.GAME == "leafgreen" then
    ADDR = {
        TEAM_COUNT   = 0x02024284,
        TEAM_DATA    = 0x02024288,
        POKEMON_SIZE = 100,
        -- Offsets innerhalb eines Pokémon-Slots (entschlüsselt)
        OFF_SPECIES  = 0x00,   -- u16
        OFF_LEVEL    = 0x54,   -- u8
        OFF_HP       = 0x56,   -- u16
        OFF_MAX_HP   = 0x58,   -- u16
        OFF_STATUS   = 0x50,   -- u32
        OFF_NICKNAME = 0x08,   -- 10 Bytes
    }
elseif CONFIG.GAME == "emerald" then
    ADDR = {
        TEAM_COUNT   = 0x020244EC,
        TEAM_DATA    = 0x020244F0,
        POKEMON_SIZE = 100,
        OFF_SPECIES  = 0x00,
        OFF_LEVEL    = 0x54,
        OFF_HP       = 0x56,
        OFF_MAX_HP   = 0x58,
        OFF_STATUS   = 0x50,
        OFF_NICKNAME = 0x08,
    }
end

-- ---- Pokémon-Namenstabelle (Gen 1-3) ----
local SPECIES_NAMES = {
    [1]="Bisasam",[2]="Bisaknosp",[3]="Bisaflor",
    [4]="Glumanda",[5]="Glutexo",[6]="Glurak",
    [7]="Schiggy",[8]="Schillok",[9]="Turtok",
    [10]="Raupy",[11]="Safcon",[12]="Smettbo",
    [13]="Hornliu",[14]="Kokuna",[15]="Bibor",
    [16]="Taubsi",[17]="Tauboga",[18]="Tauboss",
    [19]="Rattfratz",[20]="Rattikarl",
    [21]="Habitak",[22]="Ibitak",
    [23]="Ekan",[24]="Arbok",
    [25]="Pikachu",[26]="Raichu",
    [27]="Sandan",[28]="Sandamer",
    [29]="Nidoran-F",[30]="Nidorina",[31]="Nidoqueen",
    [32]="Nidoran-M",[33]="Nidorino",[34]="Nidoking",
    [35]="Piepi",[36]="Pixi",
    [37]="Vulpix",[38]="Ninetales",
    [39]="Pummeluff",[40]="Knuddeluff",
    [41]="Zubat",[42]="Golbat",
    [43]="Myrapla",[44]="Duflor",[45]="Giflor",
    [46]="Paras",[47]="Parasek",
    [48]="Bluzuk",[49]="Omot",
    [50]="Digda",[51]="Digdri",
    [52]="Mauzi",[53]="Snobilikat",
    [54]="Enton",[55]="Entoron",
    [56]="Menki",[57]="Rasaff",
    [58]="Fukano",[59]="Arkani",
    [60]="Quapsel",[61]="Quaputzi",[62]="Quappo",
    [63]="Abra",[64]="Kadabra",[65]="Simsala",
    [66]="Machollo",[67]="Maschock",[68]="Machomei",
    [69]="Knofensa",[70]="Ultrigaria",[71]="Sarzenia",
    [72]="Tentacha",[73]="Tentoxa",
    [74]="Kleinstein",[75]="Georok",[76]="Geowaz",
    [77]="Ponita",[78]="Rapidash",
    [79]="Flegmon",[80]="Lahmus",
    [81]="Magnetilo",[82]="Magneton",
    [83]="Porenta",
    [84]="Dodu",[85]="Dodri",
    [86]="Jurob",[87]="Jugong",
    [88]="Sleima",[89]="Sleimok",
    [90]="Muschas",[91]="Austos",
    [92]="Nebulak",[93]="Alpollo",[94]="Gengar",
    [95]="Onix",
    [96]="Traumato",[97]="Hypno",
    [98]="Krabby",[99]="Kingler",
    [100]="Voltobal",[101]="Lektrobal",
    [102]="Owei",[103]="Kokowei",
    [104]="Tragosso",[105]="Knogga",
    [106]="Kicklee",[107]="Nockchan",
    [108]="Schlurp",
    [109]="Smogon",[110]="Smogmog",
    [111]="Rihorn",[112]="Rizeros",
    [113]="Chaneira",[114]="Tangela",[115]="Kangama",
    [116]="Seeper",[117]="Seemon",
    [118]="Goldini",[119]="Golking",
    [120]="Sterndu",[121]="Starmie",
    [122]="Pantimos",[123]="Scherox",
    [124]="Rossana",[125]="Elektek",[126]="Magmar",
    [127]="Pinsir",[128]="Tauros",
    [129]="Karpador",[130]="Garados",
    [131]="Lapras",[132]="Ditto",
    [133]="Evoli",[134]="Aquana",[135]="Blitza",[136]="Flamara",
    [137]="Porygon",
    [138]="Amonitas",[139]="Amoroso",
    [140]="Kabuto",[141]="Kabutops",
    [142]="Aerodactyl",[143]="Relaxo",
    [144]="Arktos",[145]="Zapdos",[146]="Lavados",
    [147]="Dratini",[148]="Dragonir",[149]="Dragoran",
    [150]="Mewtu",[151]="Mew",
    -- Gen 3 Starter
    [252]="Geckarbor",[253]="Reptain",[254]="Gewaldro",
    [255]="Flemmli",[256]="Jungglut",[257]="Lohgock",
    [258]="Hydropi",[259]="Moorabbel",[260]="Sumpex",
}

-- ---- GBA Zeichensatz ----
local GBA_CHARSET = {
    [0xBB]="A",[0xBC]="B",[0xBD]="C",[0xBE]="D",[0xBF]="E",
    [0xC0]="F",[0xC1]="G",[0xC2]="H",[0xC3]="I",[0xC4]="J",
    [0xC5]="K",[0xC6]="L",[0xC7]="M",[0xC8]="N",[0xC9]="O",
    [0xCA]="P",[0xCB]="Q",[0xCC]="R",[0xCD]="S",[0xCE]="T",
    [0xCF]="U",[0xD0]="V",[0xD1]="W",[0xD2]="X",[0xD3]="Y",[0xD4]="Z",
    [0xD5]="a",[0xD6]="b",[0xD7]="c",[0xD8]="d",[0xD9]="e",
    [0xDA]="f",[0xDB]="g",[0xDC]="h",[0xDD]="i",[0xDE]="j",
    [0xDF]="k",[0xE0]="l",[0xE1]="m",[0xE2]="n",[0xE3]="o",
    [0xE4]="p",[0xE5]="q",[0xE6]="r",[0xE7]="s",[0xE8]="t",
    [0xE9]="u",[0xEA]="v",[0xEB]="w",[0xEC]="x",[0xED]="y",[0xEE]="z",
    [0x00]=" ",[0xAD]="-",[0xAE]=".",
}

local function decodeGbaString(addr, maxLen)
    local result = {}
    for i = 0, maxLen - 1 do
        local byte = memory.read8(addr + i)
        if byte == 0xFF then break end
        result[#result + 1] = GBA_CHARSET[byte] or "?"
    end
    return table.concat(result):match("^%s*(.-)%s*$")  -- trim
end

-- ---- Pokémon-Slot lesen ----
local function readPokemonSlot(slotIndex)
    local base = ADDR.TEAM_DATA + slotIndex * ADDR.POKEMON_SIZE
    local species_id = memory.read16(base + ADDR.OFF_SPECIES)
    if species_id == 0 then return nil end

    local level   = memory.read8 (base + ADDR.OFF_LEVEL)
    local hp      = memory.read16(base + ADDR.OFF_HP)
    local max_hp  = memory.read16(base + ADDR.OFF_MAX_HP)
    local status  = memory.read32(base + ADDR.OFF_STATUS)
    local species = SPECIES_NAMES[species_id] or ("#" .. species_id)
    local nickname = decodeGbaString(base + ADDR.OFF_NICKNAME, 10)

    return {
        slot        = slotIndex + 1,
        species_id  = species_id,
        species_name = species,
        nickname    = nickname ~= "" and nickname or nil,
        level       = level,
        hp          = hp,
        max_hp      = max_hp,
        is_fainted  = (hp == 0),
        has_status  = (status ~= 0),
    }
end

-- ---- Team lesen ----
local function readTeam()
    local count = memory.read32(ADDR.TEAM_COUNT)
    count = math.min(math.max(count, 0), 6)
    local team = {}
    for i = 0, count - 1 do
        local slot = readPokemonSlot(i)
        if slot then team[#team + 1] = slot end
    end
    return team
end

-- ---- JSON (simples Serialize) ----
local function jsonVal(v)
    if v == nil then return "null"
    elseif type(v) == "boolean" then return v and "true" or "false"
    elseif type(v) == "number" then return tostring(v)
    elseif type(v) == "string" then
        return '"' .. v:gsub('"', '\\"'):gsub("\n", "\\n") .. '"'
    elseif type(v) == "table" then
        -- Array oder Object?
        if #v > 0 then
            local parts = {}
            for _, item in ipairs(v) do parts[#parts+1] = jsonVal(item) end
            return "[" .. table.concat(parts, ",") .. "]"
        else
            local parts = {}
            for k, val in pairs(v) do
                parts[#parts+1] = '"' .. k .. '":' .. jsonVal(val)
            end
            return "{" .. table.concat(parts, ",") .. "}"
        end
    end
    return "null"
end

local function teamToJson(team)
    return '{"type":"team_update","team":' .. jsonVal(team) .. '}'
end

-- ---- Socket (optional) ----
local sock = nil
local sockConnected = false

local function connectSocket()
    if not CONFIG.USE_SOCKET then return end
    pcall(function()
        sock = socket.tcp()
        sock:settimeout(1)
        local ok, err = sock:connect(CONFIG.SERVER_HOST, CONFIG.SERVER_PORT)
        if ok then
            sockConnected = true
            console.log("[Nuzlocke] Verbunden mit Server " .. CONFIG.SERVER_HOST .. ":" .. CONFIG.SERVER_PORT)
        else
            console.log("[Nuzlocke] Server nicht erreichbar: " .. (err or "?"))
            sock = nil
            sockConnected = false
        end
    end)
end

local function sendToServer(json)
    if not CONFIG.USE_SOCKET or not sock then return end
    pcall(function()
        local ok, err = sock:send(json .. "\n")
        if not ok then
            console.log("[Nuzlocke] Sende-Fehler: " .. (err or "?"))
            sock:close()
            sock = nil
            sockConnected = false
        end
    end)
end

-- ---- OSD (On-Screen Display) ----
local function drawOSD(team)
    if not CONFIG.SHOW_OSD then return end
    canvas.clear()
    canvas.drawText(0, 0, "NUZLOCKE TRACKER", "white", 12)
    if #team == 0 then
        canvas.drawText(0, 14, "Team: Leer", "#aaaaaa", 10)
        return
    end
    for i, p in ipairs(team) do
        local y = 14 + (i-1) * 14
        local hpPct = p.max_hp > 0 and math.floor(p.hp / p.max_hp * 100) or 0
        local hpColor = hpPct > 50 and "#55ee55" or hpPct > 20 and "#ffee44" or "#ff4444"
        local dead = p.is_fainted and " 💀" or ""
        local name = p.nickname or p.species_name
        local line = string.format("%d. %s Lv.%d %d/%d%s", i, name, p.level, p.hp, p.max_hp, dead)
        canvas.drawText(0, y, line, hpColor, 9)
    end
    canvas.drawText(0, 14 + #team * 14 + 4, "Game: " .. CONFIG.GAME, "#666688", 8)
end

-- ---- Hauptloop ----
local frameCount   = 0
local lastTeamJson = ""

local function onFrame()
    frameCount = frameCount + 1
    if frameCount < CONFIG.POLL_FRAMES then return end
    frameCount = 0

    -- Reconnect falls getrennt
    if CONFIG.USE_SOCKET and not sockConnected then
        connectSocket()
    end

    local ok, team = pcall(readTeam)
    if not ok or not team then return end

    local json = teamToJson(team)

    -- Nur senden/loggen wenn sich etwas geändert hat
    if json ~= lastTeamJson then
        lastTeamJson = json
        console.log("[Nuzlocke] Team-Update: " .. json)
        sendToServer(json)
    end

    drawOSD(team)
end

-- ---- Init ----
console.log("=================================")
console.log("  Nuzlocke Tracker Lua-Script")
console.log("  Spiel: " .. CONFIG.GAME)
console.log("=================================")

if CONFIG.USE_SOCKET then
    connectSocket()
end

-- Frame-Callback registrieren
callbacks:add("frame", onFrame)
console.log("[Nuzlocke] Aktiv. Team wird alle " .. CONFIG.POLL_FRAMES .. " Frames geprüft.")
