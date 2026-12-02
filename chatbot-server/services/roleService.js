// Roles & Permissions: lists the roles the signed-in user may restrict and saves a role's allowed permissions.
// A restriction only takes access away from a role's built-in permissions (helpers/constant.js); it never gives a role more than it
// had. A superadmin edits admins and agents, an admin edits agents only, nobody edits their own role or a superadmin, and the locked
// permissions (profile) always stay. Imported by controllers/roleController.js.
import { StatusCodes } from 'http-status-codes'
import constant from '../helpers/constant.js'
import helper from '../helpers/helper.js'
import { effectivePermissions, refreshRestrictions } from '../helpers/rolePermissions.js'
import RoleRestriction from '../models/roleRestriction.model.js'
import { auditService } from './auditService.js'

const { role: roles, roleEditors, lockedPermissions, rolePermissions } = constant

/**
 * Roles `user` may restrict: those whose editors include the user's role.
 * Used in: this file (list, update).
 */
const editableRoles = (user) => Object.keys(roleEditors).filter((name) => roleEditors[name].includes(user.role))

/**
 * One role as the page shows it: every built-in permission with whether it is still allowed and whether it is locked.
 * Used in: this file (list, update).
 */
const describe = (name) => {
  const active = new Set(effectivePermissions(name))
  return {
    role: name,
    permissions: rolePermissions[name].map((permission) => ({
      name: permission,
      allowed: active.has(permission),
      locked: lockedPermissions.includes(permission),
    })),
  }
}

/**
 * Role service methods. Used in: controllers/roleController.js.
 */
export const roleService = {
  /**
   * The roles the user may edit with their current permissions. Used in: controllers/roleController.js (list, GET /v1/roles).
   */
  list: async (user) => {
    await refreshRestrictions(true)
    return { roles: editableRoles(user).map(describe) }
  },

  /**
   * Saves the permissions `allowed` for `role` (everything else in the role's built-in list is taken away, locked ones stay).
   * 403 when the user may not edit that role, 400 for a permission the role does not have.
   * Used in: controllers/roleController.js (update, PUT /v1/roles).
   */
  update: async (user, { role, permissions: allowed }, { ip } = {}) => {
    if (role === roles.superAdmin || !editableRoles(user).includes(role)) throw helper.httpError(StatusCodes.FORBIDDEN, 'roles.not_editable')
    const builtIn = rolePermissions[role]
    if (allowed.some((name) => !builtIn.includes(name))) throw helper.httpError(StatusCodes.BAD_REQUEST, 'roles.unknown_permission')
    const denied = builtIn.filter((name) => !allowed.includes(name) && !lockedPermissions.includes(name))
    await RoleRestriction.findOneAndUpdate({ role }, { denied, updatedBy: user._id }, { upsert: true, setDefaultsOnInsert: true })
    await refreshRestrictions(true)
    await auditService.record({
      action: 'roles.updated',
      actor: user,
      target: { type: 'role', label: role },
      meta: { denied },
      ip,
    })
    return describe(role)
  },
}
