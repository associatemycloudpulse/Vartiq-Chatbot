// API base URL config read from the Vite env (VITE_API_BASE_URL).
// Imported by: services/axiosInstance.js and services/socket.js.

// Used when VITE_API_BASE_URL is not set: the deployed chatbot-server for a production build (vite build),
// the local chatbot-server for the dev server (vite).
const DEFAULT_BASE_URL = import.meta.env.PROD
  ? 'https://chatbot-servere.onrender.com/v1'
  : 'http://localhost:5000/v1'

// Backend base URL. Used in: services/axiosInstance.js (axios baseURL) and services/socket.js (Socket.IO origin).
export const BASE_URL = import.meta.env.VITE_API_BASE_URL || DEFAULT_BASE_URL
