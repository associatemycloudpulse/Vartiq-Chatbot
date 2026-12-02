// Encrypts small secrets (the Messenger Page token and app secret) before they are saved in MongoDB, so a copy of the
// database alone does not reveal them. AES-256-GCM with the key from ENCRYPTION_KEY (config/env.js); each value gets its
// own random IV and is stored as "enc:v1:<iv>:<auth tag>:<cipher text>" (base64). GCM also detects a changed value.
// Without ENCRYPTION_KEY values are stored as they are (app.js warns at startup in production) and older plain values
// stay readable, so turning encryption on needs no data change: services/channelService.js (encryptStoredSecrets)
// encrypts what is already saved.
// Imported by models/channel.model.js and services/channelService.js.
import crypto from 'crypto'
import { env } from '../config/env.js'

// Marks a stored value as encrypted (and names the format version). Used in: this file.
const PREFIX = 'enc:v1:'

/**
 * True when `value` is a string produced by encryptSecret.
 * Used in: this file, services/channelService.js (encryptStoredSecrets).
 */
export const isEncrypted = (value) => typeof value === 'string' && value.startsWith(PREFIX)

/**
 * Encrypts a secret for storage. Empty values, values that are already encrypted and every value while no key is set
 * are returned unchanged.
 * Used in: models/channel.model.js (setter of pageAccessToken and appSecret).
 */
export const encryptSecret = (plain) => {
  if (typeof plain !== 'string' || !plain || isEncrypted(plain) || !env.encryptionKey) return plain
  const iv = crypto.randomBytes(12)
  const cipher = crypto.createCipheriv('aes-256-gcm', env.encryptionKey, iv)
  const encrypted = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()])
  return `${PREFIX}${[iv, cipher.getAuthTag(), encrypted].map((part) => part.toString('base64')).join(':')}`
}

/**
 * Reads a stored secret: decrypts it, or returns an older plain value as it is. Throws when the value is encrypted but
 * no key is set, or the key is wrong or the value was changed.
 * Used in: models/channel.model.js (getter of pageAccessToken and appSecret).
 */
export const decryptSecret = (stored) => {
  if (!isEncrypted(stored)) return stored
  if (!env.encryptionKey) throw new Error('A saved secret is encrypted but ENCRYPTION_KEY is not set.')
  const [iv, tag, encrypted] = stored.slice(PREFIX.length).split(':').map((part) => Buffer.from(part, 'base64'))
  const decipher = crypto.createDecipheriv('aes-256-gcm', env.encryptionKey, iv)
  decipher.setAuthTag(tag)
  return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8')
}
