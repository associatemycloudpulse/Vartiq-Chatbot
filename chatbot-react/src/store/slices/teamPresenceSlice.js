// Live team presence — `store.teamPresence`: for each agent the availability they chose and what the team sees
// (`presence`: 'offline' while they have no live inbox connection). Filled by the server's `team:presence` push, which is
// always the whole team, so a missed push is corrected by the next one. Not persisted; reset on logout.
// Imported by: store/rootReducer.js, layouts/AdminLayout.jsx (socket push), components/admin/AvailabilitySwitch.jsx,
// pages/admin/team/PresenceBadge.jsx.
import { createSlice } from '@reduxjs/toolkit'

// Agent id -> { availability, presence, open, limit }: what they chose, what the team sees, their open conversations and the most
// they may hold. Used in: this file (initialState).
export const teamPresenceInitialState = { byId: {} }

/**
 * Team presence slice. Used in: store/rootReducer.js.
 */
const TeamPresenceSlice = createSlice({
  name: 'teamPresence',
  initialState: teamPresenceInitialState,
  reducers: {
    // Replaces everything with the pushed snapshot { members: [{ id, availability, presence, open, limit }] }.
    // Used in: layouts/AdminLayout.jsx (socket 'team:presence').
    setTeamPresence: (state, action) => {
      const members = action.payload?.members ?? []
      state.byId = Object.fromEntries(members.map(({ id, availability, presence, open, limit }) => [id, { availability, presence, open, limit }]))
    },
  },
})

export const { setTeamPresence } = TeamPresenceSlice.actions

/**
 * What the team sees for one agent: 'online' | 'busy' | 'offline', or null before the first push arrives.
 * Used in: pages/admin/team/PresenceBadge.jsx.
 */
export const selectPresenceOf = (id) => (state) => state.teamPresence.byId[id]?.presence ?? null

/**
 * The availability one agent chose ('online' | 'busy' | 'offline'), or null before the first push arrives.
 * Used in: components/admin/AvailabilitySwitch.jsx.
 */
export const selectAvailabilityOf = (id) => (state) => state.teamPresence.byId[id]?.availability ?? null

export default TeamPresenceSlice.reducer
