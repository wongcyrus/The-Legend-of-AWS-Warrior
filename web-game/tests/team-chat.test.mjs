import assert from 'node:assert/strict';
import test from 'node:test';
import { createTeamChatUi } from '../v2/team-chat.js';

test('createTeamChatUi works safely without document, caps messages at 50, tracks unread, and mutes senders', () => {
  const prevDoc = globalThis.document;
  try {
    delete globalThis.document;
    const ui = createTeamChatUi();
    ui.setConnected(true);
    ui.setTeamState({ id: 't1', name: 'Alpha', code: 'AB23', members: [] });

    // Unread count increments when collapsed
    assert.equal(ui.addMessage({ playerId: 'p2', playerName: 'Sam', text: 'hi 1' }), true);
    assert.equal(ui.addMessage({ playerId: 'p2', playerName: 'Sam', text: 'hi 2' }), true);
    assert.equal(ui.getUnreadCount(), 2);

    // Opening resets unread
    ui.open();
    assert.equal(ui.getUnreadCount(), 0);

    // Muting skips messages from that sender
    ui.muteSender('p2', true);
    assert.equal(ui.addMessage({ playerId: 'p2', playerName: 'Sam', text: 'muted msg' }), false);

    // Message cap at 50
    for (let i = 0; i < 60; i++) {
      ui.addMessage({ playerId: 'p3', playerName: 'Kai', text: `msg ${i}` });
    }
    assert.equal(ui.getMessages().length, 50);
    assert.equal(ui.getMessages()[0].text, 'msg 10');
    assert.equal(ui.getMessages()[49].text, 'msg 59');

    ui.dispose();
  } finally {
    if (prevDoc !== undefined) globalThis.document = prevDoc;
  }
});
