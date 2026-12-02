'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { WebSocket } = require('ws');
const { createPartyServer } = require('./party-server');

function peer(url) {
  const socket = new WebSocket(url);
  const messages = [];
  const waiters = [];
  const received = [];

  socket.on('message', raw => {
    let message;
    try { message = JSON.parse(raw.toString()); }
    catch (_) { return; }
    received.push([message.type, message.code || message.phase || message.spectatorCount || ''].join(':'));
    const index = waiters.findIndex(waiter => waiter.predicate(message));
    if (index >= 0) {
      const [waiter] = waiters.splice(index, 1);
      clearTimeout(waiter.timer);
      waiter.resolve(message);
    } else {
      messages.push(message);
    }
  });

  function waitFor(predicate, timeoutMs = 12000, description = 'matching message') {
    const existing = messages.findIndex(predicate);
    if (existing >= 0) return Promise.resolve(messages.splice(existing, 1)[0]);
    return new Promise((resolve, reject) => {
      const waiter = {
        predicate,
        resolve,
        timer: setTimeout(() => {
          const index = waiters.indexOf(waiter);
          if (index >= 0) waiters.splice(index, 1);
          reject(new Error('Timed out waiting for ' + description + '. Received: ' + received.slice(-18).join(', ')));
        }, timeoutMs)
      };
      waiters.push(waiter);
    });
  }

  return {
    socket,
    ready: new Promise((resolve, reject) => {
      socket.once('open', resolve);
      socket.once('error', reject);
    }),
    waitFor,
    discard(predicate) {
      let removed = 0;
      for (let index = messages.length - 1; index >= 0; index -= 1) {
        if (predicate(messages[index])) {
          messages.splice(index, 1);
          removed += 1;
        }
      }
      return removed;
    },
    send(message) {
      assert.equal(socket.readyState, WebSocket.OPEN);
      socket.send(JSON.stringify(message));
    },
    close() {
      if (socket.readyState === WebSocket.CLOSED) return Promise.resolve();
      return new Promise(resolve => {
        socket.once('close', resolve);
        try { socket.close(); } catch (_) { resolve(); }
      });
    }
  };
}

test('Globe Rush spectators are read-only and do not occupy player seats', async t => {
  const httpServer = http.createServer();
  const pool = { query: async () => ({ rows: [] }) };
  const party = createPartyServer({
    server: httpServer,
    pool,
    allowedOrigins: new Set(),
    authenticateToken: async () => null
  });

  const peers = [];
  t.after(async () => {
    await Promise.all(peers.map(item => item.close()));
    await party.close();
    if (httpServer.listening) {
      await new Promise(resolve => httpServer.close(resolve));
    }
  });

  await new Promise(resolve => httpServer.listen(0, '127.0.0.1', resolve));
  const address = httpServer.address();
  const url = 'ws://127.0.0.1:' + address.port + '/api/party';

  const host = peer(url);
  const guest = peer(url);
  peers.push(host, guest);
  await Promise.all([host.ready, guest.ready]);

  host.send({
    type: 'create_room',
    visibility: 'public',
    mode: 'private',
    capacity: 10,
    variant: 'classic',
    nickname: 'Host One',
    avatarKey: 'mercury',
    settings: { countdownSeconds: 0 }
  });
  const hostJoined = await host.waitFor(message => message.type === 'joined', 12000, 'host joined room');
  assert.match(hostJoined.roomCode, /^[A-HJ-NP-Z2-9]{6}$/);

  guest.send({
    type: 'join_room',
    code: hostJoined.roomCode,
    nickname: 'Guest Two',
    avatarKey: 'mercury'
  });
  await guest.waitFor(message => message.type === 'joined', 12000, 'guest joined room');

  await new Promise(resolve => setTimeout(resolve, 110));
  host.send({ type: 'start_game' });
  await host.waitFor(message => message.type === 'game_started', 12000, 'game started');

  const spectator = peer(url);
  peers.push(spectator);
  await spectator.ready;
  spectator.send({
    type: 'spectate_room',
    code: hostJoined.roomCode,
    nickname: 'Orbit Viewer'
  });

  const spectatorJoined = await spectator.waitFor(message =>
    message.type === 'joined' && message.spectator === true, 12000, 'spectator joined' 
  );
  assert.equal(spectatorJoined.playerId, null);

  const spectatorState = await spectator.waitFor(message =>
    message.type === 'room_state' && message.viewerIsSpectator === true, 12000, 'spectator room state' 
  );
  assert.equal(spectatorState.players.length, 2);
  assert.equal(spectatorState.players.some(player => player.isYou), false);
  assert.equal(spectatorState.spectatorCount, 1);
  assert.equal(spectatorState.phase, 'playing');

  await new Promise(resolve => setTimeout(resolve, 110));
  spectator.send({ type: 'chat_message', text: 'I should not be able to chat as a spectator.' });
  const readOnlyError = await spectator.waitFor(message =>
    message.type === 'error' && message.code === 'spectator_read_only', 12000, 'read-only error for chat' 
  );
  assert.match(readOnlyError.message, /read-only/i);

  await new Promise(resolve => setTimeout(resolve, 110));
  spectator.send({ type: 'start_game' });
  const secondReadOnlyError = await spectator.waitFor(message =>
    message.type === 'error' && message.code === 'spectator_read_only', 12000, 'read-only error for start' 
  );
  assert.match(secondReadOnlyError.message, /read-only/i);

  const oneSpectator = await host.waitFor(message =>
    message.type === 'room_state' && message.spectatorCount === 1,
    12000, 'host sees the spectator join'
  );
  assert.equal(oneSpectator.players.length, 2);
  host.discard(message => message.type === 'room_state' && message.spectatorCount === 0);
  await new Promise(resolve => setTimeout(resolve, 110));
  spectator.send({ type: 'leave_room' });
  const noSpectators = await host.waitFor(message =>
    message.type === 'room_state' && message.spectatorCount === 0, 12000, 'spectator count returned to zero' 
  );
  assert.equal(noSpectators.players.length, 2);
  assert.equal(noSpectators.phase, 'playing');
});
