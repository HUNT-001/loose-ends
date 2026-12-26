# Loose Ends

**An ugly sweater that knits every promise you make, and unravels when you break one.**

![The sweater, with several overdue promises unravelling](screenshot.png)

"I'll send you the slides by Friday." We say these things all day and no to-do app ever hears them. Loose Ends does. Talk to it or paste a chat, and it finds what *you* promised, knits each promise into a sweater as its own band, and gets to work. Miss one and the letters come off stitch by stitch until there is a hole you can see through.

I built it for Fly.io Hack-mas 2026.

## What it does

- **Finds promises** in speech, a sentence or a pasted chat. Only yours, never the other person's. The model has to quote the exact words that prove each one, and if the quote is not in your text the promise is thrown out.
- **Does the work.** Within a day of the deadline it writes the message, outline or checklist without being asked. If you are already late it writes the honest note instead. It never sends anything. You do.
- **Remembers your record.** Promise Priya something after dropping the last one and it says so.
- **Wears the truth.** Kept bands light up. Moved deadlines leave a darning patch for good. Broken ones unravel over three days.

## How it uses Sprites

| | |
|---|---|
| Persistent disk | The sweater is one file on the Sprite. It is still there after every sleep. |
| Sleep and wake | It costs nothing asleep. An hourly automation wakes it, it notices time has passed, and it works. |
| Connectors | Every outside call goes through the gateway. There is no API key in the code, the environment or the disk, and a test checks that. |

| Connector | Job | Without it |
|---|---|---|
| OpenRouter | Finds promises, writes the drafts | Pattern matching and plain templates |
| Deepgram | Hears you, and speaks as the sweater | Typing, and the browser's voice |
| Box | Files each finished draft in a `Loose Ends` folder | Drafts stay on the Sprite |
| Pinecone | Finds similar past promises by meaning | Matches names and words |

Each is optional and is discovered at runtime. The care label in the app says which are really attached.

## Visitors and owners

The public URL shows a sample sweater. Every visitor gets a private sandbox with a **Skip a day** button, and is limited in how many calls they can make. Visitors never reach the owner's promises, Box or Pinecone. The owner signs in with a key made on first boot.

## Run it

Node 20 or later, no dependencies.

```sh
npm start     # http://localhost:8080
npm test
```

On a Sprite: see [DEPLOY.md](DEPLOY.md).
