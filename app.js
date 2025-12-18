/**
 * RetroStation - Retro Gaming Platform
 * Main Application Script
 */

// ============================================
// State Management
// ============================================
const state = {
    games: [],
    emulators: [],
    systemMapping: {},
    filteredGames: [],
    favorites: new Set(),
    recentlyPlayed: [],
    currentTab: 'library',
    currentSystem: 'all',
    searchQuery: '',
    sortBy: 'title',
    selectedGame: null,
    emulatorPopupDismissed: {},
    globalPopupDismissed: false
};

// ============================================
// LocalStorage Keys
// ============================================
const STORAGE_KEYS = {
    FAVORITES: 'retrostation_favorites',
    RECENT: 'retrostation_recent',
    POPUP_DISMISSED: 'retrostation_popup_dismissed',
    POPUP_GLOBAL: 'retrostation_popup_global'
};

// ============================================
// IndexedDB for Save States
// ============================================
const DB_NAME = 'RetroStationDB';
const DB_VERSION = 1;
const STORE_NAME = 'saveStates';

let db = null;

async function initDB() {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open(DB_NAME, DB_VERSION);

        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
            db = request.result;
            resolve(db);
        };

        request.onupgradeneeded = (event) => {
            const database = event.target.result;
            if (!database.objectStoreNames.contains(STORE_NAME)) {
                database.createObjectStore(STORE_NAME, { keyPath: 'id' });
            }
        };
    });
}

async function saveSaveState(gameId, data) {
    if (!db) await initDB();

    return new Promise((resolve, reject) => {
        const transaction = db.transaction([STORE_NAME], 'readwrite');
        const store = transaction.objectStore(STORE_NAME);
        const request = store.put({ id: gameId, data, timestamp: Date.now() });

        request.onsuccess = () => resolve();
        request.onerror = () => reject(request.error);
    });
}

async function loadSaveState(gameId) {
    if (!db) await initDB();

    return new Promise((resolve, reject) => {
        const transaction = db.transaction([STORE_NAME], 'readonly');
        const store = transaction.objectStore(STORE_NAME);
        const request = store.get(gameId);

        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}

// ============================================
// LocalStorage Helpers
// ============================================
function loadFromStorage() {
    try {
        const favorites = localStorage.getItem(STORAGE_KEYS.FAVORITES);
        if (favorites) {
            state.favorites = new Set(JSON.parse(favorites));
        }

        const recent = localStorage.getItem(STORAGE_KEYS.RECENT);
        if (recent) {
            state.recentlyPlayed = JSON.parse(recent);
        }

        const dismissed = localStorage.getItem(STORAGE_KEYS.POPUP_DISMISSED);
        if (dismissed) {
            state.emulatorPopupDismissed = JSON.parse(dismissed);
        }

        const globalDismissed = localStorage.getItem(STORAGE_KEYS.POPUP_GLOBAL);
        if (globalDismissed) {
            state.globalPopupDismissed = JSON.parse(globalDismissed);
        }
    } catch (e) {
        console.error('Error loading from localStorage:', e);
    }
}

function saveToStorage() {
    try {
        localStorage.setItem(STORAGE_KEYS.FAVORITES, JSON.stringify([...state.favorites]));
        localStorage.setItem(STORAGE_KEYS.RECENT, JSON.stringify(state.recentlyPlayed));
        localStorage.setItem(STORAGE_KEYS.POPUP_DISMISSED, JSON.stringify(state.emulatorPopupDismissed));
        localStorage.setItem(STORAGE_KEYS.POPUP_GLOBAL, JSON.stringify(state.globalPopupDismissed));
    } catch (e) {
        console.error('Error saving to localStorage:', e);
    }
}

function addToRecentlyPlayed(gameId) {
    state.recentlyPlayed = state.recentlyPlayed.filter(id => id !== gameId);
    state.recentlyPlayed.unshift(gameId);
    state.recentlyPlayed = state.recentlyPlayed.slice(0, 20);
    saveToStorage();
}

function toggleFavorite(gameId) {
    if (state.favorites.has(gameId)) {
        state.favorites.delete(gameId);
    } else {
        state.favorites.add(gameId);
    }
    saveToStorage();
    updateUI();
}

// ============================================
// Data Loading
// ============================================
async function loadData() {
    try {
        const [gamesResponse, emulatorsResponse] = await Promise.all([
            fetch('data/games.json'),
            fetch('data/emulators.json')
        ]);

        const gamesData = await gamesResponse.json();
        const emulatorsData = await emulatorsResponse.json();

        state.games = gamesData.games;
        state.emulators = emulatorsData.emulators;
        state.systemMapping = emulatorsData.systemMapping;

        initializeUI();
    } catch (error) {
        console.error('Error loading data:', error);
        showToast('Erreur lors du chargement des données', 'error');
    }
}

// ============================================
// UI Initialization
// ============================================
function initializeUI() {
    createSystemFilters();
    filterAndSortGames();
    hideLoading();
    setupEventListeners();
}

function createSystemFilters() {
    const systems = [...new Set(state.games.map(game => game.system))].sort();
    const filtersContainer = document.getElementById('systemFilters');

    systems.forEach(system => {
        const btn = document.createElement('button');
        btn.className = 'system-btn';
        btn.dataset.system = system;
        btn.textContent = system;
        filtersContainer.appendChild(btn);
    });
}

function hideLoading() {
    document.getElementById('loadingState').style.display = 'none';
}

// ============================================
// Filtering and Sorting
// ============================================
function filterAndSortGames() {
    let games = [...state.games];

    // Filter by tab
    if (state.currentTab === 'favorites') {
        games = games.filter(game => state.favorites.has(game.id));
    } else if (state.currentTab === 'recent') {
        games = state.recentlyPlayed
            .map(id => state.games.find(g => g.id === id))
            .filter(Boolean);
    }

    // Filter by system
    if (state.currentSystem !== 'all') {
        games = games.filter(game => game.system === state.currentSystem);
    }

    // Filter by search
    if (state.searchQuery) {
        const query = state.searchQuery.toLowerCase();
        games = games.filter(game =>
            game.title.toLowerCase().includes(query) ||
            game.system.toLowerCase().includes(query) ||
            game.genre.toLowerCase().includes(query)
        );
    }

    // Sort
    games = sortGames(games);

    state.filteredGames = games;
    renderGames();
    updateGamesCount();
}

function sortGames(games) {
    const sortFunctions = {
        'title': (a, b) => a.title.localeCompare(b.title),
        'title-desc': (a, b) => b.title.localeCompare(a.title),
        'year': (a, b) => a.year - b.year,
        'year-desc': (a, b) => b.year - a.year,
        'rating': (a, b) => b.rating - a.rating,
        'system': (a, b) => a.system.localeCompare(b.system) || a.title.localeCompare(b.title)
    };

    return games.sort(sortFunctions[state.sortBy] || sortFunctions.title);
}

function updateGamesCount() {
    document.getElementById('gamesCount').textContent = state.filteredGames.length;
}

// ============================================
// Rendering
// ============================================
function renderGames() {
    const grid = document.getElementById('gamesGrid');
    const emptyState = document.getElementById('emptyState');

    if (state.filteredGames.length === 0) {
        grid.style.display = 'none';
        emptyState.style.display = 'flex';
        return;
    }

    grid.style.display = 'grid';
    emptyState.style.display = 'none';

    grid.innerHTML = state.filteredGames.map(game => createGameCard(game)).join('');
}

function createGameCard(game) {
    const isFavorite = state.favorites.has(game.id);

    return `
        <article class="game-card" data-game-id="${game.id}">
            <div class="game-cover">
                <img src="${game.cover}" alt="${game.title}"
                     onerror="this.parentElement.innerHTML='<div class=\\'game-cover-placeholder\\'>🎮</div>'">
                <span class="game-badge">${game.system}</span>
                <button class="game-favorite ${isFavorite ? 'active' : ''}"
                        onclick="event.stopPropagation(); toggleFavorite('${game.id}')"
                        title="${isFavorite ? 'Retirer des favoris' : 'Ajouter aux favoris'}">
                    ${isFavorite ? '★' : '☆'}
                </button>
                <div class="game-play-overlay">
                    <div class="play-icon">▶</div>
                </div>
            </div>
            <div class="game-info">
                <h3 class="game-title">${game.title}</h3>
                <div class="game-meta">
                    <span class="game-system">${game.year}</span>
                    <span class="game-rating">★ ${game.rating}</span>
                </div>
            </div>
        </article>
    `;
}

function updateUI() {
    filterAndSortGames();
    updateModalFavoriteButton();
}

// ============================================
// Event Listeners
// ============================================
function setupEventListeners() {
    // Navigation tabs
    document.querySelectorAll('.nav-tab').forEach(tab => {
        tab.addEventListener('click', () => {
            document.querySelectorAll('.nav-tab').forEach(t => t.classList.remove('active'));
            tab.classList.add('active');
            state.currentTab = tab.dataset.tab;
            filterAndSortGames();
        });
    });

    // System filters
    document.getElementById('systemFilters').addEventListener('click', (e) => {
        if (e.target.classList.contains('system-btn')) {
            document.querySelectorAll('.system-btn').forEach(btn => btn.classList.remove('active'));
            e.target.classList.add('active');
            state.currentSystem = e.target.dataset.system;
            filterAndSortGames();
        }
    });

    // Search
    const searchInput = document.getElementById('searchInput');
    let searchTimeout;
    searchInput.addEventListener('input', (e) => {
        clearTimeout(searchTimeout);
        searchTimeout = setTimeout(() => {
            state.searchQuery = e.target.value;
            filterAndSortGames();
        }, 300);
    });

    // Sort
    document.getElementById('sortSelect').addEventListener('change', (e) => {
        state.sortBy = e.target.value;
        filterAndSortGames();
    });

    // Game cards click
    document.getElementById('gamesGrid').addEventListener('click', (e) => {
        const card = e.target.closest('.game-card');
        if (card && !e.target.closest('.game-favorite')) {
            const gameId = card.dataset.gameId;
            openGameModal(gameId);
        }
    });

    // Modal close
    document.getElementById('modalClose').addEventListener('click', closeGameModal);
    document.getElementById('gameModal').addEventListener('click', (e) => {
        if (e.target.id === 'gameModal') closeGameModal();
    });

    // Modal actions
    document.getElementById('playBrowserBtn').addEventListener('click', playInBrowser);
    document.getElementById('downloadRomBtn').addEventListener('click', downloadRom);
    document.getElementById('modalFavorite').addEventListener('click', () => {
        if (state.selectedGame) {
            toggleFavorite(state.selectedGame.id);
        }
    });

    // Emulator modal
    document.getElementById('closeEmulatorBtn').addEventListener('click', closeEmulatorModal);
    document.getElementById('fullscreenBtn').addEventListener('click', toggleFullscreen);
    document.getElementById('saveStateBtn').addEventListener('click', manualSaveState);
    document.getElementById('loadStateBtn').addEventListener('click', manualLoadState);

    // Emulator popup
    document.getElementById('popupSkip').addEventListener('click', closeEmulatorPopup);
    document.getElementById('emulatorPopup').addEventListener('click', (e) => {
        if (e.target.id === 'emulatorPopup') closeEmulatorPopup();
    });

    // Keyboard shortcuts
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
            closeGameModal();
            closeEmulatorModal();
            closeEmulatorPopup();
        }
    });

    // Gamepad detection
    window.addEventListener('gamepadconnected', (e) => {
        document.getElementById('gamepadStatus').textContent = `Oui (${e.gamepad.id})`;
        showToast('Manette connectée !', 'success');
    });

    window.addEventListener('gamepaddisconnected', () => {
        document.getElementById('gamepadStatus').textContent = 'Non';
    });
}

// ============================================
// Game Modal
// ============================================
function openGameModal(gameId) {
    const game = state.games.find(g => g.id === gameId);
    if (!game) return;

    state.selectedGame = game;

    document.getElementById('modalCover').src = game.cover;
    document.getElementById('modalSystem').textContent = game.system;
    document.getElementById('modalYear').textContent = game.year;
    document.getElementById('modalTitle').textContent = game.title;
    document.getElementById('modalGenre').textContent = game.genre;
    document.getElementById('modalPlayers').textContent = `${game.players} joueur(s)`;
    document.getElementById('modalRating').innerHTML = `★ ${game.rating}`;
    document.getElementById('modalDescription').textContent = game.description;

    updateModalFavoriteButton();

    document.getElementById('gameModal').classList.add('active');
    document.body.style.overflow = 'hidden';
}

function updateModalFavoriteButton() {
    if (!state.selectedGame) return;

    const btn = document.getElementById('modalFavorite');
    const isFavorite = state.favorites.has(state.selectedGame.id);
    btn.classList.toggle('active', isFavorite);
    btn.querySelector('.star-icon').textContent = isFavorite ? '★' : '☆';
}

function closeGameModal() {
    document.getElementById('gameModal').classList.remove('active');
    document.body.style.overflow = '';
}

// ============================================
// Play in Browser (EmulatorJS)
// ============================================
let emulatorInstance = null;

function playInBrowser() {
    if (!state.selectedGame) return;

    const game = state.selectedGame;
    addToRecentlyPlayed(game.id);

    closeGameModal();

    document.getElementById('emulatorTitle').textContent = game.title;
    document.getElementById('emulatorModal').classList.add('active');
    document.body.style.overflow = 'hidden';

    // Initialize EmulatorJS
    initEmulator(game);
}

function initEmulator(game) {
    const gameContainer = document.getElementById('emulatorGame');
    gameContainer.innerHTML = '';

    // Create EmulatorJS container
    const emuContainer = document.createElement('div');
    emuContainer.id = 'game';
    gameContainer.appendChild(emuContainer);

    // Configure EmulatorJS
    window.EJS_player = '#game';
    window.EJS_gameUrl = game.romUrl;
    window.EJS_core = game.emulatorCore;
    window.EJS_pathtodata = 'https://www.emulatorjs.com/data/';
    window.EJS_startOnLoaded = true;
    window.EJS_DEBUG_XX = false;

    // Custom settings for better experience
    window.EJS_color = '#6c5ce7';
    window.EJS_defaultControls = true;

    // Load saved state if available
    loadSaveState(game.id).then(savedData => {
        if (savedData) {
            window.EJS_loadStateURL = savedData.data;
        }
    }).catch(() => {});

    // Reload EmulatorJS
    const script = document.createElement('script');
    script.src = 'https://www.emulatorjs.com/emulator.min.js';
    document.body.appendChild(script);
}

function closeEmulatorModal() {
    // Save state before closing
    if (state.selectedGame && window.EJS_emulator) {
        try {
            const saveData = window.EJS_emulator.gameManager.getSaveState();
            saveSaveState(state.selectedGame.id, saveData);
        } catch (e) {
            console.log('Could not save state:', e);
        }
    }

    document.getElementById('emulatorModal').classList.remove('active');
    document.body.style.overflow = '';

    // Clean up emulator
    const gameContainer = document.getElementById('emulatorGame');
    gameContainer.innerHTML = '';
}

function toggleFullscreen() {
    const container = document.getElementById('emulatorFrame');

    if (document.fullscreenElement) {
        document.exitFullscreen();
    } else {
        container.requestFullscreen();
    }
}

function manualSaveState() {
    if (state.selectedGame && window.EJS_emulator) {
        try {
            const saveData = window.EJS_emulator.gameManager.getSaveState();
            saveSaveState(state.selectedGame.id, saveData);
            showToast('Partie sauvegardée !', 'success');
        } catch (e) {
            showToast('Erreur lors de la sauvegarde', 'error');
        }
    }
}

function manualLoadState() {
    if (state.selectedGame && window.EJS_emulator) {
        loadSaveState(state.selectedGame.id).then(savedData => {
            if (savedData && window.EJS_emulator) {
                try {
                    window.EJS_emulator.gameManager.loadSaveState(savedData.data);
                    showToast('Partie chargée !', 'success');
                } catch (e) {
                    showToast('Erreur lors du chargement', 'error');
                }
            } else {
                showToast('Aucune sauvegarde trouvée', 'info');
            }
        });
    }
}

// ============================================
// Download ROM
// ============================================
function downloadRom() {
    if (!state.selectedGame) return;

    const game = state.selectedGame;

    // Create hidden download
    triggerDownload(game.romUrl, `${game.title}.${getExtension(game.romUrl)}`);

    showToast('Téléchargement démarré...', 'success');

    // Check if we should show emulator popup
    const shouldShowPopup = !state.globalPopupDismissed &&
                           !state.emulatorPopupDismissed[game.system];

    if (shouldShowPopup) {
        setTimeout(() => showEmulatorPopup(game.system), 1000);
    }
}

function triggerDownload(url, filename) {
    // Using fetch to hide the source URL
    fetch(url)
        .then(response => response.blob())
        .then(blob => {
            const blobUrl = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = blobUrl;
            a.download = filename;
            a.style.display = 'none';
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            URL.revokeObjectURL(blobUrl);
        })
        .catch(() => {
            // Fallback: direct link (but user won't see source)
            const a = document.createElement('a');
            a.href = url;
            a.download = filename;
            a.style.display = 'none';
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
        });
}

function getExtension(url) {
    return url.split('.').pop().split('?')[0] || 'bin';
}

// ============================================
// Emulator Download Popup
// ============================================
function showEmulatorPopup(system) {
    document.getElementById('popupSystem').textContent = system;

    const emulatorIds = state.systemMapping[system] || [];
    const emulatorsForSystem = emulatorIds
        .map(id => state.emulators.find(e => e.id === id))
        .filter(Boolean);

    const emulatorList = document.getElementById('emulatorList');
    emulatorList.innerHTML = emulatorsForSystem.map(emu => `
        <div class="emulator-item" onclick="downloadEmulator('${emu.id}')">
            <div class="emulator-icon">${emu.icon}</div>
            <div class="emulator-details">
                <div class="emulator-name">${emu.name}</div>
                <div class="emulator-desc">${emu.description.substring(0, 80)}...</div>
            </div>
            ${emu.recommended ? '<span class="emulator-badge">Recommandé</span>' : ''}
        </div>
    `).join('');

    // Reset checkbox
    document.getElementById('dontShowAgain').checked = false;

    document.getElementById('emulatorPopup').classList.add('active');
}

function closeEmulatorPopup() {
    const checkbox = document.getElementById('dontShowAgain');

    if (checkbox.checked && state.selectedGame) {
        // Save preference
        state.emulatorPopupDismissed[state.selectedGame.system] = true;
        state.globalPopupDismissed = true;
        saveToStorage();
    }

    document.getElementById('emulatorPopup').classList.remove('active');
}

function downloadEmulator(emulatorId) {
    const emulator = state.emulators.find(e => e.id === emulatorId);
    if (!emulator) return;

    // Detect platform
    const platform = detectPlatform();
    const downloadUrl = emulator.platforms[platform];

    if (downloadUrl) {
        triggerDownload(downloadUrl, `${emulator.name}-${platform}.zip`);
        showToast(`Téléchargement de ${emulator.name}...`, 'success');
    } else {
        // Open website as fallback
        window.open(emulator.website, '_blank');
        showToast('Redirection vers le site officiel...', 'info');
    }

    closeEmulatorPopup();
}

function detectPlatform() {
    const ua = navigator.userAgent.toLowerCase();
    if (ua.includes('win')) return 'windows';
    if (ua.includes('mac')) return 'mac';
    if (ua.includes('linux')) return 'linux';
    return 'windows';
}

// ============================================
// Toast Notifications
// ============================================
function showToast(message, type = 'info') {
    const container = document.getElementById('toastContainer');

    const icons = {
        success: '✓',
        error: '✕',
        info: 'ℹ'
    };

    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    toast.innerHTML = `
        <span class="toast-icon">${icons[type]}</span>
        <span class="toast-message">${message}</span>
        <button class="toast-close" onclick="this.parentElement.remove()">✕</button>
    `;

    container.appendChild(toast);

    // Auto-remove after 4 seconds
    setTimeout(() => {
        toast.style.opacity = '0';
        toast.style.transform = 'translateX(100px)';
        setTimeout(() => toast.remove(), 300);
    }, 4000);
}

// ============================================
// Initialize Application
// ============================================
document.addEventListener('DOMContentLoaded', async () => {
    loadFromStorage();
    await initDB();
    await loadData();
});

// Make functions globally available
window.toggleFavorite = toggleFavorite;
window.downloadEmulator = downloadEmulator;
