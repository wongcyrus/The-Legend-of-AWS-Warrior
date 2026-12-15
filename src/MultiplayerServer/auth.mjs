import crypto from "node:crypto";

const FORBIDDEN_DISPLAY_RE = /[\p{Cc}\p{Cf}\p{Cs}\p{Co}\p{Cn}\p{M}]/gu;
const DISALLOWED_DISPLAY_CHAR_RE = /[^A-Za-z0-9 _\-\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF]/gu;

export function sanitizeDisplayName(rawName, playerId = "") {
  const normalized = String(rawName || "")
    .normalize("NFC")
    .replace(FORBIDDEN_DISPLAY_RE, "")
    .replace(DISALLOWED_DISPLAY_CHAR_RE, "");
  const cleaned = normalized.replace(/\s+/g, " ").trim().slice(0, 20).trim();
  if (cleaned) return cleaned;
  const pid = String(playerId || "0000").slice(0, 4).toUpperCase();
  return `Warrior-${pid || "0000"}`;
}

export function signJoinTicket(payload, secret) {
  if (!secret || typeof secret !== "string") {
    throw new Error("Signing secret is required.");
  }
  const bodyB64 = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sigB64 = crypto
    .createHmac("sha256", secret)
    .update(bodyB64, "ascii")
    .digest("base64url");
  return `${bodyB64}.${sigB64}`;
}

export function verifyJoinTicket(
  ticket,
  secret,
  nowSec = Math.floor(Date.now() / 1000),
  expectedRoomId = null,
) {
  if (typeof ticket !== "string" || !secret || typeof secret !== "string") {
    return null;
  }
  const parts = ticket.split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    return null;
  }
  const [bodyB64, sigB64] = parts;
  let actualSig;
  try {
    actualSig = Buffer.from(sigB64, "base64url");
  } catch {
    return null;
  }
  const expectedSig = crypto
    .createHmac("sha256", secret)
    .update(bodyB64, "ascii")
    .digest();
  if (actualSig.length !== expectedSig.length || !crypto.timingSafeEqual(actualSig, expectedSig)) {
    return null;
  }
  let parsed;
  try {
    parsed = JSON.parse(Buffer.from(bodyB64, "base64url").toString("utf8"));
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return null;
  }
  const playerId = typeof parsed.playerId === "string" ? parsed.playerId.trim() : "";
  const rawDisplayName = typeof parsed.displayName === "string" ? parsed.displayName.trim() : "";
  const roomId = typeof parsed.roomId === "string" ? parsed.roomId.trim() : "";
  const exp = Number(parsed.exp);
  if (!playerId || !rawDisplayName || !roomId || !Number.isFinite(exp) || exp <= nowSec) {
    return null;
  }
  const displayName = sanitizeDisplayName(rawDisplayName, playerId);
  if (expectedRoomId && roomId !== expectedRoomId) {
    return null;
  }
  const sessionId = typeof parsed.sessionId === "string" ? parsed.sessionId.trim() : "";
  return sessionId
    ? { playerId, displayName, roomId, exp, sessionId }
    : { playerId, displayName, roomId, exp };
}
