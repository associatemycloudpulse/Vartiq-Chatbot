
export const pathObj = {
  // store/thunks/authThunk.js: forgotPassword, verifyResetCode, resetPassword, logoutUser, updateProfile, updatePreferences, changePassword, fetchSession
  SESSION: 'auth/me',
  CHANGE_PASSWORD: 'profile/change-password',
  ADMIN_LOGIN: 'auth/admin/login',
  AGENT_LOGIN: 'auth/agent/login',
  CUSTOMER_LOGIN: 'auth/customer/login',
  CUSTOMER_OVERVIEW: 'customer/overview',
  CUSTOMER_INBOX: 'customer/inbox',
  CUSTOMER_INSIGHTS: 'customer/insights',
  FORGOT_PASSWORD: 'auth/forgot-password',
  VERIFY_RESET_CODE: 'auth/verify-reset-code',
  RESET_PASSWORD: 'auth/reset-password',
  LOGOUT: 'auth/logout',
  REFRESH: 'auth/refresh',
  VERIFY: 'profile/verify',
  VERIFY_SEND: 'profile/verify/send',
  VERIFY_CONFIRM: 'profile/verify/confirm',
  INVITATION_STATUS: 'invitations/status',
  INVITATION_SEND: 'invitations/send-code',
  INVITATION_VERIFY: 'invitations/verify',
  INVITATION_SET_PASSWORD: 'invitations/set-password',
  UPDATE_PROFILE: 'profile/update',
  UPDATE_PREFERENCES: 'profile/preferences',
  UPDATE_AVAILABILITY: 'profile/availability',
  UPDATE_AVATAR: 'profile/avatar',
  UPDATE_MFA: 'profile/mfa',
  MFA_VERIFY: 'auth/mfa/verify',
  MFA_RESEND: 'auth/mfa/resend',
  // pages/admin/roles/RolesPermissions.jsx: Roles & Permissions
  ROLES: 'roles',

  // store/thunks/homeThunk.js: submitDemoRequest (Contact Us form); startWidgetChat, loadWidgetChat,
  // sendWidgetMessage (website live chat with the support team)
  DEMO_REQUEST: 'marketing/demo-request',
  WIDGET_START: 'widget/chat/start',
  WIDGET_CHAT: 'widget/chat',
  WIDGET_SEND: 'widget/chat/messages',

  // store/thunks/conversationThunk.js: fetchConversations, sendMessage,
  // changeConversationStatus, assignConversation, markConversationRead
  CONVERSATION_LIST: 'conversations/list',
  CONVERSATION_GET: 'conversations/get',
  NOTIFICATION_LIST: 'notifications/list',
  NOTIFICATION_UNREAD: 'notifications/unread-count',
  NOTIFICATION_READ: 'notifications/read',
  NOTIFICATION_READ_ALL: 'notifications/read-all',
  CONVERSATION_MESSAGES: 'conversations/messages',
  CONVERSATION_ATTACHMENT: 'conversations/attachment',
  CONVERSATION_OVERVIEW: 'conversations/overview',
  SEND_MESSAGE: 'conversations/send-message',
  RETRY_MESSAGE: 'conversations/retry-message',
  CONVERSATION_STATUS: 'conversations/status',
  ASSIGN_CONVERSATION: 'conversations/assign',
  READ_CONVERSATION: 'conversations/read',
  CONVERSATION_LABELS: 'conversations/labels',
  CONVERSATION_PRIORITY: 'conversations/priority',
  CONVERSATION_SNOOZE: 'conversations/snooze',

  // store/thunks/homeThunk.js: rateWidgetChat (visitor rates a resolved chat)
  WIDGET_RATING: 'widget/chat/rating',

  // store/thunks/quickReplyThunk.js: fetchQuickReplies, saveQuickReply, deleteQuickReply
  QUICK_REPLIES: 'quick-replies',
  QUICK_REPLY_SAVE: 'quick-replies/save',
  QUICK_REPLY_DELETE: 'quick-replies/delete',

  // store/thunks/demoRequestThunk.js: fetchDemoRequests, setDemoRequestStatus, approve / reject / revoke, history, delete
  // (Demo requests page, admin only)
  DEMO_REQUEST_LIST: 'demo-requests/list',
  DEMO_REQUEST_STATUS: 'demo-requests/status',
  DEMO_REQUEST_APPROVE: 'demo-requests/approve',
  DEMO_REQUEST_REJECT: 'demo-requests/reject',
  DEMO_REQUEST_REVOKE: 'demo-requests/revoke',
  DEMO_REQUEST_HISTORY: 'demo-requests/history',
  DEMO_REQUEST_DELETE: 'demo-requests/delete',

  // store/thunks/auditThunk.js: fetchAuditLog (Activity log page, admin only, read-only)
  AUDIT_LIST: 'audit/list',

  // store/thunks/campaignThunk.js: fetchCampaigns, fetchCampaign, saveCampaign, deleteCampaign, countAudience,
  // saveAdSet, deleteAdSet, launchAdSet, cancelAdSet (Campaigns pages, admin only)
  CAMPAIGN_LIST: 'campaigns/list',
  CAMPAIGN_DETAIL: 'campaigns/detail',
  CAMPAIGN_REPORT: 'campaigns/report',
  CAMPAIGN_REPORT_DETAIL: 'campaigns/report/detail',
  CAMPAIGN_SAVE: 'campaigns/save',
  CAMPAIGN_DELETE: 'campaigns/delete',
  CAMPAIGN_IMPORT: 'campaigns/import',
  CAMPAIGN_IMPORT_CHECK: 'campaigns/import/check',
  ADSET_AUDIENCE: 'ad-sets/audience',
  ADSET_SAVE: 'ad-sets/save',
  ADSET_DELETE: 'ad-sets/delete',
  ADSET_LAUNCH: 'ad-sets/launch',
  ADSET_CANCEL: 'ad-sets/cancel',

  // store/thunks/reportThunk.js: fetchInsights, downloadInsightsCsv (Reports page)
  REPORT_OVERVIEW: 'reports/overview',
  REPORT_EXPORT: 'reports/export',

  // store/thunks/teamThunk.js: fetchTeam, inviteAgent, removeAgent (Settings → Team and inbox assign menu)
  TEAM: 'team',
  TEAM_INVITE: 'team/invite',
  TEAM_REMOVE: 'team/remove',
  // fetchAgents, fetchAgent, createAgent, updateAgent, deactivateAgent, reactivateAgent (Team page, admin only); one agent is `team/agents/:id`
  TEAM_AGENTS: 'team/agents',

  // store/thunks/channelThunk.js: fetchChannels, connectMessenger, disconnectMessenger, connectInstagram, disconnectInstagram,
  // connectWhatsapp, disconnectWhatsapp, connectEmail, disconnectEmail (Settings → Inboxes)
  CHANNELS: 'channels',
  CONNECT_MESSENGER: 'channels/messenger/connect',
  DISCONNECT_MESSENGER: 'channels/messenger/disconnect',
  CONNECT_INSTAGRAM: 'channels/instagram/connect',
  DISCONNECT_INSTAGRAM: 'channels/instagram/disconnect',
  CONNECT_WHATSAPP: 'channels/whatsapp/connect',
  DISCONNECT_WHATSAPP: 'channels/whatsapp/disconnect',
  // fetchWhatsappTemplates, createWhatsappTemplate, syncWhatsappTemplates, deleteWhatsappTemplate (Settings → Inboxes → WhatsApp → Templates);
  // sync is `<path>/sync` and one template's delete is `<path>/:id/delete`
  WHATSAPP_TEMPLATES: 'channels/whatsapp/templates',
  CONNECT_EMAIL: 'channels/email/connect',
  DISCONNECT_EMAIL: 'channels/email/disconnect',

  // store/thunks/contactThunk.js: fetchContacts, saveContact, deleteContact, fetchContactHistory
  CONTACT_LIST: 'contacts/list',
  SAVE_CONTACT: 'contacts/save',
  DELETE_CONTACT: 'contacts/delete',
  CONTACT_HISTORY: 'contacts/history',
  CONTACT_IMPORT: 'contacts/import',
  CONTACT_IMPORT_CHECK: 'contacts/import/check',

  // store/thunks/workspaceThunk.js: fetchWorkspace, saveWorkspace (Settings → General, admin only)
  WORKSPACE: 'workspace',
  WORKSPACE_UPDATE: 'workspace/update',

  // store/thunks/helpCenterThunk.js: fetchArticles, saveArticle, changeArticleStatus
  ARTICLE_LIST: 'help-center/articles',
  SAVE_ARTICLE: 'help-center/articles/save',
  ARTICLE_STATUS: 'help-center/articles/status',
  ARTICLE_DELETE: 'help-center/articles/delete',
  ARTICLE_VIEW: 'help-center/articles/view',
  ARTICLE_FEEDBACK: 'help-center/articles/feedback',
  CATEGORY_SAVE: 'help-center/categories/save',
  CATEGORY_DELETE: 'help-center/categories/delete',
}
