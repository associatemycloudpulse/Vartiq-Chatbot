// Customer inbox preview: sample conversations on the left and the open one on the right. The reply box is shown locked: a demo
// account can look at how the inbox works but cannot send anything. All data is sample data from /v1/customer/inbox.
// Styled by layouts/customerLayout.css (.customer-*). Rendered by routes/index.jsx at urls.customerInbox.
import { useEffect, useState } from 'react'
import { Lock } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router-dom'
import Avatar from 'components/shared/Avatar/Avatar'
import { fetchCustomerInbox, fetchCustomerThread } from 'store/thunks/customerThunk'
import CustomerState from './CustomerState'
import useCustomerData from './useCustomerData'

/**
 * Time as "10:42". Used in: this file (message times).
 */
const clock = (at) => new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })

/**
 * The inbox preview. Takes no props; "?open=demo-2" opens that sample conversation first.
 * Used in: routes/index.jsx.
 */
export default function CustomerInbox() {
  const { t } = useTranslation()
  const [params, setParams] = useSearchParams()
  const list = useCustomerData(fetchCustomerInbox, undefined)
  const [openId, setOpenId] = useState(params.get('open'))
  // Once the list is here and nothing is open yet, the first conversation opens.
  useEffect(() => {
    if (!openId && list.data?.length) setOpenId(list.data[0].id)
  }, [openId, list.data])
  const thread = useCustomerData(fetchCustomerThread, openId)

  if (!list.data) return <CustomerState error={list.error} onRetry={list.reload} />

  /**
   * Opens a sample conversation and keeps it in the address, so a reload lands on the same one.
   * Used in: this file (list buttons).
   */
  const open = (id) => {
    setOpenId(id)
    setParams({ open: id }, { replace: true })
  }

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1>{t('customer.nav.inbox')}</h1>
          <p>{t('customer.inboxIntro')}</p>
        </div>
      </div>
      <div className="customer-inbox">
        <section className="dash-card" aria-label={t('customer.nav.inbox')}>
          <ul className="customer-list">
            {list.data.map((conversation) => (
              <li key={conversation.id}>
                <button type="button" className={conversation.id === openId ? 'is-active' : ''} onClick={() => open(conversation.id)}>
                  <strong>{conversation.name}</strong>
                  <span>{conversation.lastMessage}</span>
                  <span>
                    {conversation.inbox} · {t(`customer.convStatus.${conversation.status}`)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>

        <section className="dash-card" aria-live="polite">
          {!thread.data || thread.data.id !== openId ? (
            <CustomerState error={thread.error} onRetry={thread.reload} />
          ) : (
            <>
              <div className="dash-card-head">
                <h2>
                  <Avatar name={thread.data.name} size="sm" /> {thread.data.name}
                </h2>
                <span>
                  {thread.data.company} · {thread.data.inbox}
                </span>
              </div>
              <div className="customer-thread">
                {thread.data.messages.map((message) => (
                  <div key={message.id} className={`customer-msg${message.from === 'agent' ? ' is-agent' : ''}`}>
                    <p>{message.text}</p>
                    <small className="muted">{clock(message.at)}</small>
                  </div>
                ))}
              </div>
              <div className="customer-composer">
                <Lock size={15} aria-hidden="true" /> {t('customer.composerLocked')}
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  )
}
