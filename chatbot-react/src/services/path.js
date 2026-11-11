// API base URL config read from the Vite env (VITE_API_BASE_URL).
// Imported by: services/axiosInstance.js and services/socket.js.

// Backend base URL; defaults to the local chatbot-server. Used in: services/axiosInstance.js (axios baseURL)
// and services/socket.js (Socket.IO origin).
export const BASE_URL = import.meta.env.VITE_API_BASE_URL || 'http://localhost:5000/v1'
