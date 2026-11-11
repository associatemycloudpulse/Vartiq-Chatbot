// WorkspaceSettings model ("workspacesettings" collection): one document holding the workspace-wide settings edited in
// Settings → General — the workspace name, language, the auto-resolve rule for inactive conversations and the SLA targets.
// Imported by services/workspaceService.js.
import mongoose from 'mongoose'
import constant from '../helpers/constant.js'
import toClient from './plugins/toClient.js'

// Key of the single settings document. Used in: this file (schema default) and services/workspaceService.js.
export const WORKSPACE_KEY = 'workspace'

/**
 * Auto-resolve rule: close open / pending conversations after `value` `unit`s without activity, optionally posting a
 * closing message to the customer; `ignoreWaiting` keeps conversations whose customer is still waiting for a reply.
 * Used in: this file (WorkspaceSettingsSchema.autoResolve).
 */
const AutoResolveSchema = new mongoose.Schema(
  {
    enabled: { type: Boolean, default: false },
    value: { type: Number, min: 1, default: 7 },
    unit: { type: String, enum: Object.keys(constant.autoResolve.unitMinutes), default: 'days' },
    message: { type: String, trim: true, maxlength: constant.autoResolve.messageMaxLength, default: '' },
    ignoreWaiting: { type: Boolean, default: true },
  },
  { _id: false },
)

/**
 * SLA targets: a conversation should get its first public reply within `firstResponseMinutes` and be resolved within
 * `resolutionMinutes` of starting. Used in: this file (WorkspaceSettingsSchema.sla), helpers/sla.js.
 */
const SlaSchema = new mongoose.Schema(
  {
    enabled: { type: Boolean, default: false },
    firstResponseMinutes: { type: Number, min: constant.sla.minMinutes, max: constant.sla.maxMinutes, default: constant.sla.defaultFirstResponseMinutes },
    resolutionMinutes: { type: Number, min: constant.sla.minMinutes, max: constant.sla.maxMinutes, default: constant.sla.defaultResolutionMinutes },
  },
  { _id: false },
)

/**
 * Assignment rules: the most open conversations one agent may hold (an agent can have their own limit, see the User model).
 * Used in: this file (WorkspaceSettingsSchema.assignment), services/agentCapacity.js.
 */
const AssignmentSchema = new mongoose.Schema(
  {
    maxActiveConversations: {
      type: Number,
      min: constant.assignment.minActive,
      max: constant.assignment.maxActive,
      default: constant.assignment.defaultMaxActive,
    },
  },
  { _id: false },
)

/**
 * Schema for the workspace settings document.
 * Used in: this file (WorkspaceSettings model below).
 */
const WorkspaceSettingsSchema = new mongoose.Schema(
  {
    key: { type: String, default: WORKSPACE_KEY, unique: true },
    name: { type: String, required: true, trim: true, maxlength: 80, default: constant.defaultWorkspace },
    // Locale code from locales/*.json; the API answers in it when a request sends no `language` header (app.js).
    language: { type: String, default: 'en' },
    autoResolve: { type: AutoResolveSchema, default: () => ({}) },
    sla: { type: SlaSchema, default: () => ({}) },
    assignment: { type: AssignmentSchema, default: () => ({}) },
  },
  { timestamps: true },
)

WorkspaceSettingsSchema.plugin(toClient, { hidden: ['key'] })

// Used in: services/workspaceService.js.
const WorkspaceSettings = mongoose.model('WorkspaceSettings', WorkspaceSettingsSchema)

export default WorkspaceSettings
