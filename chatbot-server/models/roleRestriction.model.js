// RoleRestriction ("rolerestrictions" collection): the permissions taken away from one role in Roles & Permissions.
// A role's real permissions are its built-in ones (helpers/constant.js rolePermissions) minus `denied`, so a restriction can only remove
// access, never add some. One row per role. Imported by helpers/rolePermissions.js and services/roleService.js.
import mongoose from 'mongoose'

const RoleRestrictionSchema = new mongoose.Schema(
  {
    role: { type: String, required: true, unique: true },
    denied: { type: [String], default: [] },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true },
)

export default mongoose.model('RoleRestriction', RoleRestrictionSchema)
