// pm2: `pm2 start ecosystem.config.js` starts the app and the restaurant live-update service together.
// `pm2 save` + `pm2 startup` keep them running after a reboot.
module.exports = {
  apps: [
    {
      name: 'invexa',
      script: 'node_modules/next/dist/bin/next',
      args: 'start -p 3000',
      cwd: __dirname,
      env: { NODE_ENV: 'production', TZ: 'Asia/Karachi' }, // reports count Pakistan days
      max_memory_restart: '1500M',
    },
    {
      // restaurant screens only (kitchen, delivery, riders, waiters). Reads NEXTAUTH_SECRET from .env.
      name: 'invexa-realtime',
      script: 'realtime/server.js',
      cwd: __dirname,
      env: { NODE_ENV: 'production', TZ: 'Asia/Karachi', REALTIME_PORT: '3101', REALTIME_HOST: '127.0.0.1' },
      max_memory_restart: '600M',
    },
  ],
}
