import { socket, on, emit } from './socket.js';
import * as Auth   from './auth.js';
import * as lobby  from './ui/lobby.js';
import * as hud    from './ui/hud.js';
import * as results from './ui/results.js';
import * as scene  from './game/scene.js';
import * as Audio  from './audio.js';
import * as Multiplayer from './multiplayer.js';
import { initSplashScreen } from './splash.js';
import { initBgmSelector } from './ui/bgmSelector.js';
import * as Armory from './armory.js';
import * as Notebook from './ui/notebook.js';
import * as Cards from './ui/cards.js';
import * as EndScreen from './ui/endScreen.js';
import * as ExamLobby from './ui/examLobby.js';
import * as ExamWallet from './ui/examWallet.js';

// ─── Track whether Three.js scene has been initialised yet ───────────────────
let sceneReady = false;

export function showScreen(name) {
    const screens = document.querySelectorAll('.screen');
    screens.forEach(s => s.classList.remove('active'));
    const target = document.getElementById(`screen-${name}`);
    if (target) target.classList.add('active');
    if (name !== 'results') { try { window.__stopCelebration?.(); } catch (e) {} }
}
window.showScreen = showScreen;

// ─── Lazy-init Three.js scene AFTER #screen-game is visible ──────────────────
function ensureSceneInit() {
    if (sceneReady) return;
    sceneReady = true;
    const canvas = document.getElementById('game-canvas');
    if (canvas && scene.initScene) scene.initScene(canvas);
}

// ─── Build / merge gameState with current auth user ───────────────────────────
function makeGameState(base) {
    const user = Auth.getCurrentUser();
    let equipped = { outfit: 'default', weapon: 'default' };
    try {
        const urlParams = new URLSearchParams(window.location.search);
        const urlOutfit = urlParams.get('outfit');
        const urlElement = urlParams.get('element');
        if (urlElement) {
            base.bossElement = urlElement;
        }
        if (urlOutfit) {
            equipped = { outfit: urlOutfit, weapon: urlOutfit };
            try {
                localStorage.setItem('player_equipped', JSON.stringify(equipped));
                sessionStorage.setItem('selectedOutfit', urlOutfit);
                localStorage.setItem('selectedOutfit', urlOutfit);
            } catch (e) {}
        } else {
            const savedOutfit = (typeof sessionStorage !== 'undefined' && sessionStorage.getItem('selectedOutfit'))
                || (typeof localStorage !== 'undefined' && localStorage.getItem('selectedOutfit'));
            if (savedOutfit) {
                equipped = { outfit: savedOutfit, weapon: savedOutfit };
                try {
                    sessionStorage.setItem('selectedOutfit', savedOutfit);
                    localStorage.setItem('selectedOutfit', savedOutfit);
                } catch (e) {}
            } else {
                const saved = JSON.parse(localStorage.getItem('player_equipped'));
                if (saved) {
                    equipped = { outfit: saved.outfit || 'default', weapon: saved.weapon || 'default' };
                    try {
                        sessionStorage.setItem('selectedOutfit', equipped.outfit);
                        localStorage.setItem('selectedOutfit', equipped.outfit);
                    } catch (e) {}
                }
            }
        }
    } catch(e) {}

    const isFullSet = (equipped.outfit === equipped.weapon && equipped.outfit !== 'default');

    return {
        ...base,
        userId:       (!user?.guest && user?.id) ? user.id : null,
        username:     user?.username || base.myName,
        role:         user?.role     || 'player',
        unlockedSets: user?.unlockedSets || [],
        inventory:    user?.inventory || { thunder: [], fire: [], frost: [] },
        equipped,
        equipment:    { ...equipped },
        equippedSet:  isFullSet ? equipped.outfit : (user?.equippedSet || null),
        thunderSet:   isFullSet && equipped.outfit === 'thunder',
        damagePerHit: isFullSet ? 2 : 1,
    };
}

document.addEventListener('DOMContentLoaded', () => {
    // Guard against double init: lobby.js imports { showScreen } from '../main.js'
    // (no "?v=" query), a different module-cache key than the "?v=" URL index.html
    // loads main.js from, so the browser evaluates this file as two separate module
    // instances — each running this whole block and registering every listener twice.
    if (window.__mainInitialized) return;
    window.__mainInitialized = true;

    // ── Sync URL outfit params to storage if present ─────────────────────────
    try {
        const urlParams = new URLSearchParams(window.location.search);
        const urlOutfit = urlParams.get('outfit');
        if (urlOutfit) {
            const clean = urlOutfit.toLowerCase().trim();
            if (['default', 'thunder', 'fire', 'frost'].includes(clean)) {
                sessionStorage.setItem('selectedOutfit', clean);
                localStorage.setItem('selectedOutfit', clean);
                localStorage.setItem('player_equipped', JSON.stringify({ outfit: clean, weapon: clean }));
            }
        }
    } catch(e) {}

    // ── Audio: mount toggle button + register first-interaction bootstrap ──
    Audio.mountAudioToggle();
    Audio.bootstrapOnInteraction();
    initBgmSelector();
    Armory.bindArmoryModalEvents();

    // ── Always activate menu screen first — auth modal overlays it ───────────
    try {
        sessionStorage.removeItem('hostedRoomCode');
        localStorage.removeItem('hostedRoomCode');
    } catch(e) {}
    Multiplayer.cancelHosting();
    showScreen('menu');

    // ── Dismiss initial app loading screen smoothly ───────────────────────────
    const loadingScreen = document.getElementById('app-loading-screen');
    if (loadingScreen) {
        loadingScreen.style.opacity = '0';
        loadingScreen.style.transition = 'opacity 0.3s ease';
        setTimeout(() => {
            try { loadingScreen.remove(); } catch(e) {}
        }, 350);
    }

    // ── Sync active question bank from server ────────────────────────────────
    function syncActiveQuestions() {
        fetch('/api/questions/active')
            .then(r => r.json())
            .then(data => {
                if (data && data.success) {
                    window.activeQuestionBank = data.bank;
                    console.log(`[QuestionBank] Active questions synced: ${data.total} questions loaded across ${Object.keys(data.bank || {}).length} elements`);
                }
            })
            .catch(err => console.warn('[QuestionBank] Could not fetch active questions:', err));
    }
    syncActiveQuestions();

    // ── Auth session restore in background ────────────────────────────────────
    Auth.init();

    // ── Epic Splash Intro Screen (Roblox vs Monster) with Tap-to-Start ───────
    initSplashScreen(() => {
        const user = Auth.ensureGuest();
        try {
            sessionStorage.removeItem('hostedRoomCode');
            localStorage.removeItem('hostedRoomCode');
        } catch(e) {}
        Multiplayer.cancelHosting();

        const nameInput = document.getElementById('player-name');
        if (nameInput && user?.username) nameInput.value = user.username;
        showScreen('mode-choice');
        highlightLastMode();
        try { Audio.playBGM('lobby'); } catch(e) {}
    });

    // When logging out back to a fresh guest session, reset room state & return to mode-choice
    window.addEventListener('auth:guest', (e) => {
        const guest = e.detail;
        const nameInput = document.getElementById('player-name');
        if (nameInput && guest?.username) nameInput.value = guest.username;
        window._godFather = false;
        try {
            sessionStorage.removeItem('hostedRoomCode');
            localStorage.removeItem('hostedRoomCode');
        } catch(err) {}
        Multiplayer.cancelHosting();
        if (window.gameState) {
            window.gameState.code = null;
            window.gameState.isHost = false;
        }
        showScreen('mode-choice');
        highlightLastMode();
    });

    // When the user logs in (including auto-restore), ensure menu is visible
    window.addEventListener('auth:login', (e) => {
        const user = e.detail;
        // Pre-fill name field with authenticated username
        const nameInput = document.getElementById('player-name');
        if (nameInput && user.username) nameInput.value = user.username;
        // God Father flag driven purely by server role
        window._godFather = (user.role === 'admin');

        // Clear any leftover room code upon login/menu entry
        try {
            sessionStorage.removeItem('hostedRoomCode');
            localStorage.removeItem('hostedRoomCode');
        } catch(e) {}
        Multiplayer.cancelHosting();
        if (window.gameState) {
            window.gameState.code = null;
            window.gameState.isHost = false;
        }

        // CRITICAL: make sure the mode-choice screen is active after auth modal closes
        // (doc AG_LUYEN_THI.md §1: Luyện tập / Luyện thi, chosen fresh every login)
        showScreen('mode-choice');
        highlightLastMode();
        // Start lobby music now that we have a user interaction (login click)
        try { Audio.playBGM('lobby'); } catch(e) {}
        // Sync questions on login
        syncActiveQuestions();
    });

    // ── Mode choice: Luyện tập (unchanged hub) vs Luyện thi (doc §1-2) ────────
    const LAST_MODE_KEY = 'examMode_lastChoice';
    function highlightLastMode() {
        const last = localStorage.getItem(LAST_MODE_KEY);
        document.getElementById('mode-card-practice')?.classList.toggle('active-last', last === 'practice');
        document.getElementById('mode-card-exam')?.classList.toggle('active-last', last === 'exam');
    }
    // Both modes now open the same menu (Chơi đơn / Chơi nhiều người / Sổ / Túi đồ);
    // window.__playMode decides where "Chơi đơn" goes and what a new room plays.
    function setPlayMode(mode) {
        window.__playMode = mode;
        const t = document.querySelector('#screen-menu .game-title');
        const sub = document.querySelector('#screen-menu .game-subtitle');
        if (t) t.textContent = mode === 'exam' ? '🎯 LUYỆN THI' : 'ROBLOX VS MONSTER';
        if (sub) sub.textContent = mode === 'exam'
            ? '4 bộ đề 50 câu · PERFECT đổi phút chơi điện thoại'
            : 'Đấu Trí Voxel & Đại Chiến Quái Vật';
    }
    window.setPlayMode = setPlayMode;
    function openExamSingle() {
        showScreen('exam-lobby');
        ExamLobby.openExamLobby((boss) => {
            if (lobby.startExamMatch) lobby.startExamMatch(boss);
        });
    }
    document.getElementById('mode-card-practice')?.addEventListener('click', () => {
        try { localStorage.setItem(LAST_MODE_KEY, 'practice'); } catch(e) {}
        setPlayMode('practice');
        showScreen('menu');
    });
    document.getElementById('mode-card-exam')?.addEventListener('click', () => {
        Auth.ensureGuest();
        try { localStorage.setItem(LAST_MODE_KEY, 'exam'); } catch(e) {}
        setPlayMode('exam');
        showScreen('menu');
    });
    document.getElementById('btn-menu-back-mode')?.addEventListener('click', () => showScreen('mode-choice'));
    document.getElementById('btn-exam-back')?.addEventListener('click', () => showScreen('menu'));

    // ── Primary Navigation: Single Player vs Multiplayer Hub ────────────────
    const btnModeSingle = document.getElementById('btn-mode-single');
    if (btnModeSingle) {
        btnModeSingle.addEventListener('click', () => {
            const user = Auth.ensureGuest();
            if (window.__playMode === 'exam') { openExamSingle(); return; }

            const myColor = document.getElementById('player-color')?.value || '#ff6b35';
            window.gameState = makeGameState({
                myId: 'single_player',
                myName: user.username,
                myColor,
                code: null,
                isHost: true,
                isSinglePlayer: true,
                mode: 'single',
                totalHp: 50,
                stage: 'thunder',
                bossElement: 'thunder',
                players: [{
                    id: 'single_player',
                    name: user.username,
                    color: myColor,
                    hp: 50,
                    ready: true,
                }]
            });

            Multiplayer.cancelHosting();
            // NOTE: do not socket.off() the battle listeners here — they are registered
            // once at page load, so removing them breaks multiplayer until a reload.
            // The server only sends battle events to sockets that are inside a room.

            if (lobby.init) lobby.init(window.gameState);
            showScreen('lobby');
            try { Audio.playBGM('lobby'); } catch(e) {}
        });
    }

    const btnModeMulti = document.getElementById('btn-mode-multi');
    if (btnModeMulti) {
        btnModeMulti.addEventListener('click', () => {
            Auth.ensureGuest();
            showScreen('multi-hub');
        });
    }

    // Bộ sưu tập lá bài trùm (cards won from Băng nhân đột biến)
    ['btn-cards', 'btn-cards-results'].forEach((id) => {
        const btn = document.getElementById(id);
        if (btn) btn.addEventListener('click', () => {
            Auth.ensureGuest();
            // Menu: the whole bag; results of the special boss: straight to its cards
            import('./ui/bag.js').then(m => m.openBag());
        });
    });

    // Sổ ghi nhớ: from the main menu and from the results screen
    ['btn-notebook', 'btn-notebook-results'].forEach((id) => {
        const btn = document.getElementById(id);
        if (btn) btn.addEventListener('click', () => {
            Auth.ensureGuest();
            Notebook.openNotebook();
        });
    });

    const btnHubCreate = document.getElementById('btn-hub-create');
    if (btnHubCreate) {
        btnHubCreate.addEventListener('click', () => {
            Multiplayer.createMultiplayerRoom({ mode: 'team_vs_boss', stage: 'thunder' });
        });
    }

    const btnHubJoin = document.getElementById('btn-hub-join');
    if (btnHubJoin) {
        btnHubJoin.addEventListener('click', () => {
            showScreen('join');
        });
    }

    const btnBackHub = document.getElementById('btn-back-hub');
    if (btnBackHub) {
        btnBackHub.addEventListener('click', () => {
            showScreen('menu');
        });
    }

    // ── Legacy menu buttons fallback ──────────────────────────────────────────
    const btnCreate = document.getElementById('btn-create');
    btnCreate?.addEventListener('click', () => {
        Multiplayer.createMultiplayerRoom({ mode: 'team_vs_boss', stage: 'thunder' });
    });

    const btnJoinScreen = document.getElementById('btn-join-screen');
    btnJoinScreen?.addEventListener('click', () => {
        Auth.ensureGuest();
        showScreen('join');
    });

    const btnJoinRoom = document.getElementById('btn-join-room');
    btnJoinRoom?.addEventListener('click', () => {
        const code = document.getElementById('room-code-input').value.trim().toUpperCase();
        Multiplayer.joinMultiplayerRoom(code);
    });

    const btnBackJoin = document.getElementById('btn-back-join');
    btnBackJoin?.addEventListener('click', () => {
        Multiplayer.cancelHosting();
        showScreen('menu');
    });

    // ── Socket events ─────────────────────────────────────────────────────────
    on('connect', () => { window.myId = socket.id; });

    on('room_created', (data) => {
        const myColor = document.getElementById('player-color').value;
        const user    = Auth.getCurrentUser();
        window.gameState = makeGameState({
            myId: socket.id, myName: user?.username || '?', myColor,
            code: data.code, players: data.players,
            hostId: data.hostId, isHost: true,
            mode: data.mode || 'team_vs_boss', totalHp: 50,
            stage: data.stage || 'thunder', bossElement: data.stage || 'thunder',
        });
        if (lobby.init) lobby.init(window.gameState);
        showScreen('lobby');
        try { Audio.playBGM('lobby'); } catch(e) {}
    });

    on('room_joined', (data) => {
        const myColor = document.getElementById('player-color').value;
        const user    = Auth.getCurrentUser();
        window.gameState = makeGameState({
            myId: socket.id, myName: user?.username || '?', myColor,
            code: data.code, players: data.players,
            hostId: data.hostId, isHost: false,
            mode: data.mode || 'team_vs_boss', totalHp: 50,
            stage: data.stage || 'thunder', bossElement: data.stage || 'thunder',
        });
        if (lobby.init) lobby.init(window.gameState);
        showScreen('lobby');
        try { Audio.playBGM('lobby'); } catch(e) {}
    });

    on('player_joined', (data) => {
        if (window.gameState) window.gameState.players = data.players;
        if (lobby.updatePlayers) lobby.updatePlayers(data.players);
    });
    on('player_ready_changed', (data) => {
        if (window.gameState) window.gameState.players = data.players;
        if (lobby.updatePlayers) lobby.updatePlayers(data.players);
    });
    on('player_left',   (data) => {
        if (window.gameState) window.gameState.players = data.players;
        if (lobby.updatePlayers) lobby.updatePlayers(data.players);
    });

    on('game_started', () => {
        Armory.releasePreviews();   // hand the armory's 3D memory over to the arena
        showScreen('game');
        Audio.setInBattle(true);
        requestAnimationFrame(() => {
            ensureSceneInit();
            if (hud.init)        hud.init(window.gameState);
            if (scene.startGame) scene.startGame(window.gameState);
        });
    });

    on('question', (data) => {
        if (scene.onQuestion) {
            scene.onQuestion(data);
        } else if (hud.showQuestion) {
            hud.showQuestion(data);
        }
    });

    on('answer_result', (data) => {
        if (hud.showResult)       hud.showResult(data);
        if (scene.onAnswerResult) scene.onAnswerResult(data);
    });

    on('game_over', (data) => {
        Audio.setInBattle(false);
        Auth.resetGuestPromptForMatch();
        // Team vs Boss is judged per player (a fallen teammate keeps their own result)
        if (data.verdicts && data.verdicts[socket.id]) {
            data.verdict  = data.verdicts[socket.id];
            data.nearMiss = !!data.nearMisses?.[socket.id];
        }
        // ── Server already handled loot persistence for logged-in users ──
        const user = Auth.getCurrentUser();
        const myGrant = data.lootGrants?.find(g => g.playerId === socket.id);
        if (myGrant && user && !user.guest) {
            // Update local session inventory
            user.unlockedSets = myGrant.updatedUser?.unlockedSets || user.unlockedSets;
            user.inventory    = myGrant.updatedUser?.inventory    || user.inventory;
            try {
                sessionStorage.setItem('qb3d_user', JSON.stringify(user));
                localStorage.setItem('qb3d_user', JSON.stringify(user));
            } catch(e) {}
            if (window.gameState) {
                window.gameState.unlockedSets = user.unlockedSets;
                window.gameState.inventory    = user.inventory;
            }
        }
        // Store element/difficulty in gameState for results screen
        if (window.gameState) {
            window.gameState.bossElement = data.element;
            window.gameState.difficulty  = data.difficulty || window.gameState.difficulty;
        }

        // ── Guest multiplayer rewards (stored in page memory only) ──
        let guestCard = null;
        let guestExam = null;
        if (user?.guest) {
            const wasKnockedOut = Array.isArray(data.knockedOut) && data.knockedOut.includes(socket.id);
            const elem = String(data.element || data.stage || window.gameState?.bossElement || '').toLowerCase();
            const diff = String(data.difficulty || window.gameState?.difficulty || 'hard').toLowerCase();
            const totalQ = Number(data.totalQuestions || data.totalHp || 0);

            if (data.isExam) {
                const examVerdict = data.examVerdicts?.[socket.id]
                    || data.verdict
                    || ((data.winner && (data.winner.id === socket.id || data.winner === socket.id)) ? 'VICTORY' : 'DEFEAT');
                const res = Auth.recordGuestExamResult(elem, examVerdict);
                if (res && res.gained > 0) {
                    guestExam = { gained: res.gained, newTier: res.newTier };
                }
            } else if (data.verdict === 'PERFECT' && !wasKnockedOut && elem === 'mutant') {
                const needMap = { easy: 20, medium: 30, hard: 50 };
                if (needMap[diff] && totalQ >= needMap[diff]) {
                    guestCard = Auth.addGuestCard(diff, { questions: totalQ, mode: data.mode });
                }
            } else if (data.verdict === 'PERFECT' && !wasKnockedOut && ['thunder', 'fire', 'frost'].includes(elem)) {
                const rewardMap = {
                    easy:   { questions: 20, pieces: ['weapon'] },
                    medium: { questions: 30, pieces: ['outfit'] },
                    hard:   { questions: 50, pieces: ['weapon', 'outfit'] },
                };
                const r = rewardMap[diff];
                if (r && totalQ >= r.questions) {
                    Auth.addGuestPieces(elem, r.pieces);
                    if (window.gameState) {
                        window.gameState.unlockedSets = user.unlockedSets || [];
                        window.gameState.inventory    = user.inventory || window.gameState.inventory;
                    }
                    data.guestRewarded = true;
                }
            }
        }

        const isVictory = (data.verdict !== 'DEFEAT' || data.mode === 'pvp' || data.mode === 'pvp_1v1');
        if (data.verdict === 'PERFECT') { try { window.__arenaReact?.('perfect'); } catch (e) {} }
        if (data.verdict === 'PERFECT' && data.nearMiss) { try { window.__nearMissBossDefeat?.(); } catch (e) {} }
        const showVictoryScreen = () => {
            // Stop battle BGM and play Victory fanfare once — DO NOT auto-chain to lobby
            try {
                Audio.stopBGM();
                if (isVictory) {
                    Audio.playBGM('victory');
                }
            } catch(e) {}

            EndScreen.present(data, window.gameState, () => {
                showScreen('results');
                if (results.init) results.init(data, window.gameState);
            });
            // Special boss: reveal the phone-time card this player won (after the clip)
            const myCard = data.cardGrants?.find(g => g.playerId === socket.id)?.card || guestCard;
            if (myCard) {
                EndScreen.afterIntro(() => {
                    Cards.showCardReveal(myCard).then(() => {
                        if (Auth.isGuest()) Auth.showGuestSavePrompt();
                    });
                }, 1600);
            }
            // Luyện thi multi: the exam wallet's "+10 phút" reveal, like single-player exam
            const myExam = data.examGrants?.find(g => g.playerId === socket.id) || guestExam;
            if (myExam?.gained > 0) {
                EndScreen.afterIntro(() => {
                    ExamWallet.showWalletReveal(myExam.gained, myExam.newTier).then(() => {
                        if (Auth.isGuest()) Auth.showGuestSavePrompt();
                    });
                }, 1600);
            }
        };

        // Show results / rewards only after the last combat animation has finished
        // and the final HP loss is on screen (then a short beat for the death animation).
        const showWhenSettled = () => setTimeout(showVictoryScreen, isVictory ? 1500 : 900);
        if (scene.whenCombatIdle) scene.whenCombatIdle(showWhenSettled, 10000);
        else showWhenSettled();
    });

    on('player_moved', (data) => { if (scene.onPlayerMoved) scene.onPlayerMoved(data); });
    on('error',        (data) => { alert(data.message); });

    on('game_mode_set', (data) => {
        if (window.gameState) {
            window.gameState.mode      = data.mode;
            window.gameState.totalHp   = data.totalHp;
            window.gameState.playerMaxHp = data.playerMaxHp || data.totalHp;
            window.gameState.bossMaxHp = data.bossMaxHp || data.totalHp;
            window.gameState.bossIndex = data.bossIndex ?? 0;
            // Derive bossElement from bossIndex so BGM can pick the right track
            const BOSS_ELEMENTS = ['thunder', 'fire', 'frost', 'mutant'];
            window.gameState.bossElement = data.bossElement || data.element || BOSS_ELEMENTS[data.bossIndex] || 'thunder';

            window.gameState.testGear = data.testGear;
            const isFull = data.testGear === 'full' || ['thunder', 'fire', 'frost'].includes(data.testGear);
            const activeSet = data.equippedSet || (['thunder', 'fire', 'frost'].includes(data.testGear) ? data.testGear : null);

            if (activeSet || data.equippedSet !== undefined || isFull) {
                window.gameState.equippedSet = activeSet;
                if (!window.gameState.inventory) window.gameState.inventory = {};
                if (isFull && activeSet) {
                    window.gameState.inventory[activeSet] = ['weapon', 'outfit'];
                    window.gameState.hasFullSet = true;
                    window.gameState.damagePerHit = 2;
                } else if (data.testGear === 'normal') {
                    if (activeSet) window.gameState.inventory[activeSet] = [];
                    window.gameState.hasFullSet = false;
                    window.gameState.damagePerHit = 1;
                }
            }
        }
    });


    on('combat_event', (data) => { if (scene.onCombatEvent) scene.onCombatEvent(data); });

    on('hp_update', (data) => {
        if (window.gameState && data.bossMaxHp) window.gameState.bossMaxHp = data.bossMaxHp;
        if (hud.updateHpBars)  hud.updateHpBars(data.hp, data.bossHp);
        if (scene.onHpUpdate)  scene.onHpUpdate(data);
    });

    on('skin_uploaded', (data) => { if (scene.onSkinUploaded) scene.onSkinUploaded(data); });
    on('mode_changed',  (data) => { if (window.gameState) window.gameState.mode = data.mode; });
});
