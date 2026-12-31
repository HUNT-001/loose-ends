// Run inside the Sprite: npm run voiceover
// The sweater narrates its own demo video, in its own Deepgram voice, and
// emails the owner one zip with a numbered clip for each scene.
import JSZip from 'jszip';
import { speak } from '../lib/partners.js';
import { inbox, owners, sendOwner } from '../lib/mail.js';
import { load } from '../lib/store.js';

const LINES = {
  hook: "Hi. I'm an ugly Christmas sweater. Every row on me is a promise. That hole? That's Grandma.",
  tell: 'Tell me what you promised, and I knit it in.',
  work: 'Then I do the work. I read your files, plan the budget, build the spreadsheet, then open it again and check the totals.',
  proof: 'Real prices come with the quote. Guesses are orange. What only you know, I leave blank.',
  learn: 'I learn which promises you miss, and I start those early.',
  skip: 'Ignore me for a day or two, and I come apart.',
  kept: 'Keep your word, and I light up.',
  inbox: "I have my own inbox, too. This one is a real recording. One email goes in. About a minute later, your phone buzzes, the finished budget is back, and nobody pressed a button.",
  sprite: 'I live on a Fly dot I O Sprite. I sleep, I wake every hour, and I reach nine services through connectors, so there are no keys on me.',
  end: 'Now go, and call your grandma.',
};
const s = load();
if (!owners(s).length) { console.error('Save your email on the sweater page first.'); process.exit(1); }
const zip = new JSZip();
let n = 0;
for (const [id, text] of Object.entries(LINES)) {
  const mp3 = await speak(text);
  zip.file(`${String(++n).padStart(2, '0')}-${id}.mp3`, mp3);
  console.log(`   ${id}: ${mp3.length} bytes`);
}
await inbox(s);
const content = (await zip.generateAsync({ type: 'nodebuffer' })).toString('base64');
await sendOwner(s, { subject: 'My demo voice', text: 'Ten clips, one for each scene of the video.', attachments: [{ filename: 'voiceover.zip', content, content_type: 'application/zip' }] });
console.log(`Emailed voiceover.zip to ${owners(s)[0]}`);
