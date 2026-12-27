// ============================================================
// pairing.js – BLE307 3-Step Pairing / Auth Flow
// Steps: 0x5B (Handshake) → 0x5C (Key Exchange) → 0x5D (SN Confirm)
// ============================================================

import { buildPacket, waitForResponse } from './protocol.js';
import { ADDR, CMD, TIMING } from './registers.js';
import { sendPacket, getCrypto } from './ble.js';

// ── Pairing State ─────────────────────────────────────────────

let serialNumber = null;  // 14-byte Uint8Array
let sessionKey   = null;  // 16-byte Uint8Array

// Progress callback: called with (step: 1|2|3, message: string)
let progressCallback = null;

export function onPairingProgress(cb) {
  progressCallback = cb;
}

function reportProgress(step, message) {
  if (typeof progressCallback === 'function') {
    progressCallback(step, message);
  }
}

// ── Public: Start Pairing ─────────────────────────────────────

/**
 * Execute the full 3-step BLE307 pairing.
 * Resolves when pairing is complete.
 * @returns {Promise<void>}
 * @throws {Error} on timeout or protocol failure
 */
export async function startPairing() {
  serialNumber = null;
  sessionKey   = null;

  await _step1_Handshake();
  await _step2_KeyExchange();
  await _step3_ConfirmSerialNumber();

  // Register key with crypto module
  const crypto = getCrypto();
  if (crypto) {
    crypto.setKey(sessionKey);
  }
}

// ── Step 1: Handshake (0x5B) ──────────────────────────────────

async function _step1_Handshake() {
  reportProgress(1, 'Handshake wird gestartet…');
  const packet = buildPacket(ADDR.APP, ADDR.BLE, CMD.HANDSHAKE, 0x00);
  for (let attempt = 1; attempt <= 3; attempt++) {
    // Register waiter before sending, to avoid missing an early reply.
    const reply = waitForResponse(CMD.HANDSHAKE, TIMING.RESPONSE_TIMEOUT_MS,
      'Handshake Timeout – keine gültige Antwort');
    try {
      const [, response] = await Promise.all([sendPacket(packet, false), reply]);
      _parseHandshakeResponse(response);
      reportProgress(1, 'Handshake erfolgreich');
      await _delay(200);
      return;
    } catch (e) {
      // Consume pending rejection if sending failed before the waiter timed out.
      reply.catch(() => {});
      if (attempt === 3) throw e;
      await _delay(TIMING.RESPONSE_TIMEOUT_MS + 50);
    }
  }
}

function _parseHandshakeResponse(packet) {
  const payloadLen = packet[2];
  const payload = packet.slice(7, 7 + payloadLen);
  if (payload.length < 27) {
    throw new Error(`Handshake-Antwort zu kurz (${payload.length} Byte). Keine Platzhalter-Seriennummer.`);
  }
  serialNumber = payload.slice(13, 27);
}

// ── Step 2: Key Exchange (0x5C) ───────────────────────────────

async function _step2_KeyExchange() {
  reportProgress(2, 'Power-Button am Scooter bestätigen');
  sessionKey = globalThis.crypto.getRandomValues(new Uint8Array(16));
  const packet = buildPacket(ADDR.APP, ADDR.BLE, CMD.SEND_KEY, 0x00, Array.from(sessionKey));
  const deadline = Date.now() + TIMING.PAIRING_TIMEOUT_MS;
  while (Date.now() < deadline) {
    const reply = waitForResponse(CMD.SEND_KEY, TIMING.PAIRING_RETRY_MS,
      'Key Exchange: keine Antwort');
    let response;
    try { [, response] = await Promise.all([sendPacket(packet, false), reply]); }
    catch (e) {
      if (e.message !== 'Key Exchange: keine Antwort') throw e;
      continue;
    }
    const ackByte = response[6]; // protocol arg field, not first payload byte
    if (ackByte === 0x01) {
      reportProgress(2, 'Bestätigung erhalten');
      return;
    }
    if (ackByte !== 0x00) throw new Error(`Unerwartete Key-ACK: ${ackByte}`);
    await _delay(TIMING.PAIRING_RETRY_MS);
  }
  throw new Error('Pairing Timeout – keine Bestätigung');
}

// ── Step 3: Confirm Serial Number (0x5D) ─────────────────────

async function _step3_ConfirmSerialNumber() {
  reportProgress(3, 'Seriennummer wird bestätigt…');

  if (!serialNumber) {
    throw new Error('Keine Seriennummer aus Handshake erhalten');
  }

  const packet = buildPacket(
    ADDR.APP,
    ADDR.BLE,
    CMD.CONFIRM_SN,
    0x00,
    Array.from(serialNumber)
  );

  const reply = waitForResponse(CMD.CONFIRM_SN, TIMING.RESPONSE_TIMEOUT_MS,
    'Seriennummer-Bestätigung Timeout');
  const [, response] = await Promise.all([sendPacket(packet, false), reply]);
  const ackByte = response[6];
  if (ackByte !== 0x01) {
    throw new Error(`SN-Bestätigung fehlgeschlagen – ACK: 0x${ackByte.toString(16)}`);
  }

  await _delay(200);
  reportProgress(3, 'Pairing vollständig abgeschlossen!');
}

// ── Utility ───────────────────────────────────────────────────

function _delay(ms) {
  return new Promise(r => setTimeout(r, ms));
}
