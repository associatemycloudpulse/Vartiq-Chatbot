// Hook that tells a screen whether the live connection is up: 'connected', 'connecting', 'reconnecting', 'offline' or 'idle' (no socket wanted).
// Imported by: components/admin/AdminHeader.jsx (agent socket) and components/chatWidget/ChatWidget.jsx (visitor socket).
import { useSyncExternalStore } from 'react'
import { getConnection, subscribeConnection } from 'services/socket'

/**
 * Connection state of the 'agent' or 'visitor' socket; the component re-renders when it changes.
 */
export const useConnection = (kind) => useSyncExternalStore(subscribeConnection, () => getConnection(kind))
