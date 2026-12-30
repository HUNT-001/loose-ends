// Run inside the Sprite: npm run example
// Does the guide's sample promise once for real and keeps it, so visitors see
// it in seconds. Run it again if you want a better one. The server does this by
// itself once if there is none.
process.env.LOOSE_ENDS_EDIT_IF_UNDER ??= '400'; // nobody is waiting, so always take the second draft
const { rehearse, progress } = await import('../lib/agent.js');
const { SAMPLE } = await import('../lib/example.js');
let last = '';
const timer = setInterval(() => { for (const { line } of progress.values()) if (line !== last) { last = line; console.log(`   ${line}`); } }, 500);
console.log(`> ${SAMPLE}`);
try {
  const { draft } = await rehearse();
  const { columns, rows } = draft.file.preview.table || { columns: draft.file.preview.lines || [], rows: [] };
  console.log(`\nKept: ${draft.file.name}\n   ${[columns, ...rows].map((r) => [].concat(r).join(' | ')).join('\n   ')}\n   ${draft.file.preview.sum || ''}\n   needs you: ${draft.gaps.join('; ') || 'nothing'}\n   ${draft.text.replace(/\n+/g, '\n   ')}`);
} catch (e) { console.error(`Kept nothing: ${e.message}. Try again in a while.`); process.exitCode = 1; }
finally { clearInterval(timer); }
