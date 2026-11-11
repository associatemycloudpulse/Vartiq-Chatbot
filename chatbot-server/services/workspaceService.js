// Workspace settings business logic (Settings → General): read / save the workspace name, language and auto-resolve
// rule, and delete the workspace (all its data and every other account; the admin who deletes it stays signed in).
// Imported by controllers/workspaceController.js, services/autoResolveService.js and app.js (language, loadLanguage).
import i18n from 'i18n'
import { StatusCodes } from 'http-status-codes'
import constant from '../helpers/constant.js'
import helper from '../helpers/helper.js'
import Article from '../models/article.model.js'
import Channel from '../models/channel.model.js'
import Contact from '../models/contact.model.js'
import Conversation from '../models/conversation.model.js'
import Message from '../models/message.model.js'
import DemoRequest from '../models/demoRequest.model.js'
import QuickReply from '../models/quickReply.model.js'
import User from '../models/user.model.js'
import WorkspaceSettings, { WORKSPACE_KEY } from '../models/workspaceSettings.model.js'
import { setSlaPolicy } from '../helpers/sla.js'
import { disconnectUser } from '../socket/index.js'
import { auditService } from './auditService.js'

// Workspace language kept in memory, so app.js can pick the response language without a database read per request.
// Used in: this file (load, update, remove, language).
let currentLanguage = 'en'

/**
 * Loads the settings document, creating it on first use with the workspace name stored on the first admin account.
 * Used in: this file (workspaceService methods) and services/autoResolveService.js (through workspaceService.load).
 */
const loadDocument = async () => {
  const existing = await WorkspaceSettings.findOne({ key: WORKSPACE_KEY })
  if (existing) return existing
  const admin = await User.findOne({ role: constant.role.admin }).sort({ createdAt: 1 })
  // Upsert, so two first requests at once still end with one document.
  return WorkspaceSettings.findOneAndUpdate(
    { key: WORKSPACE_KEY },
    { $setOnInsert: { key: WORKSPACE_KEY, name: admin?.workspace || constant.defaultWorkspace } },
    { new: true, upsert: true, setDefaultsOnInsert: true },
  )
}

// Whether the auto-resolve rule is on, kept in memory so its timer can skip a pass without a database read while the
// rule is off. Starts true (unknown) so the first pass reads the real setting. Used in: this file (load, update, remove,
// autoResolveEnabled).
let autoResolveOn = true

/**
 * Loads the settings document and remembers whether auto-resolve is on.
 * Used in: this file (workspaceService methods) and services/autoResolveService.js (through workspaceService.load).
 */
const load = async () => {
  const settings = await loadDocument()
  autoResolveOn = Boolean(settings.autoResolve?.enabled)
  return settings
}

/**
 * Locale codes the API has translations for (locales/*.json), offered by the language picker.
 * Used in: this file (get) and validations/schemas.js (updateWorkspace language rule).
 */
export const availableLanguages = () => i18n.getLocales()

/**
 * Workspace service methods. Used in: controllers/workspaceController.js.
 */
export const workspaceService = {
  load,

  /**
   * Returns `{ settings, languages }`: the saved settings (with the workspace id) and the languages it may use.
   * Used in: controllers/workspaceController.js (get, GET /v1/workspace).
   */
  get: async () => {
    const settings = await load()
    currentLanguage = settings.language
    setSlaPolicy(settings.sla)
    return { settings: settings.toJSON(), languages: availableLanguages() }
  },

  /**
   * Saves name, language, auto-resolve rule and SLA targets. A new name is copied to every admin and agent account, which is
   * where the dashboard header reads it from (their session refreshes on the next GET /v1/auth/me).
   * Used in: controllers/workspaceController.js (update, PUT /v1/workspace/update).
   */
  update: async (admin, { name, language, autoResolve, sla, assignment }, { ip } = {}) => {
    const settings = await load()
    const renamed = settings.name !== name
    settings.set({ name, language, autoResolve })
    // A client that does not send the SLA targets or the assignment rules leaves them as they are.
    if (sla) settings.set({ sla })
    if (assignment) settings.set({ assignment })
    // Which settings changed (names only, not the values), for the audit trail.
    const changed = [...new Set(settings.modifiedPaths().map((path) => path.split('.')[0]))]
    await settings.save()
    if (changed.length) {
      await auditService.record({ action: 'workspace.updated', actor: admin, target: { type: 'workspace', id: settings._id, label: 'settings' }, meta: { fields: changed }, ip })
    }
    autoResolveOn = Boolean(settings.autoResolve?.enabled)
    if (renamed) await User.updateMany({ role: { $in: constant.staffRoles } }, { workspace: name })
    currentLanguage = settings.language
    setSlaPolicy(settings.sla)
    return { settings: settings.toJSON(), languages: availableLanguages() }
  },

  /**
   * Deletes the workspace after checking the typed name and the admin's password: every conversation, message, contact,
   * quick reply, help-center article, demo request and channel connection, and every account
   * except the admin's own (their live inbox sockets are closed first). Settings go back to their defaults.
   * Help-center categories are kept, because articles cannot be saved without them.
   * Used in: controllers/workspaceController.js (remove, POST /v1/workspace/delete).
   */
  remove: async (admin, { confirmName, password }, { ip } = {}) => {
    const settings = await load()
    const target = { type: 'workspace', id: settings._id, label: 'workspace' }
    // A refused attempt at the most destructive action is recorded too (never the typed name or password).
    const refused = async (key, reason) => {
      await auditService.record({ action: 'workspace.delete_refused', actor: admin, target, meta: { reason }, ip })
      throw helper.httpError(StatusCodes.BAD_REQUEST, key)
    }
    if (confirmName !== settings.name) await refused('workspace.confirm_mismatch', 'name_mismatch')
    const me = await User.findById(admin._id).select('+password')
    // 400, not 401: the session itself is fine, and a 401 would sign the admin out in the dashboard.
    if (!me || !(await me.comparePassword(password))) await refused('workspace.password_wrong', 'wrong_password')

    const others = { _id: { $ne: me._id } }
    const staff = await User.find({ ...others, role: { $in: constant.staffRoles } }).select('_id')
    await Promise.all(staff.map((member) => disconnectUser(member._id)))

    const counts = await Promise.all(
      [Conversation, Message, Contact, QuickReply, Article, DemoRequest, Channel].map((Model) => Model.deleteMany({})),
    )
    const users = await User.deleteMany(others)
    await WorkspaceSettings.deleteMany({})
    me.workspace = constant.defaultWorkspace
    await me.save()
    currentLanguage = 'en'
    autoResolveOn = false
    setSlaPolicy(null)

    const [conversations, contacts] = counts
    // The audit trail is not part of what is deleted: this entry (and everything before it) stays.
    await auditService.record({
      action: 'workspace.deleted',
      actor: admin,
      target,
      meta: { conversations: conversations.deletedCount, contacts: contacts.deletedCount, accounts: users.deletedCount },
      ip,
    })
    return { conversations: conversations.deletedCount, contacts: contacts.deletedCount, accounts: users.deletedCount }
  },

  /**
   * True while the auto-resolve rule is on (or not known yet). Used in: services/autoResolveService.js (timer).
   */
  autoResolveEnabled: () => autoResolveOn,

  /**
   * The workspace language, for requests that do not ask for one. Used in: app.js (language middleware).
   */
  language: () => currentLanguage,

  /**
   * Reads the saved language once at startup. Used in: app.js (startup).
   */
  loadLanguage: async () => {
    const settings = await load()
    currentLanguage = settings.language
    setSlaPolicy(settings.sla)
  },
}
