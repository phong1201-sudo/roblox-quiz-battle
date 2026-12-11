// Thin wrapper around Socket.io client
// Exposes: socket (the raw io instance), on(event, cb), emit(event, data), offAll(event)
// Connects to window.location.origin
// Exports { socket, on, emit, offAll }

const socket = (typeof io !== 'undefined') ? io(window.location.origin) : {
    on: () => {},
    off: () => {},
    emit: () => {},
};

if (socket.on) {
    socket.on('connect_error', (error) => {
        console.error('Socket connection error:', error);
    });
    // A phone that drops its connection (screen off, app switch, flaky Wi-Fi)
    // comes back with a NEW socket id: ask the server to put us back in the match.
    let _lastId = null;
    socket.on('connect', () => {
        const gs = window.gameState;
        if (_lastId && _lastId !== socket.id && gs && gs.code && !gs.isSinglePlayer) {
            console.log('[socket] reconnected, rejoining room', gs.code);
            socket.emit('rejoin_room', { code: gs.code, oldId: _lastId });
        }
        _lastId = socket.id;
    });
    socket.on('player_id_changed', ({ oldId, newId }) => {
        const gs = window.gameState;
        if (gs) {
            (gs.players || []).forEach(p => { if (p.id === oldId) p.id = newId; });
            if (gs.myId === oldId) gs.myId = newId;
            if (gs.hostId === oldId) gs.hostId = newId;
        }
        try { window.__remapFighterId?.(oldId, newId); } catch (e) {}
    });
}

// Track registered handlers per event. Several modules (main.js, multiplayer.js)
// listen to the same events, so every distinct handler must stay registered;
// only registering the very same function twice is ignored (prevents stacking).
const _handlers = {};
export function on(event, cb) {
    const list = _handlers[event] || (_handlers[event] = new Set());
    if (list.has(cb)) return;
    list.add(cb);
    socket.on(event, cb);
}
export const emit   = (event, data) => socket.emit(event, data);
export const offAll = (event)       => { socket.off(event); delete _handlers[event]; };
export { socket };
