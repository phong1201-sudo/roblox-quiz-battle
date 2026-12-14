/**
 * A copy of a player that is safe to send to clients: plain data only. Timers
 * (Node Timeout objects are circular) or any other non-plain value on a player
 * made socket.io's hasBinary() recurse forever and crashed the whole server.
 */
function publicPlayer(p) {
  const seen = new WeakSet();
  return JSON.parse(JSON.stringify(p, (key, value) => {
    if (typeof value === 'function') return undefined;
    if (value && typeof value === 'object') {
      const ctor = value.constructor && value.constructor.name;
      if (ctor === 'Timeout' || ctor === 'Immediate') return undefined;
      if (seen.has(value)) return undefined;
      seen.add(value);
    }
    return value;
  }));
}

class RoomManager {
  constructor() {
    this.rooms = new Map();
  }

  generateCode() {
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
    let code = '';
    for (let i = 0; i < 4; i++) {
      code += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    return code;
  }

  /**
   * Find any room currently hosted by this socket ID
   */
  findRoomByHost(socketId) {
    for (const room of this.rooms.values()) {
      if (room.hostId === socketId) return room;
    }
    return null;
  }

  createRoom(socketId, playerName, color, userId, equippedSet, inventory, equipped, mode = 'team_vs_boss', stage = 'thunder') {
    // If socket is already hosting a room, clean up the previous room first
    const existingHostedRoom = this.findRoomByHost(socketId);
    if (existingHostedRoom) {
      if (existingHostedRoom.timer) clearTimeout(existingHostedRoom.timer);
      this.rooms.delete(existingHostedRoom.code);
    }

    let code;
    do { code = this.generateCode(); } while (this.rooms.has(code));

    // Normalize mode: 'team_vs_boss' (or 'pve') vs 'pvp_1v1' (or 'pvp')
    const normalizedMode = (mode === 'pvp_1v1' || mode === 'pvp') ? 'pvp_1v1' : 'team_vs_boss';
    const normalizedStage = ['fire', 'frost', 'thunder', 'mutant'].includes(stage) ? stage : 'thunder';

    const room = {
      code,
      hostId: socketId,
      players: new Map(),
      questions: [],
      currentIndex: -1,
      phase: 'LOBBY',
      timer: null,
      mode: normalizedMode,
      stage: normalizedStage,
      element: normalizedStage,
      bossElement: normalizedStage,
      difficulty: 'medium',
      totalHp: 30,
      bossHp: 30,
      bossHpMultiplier: 1,
      packIndex: 0,
      bossIndex: ['thunder', 'fire', 'frost', 'mutant'].indexOf(normalizedStage),
    };

    const playerOutfit = equipped?.outfit || equippedSet || 'default';
    const hasElemental = ['thunder', 'fire', 'frost'].includes(playerOutfit.toLowerCase());

    room.host = {
      socketId,
      username: playerName,
      outfit: playerOutfit,
      isReady: false,
      color,
      userId: userId || null
    };
    room.guest = null;

    room.players.set(socketId, {
      id: socketId,
      name: playerName,
      color,
      userId: userId || null,
      hp: 50,
      score: 0,
      answer: null,
      answerTime: null,
      hasSubmitted: false,
      position: null,
      rotation: null,
      correctAnswerCount: 0,
      damagePerHit: hasElemental ? 2 : 1,
      equippedSet: playerOutfit,
      equipped: equipped || { outfit: playerOutfit, weapon: playerOutfit },
      inventory: inventory || { thunder: [], fire: [], frost: [] },
      hasElemental,
      ready: false,
    });

    this.rooms.set(code, room);
    return {
      code,
      players: Array.from(room.players.values()).map(publicPlayer),
      hostId: socketId,
      mode: room.mode,
      stage: room.stage
    };
  }

  dismantleRoom(code) {
    const room = this.rooms.get(code);
    if (!room) return null;
    if (room.timer) {
      clearTimeout(room.timer);
      room.timer = null;
    }
    this.rooms.delete(code);
    return room;
  }

  joinRoom(code, socketId, playerName, color, userId, equippedSet, inventory, equipped) {
    const cleanCode = (code || '').trim().toUpperCase();
    const room = this.rooms.get(cleanCode);
    if (!room) throw new Error('Phòng không tồn tại hoặc đã bị hủy!');

    // Auto-dismantle any previous room hosted by this socket/user when joining another room
    for (const [rCode, r] of this.rooms.entries()) {
      if (rCode !== cleanCode) {
        let isHost = (r.hostId === socketId);
        if (!isHost) {
          for (const p of r.players.values()) {
            if (p.name === playerName || (userId && p.userId === userId)) {
              if (r.hostId === p.id) { isHost = true; break; }
            }
          }
        }
        if (isHost) {
          console.log(`[Room Cleanup] Auto-dismantling previous room ${rCode} for host ${playerName}`);
          if (r.timer) clearTimeout(r.timer);
          this.rooms.delete(rCode);
        }
      }
    }

    if (room.phase !== 'LOBBY' && room.phase !== 'GAME_OVER' && !room.players.has(socketId)) {
      throw new Error('Trận đấu đang diễn ra, không thể tham gia!');
    }

    // Maximum 2 players per match (Team vs Boss or 1v1 PvP)
    if (room.players.size >= 2 && !room.players.has(socketId)) {
      throw new Error('Phòng đã đầy (tối đa 2 người chơi)!');
    }

    if (room.phase === 'GAME_OVER') {
      room.phase = 'LOBBY';
      room.currentIndex = -1;
    }

    const playerOutfit = equipped?.outfit || equippedSet || 'default';
    const hasElemental = ['thunder', 'fire', 'frost'].includes(playerOutfit.toLowerCase());

    room.guest = {
      socketId,
      username: playerName,
      outfit: playerOutfit,
      isReady: false,
      color,
      userId: userId || null
    };

    room.players.set(socketId, {
      id: socketId,
      name: playerName,
      color,
      userId: userId || null,
      hp: 50,
      score: 0,
      answer: null,
      answerTime: null,
      hasSubmitted: false,
      position: null,
      rotation: null,
      correctAnswerCount: 0,
      damagePerHit: hasElemental ? 2 : 1,
      equippedSet: playerOutfit,
      equipped: equipped || { outfit: playerOutfit, weapon: playerOutfit },
      inventory: inventory || { thunder: [], fire: [], frost: [] },
      hasElemental,
      ready: false,
    });

    const isFull = room.players.size === 2;
    return {
      code,
      players: Array.from(room.players.values()).map(publicPlayer),
      hostId: room.hostId,
      isFull,
      mode: room.mode,
      stage: room.stage
    };
  }

  setPlayerReady(code, socketId, ready, equippedSet, equipped) {
    const cleanCode = (code || '').trim().toUpperCase();
    const room = this.rooms.get(cleanCode);
    if (!room) throw new Error('Phòng không tồn tại!');
    const player = room.players.get(socketId);
    if (!player) throw new Error('Người chơi không tồn tại!');

    player.ready = Boolean(ready);

    const playerOutfit = (equipped?.outfit || equippedSet || player.equippedSet || 'default').toLowerCase();
    const hasElemental = ['thunder', 'fire', 'frost'].includes(playerOutfit);
    player.equippedSet = playerOutfit;
    player.equipped = equipped || { outfit: playerOutfit, weapon: playerOutfit };
    player.damagePerHit = hasElemental ? 2 : 1;
    player.hasElemental = hasElemental;

    if (room.host && room.host.socketId === socketId) {
      room.host.isReady = Boolean(ready);
      room.host.outfit = playerOutfit;
    } else if (room.guest && room.guest.socketId === socketId) {
      room.guest.isReady = Boolean(ready);
      room.guest.outfit = playerOutfit;
    }

    const players = Array.from(room.players.values());
    const allReady = (room.host && room.host.isReady) && (room.guest && room.guest.isReady);

    return { allReady, players, room };
  }

  updatePlayerEquipment(code, socketId, equippedSet, equipped) {
    const cleanCode = (code || '').trim().toUpperCase();
    const room = this.rooms.get(cleanCode);
    if (!room) return;
    const player = room.players.get(socketId);
    if (!player) return;
    const playerOutfit = (equipped?.outfit || equippedSet || 'default').toLowerCase();
    const hasElemental = ['thunder', 'fire', 'frost'].includes(playerOutfit);
    player.equippedSet = playerOutfit;
    player.equipped = equipped || { outfit: playerOutfit, weapon: playerOutfit };
    player.damagePerHit = hasElemental ? 2 : 1;
    player.hasElemental = hasElemental;
  }

  /**
   * A phone that lost its connection comes back with a NEW socket id: move the
   * player (same seat, order, HP, answers, own question set) to the new id.
   */
  renamePlayer(code, oldId, newId) {
    const room = this.rooms.get(code);
    if (!room || !room.players.has(oldId) || oldId === newId) return null;
    const entries = Array.from(room.players.entries()).map(([id, p]) => {
      if (id !== oldId) return [id, p];
      p.id = newId; p.socketId = newId; p.disconnected = false;
      return [newId, p];
    });
    room.players = new Map(entries);
    if (room.playerQuestions && room.playerQuestions[oldId]) {
      room.playerQuestions[newId] = room.playerQuestions[oldId];
      delete room.playerQuestions[oldId];
    }
    if (room.hostId === oldId) room.hostId = newId;
    if (room.host && room.host.socketId === oldId) room.host.socketId = newId;
    if (room.guest && room.guest.socketId === oldId) room.guest.socketId = newId;
    return room;
  }

  removePlayer(socketId) {
    for (const [code, room] of this.rooms.entries()) {
      if (room.players.has(socketId)) {
        room.players.delete(socketId);
        if (room.players.size === 0) {
          if (room.timer) clearTimeout(room.timer);
          this.rooms.delete(code);
          return null;
        }
        let newHostId = null;
        if (room.hostId === socketId) {
          newHostId = room.players.keys().next().value;
          room.hostId = newHostId;
          const newHostPlayer = room.players.get(newHostId);
          if (newHostPlayer) {
            room.host = {
              socketId: newHostId,
              username: newHostPlayer.name,
              outfit: newHostPlayer.equippedSet || 'default',
              isReady: Boolean(newHostPlayer.ready),
              color: newHostPlayer.color,
              userId: newHostPlayer.userId || null
            };
          }
          room.guest = null;
        } else if (room.guest && room.guest.socketId === socketId) {
          room.guest = null;
        }
        return { code, players: Array.from(room.players.values()).map(publicPlayer), newHostId };
      }
    }
    return null;
  }

  incrementPackIndex(code) {
    const room = this.rooms.get(code);
    if (!room) return;
    room.packIndex++;
    room.bossIndex = (room.packIndex - 1) % 3;
  }

  setQuestions(code, questions) {
    const room = this.rooms.get(code);
    if (!room) return;
    room.playerQuestions = null;   // custom/uploaded questions: everyone shares them

    function shuffleArray(arr) {
      for (let i = arr.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [arr[i], arr[j]] = [arr[j], arr[i]];
      }
      return arr;
    }

    shuffleArray(questions);

    questions.forEach(q => {
      let rawCorrect = (q.correctIndex !== undefined)
        ? q.correctIndex
        : (typeof q.answer === 'number' ? q.answer : ['A','B','C','D'].indexOf(String(q.answer || 'A').toUpperCase()));
      const targetCorrectIdx = rawCorrect >= 0 ? rawCorrect : 0;

      let optArr;
      if (Array.isArray(q.options)) {
        optArr = q.options.map((text, idx) => ({ text, isCorrect: idx === targetCorrectIdx }));
      } else {
        const keys = ['A','B','C','D'];
        optArr = keys.map((k, idx) => ({ text: q.options[k] ?? '', isCorrect: idx === targetCorrectIdx }));
      }

      shuffleArray(optArr);

      q.options      = optArr.map(o => o.text);
      q.correctIndex = optArr.findIndex(o => o.isCorrect);
      q.answer       = ['A','B','C','D'][q.correctIndex] || 'A';
    });

    room.questions = questions;
  }

  setMode(code, mode, socketId) {
    const room = this.rooms.get(code);
    if (room && room.phase === 'LOBBY') {
      if (socketId && room.hostId !== socketId) {
        throw new Error('Cài đặt do Chủ phòng quyết định! Bạn không có quyền thay đổi chế độ.');
      }
      room.mode = (mode === 'pvp_1v1' || mode === 'pvp') ? 'pvp_1v1' : 'team_vs_boss';
    }
  }

  setStage(code, stage, socketId) {
    const room = this.rooms.get(code);
    if (room && room.phase === 'LOBBY') {
      if (socketId && room.hostId !== socketId) {
        throw new Error('Cài đặt do Chủ phòng quyết định! Bạn không có quyền thay đổi màn chơi.');
      }
      const clean = ['thunder', 'fire', 'frost', 'mutant'].includes(stage) ? stage : 'thunder';
      room.stage = clean;
      room.element = clean;
      room.bossElement = clean;
      room.bossIndex = ['thunder', 'fire', 'frost', 'mutant'].indexOf(clean);
    }
  }

  setDifficulty(code, difficulty, socketId) {
    const room = this.rooms.get(code);
    if (room && room.phase === 'LOBBY') {
      if (socketId && room.hostId !== socketId) {
        throw new Error('Cài đặt do Chủ phòng quyết định! Bạn không có quyền thay đổi độ khó.');
      }
      const map = { 'easy': 'easy', '20': 'easy', 'medium': 'medium', '30': 'medium', 'hard': 'hard', '50': 'hard', 'exam': 'exam' };
      const diff = map[String(difficulty).toLowerCase()] || 'hard';
      room.difficulty = diff;
      const countMap = { easy: 20, medium: 30, hard: 50, exam: 50 };
      room.totalHp = countMap[diff] || 50;
      room.bossHp = room.totalHp;
      return diff;
    }
  }

  setBossHpMultiplier(code, multiplier) {
    const room = this.rooms.get(code);
    if (room) room.bossHpMultiplier = multiplier;
  }

  startGame(code, socketId) {
    const room = this.rooms.get(code);
    if (!room) throw new Error('Phòng không tồn tại!');
    if (room.timer) {
      clearTimeout(room.timer);
      room.timer = null;
    }
    room.currentIndex = -1;
    room.phase = 'QUESTION';
    return room;
  }

  /**
   * Initialise HP:
   * Both Team vs Boss and 1v1 PvP start with 50 HP for players and 50 HP for boss.
   */
  initHp(code) {
    const room = this.rooms.get(code);
    if (!room) return;
    const total = room.questions.length > 0 ? room.questions.length : 50;
    room.bossHpMultiplier = 1;
    room.totalHp = total;

    // Boss HP: every correct answer removes 1. In Team vs Boss with two players
    // BOTH attack on every question, so the boss has 2 HP per question
    // (it reaches 0 only if both players answer everything correctly).
    const isTeam = !(room.mode === 'pvp_1v1' || room.mode === 'pvp');
    room.bossMaxHp = (isTeam && room.players.size >= 2) ? total * 2 : total;
    room.bossHalved = false;
    room.bossHp    = room.bossMaxHp;

    // 1 vs 1: each player has 2 HP per question, so two players who both answer
    // everything still get through the whole set (default outfit -2 per hit ends
    // at exactly 0 on the last question; a full set, -1 per hit, keeps half).
    room.playerMaxHp = isTeam ? total : total * 2;
    for (const p of room.players.values()) {
      p.hp = room.playerMaxHp;
      p.knockedOut = false;
      p.correctAnswerCount = 0;
      p.hasSubmitted = false;
      p.answer = null;
      p.answerTime = null;
    }
  }

  submitAnswer(code, socketId, answer) {
    const room = this.rooms.get(code);
    if (!room) throw new Error('Phòng không tồn tại!');
    const player = room.players.get(socketId);
    if (player && !player.hasSubmitted) {
      player.answer       = answer;
      player.answerTime   = (answer !== null) ? Date.now() : null;
      player.hasSubmitted = true;
    }
    // A knocked-out teammate ("gục") no longer answers, nor does one whose phone
    // lost the connection (they get 60 s to come back), so don't wait for them
    const allAnswered = Array.from(room.players.values())
      .every(p => p.hasSubmitted || p.knockedOut || p.disconnected);
    return { allAnswered };
  }

  finaliseAnswers(code) {
    const room = this.rooms.get(code);
    if (!room) return;
    for (const p of room.players.values()) {
      if (!p.hasSubmitted) {
        p.answer       = null;
        p.answerTime   = null;
        p.hasSubmitted = true;
      }
    }
  }

  /** The question this player sees at the current index (own set if any). */
  questionFor(room, playerId) {
    const own = room.playerQuestions && room.playerQuestions[playerId];
    return (own && own[room.currentIndex]) || room.questions[room.currentIndex];
  }

  scoreQuestion(code) {
    const room = this.rooms.get(code);
    if (!room) throw new Error('Room not found');

    const question    = room.questions[room.currentIndex];
    const correct     = question.answer;
    const OPTS        = ['A','B','C','D'];

    // Each player has their own question set (no shared questions, no prompting
    // each other), so every answer is checked against THAT player's question.
    const correctAnswers = {};
    for (const p of room.players.values()) {
      correctAnswers[p.id] = (this.questionFor(room, p.id) || question).answer;
    }
    const isCorrect = (p) => {
      if (!p || !p.answer) return false;
      const q = this.questionFor(room, p.id) || question;
      const ans = String(p.answer).toUpperCase();
      if (ans === q.answer) return true;
      if (q.correctIndex !== undefined) return OPTS.indexOf(ans) === q.correctIndex;
      return false;
    };

    /**
     * Check if player is wearing Full Elemental Armor (fire, frost, thunder)
     */
    const checkHasElemental = (p) => {
      const outfit = (p.equipped?.outfit || p.equippedSet || '').toLowerCase().trim();
      return ['thunder', 'fire', 'frost'].includes(outfit);
    };

    const answerCounts = { A:0, B:0, C:0, D:0 };
    const combatEvents = [];

    for (const p of room.players.values()) {
      if (p.answer && answerCounts[p.answer] !== undefined) answerCounts[p.answer]++;
    }

    const isPvP = (room.mode === 'pvp_1v1' || room.mode === 'pvp');
    const players = Array.from(room.players.values());

    if (!isPvP) {
      // ═════════════════════════════════════════════════════════════════════════
      // MODE A: Team vs Boss (2 Players vs 1 Elemental Boss)
      // ═════════════════════════════════════════════════════════════════════════
      if (players.length >= 2) {
        const p1 = players[0];
        const p2 = players[1];

        // Determine "Người nhanh" (faster) vs "Người chậm" (slower)
        let faster = p1;
        let slower = p2;

        if (p1.answerTime && p2.answerTime) {
          if (p2.answerTime < p1.answerTime) {
            faster = p2;
            slower = p1;
          }
        } else if (!p1.answerTime && p2.answerTime) {
          faster = p2;
          slower = p1;
        }

        const fasterCorrect = isCorrect(faster);
        const slowerCorrect = isCorrect(slower);

        const fasterHasElem = checkHasElemental(faster);
        const slowerHasElem = checkHasElemental(slower);

        const fasterOutfit = (faster.equipped?.outfit || faster.equippedSet || 'default').toLowerCase();
        const slowerOutfit = (slower.equipped?.outfit || slower.equippedSet || 'default').toLowerCase();

        const bossEl = room.bossElement || room.stage || 'thunder';
        const outfitOf = (p) => (p.equipped?.outfit || p.equippedSet || 'default').toLowerCase();
        // the faster player always acts first; a knocked-out player ("gục") sits out
        const order = [faster, slower].filter(p => !p.knockedOut);
        const correctOf = new Map([[faster.id, fasterCorrect], [slower.id, slowerCorrect]]);

        if (order.length >= 2) {
          // Both still standing at the start of this turn: diễn cả lượt cùng
          // lúc, một sự kiện team_round duy nhất (doc AG_DANH_CUNG_LUC.md §1),
          // thay cho 2 sự kiện attack riêng của người nhanh/người chậm.
          const bossMaxHpPreKnockout = room.bossMaxHp;
          const hits = [];
          const victims = [];
          const justKnockedOut = [];
          for (const p of order) {
            const hasElem = checkHasElemental(p);
            if (correctOf.get(p.id)) {
              room.bossHp = Math.max(0, room.bossHp - 1);
              p.correctAnswerCount = (p.correctAnswerCount || 0) + 1;
              hits.push({ playerId: p.id, outfit: outfitOf(p) });
            } else {
              const damageTaken = hasElem ? 1 : 2;
              p.hp = Math.max(0, p.hp - damageTaken);
              victims.push({
                victimId: p.id,
                outfit: outfitOf(p),
                damage: damageTaken,
                hasElemental: hasElem,
                remainingPlayerHp: p.hp,
              });
              if (p.hp <= 0 && !p.knockedOut) justKnockedOut.push(p);
            }
          }
          const teamOutcome = victims.length === 0 ? 'both_correct' : (hits.length === 0 ? 'both_wrong' : 'split');
          combatEvents.push({
            type: 'team_round',
            outcome: teamOutcome,
            hits,
            victims,
            element: bossEl,
            bossElement: bossEl,
            currentBossHp: room.bossHp,
            bossMaxHp: bossMaxHpPreKnockout,
            totalQuestions: room.totalHp,
            questionIndex: room.currentIndex,
          });

          // Knocked out: this player sits out the rest of the match. If a
          // teammate is still standing, the boss drops this player's share of
          // HP (2-player boss -> 1-player boss) so the survivor can still win
          // with the questions that are left — no extra questions. Pushed
          // AFTER team_round, carrying the post-halving bossHp/bossMaxHp.
          for (const p of justKnockedOut) {
            p.knockedOut = true;
            const standing = players.filter(q => !q.knockedOut && (q.hp ?? 0) > 0);
            if (standing.length > 0 && !room.bossHalved) {
              room.bossHalved = true;
              const survivorHits = standing.reduce((sum, q) => sum + (q.correctAnswerCount || 0), 0);
              room.bossMaxHp = room.totalHp;
              room.bossHp = Math.max(1, Math.min(room.bossHp, room.totalHp - survivorHits));
            }
            combatEvents.push({
              type: 'knockout',
              playerId: p.id,
              bossHalved: standing.length > 0,
              currentBossHp: room.bossHp,
              bossMaxHp: room.bossMaxHp,
              questionIndex: room.currentIndex,
            });
          }
        } else {
        // Chỉ còn 1 người đứng ở đầu lượt (người kia đã Oẳng): giữ nguyên
        // luồng hiện tại (sự kiện attack từng người như chơi đơn).
        // Mỗi người một lượt, người nhanh trước — giống hệt chơi đơn:
        //   Đúng -> người đó chém Boss, Boss mất đúng 1 HP ẩn, Boss KHÔNG phản đòn.
        //   Sai / hết giờ -> Boss tấn công người đó (-1 đồ bộ, -2 đồ thường).
        for (const p of order) {
          const hasElem = checkHasElemental(p);
          if (correctOf.get(p.id)) {
            room.bossHp = Math.max(0, room.bossHp - 1);
            p.correctAnswerCount = (p.correctAnswerCount || 0) + 1;
            combatEvents.push({
              type: 'attack',
              isCorrect: true,
              attackerId: p.id,
              victimId: 'boss',
              damage: 1,
              hasElemental: hasElem,
              outfit: outfitOf(p),
              element: hasElem ? outfitOf(p) : null,
              bossElement: bossEl,
              questionIndex: room.currentIndex,
              totalQuestions: room.totalHp,
              bossMaxHp: room.bossMaxHp,
              currentBossHp: room.bossHp,
              remainingPlayerHp: p.hp,
            });
          } else {
            const damageTaken = hasElem ? 1 : 2;
            p.hp = Math.max(0, p.hp - damageTaken);
            combatEvents.push({
              type: 'attack',
              isCorrect: false,
              attackerId: 'boss',
              victimId: p.id,
              targetId: p.id,
              damage: damageTaken,
              playerDamage: damageTaken,
              hasElemental: hasElem,
              outfit: outfitOf(p),
              element: bossEl,
              bossElement: bossEl,
              questionIndex: room.currentIndex,
              remainingPlayerHp: p.hp,
              currentBossHp: room.bossHp,
              totalQuestions: room.totalHp,
              bossMaxHp: room.bossMaxHp,
            });
            // Knocked out: this player sits out the rest of the match. If a
            // teammate is still standing, the boss drops this player's share of
            // HP (2-player boss -> 1-player boss) so the survivor can still win
            // with the questions that are left — no extra questions.
            if (p.hp <= 0 && !p.knockedOut) {
              p.knockedOut = true;
              const standing = players.filter(q => !q.knockedOut && (q.hp ?? 0) > 0);
              if (standing.length > 0 && !room.bossHalved) {
                room.bossHalved = true;
                // Becomes the survivor's solo boss: 1-player HP minus every hit
                // the survivor already landed — the result is exactly what the
                // survivor would have got playing alone from the start.
                const survivorHits = standing.reduce((sum, q) => sum + (q.correctAnswerCount || 0), 0);
                room.bossMaxHp = room.totalHp;
                room.bossHp = Math.max(1, Math.min(room.bossHp, room.totalHp - survivorHits));
              }
              combatEvents.push({
                type: 'knockout',
                playerId: p.id,
                bossHalved: standing.length > 0,
                currentBossHp: room.bossHp,
                bossMaxHp: room.bossMaxHp,
                questionIndex: room.currentIndex,
              });
            }
          }
        }
        }
      } else {
        // Fallback for single player
        const p = players[0];
        if (p) {
          const hasElemental = checkHasElemental(p);
          const outfit = (p.equipped?.outfit || p.equippedSet || 'default').toLowerCase();
          if (isCorrect(p)) {
            const damageDealt = 1; // outfit does not change boss damage (the 2nd hit is visual only)
            room.bossHp = Math.max(0, room.bossHp - damageDealt);
            p.correctAnswerCount = (p.correctAnswerCount || 0) + 1;
            combatEvents.push({
              type: 'attack',
              isCorrect: true,
              attackerId: p.id,
              victimId: 'boss',
              damage: damageDealt,
              hasElemental,
              outfit,
              element: hasElemental ? outfit : null,
              bossElement: room.bossElement || room.stage || 'thunder',
              questionIndex: room.currentIndex,
              totalQuestions: room.totalHp,
              currentBossHp: room.bossHp,
              remainingPlayerHp: p.hp,
            });
          } else {
            const damageTaken = hasElemental ? 1 : 2;
            p.hp = Math.max(0, p.hp - damageTaken);
            combatEvents.push({
              type: 'attack',
              isCorrect: false,
              attackerId: 'boss',
              victimId: p.id,
              targetId: p.id,
              damage: damageTaken,
              playerDamage: damageTaken,
              hasElemental,
              outfit,
              element: room.bossElement || room.stage || 'thunder',
              bossElement: room.bossElement || room.stage || 'thunder',
              questionIndex: room.currentIndex,
              remainingPlayerHp: p.hp,
              currentBossHp: room.bossHp,
              totalQuestions: room.totalHp,
            });
          }
        }
      }
    } else {
      // ═════════════════════════════════════════════════════════════════════════
      // MODE B: 1 vs 1 PvP (Duels on Elemental Arena)
      // ═════════════════════════════════════════════════════════════════════════
      if (players.length >= 2) {
        const p1 = players[0];
        const p2 = players[1];

        // Determine "Người nhanh" (faster) vs "Người chậm" (slower)
        let faster = p1;
        let slower = p2;

        if (p1.answerTime && p2.answerTime) {
          if (p2.answerTime < p1.answerTime) {
            faster = p2;
            slower = p1;
          }
        } else if (!p1.answerTime && p2.answerTime) {
          faster = p2;
          slower = p1;
        }

        const fasterCorrect = isCorrect(faster);
        const slowerCorrect = isCorrect(slower);

        const fasterHasElem = checkHasElemental(faster);
        const slowerHasElem = checkHasElemental(slower);

        // Defense Scaling:
        // Đồ nguyên tố: nhận -1 HP
        // Đồ mặc định: nhận -2 HP
        const fasterDamageTaken = fasterHasElem ? 1 : 2;
        const slowerDamageTaken = slowerHasElem ? 1 : 2;

        // Luật 1 vs 1 (người nhanh ra đòn trước):
        //   Cùng đúng  -> người nhanh đánh trúng người chậm, người chậm phản đòn trúng người nhanh
        //   1 đúng 1 sai -> người đúng đánh trúng người sai, không có phản đòn
        //   Cùng sai   -> người nhanh đánh, người chậm né; người chậm phản, người nhanh né (không ai mất máu)
        const hitEvent = (attacker, victim, dmg, victimHasElem) => {
          victim.hp = Math.max(0, victim.hp - dmg);
          combatEvents.push({
            type: 'attack',
            attackerId: attacker.id,
            victimId: victim.id,
            damage: dmg,
            hasElemental: victimHasElem,
            attackerOutfit: attacker.equipped?.outfit || 'default',
            victimRemainingHp: victim.hp,
          });
        };
        if (fasterCorrect) faster.correctAnswerCount = (faster.correctAnswerCount || 0) + 1;
        if (slowerCorrect) slower.correctAnswerCount = (slower.correctAnswerCount || 0) + 1;

        if (fasterCorrect && slowerCorrect) {
          hitEvent(faster, slower, slowerDamageTaken, slowerHasElem);
          // the counter only if the slower one is still standing
          if (slower.hp > 0) hitEvent(slower, faster, fasterDamageTaken, fasterHasElem);
        } else if (fasterCorrect) {
          hitEvent(faster, slower, slowerDamageTaken, slowerHasElem);
        } else if (slowerCorrect) {
          hitEvent(slower, faster, fasterDamageTaken, fasterHasElem);
        } else {
          combatEvents.push({ type: 'dodge', targetId: slower.id, attackerId: faster.id });
          combatEvents.push({ type: 'dodge', targetId: faster.id, attackerId: slower.id });
        }
      }
    }

    const hp = {};
    for (const p of room.players.values()) hp[p.id] = p.hp;

    room.phase = 'REVIEW';
    return {
      correctAnswer: correct,
      correctAnswers,
      answerCounts,
      combatEvents,
      hp,
      bossHp: room.bossHp,
      bossMaxHp: room.bossMaxHp || room.totalHp,
      questionIndex: room.currentIndex,
      totalQuestions: room.totalHp,
    };
  }

  /**
   * MVP Determination for Team vs Boss:
   * Total Score = Correct Answers + Remaining HP
   */
  calculateMvp(code) {
    const room = this.rooms.get(code);
    if (!room) return null;

    const players = Array.from(room.players.values());
    if (players.length === 0) return null;

    let bestPlayer = null;
    let highestScore = -1;
    const scores = {};

    for (const p of players) {
      const correct = p.correctAnswerCount || 0;
      const remainingHp = Math.max(0, p.hp || 0);
      const score = correct + remainingHp;
      scores[p.id] = score;

      if (score > highestScore) {
        highestScore = score;
        bestPlayer = {
          id: p.id,
          name: p.name,
          score,
          correct,
          remainingHp,
          color: p.color
        };
      }
    }

    return { mvp: bestPlayer, scores };
  }

  nextQuestion(code) {
    const room = this.rooms.get(code);
    if (!room) return null;
    room.currentIndex++;
    if (room.currentIndex >= room.questions.length) return null;
    room.phase = 'QUESTION';
    for (const p of room.players.values()) {
      p.answer = null;
      p.answerTime = null;
      p.hasSubmitted = false;
    }
    return room.questions[room.currentIndex];
  }

  getPveVerdict(code) {
    const room = this.rooms.get(code);
    if (!room) return 'DEFEAT';
    const players = Array.from(room.players.values());
    room.perfectNearMiss = false;
    if (players.every(p => (p.hp ?? 0) <= 0)) return 'DEFEAT';
    // Team verdict = the best result any player standing at the end earned.
    const order = ['DEFEAT', 'VICTORY', 'PERFECT'];
    let best = 'DEFEAT';
    for (const p of players) {
      const v = this.getPlayerVerdict(code, p.id);
      if (order.indexOf(v) > order.indexOf(best)) best = v;
    }
    if (best === 'PERFECT') {
      const n = room.questions?.length || room.totalHp || 0;
      room.perfectNearMiss = players.some(p => !p.knockedOut && (p.correctAnswerCount || 0) < n);
    }
    return best;
  }

  /**
   * Result for ONE player (team vs boss judged per player):
   *  - knocked out ("gục"): no PERFECT and no reward; VICTORY if the team won
   *  - PERFECT: at most one wrong answer (same rule as solo)
   *  - VICTORY: the boss lost at least half its HP (its 1-player HP after a knockout)
   */
  getPlayerVerdict(code, playerId) {
    const room = this.rooms.get(code);
    if (!room) return 'DEFEAT';
    const p = room.players.get(playerId);
    if (!p) return 'DEFEAT';
    const players = Array.from(room.players.values());
    if (players.every(q => (q.hp ?? 0) <= 0)) return 'DEFEAT';
    const n = room.questions?.length || room.totalHp || 0;
    const teamWon = room.bossHp <= Math.floor((room.bossMaxHp || room.totalHp) * 0.5);
    if (p.knockedOut || (p.hp ?? 0) <= 0) return teamWon ? 'VICTORY' : 'DEFEAT';
    if (n > 0 && (p.correctAnswerCount || 0) >= n - 1) return 'PERFECT';
    if (room.bossHp === 0) return 'PERFECT';
    return teamWon ? 'VICTORY' : 'DEFEAT';
  }

  getPlayers(code) {
    const room = this.rooms.get(code);
    return room ? Array.from(room.players.values()).map(publicPlayer) : [];
  }

  getRoom(code) { return this.rooms.get(code) || null; }

  findRoomBySocket(socketId) {
    for (const room of this.rooms.values()) {
      if (room.players.has(socketId)) return room;
    }
    return null;
  }
}

module.exports = new RoomManager();
