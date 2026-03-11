// =============================================
// NUZLOCKE TRACKER - APP LOGIC
// =============================================

// ---- STATE ----
let state = {
  runs: [],
  activeRunId: null,
  settings: { wsUrl: 'ws://localhost:8765' },
};

let ws = null;                 // WebSocket connection
let activeEncounterRoute = null;
let activeActionPokemon  = null;
let routeFilter          = 'all';
let suggestFocusIdx      = -1;

// ---- STORAGE ----
function saveState() {
  try { localStorage.setItem('nuzlocke_tracker', JSON.stringify(state)); }
  catch(e) { console.warn('Speichern fehlgeschlagen:', e); }
}
function loadState() {
  try {
    const raw = localStorage.getItem('nuzlocke_tracker');
    if (raw) state = JSON.parse(raw);
  } catch(e) { console.warn('Laden fehlgeschlagen:', e); }
}

// ---- UTILITIES ----
function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2); }
function getActiveRun() { return state.runs.find(r => r.id === state.activeRunId) || null; }
function el(id) { return document.getElementById(id); }

// ---- RENDER HELPERS ----
function typeBadge(type) {
  if (!type) return '';
  const color = TYPE_COLORS[type] || '#888';
  return `<span class="type-badge" style="background:${color}">${type}</span>`;
}

function renderPokemonTypes(pokemon) {
  if (!pokemon) return '';
  return typeBadge(pokemon.type1) + (pokemon.type2 ? typeBadge(pokemon.type2) : '');
}

function spriteImg(id, cls = '') {
  const url = getSpriteUrl(id);
  return `<img src="${url}" class="${cls}" alt="" loading="lazy" onerror="this.style.opacity='.3'">`;
}

// ---- RENDER RUNS ----
function renderRunSelector() {
  const sel = el('run-selector');
  sel.innerHTML = '';
  if (state.runs.length === 0) {
    sel.innerHTML = '<option value="">Kein Run</option>';
    return;
  }
  state.runs.forEach(r => {
    const opt = document.createElement('option');
    opt.value = r.id;
    opt.textContent = `${r.name} (${GAMES[r.game]?.name || r.game})`;
    if (r.id === state.activeRunId) opt.selected = true;
    sel.appendChild(opt);
  });
}

// ---- COMPUTE RUN STATS ----
function computeStats(run) {
  if (!run) return {};
  const enc = run.encounters || [];
  const caught   = enc.filter(e => e.status !== 'missed' && e.status !== 'skipped' && e.pokemonName);
  const alive    = caught.filter(e => e.location === 'team');
  const dead     = caught.filter(e => e.location === 'graveyard');
  const boxed    = caught.filter(e => e.location === 'box');
  const game     = GAMES[run.game];
  const totalRoutes  = game ? game.routes.length : 0;
  const doneRoutes   = enc.length;
  return { caught: caught.length, alive: alive.length, dead: dead.length, boxed: boxed.length, totalRoutes, doneRoutes };
}

// ---- RENDER STATUS BAR ----
function renderStatusBar(run) {
  if (!run) return;
  const game = GAMES[run.game];
  const stats = computeStats(run);
  el('stat-game').textContent = game?.name || run.game;
  el('stat-status').textContent = run.status === 'active' ? 'Aktiv' : run.status === 'won' ? '🏆 Gewonnen' : '💀 Verloren';
  el('stat-caught').textContent = stats.caught;
  el('stat-team').textContent   = `${stats.alive}/6`;
  el('stat-deaths').textContent = stats.dead;
  el('stat-routes-left').textContent = game ? `${stats.doneRoutes}/${stats.totalRoutes}` : '?';
}

// ---- RENDER ROUTES ----
function renderRoutes(run) {
  const list = el('routes-list');
  if (!run) { list.innerHTML = ''; return; }
  const game = GAMES[run.game];
  if (!game) { list.innerHTML = '<div class="hint-text">Unbekanntes Spiel.</div>'; return; }

  const encounterByRoute = {};
  (run.encounters || []).forEach(e => { encounterByRoute[e.route] = e; });

  let html = '';
  game.routes.forEach(route => {
    const enc = encounterByRoute[route];
    let status = 'available';
    let badge  = '<span class="route-status-badge badge-available">Offen</span>';
    let subLine = '';

    if (enc) {
      if (enc.status === 'missed') {
        status = 'missed';
        badge  = '<span class="route-status-badge badge-missed">Verpasst</span>';
        subLine = enc.pokemonName ? `${enc.pokemonName} (geflohen)` : 'Verpasst';
      } else if (enc.status === 'skipped') {
        status = 'skipped';
        badge  = '<span class="route-status-badge badge-skipped">Skip</span>';
      } else if (enc.pokemonName) {
        status = 'caught';
        badge  = '<span class="route-status-badge badge-caught">Gefangen</span>';
        const pkmn = getPokemon(enc.pokemonName);
        const sprite = pkmn ? `<img src="${getSpriteUrl(pkmn.id)}" class="mini-sprite" loading="lazy">` : '';
        const locIcon = enc.location === 'graveyard' ? '💀 ' : enc.location === 'box' ? '📦 ' : '✓ ';
        subLine = `${sprite}${locIcon}${enc.nickname || enc.pokemonName} Lv.${enc.level}`;
      }
    }

    if (routeFilter !== 'all' && routeFilter !== status) return;

    html += `
      <div class="route-item status-${status}" data-route="${encodeURIComponent(route)}">
        <div class="route-info">
          <div class="route-name">${route}</div>
          ${subLine ? `<div class="route-pokemon">${subLine}</div>` : ''}
        </div>
        ${badge}
      </div>`;
  });

  if (!html) html = '<div class="hint-text">Keine Gebiete gefunden.</div>';
  list.innerHTML = html;

  // Click: open encounter modal
  list.querySelectorAll('.route-item').forEach(item => {
    item.addEventListener('click', () => {
      const route = decodeURIComponent(item.dataset.route);
      openEncounterModal(route);
    });
  });
}

// ---- RENDER TEAM ----
function renderTeam(run) {
  const slots = el('team-slots');
  const empty = el('team-empty');
  if (!run) { slots.innerHTML = ''; return; }

  const team = (run.encounters || []).filter(e => e.location === 'team' && e.pokemonName);
  if (team.length === 0) {
    slots.innerHTML = '';
    empty.classList.remove('hidden');
  } else {
    empty.classList.add('hidden');
    slots.innerHTML = team.map(enc => renderPokemonCard(enc, 'team')).join('');
    slots.querySelectorAll('.team-card').forEach(card => {
      card.addEventListener('click', () => openActionModal(card.dataset.id));
    });
  }
}

function renderPokemonCard(enc, _section) {
  const pkmn = getPokemon(enc.pokemonName);
  const sprite = pkmn
    ? `<img src="${getSpriteUrl(pkmn.id)}" class="team-sprite" loading="lazy">`
    : `<div class="team-sprite-placeholder">?</div>`;
  const types = pkmn ? renderPokemonTypes(pkmn) : '';

  return `
    <div class="team-card" data-id="${enc.id}">
      ${sprite}
      <div class="team-info">
        <div class="team-nickname">${enc.nickname || enc.pokemonName}</div>
        <div class="team-species">${enc.nickname ? enc.pokemonName : ''}</div>
        <div class="team-level">Lv. ${enc.level}</div>
        <div class="team-types">${types}</div>
      </div>
    </div>`;
}

// ---- RENDER GRAVEYARD & BOX ----
function renderStorage(run) {
  const gravList  = el('graveyard-list');
  const boxList   = el('box-list');
  const gravEmpty = el('graveyard-empty');
  const boxEmpty  = el('box-empty');
  const gravCount = el('graveyard-count');
  const boxCount  = el('box-count');

  if (!run) { gravList.innerHTML = ''; boxList.innerHTML = ''; return; }

  const graveyard = (run.encounters || []).filter(e => e.location === 'graveyard' && e.pokemonName);
  const boxed     = (run.encounters || []).filter(e => e.location === 'box'       && e.pokemonName);

  gravCount.textContent = graveyard.length;
  boxCount.textContent  = boxed.length;

  if (graveyard.length === 0) { gravList.innerHTML = ''; gravEmpty.classList.remove('hidden'); }
  else {
    gravEmpty.classList.add('hidden');
    gravList.innerHTML = graveyard.map(e => renderStorageItem(e, '💀')).join('');
    gravList.querySelectorAll('.storage-item').forEach(item => {
      item.addEventListener('click', () => openActionModal(item.dataset.id));
    });
  }

  if (boxed.length === 0) { boxList.innerHTML = ''; boxEmpty.classList.remove('hidden'); }
  else {
    boxEmpty.classList.add('hidden');
    boxList.innerHTML = boxed.map(e => renderStorageItem(e, '📦')).join('');
    boxList.querySelectorAll('.storage-item').forEach(item => {
      item.addEventListener('click', () => openActionModal(item.dataset.id));
    });
  }
}

function renderStorageItem(enc, icon) {
  const pkmn = getPokemon(enc.pokemonName);
  const sprite = pkmn ? `<img src="${getSpriteUrl(pkmn.id)}" class="storage-sprite" loading="lazy">` : '';
  let detail = `${enc.pokemonName} • Lv.${enc.level}`;
  if (enc.deathBy) detail += ` • ☠ ${enc.deathBy}`;

  return `
    <div class="storage-item" data-id="${enc.id}">
      ${sprite}
      <div class="storage-info">
        <div class="storage-nickname">${icon} ${enc.nickname || enc.pokemonName}</div>
        <div class="storage-detail">${detail}</div>
      </div>
    </div>`;
}

// ---- FULL RENDER ----
function renderAll() {
  const run = getActiveRun();
  const hasRun = !!run;

  el('empty-state').classList.toggle('hidden', hasRun);
  el('main').classList.toggle('hidden', !hasRun);

  renderRunSelector();
  if (hasRun) {
    renderStatusBar(run);
    renderRoutes(run);
    renderTeam(run);
    renderStorage(run);
  }
}

// ---- MODALS ----
function openModal(id) {
  el('modal-overlay').classList.remove('hidden');
  document.querySelectorAll('.modal').forEach(m => m.classList.add('hidden'));
  el(id).classList.remove('hidden');
}
function closeAllModals() {
  el('modal-overlay').classList.add('hidden');
  document.querySelectorAll('.modal').forEach(m => m.classList.add('hidden'));
}

// ---- NEW RUN MODAL ----
function openNewRunModal() {
  const gameSelect = el('run-game-select');
  gameSelect.innerHTML = Object.entries(GAMES)
    .map(([k, v]) => `<option value="${k}">${v.name}</option>`)
    .join('');
  el('run-name-input').value = '';
  openModal('modal-new-run');
  el('run-name-input').focus();
}

function createRun() {
  const name = el('run-name-input').value.trim();
  const game = el('run-game-select').value;
  if (!name) { el('run-name-input').focus(); return; }

  const run = {
    id: uid(),
    name,
    game,
    status: 'active',
    startDate: new Date().toISOString(),
    encounters: [],
    rules: {
      dupes:   el('rule-dupes').checked,
      species: el('rule-species').checked,
      shiny:   el('rule-shiny').checked,
    }
  };
  state.runs.push(run);
  state.activeRunId = run.id;
  saveState();
  closeAllModals();
  renderAll();
}

// ---- ENCOUNTER MODAL ----
function openEncounterModal(route) {
  const run = getActiveRun();
  if (!run) return;

  activeEncounterRoute = route;
  const existing = (run.encounters || []).find(e => e.route === route);

  el('encounter-modal-title').textContent = 'Encounter bearbeiten';
  el('encounter-route-display').textContent = route;

  // Reset form
  el('encounter-pokemon-input').value  = '';
  el('encounter-nickname-input').value = '';
  el('encounter-level-input').value    = '5';
  el('encounter-notes-input').value    = '';
  el('pokemon-preview').classList.add('hidden');
  el('pokemon-suggestions').classList.add('hidden');

  // Set result btn
  const resultGroup = el('encounter-result-group');
  resultGroup.querySelectorAll('.btn').forEach(b => b.classList.remove('active'));
  resultGroup.querySelector('[data-result="caught"]').classList.add('active');
  el('encounter-form-fields').style.display = '';

  // Set team btn
  const teamGroup = document.querySelector('[data-team]')?.closest('.btn-group');
  if (teamGroup) {
    teamGroup.querySelectorAll('.btn').forEach(b => b.classList.remove('active'));
    teamGroup.querySelector('[data-team="yes"]').classList.add('active');
  }

  if (existing) {
    // Pre-fill
    if (existing.pokemonName) el('encounter-pokemon-input').value = existing.pokemonName;
    if (existing.nickname)    el('encounter-nickname-input').value = existing.nickname;
    if (existing.level)       el('encounter-level-input').value   = existing.level;
    if (existing.notes)       el('encounter-notes-input').value   = existing.notes;
    if (existing.status) {
      resultGroup.querySelectorAll('.btn').forEach(b => b.classList.remove('active'));
      const btn = resultGroup.querySelector(`[data-result="${existing.status}"]`);
      if (btn) btn.classList.add('active');
    }
    if (existing.pokemonName) updatePokemonPreview(existing.pokemonName);
  }

  openModal('modal-encounter');
  el('encounter-pokemon-input').focus();
}

function saveEncounter() {
  const run = getActiveRun();
  if (!run || !activeEncounterRoute) return;

  const resultBtn = el('encounter-result-group').querySelector('.btn.active');
  const result    = resultBtn?.dataset.result || 'caught';
  const teamBtn   = document.querySelector('.btn-group [data-team].active');
  const goToTeam  = teamBtn?.dataset.team === 'yes';
  const pokemonName = el('encounter-pokemon-input').value.trim();
  const nickname  = el('encounter-nickname-input').value.trim();
  const level     = parseInt(el('encounter-level-input').value) || 5;
  const notes     = el('encounter-notes-input').value.trim();

  if (result === 'caught' && !pokemonName) {
    el('encounter-pokemon-input').focus();
    return;
  }

  if (!run.encounters) run.encounters = [];
  const idx = run.encounters.findIndex(e => e.route === activeEncounterRoute);

  const enc = {
    id: (idx >= 0 ? run.encounters[idx].id : null) || uid(),
    route:       activeEncounterRoute,
    status:      result,
    pokemonName: result === 'caught' ? pokemonName : (pokemonName || null),
    nickname:    nickname || null,
    level,
    notes:       notes || null,
    location:    result === 'caught' ? (goToTeam ? 'team' : 'box') : null,
    caughtDate:  new Date().toISOString(),
    deathBy:     null,
    deathLevel:  null,
  };

  if (idx >= 0) run.encounters[idx] = enc;
  else run.encounters.push(enc);

  saveState();
  closeAllModals();
  renderAll();
}

// ---- POKEMON AUTOCOMPLETE ----
function buildSuggestions(query) {
  if (!query || query.length < 2) return [];
  const q = query.toLowerCase();
  return POKEMON_DATA
    .filter(([,name]) => name.toLowerCase().includes(q))
    .slice(0, 12);
}

function updatePokemonPreview(name) {
  const pkmn = getPokemon(name);
  const prev = el('pokemon-preview');
  if (pkmn) {
    el('pokemon-preview-img').src = getSpriteUrl(pkmn.id);
    el('pokemon-preview-types').innerHTML = renderPokemonTypes(pkmn);
    prev.classList.remove('hidden');
  } else {
    prev.classList.add('hidden');
  }
}

function setupAutocomplete() {
  const input  = el('encounter-pokemon-input');
  const sugBox = el('pokemon-suggestions');

  input.addEventListener('input', () => {
    const q = input.value.trim();
    const matches = buildSuggestions(q);
    suggestFocusIdx = -1;

    if (matches.length === 0) { sugBox.classList.add('hidden'); return; }

    sugBox.innerHTML = matches.map(([id, name, t1, t2]) => `
      <div class="suggestion-item" data-name="${name}">
        <img src="${getSpriteUrl(id)}" class="suggestion-sprite" loading="lazy">
        <span class="suggestion-num">#${String(id).padStart(3,'0')}</span>
        <span>${name}</span>
        <span style="margin-left:auto">${typeBadge(t1)}${t2 ? typeBadge(t2) : ''}</span>
      </div>`).join('');
    sugBox.classList.remove('hidden');

    sugBox.querySelectorAll('.suggestion-item').forEach(item => {
      item.addEventListener('mousedown', e => {
        e.preventDefault();
        selectSuggestion(item.dataset.name);
      });
    });

    updatePokemonPreview(q);
  });

  input.addEventListener('keydown', e => {
    const items = sugBox.querySelectorAll('.suggestion-item');
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      suggestFocusIdx = Math.min(suggestFocusIdx + 1, items.length - 1);
      items.forEach((it, i) => it.classList.toggle('focused', i === suggestFocusIdx));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      suggestFocusIdx = Math.max(suggestFocusIdx - 1, 0);
      items.forEach((it, i) => it.classList.toggle('focused', i === suggestFocusIdx));
    } else if (e.key === 'Enter' && suggestFocusIdx >= 0) {
      e.preventDefault();
      const focused = items[suggestFocusIdx];
      if (focused) selectSuggestion(focused.dataset.name);
    } else if (e.key === 'Escape') {
      sugBox.classList.add('hidden');
    }
  });

  input.addEventListener('blur', () => {
    setTimeout(() => sugBox.classList.add('hidden'), 150);
    updatePokemonPreview(input.value.trim());
  });
}

function selectSuggestion(name) {
  el('encounter-pokemon-input').value = name;
  el('pokemon-suggestions').classList.add('hidden');
  updatePokemonPreview(name);
  // Auto-fill nickname field if empty
  if (!el('encounter-nickname-input').value) {
    el('encounter-nickname-input').focus();
  }
}

// ---- ACTION MODAL ----
function openActionModal(encId) {
  const run = getActiveRun();
  if (!run) return;
  const enc = (run.encounters || []).find(e => e.id === encId);
  if (!enc) return;

  activeActionPokemon = enc;
  const pkmn = getPokemon(enc.pokemonName);

  const sprite = pkmn ? `<img src="${getSpriteUrl(pkmn.id)}" style="width:72px;height:72px;image-rendering:pixelated">` : '';
  el('action-pokemon-info').innerHTML = `
    ${sprite}
    <div>
      <div style="font-size:18px;font-weight:700">${enc.nickname || enc.pokemonName}</div>
      ${enc.nickname ? `<div style="color:var(--text-muted)">${enc.pokemonName}</div>` : ''}
      <div style="color:var(--text-secondary)">Lv.${enc.level} • ${enc.route}</div>
      <div style="margin-top:4px">${pkmn ? renderPokemonTypes(pkmn) : ''}</div>
    </div>`;

  el('action-modal-title').textContent = 'Pokémon verwalten';

  // Show/hide action buttons based on current location
  el('action-move-team').classList.toggle('hidden', enc.location === 'team' || enc.location === 'graveyard');
  el('action-move-box').classList.toggle('hidden',  enc.location === 'box'  || enc.location === 'graveyard');
  el('action-kill').classList.toggle('hidden',      enc.location === 'graveyard');

  // Reset sub-forms
  el('kill-form').classList.add('hidden');
  el('edit-form').classList.add('hidden');
  el('kill-by-input').value    = '';
  el('kill-level-input').value = enc.level;
  el('edit-nickname-input').value = enc.nickname || '';
  el('edit-level-input').value    = enc.level;

  openModal('modal-pokemon-action');
}

function handleAction(action) {
  const run = getActiveRun();
  const enc = (run?.encounters || []).find(e => e.id === activeActionPokemon?.id);
  if (!enc) return;

  if (action === 'team') {
    // Check team full (6)
    const teamCount = (run.encounters || []).filter(e => e.location === 'team').length;
    if (teamCount >= 6) { alert('Team ist voll! Bitte zuerst ein Pokémon in die Box legen.'); return; }
    enc.location = 'team';
    saveState(); closeAllModals(); renderAll();
  } else if (action === 'box') {
    enc.location = 'box';
    saveState(); closeAllModals(); renderAll();
  } else if (action === 'kill') {
    el('kill-form').classList.toggle('hidden');
  } else if (action === 'edit') {
    el('edit-form').classList.toggle('hidden');
  } else if (action === 'delete') {
    if (confirm(`${enc.nickname || enc.pokemonName} wirklich löschen?`)) {
      run.encounters = run.encounters.filter(e => e.id !== enc.id);
      saveState(); closeAllModals(); renderAll();
    }
  }
}

function confirmKill() {
  const run = getActiveRun();
  const enc = (run?.encounters || []).find(e => e.id === activeActionPokemon?.id);
  if (!enc) return;

  enc.location   = 'graveyard';
  enc.deathBy    = el('kill-by-input').value.trim() || null;
  enc.deathLevel = parseInt(el('kill-level-input').value) || enc.level;
  enc.deathDate  = new Date().toISOString();

  saveState(); closeAllModals(); renderAll();
}

function confirmEdit() {
  const run = getActiveRun();
  const enc = (run?.encounters || []).find(e => e.id === activeActionPokemon?.id);
  if (!enc) return;

  const newNick  = el('edit-nickname-input').value.trim();
  const newLevel = parseInt(el('edit-level-input').value);
  if (newNick)  enc.nickname = newNick;
  if (newLevel) enc.level    = newLevel;

  saveState(); closeAllModals(); renderAll();
}

// ---- WEBSOCKET (LIVE MODE) ----
function connectWebSocket(url) {
  if (ws) { ws.close(); ws = null; }
  const dot = el('live-indicator');
  dot.className = 'live-dot connecting';
  dot.title = 'Verbinde...';

  try {
    ws = new WebSocket(url);
  } catch(e) {
    dot.className = 'live-dot offline';
    dot.title = 'Ungültige URL';
    return;
  }

  ws.onopen = () => {
    dot.className = 'live-dot online';
    dot.title = 'Live-Modus: Verbunden';
    updateWsStatus('Verbunden mit ' + url, 'ok');
  };

  ws.onclose = () => {
    dot.className = 'live-dot offline';
    dot.title = 'Live-Modus: Getrennt';
    updateWsStatus('Verbindung getrennt', 'error');
    ws = null;
  };

  ws.onerror = () => {
    dot.className = 'live-dot offline';
    dot.title = 'Live-Modus: Fehler';
    updateWsStatus('Verbindungsfehler', 'error');
  };

  ws.onmessage = (evt) => {
    try {
      const data = JSON.parse(evt.data);
      handleLiveUpdate(data);
    } catch(e) { console.warn('Ungültige Nachricht:', evt.data); }
  };
}

function handleLiveUpdate(data) {
  const run = getActiveRun();
  if (!run) return;

  // data.type can be: 'team_update', 'encounter', 'battle_start'
  if (data.type === 'team_update' && Array.isArray(data.team)) {
    data.team.forEach((slot, i) => {
      if (!slot || !slot.species_name) return;
      const name = slot.species_name;
      const level = slot.level || 1;

      // Check if this Pokémon already exists in run
      const existing = (run.encounters || []).find(e =>
        e.pokemonName && e.pokemonName.toLowerCase() === name.toLowerCase() && e.location !== 'graveyard'
      );

      if (!existing) {
        // Auto-add new Pokémon
        if (!run.encounters) run.encounters = [];
        run.encounters.push({
          id: uid(),
          route: `Live-Slot ${i+1}`,
          status: 'caught',
          pokemonName: name,
          nickname: null,
          level,
          notes: 'Auto (Live)',
          location: 'team',
          caughtDate: new Date().toISOString(),
        });
        // Flash UI
        setTimeout(() => {
          const cards = document.querySelectorAll('.team-card');
          cards[cards.length - 1]?.classList.add('live-update');
        }, 100);
      } else {
        // Update level
        existing.level = level;
        if (slot.is_fainted && existing.location !== 'graveyard') {
          existing.location  = 'graveyard';
          existing.deathDate = new Date().toISOString();
        }
      }
    });
    saveState();
    renderAll();
  }

  if (data.type === 'encounter' && data.species_name) {
    // Notify user of wild encounter
    document.title = `⚡ ${data.species_name} in ${data.location || '?'}! - Nuzlocke Tracker`;
    setTimeout(() => { document.title = 'Nuzlocke Tracker'; }, 5000);
  }
}

function updateWsStatus(msg, cls) {
  const el_ws = el('ws-status');
  el_ws.textContent = msg;
  el_ws.className = `ws-status ${cls}`;
}

// ---- EXPORT / IMPORT ----
function exportRuns() {
  const data = JSON.stringify(state, null, 2);
  const blob = new Blob([data], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `nuzlocke_runs_${new Date().toISOString().slice(0,10)}.json`;
  a.click();
}

function exportCurrentRun() {
  const run = getActiveRun();
  if (!run) return;
  const data = JSON.stringify(run, null, 2);
  const blob = new Blob([data], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${run.name}_${new Date().toISOString().slice(0,10)}.json`;
  a.click();
}

function importRuns(file) {
  const reader = new FileReader();
  reader.onload = (e) => {
    try {
      const data = JSON.parse(e.target.result);
      // Support both single run and full state
      if (data.runs) {
        // Full state export
        data.runs.forEach(run => {
          if (!state.runs.find(r => r.id === run.id)) state.runs.push(run);
        });
      } else if (data.id && data.encounters) {
        // Single run export
        if (!state.runs.find(r => r.id === data.id)) state.runs.push(data);
        state.activeRunId = data.id;
      }
      saveState(); renderAll();
    } catch(err) {
      alert('Ungültige JSON-Datei: ' + err.message);
    }
  };
  reader.readAsText(file);
}

// ---- INIT GAME SELECT in NEW RUN ----
function initGameSelect() {
  const sel = el('run-game-select');
  sel.innerHTML = Object.entries(GAMES)
    .map(([k, v]) => `<option value="${k}">${v.name} (Gen ${v.gen})</option>`)
    .join('');
}

// ---- EVENT LISTENERS ----
function initEvents() {
  // Header buttons
  el('new-run-btn').addEventListener('click', openNewRunModal);
  el('empty-new-run-btn').addEventListener('click', openNewRunModal);
  el('settings-btn').addEventListener('click', () => {
    el('ws-url-input').value = state.settings.wsUrl || 'ws://localhost:8765';
    openModal('modal-settings');
  });
  el('import-btn').addEventListener('click', () => el('import-file').click());
  el('import-file').addEventListener('change', e => {
    if (e.target.files[0]) importRuns(e.target.files[0]);
    e.target.value = '';
  });

  // Run selector
  el('run-selector').addEventListener('change', e => {
    state.activeRunId = e.target.value;
    saveState(); renderAll();
  });

  // Status bar
  el('export-btn').addEventListener('click', exportCurrentRun);
  el('delete-run-btn').addEventListener('click', () => {
    const run = getActiveRun();
    if (!run) return;
    if (confirm(`Run "${run.name}" wirklich löschen?`)) {
      state.runs = state.runs.filter(r => r.id !== run.id);
      state.activeRunId = state.runs[0]?.id || null;
      saveState(); renderAll();
    }
  });

  // Create run
  el('create-run-btn').addEventListener('click', createRun);
  el('run-name-input').addEventListener('keydown', e => { if (e.key === 'Enter') createRun(); });

  // Encounter modal
  el('save-encounter-btn').addEventListener('click', saveEncounter);

  // Result buttons
  el('encounter-result-group').addEventListener('click', e => {
    const btn = e.target.closest('[data-result]');
    if (!btn) return;
    el('encounter-result-group').querySelectorAll('.btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    const showForm = btn.dataset.result !== 'skipped';
    el('encounter-form-fields').style.display = showForm ? '' : 'none';
  });

  // Team placement buttons
  document.addEventListener('click', e => {
    const btn = e.target.closest('[data-team]');
    if (!btn) return;
    btn.closest('.btn-group').querySelectorAll('.btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
  });

  // Route filter
  document.querySelectorAll('.filter-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.filter-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      routeFilter = btn.dataset.filter;
      renderRoutes(getActiveRun());
    });
  });

  // Action modal buttons
  el('action-move-team').addEventListener('click', () => handleAction('team'));
  el('action-move-box').addEventListener('click',  () => handleAction('box'));
  el('action-kill').addEventListener('click',      () => handleAction('kill'));
  el('action-edit').addEventListener('click',      () => handleAction('edit'));
  el('action-delete').addEventListener('click',    () => handleAction('delete'));
  el('confirm-kill-btn').addEventListener('click', confirmKill);
  el('confirm-edit-btn').addEventListener('click', confirmEdit);

  // Add to team button (from team panel)
  el('add-to-team-btn').addEventListener('click', () => {
    const run = getActiveRun();
    if (!run) return;
    const boxed = (run.encounters || []).filter(e => e.location === 'box' && e.pokemonName);
    if (boxed.length === 0) { alert('Keine Pokémon in der Box!'); return; }
    openActionModal(boxed[0].id);
  });

  // Settings
  el('connect-ws-btn').addEventListener('click', () => {
    const url = el('ws-url-input').value.trim();
    if (url) {
      state.settings.wsUrl = url;
      saveState();
      connectWebSocket(url);
    }
  });
  el('export-all-btn').addEventListener('click', exportRuns);
  el('import-all-btn').addEventListener('click', () => el('import-file').click());

  // Close modals
  document.querySelectorAll('.modal-close, [data-modal]').forEach(btn => {
    btn.addEventListener('click', () => {
      const modalId = btn.dataset.modal;
      if (modalId) el(modalId)?.classList.add('hidden');
      // If no modals visible, close overlay
      const anyVisible = [...document.querySelectorAll('.modal')].some(m => !m.classList.contains('hidden'));
      if (!anyVisible) el('modal-overlay').classList.add('hidden');
    });
  });

  el('modal-overlay').addEventListener('click', e => {
    if (e.target === el('modal-overlay')) closeAllModals();
  });
}

// ---- BOOT ----
document.addEventListener('DOMContentLoaded', () => {
  loadState();
  initGameSelect();
  setupAutocomplete();
  initEvents();
  renderAll();

  // Auto-connect WS if URL is set
  if (state.settings?.wsUrl && state.settings.wsUrl !== 'ws://localhost:8765') {
    connectWebSocket(state.settings.wsUrl);
  }
});
