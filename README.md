# Loose Ends

**An ugly sweater that knits every promise you make, and unravels when you break one.**

![The sweater, with several overdue promises unravelling](screenshot.png)

"I'll send you the slides by Friday." We say these things all day and no to-do app ever hears them. Loose Ends does. Talk to it or paste a chat, and it finds what *you* promised, knits each promise into a sweater as its own band, and gets to work. Miss one and the letters come off stitch by stitch until there is a hole you can see through.

I built it for Fly.io Hack-mas 2026.

## What it does

- **Finds promises** in speech, a sentence or a pasted chat. Only yours, never the other person's. The model has to quote the exact words that prove each one, and if the quote is not in your text the promise is thrown out.
- **Does the work.** Within a day of the deadline it makes the real thing without being asked: a PowerPoint deck, a Word document, an Excel sheet with working totals, or a message. If you are already late it writes the honest note instead. It never sends anything. You do.
- **Edits itself.** After the first draft it reads the work back as the person receiving it would, and rewrites the weak parts. Decks mix big-number, side-by-side and bullet slides, with speaker notes. Budgets total themselves and split the cost per person, with any guessed amount shown in orange.
- **Fills the gaps from your own files.** It searches one Box folder, `Loose Ends Library`, and only fills a gap if it can quote the line the answer came from. Prices and percentages get the same check. The quote and file are shown next to the work. If your files don't say, the gap stays, in yellow.
- **Shows its steps.** Each step is a knitted row: what it read, chose, looked up, built and checked, including the tries it threw away.
- **Remembers your record.** Promise Priya something after dropping the last one and it says so.
- **Looks up public facts.** If your files don't have a fare or a price a budget needs, it searches the web with Tavily and keeps a figure only if it can quote the page, with the link.
- **Has its own inbox.** Forward it a thread from your email. It knits in your promises, does the work and emails you the draft with the file attached. Reply `done`, `drop`, `move to Friday` or `send it to leo@example.com`, and it does that. It reads mail only from you and sends work on only to an address you typed.
- **Wears the truth.** Kept bands light up. Moved deadlines leave a darning patch for good. Broken ones unravel over three days.

Everything it can do today, and what is proven live, is in [CAPABILITIES.md](CAPABILITIES.md).

## Quick start

Node 22 or later.

```sh
npm ci
npm start     # http://localhost:8080
```

Open the page, paste a chat or speak a promise, and watch the sweater knit it in.

To run on a Sprite, see [DEPLOY.md](DEPLOY.md).

- **Learns how you slip.** If you usually miss promises to someone, or ones due on a certain day, it says so and starts early.
- **Morning voice note.** What is coming loose, spoken and emailed to you.
- **Watch it work.** Visitors can replay a real run the owner chose to show.

## How it uses Sprites

| | |
|---|---|
| Persistent disk | The sweater is one file on the Sprite. It is still there after every sleep. |
| Sleep and wake | It costs nothing asleep. An hourly automation wakes it, and so does new mail. It notices time has passed, and it works. While it works it holds the Sprite awake, then lets it sleep. |
| Connectors | Every outside call goes through the gateway. There is no API key in the code, the environment or the disk, and a test checks that. |

| Connector | Job | Without it |
|---|---|---|
| OpenRouter | Finds promises, writes the drafts | Pattern matching and plain templates |
| Deepgram | Hears you, and speaks as the sweater | Typing, and the browser's voice |
| Box | Reads the `Loose Ends Library` folder to fill gaps. Files finished work in `Loose Ends` | Gaps stay gaps, and work stays on the Sprite |
| Pinecone | Searches your files, and your past promises, by meaning | Matches words |
| AgentMail | Its own inbox: forwarded threads in, drafts out to you, replies settle promises | No email |
| Tavily | Public facts for budgets and plans, each quoted with its link | Gaps stay gaps |
| GitHub | Keeps promises about your own repositories: edits the docs on a branch and opens a draft pull request. It never merges. When you merge, the promise is kept | You get a written draft |
| Notion | A live board of your promises: status, due date, the work and what it still needs | No board |
| Pushover | Alerts your phone when work is finished, when a deadline is two hours away, and when a promise goes late. Silent at night | No alerts |

Every open promise also has an **Add to Google Calendar** link. It opens Google Calendar with the deadline filled in, so it needs no connector.

Each is optional and is discovered at runtime. The care label in the app says which are really attached.

## How a gap gets filled

1. Files are cut into passages. Each is indexed twice: by meaning in Pinecone, and by exact words on the Sprite. The two rankings are merged.
2. The best passages for the promise go to the model before it plans.
3. Whatever is still missing is searched for again, one gap at a time.
4. The model must return the passage, an exact quote and the value. Code checks that the quote is in the file and the value is in the quote. If either fails, the gap stays.
5. The file is built by code, opened again and checked before anyone sees it.

`npm run score` marks the agent on 25 hand-labelled messages and 10 gaps, 4 of which have no answer in the files.

## Use it from any AI agent (MCP)

Loose Ends is also an MCP server, at `/mcp` on the same address. Any MCP client can ask what you owe, add promises from a chat or meeting notes, and start the work. It never settles a promise unless you say so, and nothing is ever sent to anyone.

| Tool | What it does |
|---|---|
| `list_promises` | What you owe, soonest first, with what is late |
| `get_promise` | One promise in full: your exact words, the work, facts from your files with quotes, what is still unknown, and its timeline |
| `add_promises` | Finds your promises in some text and knits them in |
| `do_the_work` | Starts the deck, document, sheet or message. Returns at once; check back with `get_promise` |
| `settle_promise` | Kept, moved, let go, or not a promise |
| `search_my_files` | Searches your `Loose Ends Library` in Box |

Only the owner can connect, with the owner key as a bearer token. For example, in Claude Code:

```sh
claude mcp add --transport http loose-ends https://YOUR-SPRITE-URL/mcp --header "Authorization: Bearer YOUR-OWNER-KEY"
```

## Visitors and owners

The public URL shows a sample sweater. Every visitor gets a private sandbox, three made-up files to search, and a **Skip a day** button, and is limited in how many calls they can make. Visitors never reach the owner's promises, files, Box or Pinecone. The owner signs in with a key made on first boot.

## Run it

Node 22 or later.

```sh
npm ci
npm start     # http://localhost:8080
npm test
```

On a Sprite: see [DEPLOY.md](DEPLOY.md).
