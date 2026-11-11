// Customer (approved demo) dashboard thunks: read-only sample data from /v1/customer/*. There is no write call, and nothing here
// touches the real dashboard's store. Imported by pages/customer/*.
import { pathObj } from 'services/apiPath'
import { apiGet } from 'services/httpServices'
import { createApiThunk } from './createApiThunk'

/**
 * { workspace, demoExpiresAt, tiles, attention, team } for the customer start page.
 * API: GET customer/overview. Used in: pages/customer/CustomerDashboard.jsx.
 */
export const fetchCustomerOverview = createApiThunk('customer/overview', (arg, { signal }) => apiGet(pathObj.CUSTOMER_OVERVIEW, {}, { signal, maxAge: 30 * 1000 }))

/**
 * The sample conversations list. API: GET customer/inbox. Used in: pages/customer/CustomerInbox.jsx.
 */
export const fetchCustomerInbox = createApiThunk('customer/inbox', (arg, { signal }) => apiGet(pathObj.CUSTOMER_INBOX, {}, { signal, maxAge: 30 * 1000 }))

/**
 * One sample conversation with its messages (id such as "demo-1"). API: GET customer/inbox/:id. Used in: pages/customer/CustomerInbox.jsx.
 */
export const fetchCustomerThread = createApiThunk('customer/thread', (id, { signal }) => apiGet(`${pathObj.CUSTOMER_INBOX}/${encodeURIComponent(id)}`, {}, { signal, maxAge: 30 * 1000 }))

/**
 * Sample insights for the last 7 days. API: GET customer/insights. Used in: pages/customer/CustomerInsights.jsx.
 */
export const fetchCustomerInsights = createApiThunk('customer/insights', (arg, { signal }) => apiGet(pathObj.CUSTOMER_INSIGHTS, {}, { signal, maxAge: 30 * 1000 }))
