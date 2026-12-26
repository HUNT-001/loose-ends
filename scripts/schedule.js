// Run from your laptop, once:  npm i --no-save @fly/sprites
//                              SPRITES_TOKEN=... node scripts/schedule.js loose-ends Asia/Kolkata
// Wakes the Sprite every hour. The server sees time has passed and gets to work.
import { SpritesClient } from '@fly/sprites';
const [name = 'loose-ends', timezone = 'UTC'] = process.argv.slice(2);
await new SpritesClient(process.env.SPRITES_TOKEN).sprite(name)
  .createAutomation('check-the-wool', { when: { type: 'cron', expression: '7 * * * *', timezone } });
console.log(`${name} will wake at seven minutes past every hour (${timezone}).`);
