// Run ONCE, from your laptop (Node 24 or later), never on the Sprite:
//   npm i --no-save @fly/sprites
//   $env:SPRITES_TOKEN = "fm2_..."        PowerShell. The token is from the Fly dashboard, organization settings.
//   node scripts/schedule.js loose-ends Asia/Kolkata
// Every hour the Sprite wakes, runs scripts/tick.js, and sleeps again when it is done.
import { SpritesClient } from '@fly/sprites';

const [name = 'loose-ends', timezone = 'UTC'] = process.argv.slice(2);
if (!process.env.SPRITES_TOKEN) {
  console.error('Set SPRITES_TOKEN first (see the top of this file).');
  process.exit(1);
}
await new SpritesClient(process.env.SPRITES_TOKEN).sprite(name).createAutomation('check-the-wool', {
  when: { type: 'cron', expression: '7 * * * *', timezone },
  action: {
    type: 'exec',
    argv: ['bash', '-lc', 'cd ~sprite/loose-ends && node scripts/tick.js'],
    after: 'sleep_if_woken',
    timeout: 1500,
  },
});
console.log(
  `${name} will wake at 7 minutes past every hour (${timezone}), do what is due, and go back to sleep.`,
);
