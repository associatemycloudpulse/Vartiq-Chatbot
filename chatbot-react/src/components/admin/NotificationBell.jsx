// NotificationBell: the bell in the top bar. It always opens a small pop-up with the newest notifications (new customer message,
// conversation assigned to you, you were mentioned), a red unread badge (99+ above 99), "Mark all as read" and "View all notifications".
// A notification opens its exact conversation in the Inbox and is read once that worked. The sound / desktop-notification choices
// live in My profile > Notifications (the bell itself never switches sound off).
// Styled by components/admin/notificationBell.css. Rendered by components/admin/AdminHeader.jsx.
import { useEffect, useRef, useState } from 'react'
import { AtSign, Bell, Check, CircleAlert, MessageCircle, Settings, UserCheck } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useDispatch, useSelector, useStore } from 'react-redux'
import { Link, useNavigate } from 'react-router-dom'
import { relativeTime } from 'helpers/formatTime'
import { inboxFor, profileFor } from 'routes/url'
import { markReadLocal } from 'store/slices/notificationSlice'
import { pinConversation, setActiveConversation, setAssigneeTab, setStatusFilter } from 'store/slices/conversationSlice'
import { fetchConversationById, fetchNotifications, markAllNotificationsRead, markNotificationRead } from 'store/thunks/notificationThunk'
import { errorToast } from 'utils/toastMessage'
import './notificationBell.css'

// Icon per kind of notification. Used in: this file (rows).
const TYPE_ICON = { new_message: MessageCircle, conversation_assigned: UserCheck, mention: AtSign }

// How many notifications the pop-up shows before "View all notifications" is pressed. Used in: this file.
const RECENT = 5

/**
 * The bell and its pop-up. Takes no props; reads the notifications from the store (kept live by layouts/AdminLayout.jsx).
 * Used in: components/admin/AdminHeader.jsx
 */
export default function NotificationBell() {
  const { t } = useTranslation()
  const dispatch = useDispatch()
  const store = useStore()
  const navigate = useNavigate()
  const user = useSelector((state) => state.auth.user)
  const { items, unreadCount, status, hasMore, loadingMore } = useSelector((state) => state.notification)
  const [open, setOpen] = useState(false)
  const [showAll, setShowAll] = useState(false)
  const [opening, setOpening] = useState('')
  const root = useRef(null)

  // While open: close on Escape (focus goes back to the bell) or on a press outside the pop-up.
  useEffect(() => {
    if (!open) return undefined
    const onPress = (event) => {
      if (!root.current?.contains(event.target)) setOpen(false)
    }
    const onKey = (event) => {
      if (event.key !== 'Escape') return
      setOpen(false)
      root.current?.querySelector('.notifyBell')?.focus()
    }
    document.addEventListener('pointerdown', onPress)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onPress)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const toggle = () => {
    // Opening reads the list again, so what is shown is current even if a push was missed while the socket was down.
    if (!open) dispatch(fetchNotifications())
    setOpen((value) => !value)
    setShowAll(false)
  }

  /**
   * Opens the exact conversation of a notification in the Inbox, then marks the notification read. If the conversation can no
   * longer be opened (handed to someone else, deleted) the person stays where they are and is told so.
   */
  const openNotification = async (item) => {
    setOpening(item.id)
    try {
      const conversation = await dispatch(fetchConversationById(item.conversationId)).unwrap()
      // A filter that hides it would leave nothing highlighted: show everything if it is not among the loaded conversations.
      const loaded = store.getState().conversation.conversations.some((entry) => entry.id === conversation.id)
      if (!loaded) {
        dispatch(setStatusFilter('all'))
        dispatch(setAssigneeTab('all'))
      }
      dispatch(pinConversation(conversation))
      dispatch(setActiveConversation(conversation.id))
      navigate(inboxFor(user))
      setOpen(false)
      dispatch(markReadLocal(item.id))
      dispatch(markNotificationRead(item.id))
    } catch {
      errorToast(t('notifications.unavailable'))
    } finally {
      setOpening('')
    }
  }

  /** Marks one notification read from its check button: shown read at once, the server's answer sets the exact count. */
  const readOne = (id) => {
    dispatch(markReadLocal(id))
    dispatch(markNotificationRead(id))
  }

  const shown = showAll ? items : items.slice(0, RECENT)
  const badge = unreadCount > 99 ? '99+' : String(unreadCount)

  return (
    <div className="notify" ref={root}>
      <button
        type="button"
        className="notifyBell"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={unreadCount > 0 ? t('notifications.bellUnread', { count: unreadCount }) : t('notifications.bell')}
        title={t('notifications.title')}
        onClick={toggle}
      >
        <Bell size={18} aria-hidden="true" />
        {unreadCount > 0 && <span className="notifyBadge">{badge}</span>}
      </button>

      {open && (
        <div className="notifyPop" role="dialog" aria-label={t('notifications.title')}>
          <div className="notifyHead">
            <strong>{t('notifications.title')}</strong>
            {unreadCount > 0 && <span className="notifyUnread">{t('notifications.unread', { count: unreadCount > 99 ? '99+' : unreadCount })}</span>}
            <Link to={`${profileFor(user)}?section=notifications`} className="notifySettings" title={t('notifications.settings')} aria-label={t('notifications.settings')} onClick={() => setOpen(false)}>
              <Settings size={15} aria-hidden="true" />
            </Link>
          </div>

          <div className={showAll ? 'notifyBody isAll' : 'notifyBody'}>
            {status === 'loading' || (status === 'idle' && !items.length) ? (
              <div className="notifySkeletons" role="status" aria-label={t('notifications.loading')}>
                {[0, 1, 2].map((n) => (
                  <span key={n} className="notifySkeleton" />
                ))}
              </div>
            ) : status === 'failed' ? (
              <div className="notifyState" role="alert">
                <CircleAlert size={20} aria-hidden="true" />
                <span>{t('notifications.loadFailed')}</span>
                <button type="button" className="btn btnOutline btnSm" onClick={() => dispatch(fetchNotifications())}>
                  {t('common.tryAgain')}
                </button>
              </div>
            ) : items.length === 0 ? (
              <div className="notifyState">
                <Bell size={20} aria-hidden="true" />
                <strong>{t('notifications.emptyTitle')}</strong>
                <span>{t('notifications.emptyHint')}</span>
              </div>
            ) : (
              <>
                {unreadCount === 0 && <p className="notifyCaughtUp">{t('notifications.noUnread')}</p>}
                <ul className="notifyList">
                  {shown.map((item) => {
                    const Icon = TYPE_ICON[item.type] ?? Bell
                    return (
                      <li key={item.id} className={item.isRead ? 'notifyItem' : 'notifyItem isUnread'}>
                        <button type="button" className="notifyMain" disabled={opening === item.id} onClick={() => openNotification(item)}>
                          <span className="notifyIcon" aria-hidden="true">
                            <Icon size={16} />
                          </span>
                          <span className="notifyText">
                            <strong>{item.title}</strong>
                            <span className="notifyMessage">{item.message}</span>
                            <span className="notifyMeta">
                              {[item.senderName, item.inbox, relativeTime(item.createdAt)].filter(Boolean).join(' · ')}
                              {item.count > 1 && <em>{t('notifications.more', { count: item.count })}</em>}
                            </span>
                          </span>
                        </button>
                        {!item.isRead && (
                          <button
                            type="button"
                            className="notifyRead"
                            title={t('notifications.markRead')}
                            aria-label={t('notifications.markRead')}
                            onClick={() => readOne(item.id)}
                          >
                            <Check size={14} aria-hidden="true" />
                          </button>
                        )}
                      </li>
                    )
                  })}
                </ul>
                {showAll && hasMore && (
                  <button type="button" className="btn btnOutline btnSm notifyMore" disabled={loadingMore} onClick={() => dispatch(fetchNotifications({ append: true }))}>
                    {loadingMore ? t('common.loading') : t('notifications.loadMore')}
                  </button>
                )}
              </>
            )}
          </div>

          <div className="notifyFoot">
            <button type="button" className="btn btnOutline btnSm" disabled={unreadCount === 0} onClick={() => dispatch(markAllNotificationsRead())}>
              {t('notifications.markAll')}
            </button>
            <button type="button" className="btn btnPrimary btnSm" disabled={items.length <= RECENT && !hasMore && !showAll} onClick={() => setShowAll((value) => !value)}>
              {showAll ? t('notifications.showRecent') : t('notifications.viewAll')}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
