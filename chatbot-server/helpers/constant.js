// App-wide fixed values (enums, limits, labels) so the same strings are not repeated across files.
// Imported by models/*, services/*, middleware/verifyToken.js, validations/schemas.js.

// The three separate account roles. There is no public sign-up: "admin" accounts are created directly in the database,
// invited inbox teammates store "agent" (never promoted to admin), and "user" only exists on legacy accounts that cannot sign in.
const role = Object.freeze({
  user: 'user',
  // Platform owner: everything an admin can do, plus managing the roles & permissions of admins and agents. Created only by
  // scripts/seedSuperAdmin.js, never by sign-up or invitation.
  superAdmin: 'superadmin',
  admin: 'admin',
  agent: 'agent',
  // A visitor whose demo request an admin approved: signs in for a limited time and reaches only their own profile.
  demo: 'demo',
})

// Actions a protected API can require. Each route names the permission it needs (middleware/requireRole.js authorize).
const permission = Object.freeze({
  // Support inbox: list/read conversations, reply or add private notes, change status, assign.
  // Which conversations the inbox actions reach is decided by helpers/conversationAccess.js:
  // conversationViewAll = every workspace conversation; without it only the user's own assigned ones,
  // plus the unassigned queue with conversationQueue.
  conversationView: 'conversation:view',
  conversationViewAll: 'conversation:view_all',
  conversationQueue: 'conversation:queue',
  conversationReply: 'conversation:reply',
  // Writing to the customer (public replies and retrying a failed one). Agents only: an admin manages the workspace and can
  // still add private notes (conversationReply) but never answers customers.
  conversationPublicReply: 'conversation:public_reply',
  conversationStatus: 'conversation:status',
  conversationAssign: 'conversation:assign',
  // Tags and urgency on a conversation (same conversation access rules as above).
  conversationTriage: 'conversation:triage',
  // Quick replies: use them in the composer vs create / edit / delete them.
  quickReplyView: 'quickReply:view',
  quickReplyManage: 'quickReply:manage',
  // Campaigns and their ad sets (broadcast emails to a contact audience): admin-only.
  campaignManage: 'campaign:manage',
  // Demo requests sent from the website Contact us form: admin-only.
  demoRequestManage: 'demoRequest:manage',
  // Insights (reports and CSV export) cover the whole workspace, so they stay admin-only.
  reportView: 'report:view',
  // Teammate list (needed by the inbox assign menu) vs inviting/removing agents.
  teamView: 'team:view',
  teamManage: 'team:manage',
  // Dashboard-only areas.
  profileManage: 'profile:manage',
  channelManage: 'channel:manage',
  contactManage: 'contact:manage',
  helpCenterManage: 'helpCenter:manage',
  // Workspace-wide settings (Settings → General): name, language, auto-resolve and deleting the workspace.
  workspaceManage: 'workspace:manage',
  // Automation rules (Settings → Automation): admin-only.
  automationManage: 'automation:manage',
  // Server monitoring (GET /v1/system/metrics: request, queue and process numbers): admin-only.
  systemView: 'system:view',
  // The audit trail (who did what: approvals, agent changes, reassignments, security events). Admin-only and read-only: there
  // is no permission to change or delete an entry.
  auditView: 'audit:view',
  // The customer (approved demo) dashboard with its sample data (routes/customer). Only the demo role has it: admins and agents do not.
  demoView: 'demo:view',
  // Roles & Permissions (Settings): restrict what a role may do. A superadmin edits admins and agents, an admin edits agents only.
  rolesManage: 'roles:manage',
})

// Role-based access control: what each role may do. Admin has full dashboard access except answering customers, an agent only
// the inbox features (their assigned conversations and the unassigned queue), and a legacy user no dashboard API at all.
const rolePermissions = Object.freeze({
  [role.superAdmin]: Object.freeze(Object.values(permission).filter((name) => name !== permission.demoView)),
  [role.admin]: Object.freeze(Object.values(permission).filter((name) => name !== permission.demoView)),
  [role.agent]: Object.freeze([
    permission.conversationView,
    permission.conversationQueue,
    permission.conversationReply,
    permission.conversationPublicReply,
    permission.conversationStatus,
    permission.conversationAssign,
    permission.conversationTriage,
    permission.quickReplyView,
    permission.teamView,
    // Every signed-in dashboard user manages their own profile (details, picture, signature, sounds, password).
    permission.profileManage,
  ]),
  // Demo accounts see no customer data: only their own profile (details, picture, password).
  [role.demo]: Object.freeze([permission.profileManage, permission.demoView]),
  [role.user]: Object.freeze([]),
})

/**
 * Frozen object with all shared constants.
 * Used in: models/* (enum values/defaults), services/* (business rules), middleware/verifyToken.js (userStatus),
 * validations/schemas.js (allowed values).
 */
const constant = Object.freeze({
  // Longest agent reply (the signature included). Used in: validations/schemas.js (sendMessage), services/conversationService.js.
  messageMaxLength: 4000,
  // Personal profile rules: signature length, notification choices and the profile picture (a small JPEG/PNG/WebP data
  // URL; 70,000 characters keeps the JSON body under the 100kb limit). Used in: models/user.model.js,
  // validations/schemas.js (updatePreferences, updateAvatar), services/profileService.js.
  profile: {
    signatureMaxLength: 500,
    avatarMaxLength: 70000,
    avatarPattern: /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/,
    tones: ['ding', 'bell', 'chime'],
    soundScopes: ['mine', 'mine-and-unassigned', 'all'],
    defaultSound: { enabled: true, tone: 'ding', when: 'mine-and-unassigned' },
  },
  // Workspace name when the user gives none. Used in: models/user.model.js, services/authService.js.
  defaultWorkspace: 'Vartiq',
  // bcrypt cost factor. Used in: models/user.model.js (pre-save password hash).
  passwordSaltRounds: 10,
  // Password-reset verification code rules. Used in: services/authService.js (forgotPassword, checkResetCode).
  // The link in an agent invitation email works for this many hours (services/teamService.js sendInvitation).
  invitation: { expiresHours: 168 },
  // Email / mobile verification codes (services/otpService.js): digits, minutes to live, wrong tries allowed and seconds before a new
  // code may be sent.
  otp: {
    length: 6,
    expiresMinutes: 5,
    maxAttempts: 5,
    resendSeconds: 60,
  },
  resetCode: {
    length: 6,
    expiresMinutes: 10,
    maxAttempts: 5,
    resendSeconds: 60,
  },
  // Saved account roles (see `role` above). Used in: models/user.model.js, services/authService.js, services/teamService.js.
  role,
  // Older accounts stored capitalised roles. Each one maps to its own lowercase role, so a legacy
  // "Agent" stays an agent. Used in: scripts/migrateRoles.js.
  legacyRole: {
    Administrator: role.admin,
    Agent: role.agent,
    User: role.user,
  },
  // Permission names and the permissions of each role (see above). Used in: middleware/requireRole.js,
  // routes/* (authorize), controllers/helpCenterController.js and socket/index.js.
  permission,
  rolePermissions,
  // Roles allowed into the dashboard. Only agents can be assigned a conversation (see role.agent).
  // Used in: services/authService.js, services/teamService.js, services/workspaceService.js.
  staffRoles: [role.superAdmin, role.admin, role.agent],
  // Roles that may sign in at all: staff and approved demo accounts. Demo accounts are NOT staff (never listed as teammates,
  // never assigned conversations). Used in: services/authService.js (adminLogin).
  loginRoles: [role.superAdmin, role.admin, role.agent, role.demo],
  // Permissions that can never be taken away from a role, so nobody is locked out of their own profile.
  lockedPermissions: [permission.profileManage],
  // Who may restrict which role in Roles & Permissions (a superadmin is never restricted; an admin edits agents only).
  roleEditors: { [role.admin]: [role.superAdmin], [role.agent]: [role.superAdmin, role.admin] },
  // Sign-in codes (MFA): same shape as resetCode below. Used in: services/mfaService.js.
  mfa: { length: 6, expiresMinutes: 10, maxAttempts: 5, resendSeconds: 60, tokenMinutes: 15 },
  // Roles of the customer sign-in (/v1/auth/customer/login): approved demo accounts only. Used in: services/authService.js (customerLogin).
  customerRoles: [role.demo],
  // Only active users can sign in. Used in: models/user.model.js, services/authService.js, middleware/verifyToken.js.
  userStatus: {
    active: 'active',
    inactive: 'inactive',
    // An invited agent who has not set a password yet (no password exists). Becomes 'active' when they do (authService.resetPassword).
    pendingVerification: 'pending_verification',
  },
  // What an agent chooses about themselves (User.availability): online takes new automatic assignments; busy stays
  // visible but takes none; offline appears offline and takes none. What the team SEES (socket/index.js teamPresence) also
  // follows the work: an agent who chose online shows busy while they have an open conversation and online when they have
  // none, and anyone with no live inbox connection shows offline whatever they chose. Used in: models/user.model.js, validations/schemas.js (updateAvailability), socket/index.js
  // (team presence), services/assignmentService.js, services/profileService.js.
  availability: {
    online: 'online',
    busy: 'busy',
    offline: 'offline',
  },
  // How many open conversations an agent may hold at once: `defaultMaxActive` is the workspace limit (Settings → General) and
  // an agent may have their own between `minActive` and `maxActive` (Team → edit agent). Automatic and manual assignment both
  // stop at the limit. Used in: models/workspaceSettings.model.js, models/user.model.js, validations/schemas.js,
  // services/agentCapacity.js.
  assignment: { minActive: 1, maxActive: 100, defaultMaxActive: 10 },
  // How many days back the dashboard's per-teammate average reply time and rating look. Used in: services/conversationService.js (overview).
  teamPerformanceDays: 7,
  // Conversation states. Used in: models/conversation.model.js, validations/schemas.js (conversationStatus schema).
  conversationStatus: {
    open: 'open',
    pending: 'pending',
    resolved: 'resolved',
    // Hidden from the open list until `snoozedUntil`, or until the customer writes again.
    snoozed: 'snoozed',
  },
  // Snooze: the longest a conversation can be snoozed for, and how many are woken in one pass (the wake timer sleeps
  // until the next snooze ends, so there is no check interval). Used in: validations/schemas.js (conversationSnooze),
  // services/snoozeService.js.
  snooze: { maxDays: 30, batchSize: 200 },
  // SLA targets (Settings → General): bounds in minutes for the first-response and resolution targets.
  // Used in: models/workspaceSettings.model.js, validations/schemas.js (updateWorkspace), helpers/sla.js.
  sla: { minMinutes: 1, maxMinutes: 60 * 24 * 30, defaultFirstResponseMinutes: 15, defaultResolutionMinutes: 24 * 60 },
  // Automation rules: what starts a rule, what it can check and do, and the size limits.
  // Used in: models/automationRule.model.js, validations/schemas.js (saveAutomation), services/automationService.js.
  automation: {
    events: ['conversation_created', 'message_received', 'label_added'],
    matchModes: ['all', 'any'],
    conditionFields: ['inbox', 'label', 'message', 'ad'],
    actionTypes: ['assign_agent', 'assign_online', 'add_label', 'set_priority'],
    maxRules: 50,
    maxConditions: 5,
    maxActions: 5,
    nameMaxLength: 80,
    valueMaxLength: 100,
    // How many rules can follow each other (a rule that adds a label may start a label_added rule).
    maxChainDepth: 2,
  },
  // Conversation urgency, lowest first (the order is used to sort the inbox). Used in: models/conversation.model.js,
  // validations/schemas.js (conversationPriority schema).
  conversationPriority: ['none', 'low', 'medium', 'high', 'urgent'],
  // Conversation tag rules. Used in: validations/schemas.js (conversationLabels), services/conversationService.js (setLabels).
  conversationTags: { max: 10, maxLength: 30 },
  // In-app notifications (the bell): the kinds, the longest message kept, the page size of the history and how many unread
  // ones are counted at most. Used in: models/notification.model.js, services/notificationService.js, validations/schemas.js.
  notification: {
    types: ['new_message', 'conversation_assigned', 'mention'],
    messageMax: 200,
    pageSize: 20,
    maxPageSize: 50,
  },
  // Visitor chat rating scale (1 = poor ... 5 = great). Used in: models/conversation.model.js, validations/schemas.js (widgetRating).
  rating: { min: 1, max: 5, commentMaxLength: 500 },
  // Quick reply rules: `/shortcut` typed in the composer. Used in: models/quickReply.model.js, validations/schemas.js.
  quickReply: { shortcutPattern: /^[a-z0-9][a-z0-9_-]{1,29}$/, textMaxLength: 2000, max: 200 },
  // Handling state of a website demo request: 'new' (nobody looked yet) and 'contacted' (an admin followed up) are the open
  // ones; an admin then approves (an account is created) or rejects it, an open request nobody decided expires, and an
  // approved account can be revoked. Used in: models/demoRequest.model.js, validations/schemas.js, services/marketingService.js.
  demoRequestStatus: ['new', 'contacted', 'approved', 'rejected', 'expired', 'revoked'],
  demoRequest: {
    open: ['new', 'contacted'],
    // An undecided request is closed as 'expired' after this many days (it can no longer be approved).
    requestExpiryDays: 30,
    // After a rejection the same email cannot open another request for this many days (new submissions are ignored).
    rejectCooldownDays: 30,
    // How long an approved demo account can sign in (also while its token is still valid).
    accountDays: 14,
    // How long the emailed password-setup code of an approved demo stays valid, and the longest rejection reason.
    inviteHours: 72,
    reasonMaxLength: 300,
  },
  // Audit trail of sensitive actions: entries of one request's history, the admin list's default / largest page, and how often
  // the retention timer looks for old entries and how many it deletes at a time. Used in: models/auditLog.model.js,
  // services/auditService.js, validations/schemas.js (auditList).
  audit: { historyLimit: 50, pageSize: 50, maxPageSize: 100, pruneEverySeconds: 6 * 60 * 60, pruneBatchSize: 5000 },
  // Campaign rules: ad-set statuses, objectives and the size limits of an ad set message. Used in:
  // models/campaign.model.js, models/adSet.model.js, services/campaignService.js, validations/schemas.js.
  campaign: {
    objective: ['awareness', 'promotion', 'announcement', 'follow-up'],
    adSetStatus: { draft: 'draft', scheduled: 'scheduled', running: 'running', completed: 'completed', cancelled: 'cancelled' },
    nameMaxLength: 120,
    descriptionMaxLength: 500,
    subjectMaxLength: 150,
    bodyMaxLength: 5000,
    maxCampaigns: 100,
    maxAdSetsPerCampaign: 20,
    maxAudienceLabels: 10,
    // Pause between emails (ms), so the SMTP server is not flooded. Used in: services/campaignService.js.
    sendDelayMs: 200,
  },
  // Bulk campaign upload (Excel / CSV, one row per ad set): the largest file, the most rows and campaigns in one request, and the
  // longest campaign_key. Used in: helpers/campaignImport.js, validations/schemas.js (checkCampaignImport, importCampaigns).
  campaignImport: { maxFileBytes: 1024 * 1024, maxRowsPerRequest: 200, maxCampaignsPerRequest: 50, keyMax: 80 },
  // Longest date range one Insights request may cover. Used in: validations/schemas.js (reportRange), services/reportService.js.
  reportMaxDays: 366,
  // Auto-resolve rules for inactive conversations (Settings → General): allowed units and their length in minutes,
  // shortest / longest wait, closing-message length, how often the server checks and how many it closes per check.
  // Used in: models/workspaceSettings.model.js, validations/schemas.js (updateWorkspace), services/autoResolveService.js.
  autoResolve: {
    unitMinutes: { minutes: 1, hours: 60, days: 1440 },
    minMinutes: 10,
    maxDays: 999,
    messageMaxLength: 1000,
    checkEverySeconds: 60,
    batchSize: 200,
  },
  // Assignment of customer conversations: a new one goes only to an online teammate, and an open one whose customer has
  // waited `reassignAfterMinutes` without a public reply is handed to another online teammate. The check runs every
  // `checkEverySeconds` and moves at most `batchSize` conversations per run.
  // Used in: services/assignmentService.js.
  autoAssign: { reassignAfterMinutes: 10, checkEverySeconds: 60, batchSize: 100 },
  // Inbox list and thread paging: default / largest page of conversations and of messages, the length a conversation's
  // message preview is cut to, how many public messages the website widget reloads, and how many conversations a text
  // search may match. Used in: validations/schemas.js (conversationList, conversationMessages),
  // services/conversationService.js, services/messageService.js, services/widgetService.js.
  inboxPaging: { pageSize: 30, maxPageSize: 100, messagePageSize: 50, maxMessagePageSize: 100, summaryLength: 200, attentionLimit: 6, widgetHistory: 200, searchLimit: 2000 },
  // Delivery of an agent's reply to the customer: 'pending' while it is being sent, 'sent' once the channel took it
  // (also every message that needs no outside delivery), 'failed' when the channel refused it. A reply stuck in
  // 'pending' for more than `stuckSeconds` (the server stopped mid-send) may be retried like a failed one.
  // Used in: models/message.model.js, services/conversationService.js.
  messageDelivery: { pending: 'pending', sent: 'sent', delivered: 'delivered', read: 'read', failed: 'failed', stuckSeconds: 60 },
  // Contacts list paging: default / largest page, and how many conversations a contact's history returns (newest first).
  // Used in: validations/schemas.js (contactList), services/contactService.js.
  contactPaging: { pageSize: 50, maxPageSize: 100, historyLimit: 50 },
  // Bulk contact import (Excel / CSV upload): rows the server takes per request (the React app sends bigger files in several
  // requests) and the longest text kept per column. Used in: validations/schemas.js (importContacts), services/contactService.js.
  contactImport: { maxRowsPerRequest: 250, nameMax: 80, phoneMax: 40, companyMax: 120, cityMax: 80, notesMax: 2000, labelMax: 40, maxLabels: 20 },
  // Marketing channels a contact can give consent on, what each consent can be, and the lists a contact can belong to ('' = none).
  // Never assume consent: a contact starts as 'unknown' and only 'opted_in' makes them eligible. Used in: models/contact.model.js,
  // helpers/contactConsent.js.
  contactConsent: { channels: ['email', 'whatsapp', 'sms'], statuses: ['unknown', 'opted_in', 'opted_out'], sourceMax: 120, evidenceMax: 500 },
  contactLists: ['', 'new_leads', 'customers', 'prospects'],
  // Demo requests list paging: default / largest page. Used in: validations/schemas.js (demoRequestList),
  // services/marketingService.js.
  demoRequestPaging: { pageSize: 30, maxPageSize: 100 },
  // Channels a conversation can come from. Used in: models/conversation.model.js.
  inbox: ['Website', 'WhatsApp', 'Email', 'Instagram', 'Messenger'],
  // Who wrote a message. Used in: models/conversation.model.js, models/message.model.js, services/conversationService.js, services/autoResolveService.js.
  messageSender: {
    contact: 'contact',
    agent: 'agent',
    bot: 'bot',
  },
  // Help-center article state; only published articles are shown to signed-out visitors (a draft is not ready, an
  // archived one is kept but taken off the site). Used in: models/article.model.js, validations/schemas.js, services/helpCenterService.js.
  articleStatus: {
    draft: 'draft',
    published: 'published',
    archived: 'archived',
  },
  // A visitor opening the same article again within this time does not add another view. Used in: services/helpCenterService.js (recordView).
  articleViewCooldownMinutes: 60,
  // Human-readable field names shown in yup error messages. Used in: validations/schemas.js.
  schemaLabels: {
    name: 'Name',
    email: 'Email',
    password: 'Password',
    code: 'Verification code',
    company: 'Company',
    workspace: 'Workspace name',
    teamSize: 'Team size',
    message: 'Message',
    text: 'Message',
    conversationId: 'Conversation',
    status: 'Status',
    phone: 'Phone',
    assigneeId: 'Assignee',
    userId: 'Teammate',
    agentId: 'Agent',
    city: 'City',
    labels: 'Tags',
    label: 'Tag',
    notes: 'Private notes',
    title: 'Title',
    categoryId: 'Category',
    body: 'Content',
    articleId: 'Article',
    priority: 'Urgency',
    score: 'Rating',
    comment: 'Comment',
    shortcut: 'Shortcut',
    quickReplyId: 'Quick reply',
    from: 'Start date',
    to: 'End date',
    tzOffset: 'Time zone',
    language: 'Language',
    autoResolveValue: 'Inactivity period',
    autoResolveUnit: 'Inactivity unit',
    autoResolveMessage: 'Closing message',
    confirmName: 'Workspace name confirmation',
    description: 'Description',
    demoRequestId: 'Demo request',
    status: 'Status',
    campaignId: 'Campaign',
    adSetId: 'Ad set',
    objective: 'Objective',
    subject: 'Subject',
    scheduledAt: 'Schedule time',
    company: 'Company',
  },
  // Custom yup error messages for email and password rules. Used in: validations/schemas.js.
  schemaCustomErrorMessage: {
    emailNotValid: 'Please enter a valid email address.',
    resetCode: 'Enter the 6-digit code from the email.',
    nothingToUpdate: 'Send at least one field to update.',
    passwordStrength:
      'Password must be at least 8 characters and include an uppercase letter, a lowercase letter, a number and a special character.',
  },
})

// Named exports of the label/message maps. Used in: validations/schemas.js.
export const { schemaLabels, schemaCustomErrorMessage } = constant

export default constant
