// The permissions a role has right now: its built-in list (constant.rolePermissions) minus what Roles & Permissions took away.
// The restrictions live in MongoDB and are kept in a small in-memory cache that is re-read every CACHE_MS (and at once after a save),
// so a change reaches every server process within a few seconds. Imported by middleware/requireRole.js, models/user.model.js and
// services/roleService.js.
import constant from './constant.js'
import RoleRestriction from '../models/roleRestriction.model.js'

const CACHE_MS = 10 * 1000

let denied = new Map()
let loadedAt = 0

/**
 * Re-reads the restrictions from MongoDB when the cache is older than CACHE_MS (or `force`). A failed read keeps the old cache.
 * Used in: middleware/requireRole.js (authorize) and services/roleService.js.
 */
export const refreshRestrictions = async (force = false) => {
  if (!force && Date.now() - loadedAt < CACHE_MS) return
  try {
    const rows = await RoleRestriction.find().lean()
    denied = new Map(rows.map((row) => [row.role, new Set(row.denied)]))
    loadedAt = Date.now()
  } catch (err) {
    console.error(`[roles] Could not load role restrictions: ${err.message}`)
  }
}

/**
 * Permissions of `role` after the restrictions; an unknown role has none. Locked permissions are never removed.
 * Used in: middleware/requireRole.js (hasPermission), models/user.model.js (toSession) and services/roleService.js.
 */
export const effectivePermissions = (role) => {
  if (!Object.hasOwn(constant.rolePermissions, role)) return []
  const removed = denied.get(role)
  if (!removed?.size) return constant.rolePermissions[role]
  return constant.rolePermissions[role].filter((name) => !removed.has(name) || constant.lockedPermissions.includes(name))
}

/**
 * Forgets the cache so the next request reads the saved restrictions. Used in: tests.
 */
export const resetRestrictionCache = () => {
  denied = new Map()
  loadedAt = 0
}
