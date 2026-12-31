# What Loose Ends can do

Status as of 28 December 2026.

- **Live:** done for real on the Sprite, through the real connectors.
- **Tested:** passes the automated tests, but has not run on the Sprite yet.
- **Not live yet:** the code is written, but a setup step is still missing.

## 1. Hear promises

| What | Status |
|---|---|
| Finds what *you* promised in a sentence or a pasted chat. Ignores other people's promises, vague wishes and things already done. Up to 8 promises per message. | Tested |
| In a chat, tells your lines from other people's by the name you give it | Tested |
| Turns "by Friday", "tomorrow at 9am", "3rd Jan" into a due time in your own time zone. With no time given, it picks one and says so. | Tested |
| Drops any promise the model can't back with an exact quote from your text | Tested |
| Skips a promise that is already on the sweater | Tested |
| Works without a model, by pattern matching. It is much weaker: 7 of 16 test promises found. | Tested |
| Voice input: speak a promise and Deepgram turns it into text | Deepgram attached; voice input needs the public page to try |

## 2. Wear them

Each promise becomes one knitted band on an ugly sweater, with its name and a little picture knitted in.

| What | Status |
|---|---|
| A band starts to fray a day before its deadline, then unravels letter by letter over the next 3 days. The loose yarn falls to the floor. | Tested |
| **Kept it:** the band lights up | Tested |
| **Move it:** a darning patch stays on the band for good | Tested |
| **Let it go:** the band unravels and disappears after 2 days | Tested |
| **Not a promise:** removes it without a trace | Tested |
| Stitches that come loose fall off and pile up on the floor. Moths find any band more than a day late and eat it. The sweater winces when a band unravels, and throws confetti when one is kept. | Tested |
| Plays a detuned, sagging Jingle Bells when something unravels and a kazoo fanfare when it's kept. Silent until the first click; **Sound on/off** is remembered | Tested |
| Googly eyes follow the cursor. Motion turns off for people who ask their system for reduced motion. | Tested |
| Speaks its lines, with Deepgram's voice or the browser's | Live (Deepgram made speech on the Sprite) |

## 3. Do the work

**Do it for me** turns a promise into the finished thing.

| What | Status |
|---|---|
| Chooses what to make: slides, a document, a spreadsheet, or a message | Live |
| **Slides (.pptx):** cover plus content slides, with big-number, side-by-side and bullet layouts, speaker notes, and a closing next-step slide. Every slide is measured so no text spills over. | Live (layouts tested; the first live deck used them) |
| **Documents (.docx):** summary first, headings that make a point, tables for schedules and costs, next steps with who and when | Live |
| **Spreadsheets (.xlsx):** real formulas, a total row and a per-person split. Guessed amounts are in orange and listed for you to check. | Live (the per-person split worked live) |
| Uses figures, prices and examples for where you live, worked out from your time zone | Tested |
| Proposes sensible defaults marked "(suggested)" instead of leaving blanks. Leaves a yellow gap only for what only you can know. | Live |
| Never invents links or email addresses. A note to a person never contains an amount you didn't give. | Tested |
| **Checks its own work:** reopens every file, counts slides, checks text fits, recomputes every total. Retries once with the reason, then falls back to a message and says why. | Live |
| **Second draft:** rereads the work as the recipient would and rewrites the weak parts. Skipped when the first draft took over 75 seconds. | Tested (skipped live, because the free model was slow) |
| If a promise goes late, writes an honest apology note and keeps the file you already have | Tested |
| Files finished work in a `Loose Ends` folder in your Box | Live |

## 4. Fill gaps from your own files

| What | Status |
|---|---|
| Reads one Box folder, `Loose Ends Library`. The Box connector itself can reach your whole Box account, so this limit is kept by the app, not by Box: use a Box account made for this | Live |
| Reads .txt, .md, .csv, .docx, .xlsx, .pptx and PDFs with real text: up to 60 files, 8 MB each. Only fetches a file again when it changes. | Live (txt and md); other types tested |
| Searches by exact words, and by meaning with Pinecone. The two rankings are merged. | Live |
| Shows the relevant passages to the model before it plans | Live (hotel name and dates came from the Box file) |
| Looks up each remaining gap separately. Accepts an answer only if the quote is really in the file and the value is really in the quote. | Tested |
| Shows every filled fact with its file and the exact quote, under **Found in your files**. Dates, names and amounts the work took from a file are quoted too, even when the model did not say so | Tested |

## 4b. Fill gaps from the web

| What | Status |
|---|---|
| When your files don't have a public fact a deck, document or budget needs (a train fare, hotel rate, entry fee), it searches the web with Tavily in your country | Tested |
| Same rule as files: a value is kept only if the page's text contains the quote and the quote contains the value. Shown with the page's link under **Found on the web** | Tested |
| Never used for messages to people, or for anything about your own plans. At most 6 lookups per piece of work and 60 searches a day | Tested |

## 5. Work on its own

| What | Status |
|---|---|
| Every 25 minutes while awake, does the work for anything due within a day, and writes the late note for anything that just went late | Tested |
| An hourly scheduled wake, so this happens while you are away. Each wake runs `scripts/tick.js`, which does the due work one promise at a time and lets the Sprite sleep again. | Live |
| Remembers your track record ("You dropped the last one for Priya") from similar past promises | Live |
| Shows every step as a knitted row while it works, including attempts it threw away, and keeps them under **How I did this** | Live (steps printed by try-files) |

## 5b. Its own inbox (AgentMail)

| What | Status |
|---|---|
| Gets its own email address on first start (shown on the care label) | Live |
| Forward it a thread from your own address and it knits in your promises, starts the work at once, and emails you the finished draft with the file attached | Live |
| Reads mail only from the address you save on the page. Mail from anyone else is labelled `ignored` and never shown to the model | Tested |
| Reply to the draft email with `done`, `drop`, `move to Friday 5pm` or `send it to name@example.com` | Tested |
| Sends work on only to an address you typed in your own reply, copies you, and refuses while any gap is still blank | Tested |
| AgentMail pings the Sprite when mail arrives, which wakes it. The ping is not trusted; it only makes the sweater check its inbox | Live (add the webhook by hand in the AgentMail console; the connector does not allow it) |
| Holds the Sprite awake until the work is finished, then lets it sleep. Each promise's timeline says when it slept and what woke it | Live |
| **Notion:** a board of your promises with status, due date, the work and what it still needs | Live |
| **Pushover:** an alert when work is finished, when a deadline is two hours away and when a promise goes late. Silent at night | Live (finished work); the other two tested |
| **GitHub:** a promise about your own repository becomes a draft pull request that edits documentation only, on repositories the owner listed. It never merges. A merge marks the promise kept | Live ([the first one](https://github.com/HUNT-001/loose-ends/pull/1)); the merge step tested |

## 5c. It learns how you slip

- Counts your settled promises: overall, per person, per due weekday. No model involved, and nothing is said until a group has at least three.
- A promise like the ones you usually miss is flagged, and the work starts two days ahead instead of one.
- Visitors see this with made-up history, labelled as made up.

## 5d. Morning voice note

- Once a day, on the first wake between 8am and noon your time, it writes what is coming loose, has Deepgram speak it, and emails the mp3 to you only.
- **Send me the morning note now** sends one straight away. Without Deepgram it arrives as text.
- It depends on the Sprite being woken in the morning (the hourly schedule).

## 6. From other AI agents (MCP)

| What | Status |
|---|---|
| An MCP server at `/mcp`: list, read, add and settle promises, start the work, and search your files | Live (Claude Code listed, added and did the work on the Sprite) |
| Only the owner key gets in. Long work returns at once and is checked on later, so no client times out | Live |
| Each promise keeps its own timeline: when it was heard, worked on, filed, moved or kept | Tested |

## 7. Judges and visitors

| What | Status |
|---|---|
| Each visitor gets a private sample sweater, 3 made-up files to search, and a **Skip a day** button to watch time pass | Tested |
| Visitors never reach your promises, files, Box or Pinecone | Tested |
| Limits per visitor: 14 model or voice calls, 3 files of 1 MB, 30 promises, gone after 3 hours. Limit for all visitors together: 400 calls a day. | Tested |
| You sign in with an owner key, made on first start | Tested |
| A public web address | Live |

**Watch it work.** The owner can pin one finished piece of work with **Show this to visitors**. Visitors replay how it was done: what was heard, each step with its real timing, the quotes, the gaps and the file. Email addresses and Box links are removed, but names and quoted text are public, so pick a made-up example.

## 8. Safety

- No API key is stored anywhere on the Sprite. Every outside call goes through Sprites connectors, and a test checks that no request carries a key.
- Text from chats, files and the model is treated as data. The model sends only data, and the code builds every file. Nothing the model writes is run.
- Wrong owner keys are rate-limited, cookies are HttpOnly, the page has a strict Content Security Policy, and changes must come from the page itself.

## 9. Checking it yourself

| Command (inside the Sprite) | What it does |
|---|---|
| `npm test` | 29 automated tests, against a fake gateway |
| `npm run doctor` | Calls each connector for real and says what is wrong |
| `npm run try-files` | Makes a deck, a document and a spreadsheet with the real model, files them in Box, and prints what is inside each |
| `npm run score` | Marks it on 25 hand-labelled messages and 10 gaps (about 30 model requests) |

## Known limits

- On free models each file takes from 40 seconds to over 3 minutes, and some calls time out. Free models allow 50 requests a day in total, shared with visitors.
- Pinecone is attached, but not yet working through the gateway.
- Not yet live: the always-on service, the public URL and the hourly wake.
