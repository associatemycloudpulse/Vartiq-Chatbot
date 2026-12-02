// Left column of the inbox: status filter, search box, tag / urgency / ad filters and sort, Mine/Unassigned/All tabs
// and the list of conversations (with an urgency badge on urgent ones, an "Ad: <title>" badge on ones from a Meta ad, a
// "Snoozed until ..." badge and an SLA badge when a reply or resolution is due soon or overdue).
// Styled by ./conversations.css (.inbox-list, .inbox-item, .inbox-tabs, .inbox-filters ...).
// Rendered by pages/admin/inbox/Conversations.jsx.
import { useEffect, useState } from 'react'
import { AlarmClock, Flag, Inbox, Megaphone, Search, SlidersHorizontal, Timer, UserRound } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useDispatch, useSelector } from 'react-redux'
import Avatar from 'components/shared/Avatar/Avatar'
import ChannelIcon from 'components/shared/ChannelIcon/ChannelIcon'
import { timeAgo } from 'helpers/formatTime'
import { slaBadge } from 'helpers/sla'
import { useLatestRequest } from 'helpers/asyncAction'
import { snoozeLabel } from 'helpers/snooze'
import {
  conversationInitialState,
  selectKnownAds,
  selectKnownTags,
  selectListKey,
  selectSla,
  selectTabCounts,
  selectVisibleConversations,
  setAdFilter,
  setAssigneeTab,
  setConversationSearch,
  setPriorityFilter,
  setSortBy,
  setStatusFilter,
  setTagFilter,
} from 'store/slices/conversationSlice'
import { fetchConversations } from 'store/thunks/conversationThunk'
import { PRIORITIES } from 'utils/constants/constants'

// Wait after the last change of a filter or the search text before asking the server. Used in: this file (reload effect).
const RELOAD_DELAY_MS = 250

// Urgency id -> { label (translation key), badge } for the row badge. Used in: this file (conversation rows).
const PRIORITY_BY_ID = Object.fromEntries(PRIORITIES.map((priority) => [priority.id, priority]))

// Assignee tabs; the label is `inbox.tabs.<id>` in locales/en.json. Used in: this file (tab bar).
const TABS = ['all', 'unassigned', 'mine']

// Status filter options; the label is `status.<id>` in locales/en.json. Used in: this file (status <select>).
const STATUSES = ['open', 'pending', 'snoozed', 'resolved', 'all']

/**
 * Name of a Meta ad for badges and the ad filter: its title, else its id.
 * Used in: this file (ad filter options, "Ad: <title>" badge).
 */
const adName = ({ adId, adTitle }) => adTitle || `#${adId}`

/**
 * Returns the label shown before the last-message preview ("Auto-reply: ", "Note: ", "You: " or nothing for the contact).
 * Used in: this file (preview line of each conversation item).
 */
function previewPrefix(t, message) {
  if (message.sender === 'bot') return t('inbox.prefixBot')
  if (message.sender === 'agent') return message.isPrivate ? t('inbox.prefixNote') : t('inbox.prefixYou')
  return ''
}

/**
 * Conversation list. `activeId` highlights the open item; `onSelect(conversation)` opens one.
 * A change of status / tab / tag / urgency / sort / search text loads the matching first page from the server;
 * "Load more" adds the next page.
 * Used in: pages/admin/inbox/Conversations.jsx.
 */
export default function ConversationList({ activeId, onSelect }) {
  const { t } = useTranslation()
  const dispatch = useDispatch()
  // Current tab, filters, sort and search text (store/slices/conversationSlice.js).
  const { assigneeTab, statusFilter, search, tagFilter, adFilter, priorityFilter, sortBy } = useSelector((store) => store.conversation)
  // Every tag used in the inbox (options for the tag filter).
  const knownTags = useSelector(selectKnownTags)
  // Every Meta ad that brought customers in (options for the ad filter).
  const knownAds = useSelector(selectKnownAds)
  // SLA targets from the overview (null until loaded), and a clock that ticks so the due times stay fresh.
  const sla = useSelector(selectSla)
  const [now, setNow] = useState(() => Date.now())
  // The clock only matters for SLA badges, so it does not tick (and re-render the list) while the SLA is off.
  const slaOn = Boolean(sla?.enabled)
  useEffect(() => {
    if (!slaOn) return undefined
    const timer = setInterval(() => setNow(Date.now()), 30000)
    return () => clearInterval(timer)
  }, [slaOn])
  // Conversations after status/search/tab filters, newest first (selectVisibleConversations).
  const conversations = useSelector(selectVisibleConversations)
  // Item counts for each assignee tab (selectTabCounts).
  const counts = useSelector(selectTabCounts)
  // Paging: another page is waiting / is loading, the load state of the list, and which filters the loaded list is for.
  const { hasMore, loadingMore, status, listKey } = useSelector((store) => store.conversation)
  const filterKey = useSelector(selectListKey)
  // Filter reloads go through one request at a time: a newer filter cancels the reload still on its way. Leaving the
  // page does not cancel it, because the store keeps the list for the sidebar and dashboard.
  const reload = useLatestRequest({ abortOnUnmount: false })
  // The status / tag / urgency / sort / ad filters sit in a panel that the filter button opens. The button shows a dot while
  // any of them differs from its starting value, so a narrowed list is never a surprise.
  const [filtersOpen, setFiltersOpen] = useState(false)
  const filtersChanged =
    statusFilter !== conversationInitialState.statusFilter ||
    tagFilter !== conversationInitialState.tagFilter ||
    adFilter !== conversationInitialState.adFilter ||
    priorityFilter !== conversationInitialState.priorityFilter ||
    sortBy !== conversationInitialState.sortBy

  // The server filters, searches and pages the list, so a changed filter loads the list again. The very first load
  // (status 'idle') is done by layouts/AdminLayout.jsx.
  useEffect(() => {
    if (status === 'idle' || filterKey === listKey) return undefined
    const timer = setTimeout(() => reload(fetchConversations()), RELOAD_DELAY_MS)
    return () => clearTimeout(timer)
  }, [reload, filterKey, listKey, status])

  return (
    <section className="inbox-list" aria-label={t('inbox.listLabel')}>
      {/* Section: title with the live note, and the filter / refresh buttons */}
      <div className="inbox-list-head">
        <div className="inbox-list-title">
          <h1>{t('inbox.title')}</h1>
          <span className="inbox-live">
            <i aria-hidden="true" /> {t('inbox.live')}
          </span>
        </div>
        <div className="inbox-list-tools">
          <button
            type="button"
            className={filtersOpen ? 'icon-btn inbox-tool is-open' : 'icon-btn inbox-tool'}
            title={t('inbox.filters')}
            aria-label={t('inbox.filters')}
            aria-expanded={filtersOpen}
            onClick={() => setFiltersOpen((open) => !open)}
          >
            <SlidersHorizontal size={16} />
            {filtersChanged && <i className="inbox-tool-dot" aria-hidden="true" />}
          </button>
        </div>
      </div>

      {/* Section: search box (setConversationSearch reducer) */}
      <div className="inbox-search input-icon">
        <Search />
        <input
          className="input"
          value={search}
          onChange={(event) => dispatch(setConversationSearch(event.target.value))}
          placeholder={t('inbox.searchPlaceholder')}
          aria-label={t('inbox.searchLabel')}
        />
      </div>

      {/* Section: status, tag and urgency filters, sort order and ad filter (opened by the filter button) */}
      {filtersOpen && (
      <div className="inbox-filters">
        <select
          className="select inbox-filter-status"
          value={statusFilter}
          onChange={(event) => dispatch(setStatusFilter(event.target.value))}
          aria-label={t('inbox.filterStatus')}
        >
          {STATUSES.map((status) => (
            <option key={status} value={status}>
              {t(`status.${status}`)}
            </option>
          ))}
        </select>
        <select className="select" value={tagFilter} onChange={(event) => dispatch(setTagFilter(event.target.value))} aria-label={t('inbox.filterTag')}>
          <option value="">{t('inbox.allTags')}</option>
          {knownTags.map((tag) => (
            <option key={tag} value={tag}>
              #{tag}
            </option>
          ))}
        </select>
        <select
          className="select"
          value={priorityFilter}
          onChange={(event) => dispatch(setPriorityFilter(event.target.value))}
          aria-label={t('inbox.filterUrgency')}
        >
          <option value="all">{t('inbox.urgencyFilter')}</option>
          {PRIORITIES.map((priority) => (
            <option key={priority.id} value={priority.id}>
              {t(priority.label)}
            </option>
          ))}
        </select>
        <select className="select" value={sortBy} onChange={(event) => dispatch(setSortBy(event.target.value))} aria-label={t('inbox.sort')}>
          <option value="recent">{t('inbox.newest')}</option>
          <option value="urgency">{t('inbox.mostUrgent')}</option>
        </select>
        {(knownAds.length > 0 || adFilter) && (
          <select
            className="select inbox-filter-ad"
            value={adFilter}
            onChange={(event) => dispatch(setAdFilter(event.target.value))}
            aria-label={t('inbox.filterAd')}
          >
            <option value="">{t('inbox.allAds')}</option>
            {knownAds.map((ad) => (
              <option key={ad.adId} value={ad.adId}>
                {t('inbox.ad', { name: adName(ad) })}
              </option>
            ))}
            {adFilter && !knownAds.some((ad) => ad.adId === adFilter) && (
              <option value={adFilter}>{t('inbox.ad', { name: `#${adFilter}` })}</option>
            )}
          </select>
        )}
      </div>
      )}

      {/* Section: Mine / Unassigned / All tabs (setAssigneeTab reducer) */}
      <div className="tabs inbox-tabs" role="tablist">
        {TABS.map((tab) => (
          <button
            key={tab}
            type="button"
            role="tab"
            aria-selected={assigneeTab === tab}
            className={assigneeTab === tab ? 'is-active' : ''}
            onClick={() => dispatch(setAssigneeTab(tab))}
          >
            {t(`inbox.tabs.${tab}`)} <span className="inbox-tab-count">{counts[tab]}</span>
          </button>
        ))}
      </div>

      {/* Section: conversation items (click calls onSelect -> Conversations.jsx openConversation) */}
      <div className="inbox-items">
        {conversations.length === 0 ? (
          <div className="empty-state">
            <Inbox />
            <strong>{t('inbox.emptyTitle')}</strong>
            <span className="text-sm">{t('inbox.emptyText')}</span>
          </div>
        ) : (
          conversations.map((conversation) => {
            const last = conversation.lastMessage
            const priority = PRIORITY_BY_ID[conversation.priority]
            const late = slaBadge(conversation, sla, now)
            const snoozed = conversation.status === 'snoozed'
            return (
              <button
                key={conversation.id}
                type="button"
                className={conversation.id === activeId ? 'inbox-item is-active' : 'inbox-item'}
                onClick={() => onSelect(conversation)}
              >
                {/* The channel (WhatsApp, Email ...) is a small badge on the avatar; its name is the badge's label. */}
                <span className="inbox-item-avatar">
                  <Avatar name={conversation.contact.name} />
                  <span className="inbox-item-channel">
                    <ChannelIcon inbox={conversation.inbox} size={10} />
                  </span>
                </span>
                <div className="inbox-item-body">
                  <div className="inbox-item-top">
                    <strong>
                      {conversation.contact.name}
                      {priority && priority.id !== 'none' && (
                        <span className={`badge ${priority.badge} inbox-item-priority`}>
                          <Flag size={10} /> {t(priority.label)}
                        </span>
                      )}
                    </strong>
                    <span className="inbox-item-time">{timeAgo(last?.createdAt ?? conversation.lastMessageAt)}</span>
                  </div>
                  <div className="inbox-item-line">
                    <p>
                      {last && previewPrefix(t, last)}
                      {last?.text}
                    </p>
                    {conversation.unread > 0 && <span className="inbox-unread">{conversation.unread}</span>}
                  </div>
                  {(snoozed || late) && (
                    <div className="inbox-item-flags">
                      {snoozed && (
                        <span className="badge inbox-item-flag">
                          <AlarmClock size={10} /> {t('status.snoozed')} {conversation.snoozedUntil ? snoozeLabel(conversation.snoozedUntil) : ''}
                        </span>
                      )}
                      {late && (
                        <span className={late.tone === 'breached' ? 'badge badge-red inbox-item-flag' : 'badge badge-amber inbox-item-flag'}>
                          <Timer size={10} /> {late.label}
                        </span>
                      )}
                    </div>
                  )}
                  {conversation.adReferral?.adId && (
                    <span className="badge badge-violet inbox-item-ad" title={t('inbox.ad', { name: adName(conversation.adReferral) })}>
                      <Megaphone size={10} /> {t('inbox.ad', { name: adName(conversation.adReferral) })}
                    </span>
                  )}
                  <div className="inbox-item-labels">
                    <span className={conversation.assignee ? 'badge inbox-item-assignee' : 'badge badge-amber inbox-item-assignee'}>
                      <UserRound size={10} />{' '}
                      {conversation.assignee === 'me' ? t('common.you') : (conversation.assignee ?? t('inbox.tabs.unassigned'))}
                    </span>
                    {conversation.labels.map((label) => (
                      <span key={label} className="badge tag-dot">
                        #{label}
                      </span>
                    ))}
                  </div>
                </div>
              </button>
            )
          })
        )}
        {hasMore && (
          <button
            type="button"
            className="btn btn-outline btn-sm inbox-load-more"
            disabled={loadingMore}
            onClick={() => dispatch(fetchConversations({ append: true }))}
          >
            {loadingMore ? t('common.loading') : t('inbox.loadMore')}
          </button>
        )}
      </div>
    </section>
  )
}
