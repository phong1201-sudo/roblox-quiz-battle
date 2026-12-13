import { socket } from '../socket.js';
import * as effects from '../game/effects.js';
import * as hud from './hud.js';
import * as scene from '../game/scene.js';
import * as Audio from '../audio.js';
import * as EndScreen from './endScreen.js';
import * as Auth from '../auth.js';
import * as Multiplayer from '../multiplayer.js';

export function resetGameMatch() {
    const modal = document.getElementById('reward-modal');
    if (modal) modal.style.display = 'none';

    if (hud.resetHudState) hud.resetHudState();
    if (scene.resetGameMatch) scene.resetGameMatch();
}

export function init(data, gameState) {
    const verdictBanner = document.getElementById('verdict-banner');
    const words = EndScreen.titleFor(data);
    const titleEl = document.querySelector('#screen-results .game-title');
    if (titleEl) titleEl.textContent = words.title;
    if (verdictBanner && data.mode === 'pve') {
        verdictBanner.textContent = words.banner || data.verdict;
        verdictBanner.className = 'verdict-banner verdict-' + (data.verdict || 'defeat').toLowerCase();
        verdictBanner.style.display = 'block';
    } else if (verdictBanner) {
        verdictBanner.style.display = 'none';
    }
    // PERFECT with one wrong answer: a running warning line above the banner
    let nearMissEl = document.getElementById('near-miss-marquee');
    if (!nearMissEl && verdictBanner && verdictBanner.parentNode) {
        nearMissEl = document.createElement('div');
        nearMissEl.id = 'near-miss-marquee';
        nearMissEl.innerHTML = '<span>May nhé...Bạn suýt mất perfect đấy!!!</span>';
        verdictBanner.parentNode.insertBefore(nearMissEl, verdictBanner);
    }
    if (nearMissEl) nearMissEl.style.display = (data.mode === 'pve' && data.verdict === 'PERFECT' && data.nearMiss) ? 'block' : 'none';

    // Special boss (Băng nhân đột biến): its reward is a card, revealed separately
    const isMutant = (data.element || data.stage || gameState?.bossElement) === 'mutant';
    const cardsBtn = document.getElementById('btn-cards-results');
    if (cardsBtn) cardsBtn.style.display = isMutant ? '' : 'none';

    const isExam = Boolean(data.isExam || gameState?.mode === 'exam');
    if (data.verdict === 'PERFECT' && (isMutant || isExam)) {
        for (let i = 0; i < 5; i++) {
            setTimeout(() => effects.celebrateCorrect && effects.celebrateCorrect(), i * 300);
        }
    } else if (data.verdict === 'PERFECT') {
        const modal = document.getElementById('reward-modal');
        if (modal) modal.style.display = 'flex';
        const closeBtn = document.getElementById('reward-modal-close');
        if (closeBtn) {
            closeBtn.onclick = () => {
                modal.style.display = 'none';
                try {
                    Audio.stopBGM();
                    Audio.playVictory();
                } catch (e) {}
                if (data.guestRewarded && Auth.isGuest()) {
                    Auth.showGuestSavePrompt();
                }
            };
        }
        // Extra confetti
        for (let i = 0; i < 5; i++) {
            setTimeout(() => effects.celebrateCorrect && effects.celebrateCorrect(), i * 300);
        }
    }

    // Build sorted player list by HP descending
    const playersList = gameState.players.map(p => ({
        ...p,
        hp: data.hp?.[p.id] ?? 0
    })).sort((a, b) => b.hp - a.hp);

    const podiumContainer = document.getElementById('podium');
    const leaderboardBody = document.getElementById('leaderboard-body');
    
    if (podiumContainer) {
        podiumContainer.innerHTML = '';
        const top3 = playersList.slice(0, 3);
        
        // Classic podium order: 2nd, 1st, 3rd
        const order = [1, 0, 2];
        order.forEach(index => {
            if (top3[index]) {
                const p = top3[index];
                const block = document.createElement('div');
                block.className = `podium-block rank-${index + 1}`;
                block.innerHTML = `
                    <div class="rank-num">${index + 1}</div>
                    <div class="player-name">${p.name}</div>
                    <div class="player-score">${p.hp} HP</div>
                `;
                block.style.backgroundColor = p.color;
                podiumContainer.appendChild(block);
            }
        });
    }

    if (leaderboardBody) {
        leaderboardBody.innerHTML = '';
        playersList.forEach((p, index) => {
            const tr = document.createElement('tr');
            tr.innerHTML = `
                <td>${index + 1}</td>
                <td style="color: ${p.color}">${p.name}</td>
                <td>${p.hp}</td>
            `;
            leaderboardBody.appendChild(tr);
        });
    }

    // Remove old PvP / MVP winner divs if any
    const oldWinner = document.querySelector('.pvp-winner');
    if (oldWinner) oldWinner.remove();
    const oldMvp = document.querySelector('.mvp-banner');
    if (oldMvp) oldMvp.remove();

    const isPvP = (data.mode === 'pvp_1v1' || data.mode === 'pvp');
    if (isPvP && data.winner) {
        const winnerDiv = document.createElement('div');
        winnerDiv.className = 'pvp-winner';
        winnerDiv.innerHTML = `🏆 CHIẾN THẮNG 1V1: <span>${data.winner.name}</span> (${data.winner.hp} HP còn lại)`;
        document.getElementById('screen-results')?.prepend(winnerDiv);
    } else if (isPvP && data.isDraw) {
        const drawDiv = document.createElement('div');
        drawDiv.className = 'pvp-winner';
        drawDiv.textContent = '🤝 HÒA 1V1: hai bên còn số máu bằng nhau';
        document.getElementById('screen-results')?.prepend(drawDiv);
    } else if (!isPvP && data.mvp) {
        const mvpDiv = document.createElement('div');
        mvpDiv.className = 'mvp-banner pvp-winner';
        mvpDiv.style.borderColor = '#00cfff';
        mvpDiv.style.background = 'rgba(0, 207, 255, 0.15)';
        mvpDiv.innerHTML = `👑 MVP CHIẾN ĐỘI: <span style="color:#00cfff; font-weight:800;">${data.mvp.name}</span> — <b>${data.mvp.score} Điểm</b> <span style="font-size:10px; color:#aaa;">(${data.mvp.correct} câu đúng • ${data.mvp.remainingHp} HP)</span>`;
        document.getElementById('screen-results')?.prepend(mvpDiv);
    }

    // ── 🔁 Play Again: Re-initialize match with current element and question set cleanly ──
    const btnPlayAgain = document.getElementById('btn-play-again');
    if (btnPlayAgain) {
        btnPlayAgain.onclick = () => {
            resetGameMatch();
            // Luyện thi: replay the same boss's 50-question exam set
            if (window.gameState?.mode === 'exam') {
                window.startExamMatch?.(window.gameState.bossElement || 'thunder');
                return;
            }
            const currentEl = window.gameState?.bossElement || 'thunder';
            const diff      = window.gameState?.difficulty  || 'medium';
            const testGear  = window.gameState?.testGear    || null;

            if (window.gameState?.isSinglePlayer) {
                window.startSinglePlayerMatch?.({
                    bossElement: currentEl,
                    difficulty: diff,
                    outfit: window.gameState?.equipped?.outfit
                });
                return;
            }

            socket.emit('start_game', {
                code: window.gameState.code,
                element: currentEl,
                difficulty: diff,
                testGear
            });
        };
    }

    // ── ➡️ Next Boss: Switch element in line (thunder -> fire -> frost -> thunder) ──
    const btnNextBoss = document.getElementById('btn-next-boss');
    if (btnNextBoss) {
        btnNextBoss.onclick = () => {
            resetGameMatch();
            // Luyện thi: next of the 4 exam sets (thunder -> fire -> frost -> mutant)
            if (window.gameState?.mode === 'exam') {
                const EXAM_CYCLE = ['thunder', 'fire', 'frost', 'mutant'];
                const i = EXAM_CYCLE.indexOf(window.gameState.bossElement);
                window.startExamMatch?.(EXAM_CYCLE[(i + 1) % EXAM_CYCLE.length]);
                return;
            }
            const BOSS_CYCLE = ['thunder', 'fire', 'frost'];
            const currentEl  = window.gameState?.bossElement || 'thunder';
            const curIdx     = BOSS_CYCLE.indexOf(currentEl);
            const nextIdx    = (curIdx >= 0 ? curIdx + 1 : 0) % BOSS_CYCLE.length;
            const nextEl     = BOSS_CYCLE[nextIdx];

            window.gameState.bossElement = nextEl;
            const diff     = window.gameState?.difficulty || 'medium';
            const testGear = window.gameState?.testGear ? nextEl : null;

            if (window.gameState?.isSinglePlayer) {
                window.startSinglePlayerMatch?.({
                    bossElement: nextEl,
                    difficulty: diff,
                    outfit: window.gameState?.equipped?.outfit
                });
                return;
            }

            socket.emit('start_game', {
                code: window.gameState.code,
                element: nextEl,
                difficulty: diff,
                testGear
            });
        };
    }

    const btnBackMenu = document.getElementById('btn-back-menu-results');
    if (btnBackMenu) {
        btnBackMenu.onclick = () => {
            // Guests keep rewards only in page memory: return to menu without reloading
            if (Auth.isGuest()) {
                resetGameMatch();
                EndScreen.stopCelebration();
                if (window.gameState?.code) {
                    try { Multiplayer.leaveRoom(window.gameState.code); } catch (e) {}
                }
                window.showScreen?.('menu');
                try { Audio.playBGM('lobby'); } catch (e) {}
                return;
            }
            window.location.reload();
        };
    }

    if (data.verdict !== 'DEFEAT' || data.mode === 'pvp') {
        setTimeout(() => effects.celebrateCorrect?.(), 100);
        setTimeout(() => effects.celebrateCorrect?.(), 600);
        setTimeout(() => effects.celebrateCorrect?.(), 1200);
    }
}
