module.exports = {
  apps: [
    {
      name: 'chatbot-server',
      script: './app.js',
      watch: false,
      // Exactly one process. The timers and caches live in memory, so a second process would double-close
      // conversations (README, "One process"). Do not set instances > 1 or exec_mode: 'cluster'.
      instances: 1,
      exec_mode: 'fork',
      env: {
        NODE_ENV: 'development',
      },
      env_production: {
        NODE_ENV: 'production',
      },
    },
    // Background jobs (campaign sends, emails) in their own process. Only with REDIS_URL set, and then also set
    // QUEUE_WORKERS_IN_API=false for the API above. Several instances may run; each job is safe to run twice.
    // Start it with: pm2 start ecosystem.config.cjs --only chatbot-worker
    {
      name: 'chatbot-worker',
      script: './worker.js',
      watch: false,
      instances: 1,
      exec_mode: 'fork',
      // Let running jobs finish on restart (worker.js waits up to 30 s).
      kill_timeout: 35 * 1000,
      env: {
        NODE_ENV: 'development',
      },
      env_production: {
        NODE_ENV: 'production',
      },
    },
  ],
}
