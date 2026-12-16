// Loads platform settings (Platform → Settings) into memory when the server starts. Saving settings reloads them
// (src/lib/platformSettings.ts saveSettings) — nothing polls the database.
export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return
  // Shops are in Pakistan: a "day" in reports is a Pakistan day, whatever clock the server itself runs on
  // (servers are often left on UTC, which put sales between midnight and 5 am on the previous day).
  // Set TZ in .env / pm2 to use another timezone.
  if (!process.env.TZ) process.env.TZ = 'Asia/Karachi'
  const { loadSettings } = await import('./lib/platformSettings')
  await loadSettings().catch(() => {})
}
