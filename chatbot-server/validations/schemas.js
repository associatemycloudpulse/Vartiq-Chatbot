// Yup schemas that validate request bodies for every write endpoint.
// Imported by every router in routes/* and socket/index.js; each schema is passed to validations/yupValidator.js.
import i18n from 'i18n'
import * as yup from 'yup'
import constant, { schemaLabels, schemaCustomErrorMessage } from '../helpers/constant.js'
import { checkTemplateBody } from '../helpers/whatsappTemplate.js'

// At least 8 chars with lowercase, uppercase, digit and one of !@#$%^&*.
const PASSWORD_REGEX = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[!@#$%^&*]).{8,}$/
// 24-character hex string (MongoDB ObjectId).
const OBJECT_ID_REGEX = /^[a-f\d]{24}$/i
// Conversation tag: letters (any language), digits, spaces, "-" and "_".
const TAG_REGEX = /^[\p{L}\p{N} _-]+$/u
// Calendar day as YYYY-MM-DD.
const DAY_REGEX = /^\d{4}-\d{2}-\d{2}$/

/**
 * Builds an optional YYYY-MM-DD field that must be a real calendar day.
 * Used in: this file (reportRange).
 */
const day = (label) =>
  yup
    .string()
    .trim()
    .matches(DAY_REGEX, `${label} must look like 2026-01-31.`)
    // Round-trips through Date so impossible days such as 2026-02-31 are refused.
    .test('real-day', `${label} is not a valid date.`, (value) => {
      if (!value) return true
      const parsed = new Date(`${value}T00:00:00Z`)
      return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
    })
    .label(label)

/**
 * Builds a trimmed, lower-cased email field schema (max 254 chars).
 * Used in: this file (login, forgotPassword, updateProfile, demoRequest, saveContact).
 */
const email = () =>
  yup.string().trim().lowercase().email(schemaCustomErrorMessage.emailNotValid).max(254).label(schemaLabels.email)
/**
 * Builds a string field that must be a valid MongoDB ObjectId.
 * Used in: this file (sendMessage, conversationId, conversationStatus, saveContact, deleteContact,
 * contactHistory, saveArticle, articleStatus).
 */
const objectId = (label) => yup.string().trim().matches(OBJECT_ID_REGEX, `${label} is invalid.`).label(label)
/**
 * Builds an optional trimmed text field with a max length that defaults to ''.
 * Used in: this file (updateProfile, demoRequest, saveContact).
 */
/**
 * Country calling code of a phone number: "+91" or "91" (1-4 digits). Used in: inviteAgent, createAgent.
 */
const callingCode = () =>
  yup
    .string()
    .trim()
    .matches(/^\+?\d{1,4}$/, 'Country code must be 1 to 4 digits, for example +91.')
    .label('Country code')

/**
 * Mobile number without the country code: digits only (spaces and dashes are allowed and dropped), 4-14 digits.
 * Used in: inviteAgent, createAgent.
 */
const mobileNumber = () =>
  yup
    .string()
    .trim()
    .transform((value) => value.replace(/[\s-]/g, ''))
    .matches(/^\d{4,14}$/, 'Mobile number must be 4 to 14 digits.')
    .label('Mobile number')

/**
 * The token of an invitation link (43 URL-safe characters). Used in: the invitation* schemas.
 */
const invitationToken = () =>
  yup
    .string()
    .trim()
    .required()
    .matches(/^[A-Za-z0-9_-]{43}$/, 'This invitation link is not valid.')
    .label('Invitation')

const optionalText = (label, max) => yup.string().trim().max(max).default('').label(label)
/**
 * Most open conversations one agent may hold: a whole number within constant.assignment's range.
 * Used in: this file (updateWorkspace, createAgent, updateAgent).
 */
const maxActiveField = () =>
  yup
    .number()
    .integer()
    .min(constant.assignment.minActive)
    .max(constant.assignment.maxActive)
    .label('Most active conversations')
/**
 * Builds the ad-set audience object: contacts carrying any of the labels and/or from one company.
 * Used in: this file (saveAdSet, adSetAudience).
 */
const audienceSchema = () =>
  yup.object({
    labels: yup
      .array()
      // "vip, returning-customer" typed as one tag becomes two; duplicates are dropped.
      .transform((value) =>
        Array.isArray(value)
          ? [...new Set(value.flatMap((item) => (typeof item === 'string' ? item.split(',') : [item])).map((item) => (typeof item === 'string' ? item.trim().toLowerCase() : item)).filter((item) => item !== ''))]
          : value,
      )
      .of(yup.string().trim().lowercase().max(constant.conversationTags.maxLength).required())
      .max(constant.campaign.maxAudienceLabels)
      .default([])
      .label(schemaLabels.labels),
    company: optionalText(schemaLabels.company, 120),
  }).default({ labels: [], company: '' })
/**
 * Builds the size (bytes) of the Excel / CSV file a bulk campaign upload came from. The file itself is read in the browser, which
 * sends only its rows, so the size travels with them and is refused when it is over the limit (constant.campaignImport.maxFileBytes).
 * Used in: this file (checkCampaignImport, importCampaigns).
 */
const importFileSize = () =>
  yup
    .number()
    .required()
    .integer()
    .min(1, 'The file is empty.')
    .max(constant.campaignImport.maxFileBytes, 'Maximum file size: 1 MB.')
    .label('File size')
/**
 * Builds one uploaded row: an object of cells. The cells are checked one by one by helpers/campaignImport.js, so a bad row is
 * reported and does not fail the request.
 * Used in: this file (checkCampaignImport, importCampaigns).
 */
const importRow = () => yup.mixed().test('row', 'Each row must be an object.', (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value))
/**
 * Builds a password field that must meet the strength rule (PASSWORD_REGEX, at most 72 bytes: bcrypt ignores the rest). Add .required() as needed.
 * Used in: this file (resetPassword, changePassword, createAgent, updateAgent).
 */
const strongPassword = () =>
  yup
    .string()
    .matches(PASSWORD_REGEX, schemaCustomErrorMessage.passwordStrength)
    .max(72, 'Use at most 72 characters.')
    // bcrypt only reads the first 72 BYTES: a longer password would be cut off silently, so two passwords that start alike would match.
    .test('max-bytes', 'Use at most 72 characters.', (value) => !value || Buffer.byteLength(value, 'utf8') <= 72)
    .label(schemaLabels.password)
/**
 * Checks that a profile-picture data URL really holds the image type it claims (JPEG, PNG or WebP file signature), so
 * the pattern alone cannot be satisfied by arbitrary bytes.
 * Used in: this file (updateAvatar).
 */
const hasImageSignature = (dataUrl) => {
  const bytes = Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64')
  if (dataUrl.startsWith('data:image/jpeg')) return bytes.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))
  if (dataUrl.startsWith('data:image/png')) return bytes.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]))
  return bytes.subarray(0, 4).toString('latin1') === 'RIFF' && bytes.subarray(8, 12).toString('latin1') === 'WEBP'
}

/**
 * Builds the required numeric password-reset code field (exactly constant.resetCode.length digits).
 * Used in: this file (verifyResetCode, resetPassword).
 */
const resetCode = () =>
  yup
    .string()
    .trim()
    .required()
    .matches(new RegExp(`^\\d{${constant.resetCode.length}}$`), schemaCustomErrorMessage.resetCode)
    .label(schemaLabels.code)

/**
 * Map of schema name -> yup schema; each is used via yupValidator(validation.<name>) in a router.
 * Used in: routes/auth/authRouter.js, routes/profile/profileRouter.js, routes/marketing/marketingRouter.js,
 * routes/conversation/conversationRouter.js, routes/contact/contactRouter.js,
 * routes/helpCenter/helpCenterRouter.js, routes/team/teamRouter.js.
 */
const validation = {
  // Used in: routes/auth/authRouter.js (POST /v1/auth/admin/login).
  login: yup.object({
    email: email().required(),
    password: yup.string().required().max(128).label(schemaLabels.password),
  }),

  // Used in: routes/role/roleRouter.js (PUT /v1/roles): the role and the permissions it keeps.
  updateRole: yup.object({
    role: yup.string().oneOf(Object.values(constant.role)).required(),
    permissions: yup.array().of(yup.string().max(60).required()).max(60).required(),
  }),

  // Used in: routes/auth/authRouter.js (POST /v1/auth/mfa/verify and /mfa/resend). The token comes from the sign-in reply.
  mfaVerify: yup.object({
    mfaToken: yup.string().max(1000).required(),
    code: yup.string().trim().matches(/^\d{6}$/,'Enter the 6-digit code.').required(),
  }),
  mfaResend: yup.object({
    mfaToken: yup.string().max(1000).required(),
  }),

  // Used in: routes/profile/profileRouter.js (PUT /v1/profile/mfa): turn two-step sign-in on or off (the password confirms it).
  updateMfa: yup.object({
    enabled: yup.boolean().required(),
    password: yup.string().required().max(128),
  }),

  // Used in: routes/auth/authRouter.js (POST /v1/auth/refresh). The refresh token is normally in the cookie; the body is for a web app on another site.
  refresh: yup.object({
    refreshToken: yup.string().max(200),
  }),

  // Used in: routes/auth/authRouter.js (POST /v1/auth/forgot-password).
  forgotPassword: yup.object({
    email: email().required(),
  }),

  // Used in: routes/auth/authRouter.js (POST /v1/auth/verify-reset-code).
  verifyResetCode: yup.object({
    email: email().required(),
    code: resetCode(),
  }),

  // Used in: routes/auth/authRouter.js (POST /v1/auth/reset-password).
  resetPassword: yup.object({
    email: email().required(),
    code: resetCode(),
    password: strongPassword().required(),
  }),

  // The invitation token in the emailed link: 32 random bytes as base64url. Used in: routes/invitation/invitationRouter.js.
  invitationStatus: yup.object({ token: invitationToken() }),
  invitationSend: yup.object({
    token: invitationToken(),
    channel: yup.string().trim().oneOf(['email', 'phone']).required().label('Channel'),
  }),
  invitationVerify: yup.object({
    token: invitationToken(),
    channel: yup.string().trim().oneOf(['email', 'phone']).required().label('Channel'),
    code: yup
      .string()
      .trim()
      .required()
      .matches(new RegExp(`^\\d{${constant.otp.length}}`+'$'), 'Enter the 6-digit code.')
      .label(schemaLabels.code),
  }),
  invitationSetPassword: yup.object({
    token: invitationToken(),
    password: strongPassword().required(),
    confirmPassword: yup.string().required().oneOf([yup.ref('password')], 'The two passwords do not match.').label('Confirm password'),
  }),

  // Which proof to send / check a one-time code for. Used in: routes/profile/profileRouter.js (POST /v1/profile/verify/send).
  otpSend: yup.object({
    channel: yup.string().trim().oneOf(['email', 'phone']).required().label('Channel'),
  }),

  // Used in: routes/profile/profileRouter.js (POST /v1/profile/verify/confirm).
  otpConfirm: yup.object({
    channel: yup.string().trim().oneOf(['email', 'phone']).required().label('Channel'),
    code: yup
      .string()
      .trim()
      .required()
      .matches(new RegExp(`^\\d{${constant.otp.length}}$`), 'Enter the 6-digit code.')
      .label(schemaLabels.code),
  }),

  // Used in: routes/profile/profileRouter.js (POST /v1/profile/change-password).
  changePassword: yup.object({
    currentPassword: yup.string().required().max(128).label('Current password'),
    newPassword: strongPassword().required().label('New password'),
    // Required, and must equal newPassword exactly, so the server enforces the match whatever client calls it.
    confirmPassword: yup.string().required().oneOf([yup.ref('newPassword')], 'The two new passwords do not match.').label('Confirm password'),
  }),

  // Used in: routes/profile/profileRouter.js (PUT /v1/profile/preferences). Control characters are removed from the
  // signature (new lines stay); unknown keys are dropped by validations/yupValidator.js.
  updatePreferences: yup.object({
    messageSignature: yup
      .string()
      .transform((value) => (typeof value === 'string' ? value.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000B-\u001F\u007F]/g, '') : value))
      .trim()
      .max(constant.profile.signatureMaxLength)
      .default('')
      .label('Signature'),
    signatureEnabled: yup.boolean().required().label('Signature switch'),
    notificationSound: yup
      .object({
        enabled: yup.boolean().required(),
        tone: yup.string().required().oneOf(constant.profile.tones).label('Sound'),
        when: yup.string().required().oneOf(constant.profile.soundScopes).label('Play for'),
      })
      .required()
      .label('Notification sound'),
  }),

  // Used in: routes/profile/profileRouter.js (PUT /v1/profile/availability).
  updateAvailability: yup.object({
    availability: yup.string().required().oneOf(Object.values(constant.availability)).label('Availability'),
  }),

  // Used in: routes/profile/profileRouter.js (PUT /v1/profile/avatar). '' removes the picture.
  updateAvatar: yup.object({
    avatar: yup
      .string()
      .default('')
      .max(constant.profile.avatarMaxLength, 'The picture is too large.')
      .test('image', 'Use a JPEG, PNG or WebP picture.', (value) => !value || (constant.profile.avatarPattern.test(value) && hasImageSignature(value)))
      .label('Picture'),
  }),

  // Used in: routes/profile/profileRouter.js (PUT /v1/profile/update).
  updateProfile: yup.object({
    name: yup.string().trim().required().min(2).max(80).label(schemaLabels.name),
    email: email().required(),
    workspace: optionalText(schemaLabels.workspace, 80),
    // Optional: left out = unchanged, '' = removed, else an international number such as +919876543210 (checked in profileService).
    phone: yup.string().trim().max(40).label(schemaLabels.phone),
  }),

  // Used in: routes/marketing/marketingRouter.js (POST /v1/marketing/demo-request).
  demoRequest: yup.object({
    name: yup.string().trim().required().max(80).label(schemaLabels.name),
    email: email().required(),
    company: yup.string().trim().required().max(120).label(schemaLabels.company),
    teamSize: optionalText(schemaLabels.teamSize, 40),
    message: yup.string().trim().required().max(2000).label(schemaLabels.message),
  }),

  // Used in: routes/marketing/marketingRouter.js (GET /v1/demo-requests/list).
  demoRequestList: yup.object({
    status: yup.string().oneOf(['all', ...constant.demoRequestStatus]).default('all').label(schemaLabels.status),
    q: yup.string().trim().max(100).default(''),
    // `nextCursor` of the previous page; '' = the first page. Its shape is checked in helpers/cursor.js.
    before: yup.string().trim().max(200).default(''),
    limit: yup.number().integer().min(1).max(constant.demoRequestPaging.maxPageSize).default(constant.demoRequestPaging.pageSize),
  }),

  // Used in: routes/marketing/marketingRouter.js (POST /v1/demo-requests/delete).
  demoRequestId: yup.object({
    id: objectId(schemaLabels.demoRequestId).required(),
  }),

  // Used in: routes/marketing/marketingRouter.js (POST /v1/demo-requests/status).
  demoRequestStatus: yup.object({
    id: objectId(schemaLabels.demoRequestId).required(),
    // Only an open request moves between these two; approving and rejecting have their own routes.
    status: yup.string().required().oneOf(constant.demoRequest.open).label(schemaLabels.status),
  }),

  // Used in: routes/marketing/marketingRouter.js (POST /v1/demo-requests/reject).
  demoRequestReject: yup.object({
    id: objectId(schemaLabels.demoRequestId).required(),
    reason: optionalText('Reason', constant.demoRequest.reasonMaxLength),
  }),

  // Used in: routes/widget/widgetRouter.js (POST /v1/widget/chat/start).
  widgetStart: yup.object({
    name: yup.string().trim().required().min(2).max(80).label(schemaLabels.name),
    email: email().required(),
    text: yup.string().trim().required().max(1000).label(schemaLabels.text),
  }),

  // Used in: routes/channel/channelRouter.js (POST /v1/channels/email/connect). `user` is the login (the address when empty).
  connectEmail: yup.object({
    address: email().required(),
    user: yup.string().trim().max(254).default(''),
    password: yup.string().required().max(200).label('Mailbox password'),
    imapHost: yup.string().trim().required().max(255).label('IMAP host'),
    imapPort: yup.number().integer().min(1).max(65535).default(993).label('IMAP port'),
    imapSecure: yup.boolean().default(true),
    smtpHost: yup.string().trim().required().max(255).label('SMTP host'),
    smtpPort: yup.number().integer().min(1).max(65535).default(465).label('SMTP port'),
    smtpSecure: yup.boolean().default(true),
  }),

  // Used in: routes/channel/channelRouter.js (POST /v1/channels/messenger/connect).
  connectMessenger: yup.object({
    pageAccessToken: yup.string().trim().required().max(1000).label('Page access token'),
    appSecret: yup.string().trim().required().max(200).label('App secret'),
  }),

  // Used in: routes/channel/channelRouter.js (POST /v1/channels/instagram/connect).
  connectInstagram: yup.object({
    pageAccessToken: yup.string().trim().required().max(1000).label('Page access token'),
    appSecret: yup.string().trim().required().max(200).label('App secret'),
  }),

  // Used in: routes/channel/channelRouter.js (POST /v1/channels/whatsapp/connect). The ids are the long digit strings
  // shown in Meta's WhatsApp API setup.
  connectWhatsapp: yup.object({
    accessToken: yup.string().trim().required().max(1000).label('Access token'),
    appSecret: yup.string().trim().required().max(200).label('App secret'),
    phoneNumberId: yup.string().trim().matches(/^\d{5,25}$/, 'Phone number ID must be digits only.').required().label('Phone number ID'),
    wabaId: yup.string().trim().matches(/^\d{5,25}$/, 'WhatsApp Business Account ID must be digits only.').required().label('WhatsApp Business Account ID'),
  }),

  // Used in: routes/channel/channelRouter.js (POST /v1/channels/whatsapp/templates). Meta's naming and body rules are
  // checked in helpers/whatsappTemplate.js (checkTemplateBody).
  createWhatsappTemplate: yup
    .object({
      name: yup.string().trim().matches(/^[a-z0-9_]+$/, 'Template name can only have lower-case letters, digits and underscores.').required().max(100).label('Template name'),
      language: yup.string().trim().matches(/^[a-z]{2,3}(_[A-Z]{2})?$/, 'Language must be a code such as en, en_US or hi.').required().label('Language'),
      category: yup.string().trim().oneOf(['MARKETING', 'UTILITY']).required().label('Category'),
      body: yup.string().trim().required().max(1024).label('Message'),
      footer: yup.string().trim().max(60).default('').label('Footer'),
      examples: yup.array().of(yup.string().trim()).max(10).default([]).label('Sample values'),
    })
    .test('template-body', (value, context) => {
      const problem = checkTemplateBody(value.body, value.examples ?? [])
      return problem ? context.createError({ message: problem, path: 'body' }) : true
    }),

  // Used in: routes/channel/channelRouter.js (POST /v1/channels/whatsapp/templates/:id/delete).
  templateId: yup.object({
    id: objectId('Template').required(),
  }),

  // Used in: routes/widget/widgetRouter.js (POST /v1/widget/chat/messages).
  widgetMessage: yup.object({
    text: yup.string().trim().required().max(1000).label(schemaLabels.text),
  }),

  // `isPrivate` = internal note only visible to agents. Used in: routes/conversation/conversationRouter.js (POST /v1/conversations/send-message)
  // and socket/index.js (socket action 'conversation:send-message').
  sendMessage: yup.object({
    conversationId: objectId(schemaLabels.conversationId).required(),
    text: yup.string().trim().required().max(constant.messageMaxLength).label(schemaLabels.text),
    isPrivate: yup.boolean().default(false),
    // Email conversations only (ignored elsewhere): reply (default), reply to all, or forward, with the recipients the agent
    // confirmed. `to` empty on a reply means the customer; a forward needs at least one `to` and `forwardOf`, the customer's
    // mail being forwarded. Used in: services/conversationService.js (sendMessage).
    email: yup
      .object({
        mode: yup.string().oneOf(['reply', 'replyAll', 'forward']).default('reply'),
        to: yup.array(email().required()).max(10).default([]),
        cc: yup.array(email().required()).max(10).default([]),
        bcc: yup.array(email().required()).max(10).default([]),
        forwardOf: objectId('Message').optional(),
      })
      .optional()
      .default(undefined),
  }),

  // Used in: routes/conversation/conversationRouter.js (POST /v1/conversations/retry-message).
  retryMessage: yup.object({
    messageId: objectId('Message').required(),
  }),

  // Query string of GET /v1/notifications/list: one page of the bell's history, newest first.
  // Used in: routes/notification/notificationRouter.js.
  notificationList: yup.object({
    before: yup.string().trim().max(200).optional(),
    limit: yup.number().integer().min(1).max(constant.notification.maxPageSize).default(constant.notification.pageSize),
    unreadOnly: yup.boolean().default(false),
  }),

  // Body of POST /v1/notifications/read. Used in: routes/notification/notificationRouter.js.
  notificationId: yup.object({
    id: objectId('Notification').required(),
  }),

  // Used in: routes/conversation/conversationRouter.js (POST /v1/conversations/read) and socket/index.js ('conversation:read').
  conversationId: yup.object({
    conversationId: objectId(schemaLabels.conversationId).required(),
  }),

  // Query string of GET /v1/conversations/get: one conversation by id (a notification opens its exact conversation).
  // Used in: routes/conversation/conversationRouter.js.
  conversationGet: yup.object({
    conversationId: objectId(schemaLabels.conversationId).required(),
  }),

  // Query string of GET /v1/conversations/list: one page of the inbox, filtered and ordered on the server.
  // Used in: routes/conversation/conversationRouter.js.
  conversationList: yup.object({
    status: yup.string().oneOf([...Object.values(constant.conversationStatus), 'all']).default('all'),
    tab: yup.string().oneOf(['mine', 'unassigned', 'all']).default('all'),
    tag: yup.string().trim().max(60).default(''),
    // Meta ad id (conversation.adReferral.adId); '' = any.
    ad: yup.string().trim().max(100).default(''),
    priority: yup.string().oneOf([...constant.conversationPriority, 'all']).default('all'),
    // 'breached' = open or pending conversations that are late against the SLA targets; '' = any.
    sla: yup.string().oneOf(['', 'breached']).default(''),
    q: yup.string().trim().max(100).default(''),
    sort: yup.string().oneOf(['recent', 'urgency']).default('recent'),
    // `nextCursor` of the previous page; '' = the first page. Its shape is checked in helpers/cursor.js.
    before: yup.string().trim().max(200).default(''),
    limit: yup.number().integer().min(1).max(constant.inboxPaging.maxPageSize).default(constant.inboxPaging.pageSize),
  }),

  // Query string of GET /v1/conversations/messages: a page of one thread, older than the message `before`.
  // Used in: routes/conversation/conversationRouter.js.
  conversationMessages: yup.object({
    conversationId: objectId(schemaLabels.conversationId).required(),
    before: objectId('Message').optional(),
    limit: yup.number().integer().min(1).max(constant.inboxPaging.maxMessagePageSize).default(constant.inboxPaging.messagePageSize),
  }),

  // Query string of GET /v1/conversations/attachment: one file of an incoming mail; inline=true asks to show it in the page.
  // Used in: routes/conversation/conversationRouter.js.
  conversationAttachment: yup.object({
    id: objectId('Attachment').required(),
    inline: yup.boolean().default(false),
  }),

  // Used in: routes/conversation/conversationRouter.js (POST /v1/conversations/assign).
  assignConversation: yup.object({
    conversationId: objectId(schemaLabels.conversationId).required(),
    assigneeId: objectId(schemaLabels.assigneeId).required(),
  }),

  // Used in: routes/team/teamRouter.js (POST /v1/team/invite).
  // All four fields are required: the admin invites an agent by name, email and mobile number (country code + number).
  inviteAgent: yup.object({
    name: yup.string().trim().required().min(2).max(80).label(schemaLabels.name),
    email: email().required(),
    // The mobile number is optional: nothing needs it verified (the agent verifies the email and chooses a password).
    countryCallingCode: callingCode().optional(),
    mobileNumber: mobileNumber().optional(),
  }),

  // Used in: routes/team/teamRouter.js (POST /v1/team/remove).
  removeAgent: yup.object({
    userId: objectId(schemaLabels.userId).required(),
  }),

  // Human support agent management (inbox teammates, not the AI bot). Used in: routes/team/teamRouter.js (/v1/team/agents/:id).
  agentId: yup.object({
    id: objectId(schemaLabels.agentId).required(),
  }),

  // Optional ?status=active|inactive filter. Used in: routes/team/teamRouter.js (GET /v1/team/agents).
  listAgents: yup.object({
    status: yup.string().trim().oneOf(Object.values(constant.userStatus)).optional().label(schemaLabels.status),
  }),

  // Without `password` the agent gets an emailed setup code instead. Used in: routes/team/teamRouter.js (POST /v1/team/agents).
  createAgent: yup.object({
    name: yup.string().trim().required().min(2).max(80).label(schemaLabels.name),
    email: email().required(),
    phone: optionalText(schemaLabels.phone, 40),
    // Required (here or inside `phone`) when no password is sent, i.e. for an invitation (teamService.createAgent).
    countryCallingCode: callingCode().optional(),
    mobileNumber: mobileNumber().optional(),
    // No password field: an admin never sets an agent's password, the agent chooses it from the emailed invitation (stripUnknown drops it).
    // This agent's own limit of open conversations; empty / null = the workspace limit.
    maxActiveConversations: maxActiveField().nullable().optional(),
  }),

  // Every field is optional, but at least one must be sent. Role and status cannot be changed here.
  // Used in: routes/team/teamRouter.js (PATCH /v1/team/agents/:id).
  updateAgent: yup
    .object({
      name: yup.string().trim().min(2).max(80).optional().label(schemaLabels.name),
      email: email()
        .transform((value) => (value === '' ? undefined : value))
        .optional(),
      phone: yup.string().trim().max(40).optional().label(schemaLabels.phone),
      // No password field (see createAgent): unknown keys are stripped.
      // null removes this agent's own limit (the workspace limit applies again).
      maxActiveConversations: maxActiveField().nullable().optional(),
    })
    .test('has-change', schemaCustomErrorMessage.nothingToUpdate, (value) =>
      Object.values(value ?? {}).some((field) => field !== undefined),
    ),

  // Replaces the conversation's tags (send [] to clear). Used in: routes/conversation/conversationRouter.js (POST /v1/conversations/labels).
  conversationLabels: yup.object({
    conversationId: objectId(schemaLabels.conversationId).required(),
    labels: yup
      .array()
      .of(
        yup
          .string()
          .trim()
          .lowercase()
          .required()
          .max(constant.conversationTags.maxLength)
          .matches(TAG_REGEX, 'Tags may only use letters, numbers, spaces, "-" and "_".')
          .label(schemaLabels.label),
      )
      .required()
      .max(constant.conversationTags.max)
      .label(schemaLabels.labels),
  }),

  // Used in: routes/conversation/conversationRouter.js (POST /v1/conversations/priority).
  conversationPriority: yup.object({
    conversationId: objectId(schemaLabels.conversationId).required(),
    priority: yup.string().required().oneOf(constant.conversationPriority).label(schemaLabels.priority),
  }),

  // `id` present = update, absent = create. Used in: routes/quickReply/quickReplyRouter.js (POST /v1/quick-replies/save).
  saveQuickReply: yup.object({
    id: objectId(schemaLabels.quickReplyId).optional(),
    shortcut: yup
      .string()
      .trim()
      .lowercase()
      .transform((value) => (typeof value === 'string' ? value.replace(/^\/+/, '') : value))
      .required()
      .matches(
        constant.quickReply.shortcutPattern,
        'Shortcut must be 2–30 characters: letters, numbers, "-" or "_", starting with a letter or number.',
      )
      .label(schemaLabels.shortcut),
    text: yup.string().trim().required().max(constant.quickReply.textMaxLength).label(schemaLabels.text),
  }),

  // Used in: routes/quickReply/quickReplyRouter.js (POST /v1/quick-replies/delete).
  quickReplyId: yup.object({
    id: objectId(schemaLabels.quickReplyId).required(),
  }),

  // `id` present = update, absent = create. Used in: routes/campaign/campaignRouter.js (POST /v1/campaigns/save).
  saveCampaign: yup.object({
    id: objectId(schemaLabels.campaignId).optional(),
    name: yup.string().trim().required().max(constant.campaign.nameMaxLength).label(schemaLabels.name),
    objective: yup.string().required().oneOf(constant.campaign.objective).label(schemaLabels.objective),
    description: optionalText(schemaLabels.description, constant.campaign.descriptionMaxLength),
  }),

  // Used in: routes/campaign/campaignRouter.js (POST /v1/campaigns/delete and /v1/campaigns/detail).
  campaignId: yup.object({
    id: objectId(schemaLabels.campaignId).required(),
  }),

  // `id` present = update, absent = create (then campaignId is required). Empty labels and company = every contact.
  // Used in: routes/campaign/campaignRouter.js (POST /v1/ad-sets/save).
  saveAdSet: yup.object({
    id: objectId(schemaLabels.adSetId).optional(),
    campaignId: objectId(schemaLabels.campaignId).when('id', { is: (value) => !value, then: (schema) => schema.required() }),
    name: yup.string().trim().required().max(constant.campaign.nameMaxLength).label(schemaLabels.name),
    audience: audienceSchema(),
    subject: yup.string().trim().required().max(constant.campaign.subjectMaxLength).label(schemaLabels.subject),
    body: yup.string().trim().required().max(constant.campaign.bodyMaxLength).label(schemaLabels.body),
    scheduledAt: yup.number().nullable().default(null).label(schemaLabels.scheduledAt),
  }),

  // Used in: routes/campaign/campaignRouter.js (POST /v1/ad-sets/delete, launch and cancel).
  adSetId: yup.object({
    id: objectId(schemaLabels.adSetId).required(),
  }),

  // Used in: routes/campaign/campaignRouter.js (POST /v1/ad-sets/audience).
  adSetAudience: yup.object({
    audience: audienceSchema(),
  }),

  // Bulk campaign upload, preview: rows of an Excel / CSV file, checked but not saved (nothing here names an audience).
  // Used in: routes/campaign/campaignRouter.js (POST /v1/campaigns/import/check).
  checkCampaignImport: yup.object({
    fileSize: importFileSize(),
    rows: yup.array().of(importRow()).required().min(1).max(constant.campaignImport.maxRowsPerRequest).label('Rows'),
  }),

  // Bulk campaign upload: groups of rows that share one campaign_key. A group creates its campaign, or adds to `campaignId` (the
  // campaign an earlier request of the same upload created, when a big group is sent in parts). At most maxRowsPerRequest rows in all.
  // Used in: routes/campaign/campaignRouter.js (POST /v1/campaigns/import).
  importCampaigns: yup.object({
    fileSize: importFileSize(),
    campaigns: yup
      .array()
      .of(
        yup.object({
          campaignId: objectId(schemaLabels.campaignId).optional(),
          rows: yup.array().of(importRow()).required().min(1).max(constant.campaign.maxAdSetsPerCampaign).label('Rows'),
        }),
      )
      .required()
      .min(1)
      .max(constant.campaignImport.maxCampaignsPerRequest)
      .test(
        'row-total',
        `Send at most ${constant.campaignImport.maxRowsPerRequest} rows at a time.`,
        (groups = []) => groups.reduce((sum, group) => sum + (group?.rows?.length ?? 0), 0) <= constant.campaignImport.maxRowsPerRequest,
      )
      .label('Campaigns'),
  }),

  // Used in: routes/widget/widgetRouter.js (POST /v1/widget/chat/rating).
  widgetRating: yup.object({
    score: yup.number().required().integer().min(constant.rating.min).max(constant.rating.max).label(schemaLabels.score),
    comment: optionalText(schemaLabels.comment, constant.rating.commentMaxLength),
  }),

  // Query for Insights. Both days are inclusive and read in the viewer's time zone (`tzOffset` = minutes behind UTC,
  // as returned by Date#getTimezoneOffset). Defaults (last 30 days) are filled in by services/reportService.js.
  // Used in: routes/report/reportRouter.js (GET /v1/reports/overview, GET /v1/reports/export).
  reportRange: yup
    .object({
      from: day(schemaLabels.from).optional(),
      to: day(schemaLabels.to).optional(),
      tzOffset: yup.number().integer().min(-840).max(840).default(0).label(schemaLabels.tzOffset),
    })
    .test('range-order', 'Start date must be on or before the end date.', ({ from, to } = {}) => !from || !to || from <= to)
    .test(
      'range-length',
      `Choose a range of at most ${constant.reportMaxDays} days.`,
      ({ from, to } = {}) => !from || !to || (Date.parse(to) - Date.parse(from)) / 86400000 < constant.reportMaxDays,
    ),

  // Used in: routes/conversation/conversationRouter.js (POST /v1/conversations/status).
  conversationStatus: yup.object({
    conversationId: objectId(schemaLabels.conversationId).required(),
    // A snooze needs a wake-up time, so it has its own endpoint (conversationSnooze).
    status: yup
      .string()
      .required()
      .oneOf(Object.values(constant.conversationStatus).filter((status) => status !== constant.conversationStatus.snoozed))
      .label(schemaLabels.status),
  }),

  // `until` is a time in milliseconds, in the future and at most constant.snooze.maxDays away.
  // Used in: routes/conversation/conversationRouter.js (POST /v1/conversations/snooze).
  conversationSnooze: yup.object({
    conversationId: objectId(schemaLabels.conversationId).required(),
    until: yup
      .number()
      .required()
      .integer()
      .test('future', 'Choose a time in the future.', (value) => value > Date.now())
      .test('within-limit', `Choose a time within ${constant.snooze.maxDays} days.`, (value) => value <= Date.now() + constant.snooze.maxDays * 86400000)
      .label('Snooze until'),
  }),

  // Query string of GET /v1/contacts/list: one page, optionally only the contacts matching `q`.
  // Used in: routes/contact/contactRouter.js.
  contactList: yup.object({
    q: yup.string().trim().max(100).default(''),
    // `nextCursor` of the previous page; '' = the first page. Its shape is checked in helpers/cursor.js.
    before: yup.string().trim().max(200).default(''),
    limit: yup.number().integer().min(1).max(constant.contactPaging.maxPageSize).default(constant.contactPaging.pageSize),
  }),

  // `id` present = update, absent = create. Used in: routes/contact/contactRouter.js (POST /v1/contacts/save).
  saveContact: yup.object({
    id: objectId('Contact').optional(),
    name: yup.string().trim().required().max(80).label(schemaLabels.name),
    // Required on create; optional on update so Messenger contacts without email can be edited.
    // Empty string is treated as "no email" so updates do not fail the email format check.
    email: email()
      .transform((value) => (value === '' ? undefined : value))
      .when('id', {
        is: (value) => !value,
        then: (schema) => schema.required(),
        otherwise: (schema) => schema.notRequired(),
      }),
    phone: optionalText(schemaLabels.phone, 40),
    company: optionalText(schemaLabels.company, 120),
    city: optionalText(schemaLabels.city, 80),
    labels: yup
      .array()
      .of(yup.string().trim().max(40).label(schemaLabels.label))
      .max(20)
      .optional()
      .label(schemaLabels.labels),
    notes: yup.string().trim().max(5000).default('').label(schemaLabels.notes),
    contactContent: yup.string().trim().max(2000).default('').label('Contact content'),
  }),


  // One chunk of an Excel / CSV upload. Rows are checked one by one by contactService.importMany (a bad row is reported, it
  // does not fail the chunk), so a row here is only "an object of cells" (`_row` = its spreadsheet line). `tag` is added to every
  // row's tags.
  // Used in: routes/contact/contactRouter.js (POST /v1/contacts/import).
  importContacts: yup.object({
    contacts: yup
      .array()
      .of(yup.mixed().test('row', 'Each row must be an object.', (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value)))
      .required()
      .min(1)
      .max(constant.contactImport.maxRowsPerRequest)
      .label('Contacts'),
    tag: yup.string().trim().max(constant.contactImport.labelMax).default(''),
  }),

  // Used in: routes/contact/contactRouter.js (POST /v1/contacts/delete).
  deleteContact: yup.object({
    id: objectId('Contact').required(),
  }),

  // Used in: routes/contact/contactRouter.js (POST /v1/contacts/history).
  contactHistory: yup.object({
    contactId: objectId('Contact').required(),
  }),


  // `id` present = update, absent = create. Used in: routes/helpCenter/helpCenterRouter.js (POST /v1/help-center/articles/save).
  saveArticle: yup.object({
    id: objectId(schemaLabels.articleId).optional(),
    title: yup.string().trim().required().max(160).label(schemaLabels.title),
    categoryId: yup.string().trim().required().max(60).label(schemaLabels.categoryId),
    // At least a short sentence: a body like "." would otherwise be saved and shown as the article's excerpt.
    body: yup.string().trim().required().min(10).max(20000).label(schemaLabels.body),
    status: yup.string().oneOf(Object.values(constant.articleStatus)).default(constant.articleStatus.draft).label(schemaLabels.status),
  }),

  // Used in: routes/helpCenter/helpCenterRouter.js (POST /v1/help-center/articles/status).
  articleStatus: yup.object({
    articleId: objectId(schemaLabels.articleId).required(),
    status: yup.string().required().oneOf(Object.values(constant.articleStatus)).label(schemaLabels.status),
  }),

  // `id` present = update the category's name and description, absent = create one (its id is made from the name).
  // Used in: routes/helpCenter/helpCenterRouter.js (POST /v1/help-center/categories/save).
  saveCategory: yup.object({
    id: yup.string().trim().matches(/^[a-z0-9-]{1,60}$/, 'Category is invalid.').optional(),
    name: yup.string().trim().required().min(2).max(60).label(schemaLabels.name),
    description: optionalText(schemaLabels.description, 200),
  }),

  // Used in: routes/helpCenter/helpCenterRouter.js (POST /v1/help-center/categories/delete).
  deleteCategory: yup.object({
    id: yup.string().trim().required().matches(/^[a-z0-9-]{1,60}$/, 'Category is invalid.').label(schemaLabels.categoryId),
  }),

  // Used in: routes/helpCenter/helpCenterRouter.js (POST /v1/help-center/articles/delete).
  deleteArticle: yup.object({
    articleId: objectId(schemaLabels.articleId).required(),
  }),

  // A visitor answered "Was this article helpful?". Used in: routes/helpCenter/helpCenterRouter.js (POST /v1/help-center/articles/feedback).
  articleFeedback: yup.object({
    slug: yup.string().trim().required().max(200).label('Article'),
    helpful: yup.boolean().required(),
  }),

  // Used in: routes/helpCenter/helpCenterRouter.js (POST /v1/help-center/articles/view).
  viewArticle: yup.object({
    slug: yup.string().trim().required().max(200).label('Article'),
  }),

  // Settings → General. The inactivity period must be between `minMinutes` and `maxDays` once converted to minutes.
  // Used in: routes/workspace/workspaceRouter.js (PUT /v1/workspace/update).
  updateWorkspace: yup.object({
    name: yup.string().trim().required().min(2).max(80).label(schemaLabels.workspace),
    language: yup
      .string()
      .trim()
      .required()
      // Read at validation time: the locales are configured when the app starts (app.js i18n.configure).
      .test('known-language', 'Choose one of the available languages.', (value) => i18n.getLocales().includes(value))
      .label(schemaLabels.language),
    autoResolve: yup
      .object({
        enabled: yup.boolean().required(),
        value: yup.number().required().integer().min(1).label(schemaLabels.autoResolveValue),
        unit: yup.string().required().oneOf(Object.keys(constant.autoResolve.unitMinutes)).label(schemaLabels.autoResolveUnit),
        message: optionalText(schemaLabels.autoResolveMessage, constant.autoResolve.messageMaxLength),
        ignoreWaiting: yup.boolean().default(true),
      })
      .required()
      .test('period-range', `Choose between ${constant.autoResolve.minMinutes} minutes and ${constant.autoResolve.maxDays} days.`, (rule) => {
        const minutes = rule?.value * constant.autoResolve.unitMinutes[rule?.unit]
        return minutes >= constant.autoResolve.minMinutes && minutes <= constant.autoResolve.maxDays * 1440
      }),
    // SLA targets in minutes; optional so an older client can still save the other settings.
    sla: yup
      .object({
        enabled: yup.boolean().required(),
        firstResponseMinutes: yup.number().required().integer().min(constant.sla.minMinutes).max(constant.sla.maxMinutes).label('First response time'),
        resolutionMinutes: yup.number().required().integer().min(constant.sla.minMinutes).max(constant.sla.maxMinutes).label('Resolution time'),
      })
      .optional()
      .default(undefined),
    // Assignment rules; optional so an older client can still save the other settings.
    assignment: yup
      .object({
        maxActiveConversations: maxActiveField().required(),
      })
      .optional()
      .default(undefined),
  }),

  // Used in: routes/workspace/workspaceRouter.js (POST /v1/workspace/delete).
  deleteWorkspace: yup.object({
    confirmName: yup.string().trim().required().max(80).label(schemaLabels.confirmName),
    password: yup.string().required().max(128).label(schemaLabels.password),
  }),

  // Used in: routes/system/systemRouter.js (GET /v1/audit/list). Filters are optional; the days are read in `tzOffset` like the
  // reports; `before` is the `nextCursor` of the previous page (its shape is checked in helpers/cursor.js).
  auditList: yup
    .object({
      action: yup
        .string()
        .trim()
        .matches(/^[a-z_]+\.[a-z_]+$/, { message: 'Action must look like agent.deleted.', excludeEmptyString: true })
        .max(60)
        .default('')
        .label('Action'),
      targetType: yup.string().trim().matches(/^[a-z_]*$/, 'Target type is not valid.').max(40).default('').label('Target type'),
      actor: yup.string().trim().max(100).default('').label('Actor'),
      target: yup.string().trim().max(100).default('').label('Target'),
      from: day(schemaLabels.from).optional(),
      to: day(schemaLabels.to).optional(),
      tzOffset: yup.number().integer().min(-840).max(840).default(0).label(schemaLabels.tzOffset),
      before: yup.string().trim().max(200).default(''),
      limit: yup.number().integer().min(1).max(constant.audit.maxPageSize).default(constant.audit.pageSize),
    })
    .test('range-order', 'Start date must be on or before the end date.', ({ from, to } = {}) => !from || !to || from <= to),
}

export default validation
