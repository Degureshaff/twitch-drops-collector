const crypto = require("node:crypto");

function encryptionKey() {
  const value = process.env.TDA_TOKEN_ENCRYPTION_KEY || "";
  if (/^[a-f0-9]{64}$/i.test(value)) return Buffer.from(value, "hex");
  const decoded = Buffer.from(value, "base64");
  if (decoded.length === 32) return decoded;
  throw new Error("TDA_TOKEN_ENCRYPTION_KEY must be a 32-byte key encoded as 64 hex characters or base64");
}

function encryptJson(value) {
  const key = encryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(Buffer.from(JSON.stringify(value), "utf8")), cipher.final()]);
  return ["v1", iv.toString("hex"), cipher.getAuthTag().toString("hex"), encrypted.toString("hex")].join(".");
}

function decryptJson(payload) {
  if (typeof payload !== "string") throw new Error("Encrypted Twitch credentials are missing");
  const [version, ivHex, tagHex, cipherHex] = payload.split(".");
  if (version !== "v1" || !ivHex || !tagHex || !cipherHex) throw new Error("Unsupported encrypted credential format");
  const decipher = crypto.createDecipheriv("aes-256-gcm", encryptionKey(), Buffer.from(ivHex, "hex"));
  decipher.setAuthTag(Buffer.from(tagHex, "hex"));
  const plaintext = Buffer.concat([decipher.update(Buffer.from(cipherHex, "hex")), decipher.final()]);
  return JSON.parse(plaintext.toString("utf8"));
}

module.exports = { encryptJson, decryptJson };
