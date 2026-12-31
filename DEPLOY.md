# Putting it on a Sprite

Needs flyctl 0.5.34 or later. Replace `ORG` with your organization.

1. **Sprite**
   ```sh
   fly sprites create -o ORG loose-ends --skip-console
   ```
2. **Connectors.** Dashboard → your org → Sprites → Connectors → Add connector. For each one, turn off "Allow all sprites" and allow the name prefix `loose-ends`. A connector with no policy refuses everyone.
   - OpenRouter (API key)
   - Box (Continue with Box)
   - Deepgram (project key)
   - Pinecone (API key; the index is created for you)
   - AgentMail (API key; the sweater makes its own inbox)
   - Tavily (API key; used only to fill public facts like fares and prices)
   - GitHub, optional. Make a fine-grained token for only the repositories you want (Contents and Pull requests: read and write), and add it as a **Custom API** connector named `GitHub` with base URL `https://api.github.com`. Then list the same repositories, one `owner/name` per line, in `data/github-repos.txt`. It refuses every other repository, only edits documentation files, and never merges
   - Notion, optional (internal connection token). In Notion, make an internal connection, make a page called `Loose Ends` and share it with the integration. The sweater builds the board inside it. If `doctor` cannot find it, pass its gateway address as `NOTION_GATEWAY_URL`.
   - Google Workspace, optional, for deadlines on your calendar. Make your own OAuth client with Google's personal setup (Web application, redirect address `https://api.sprites.dev/v1/oauth/google_workspace/callback`), then continue with the same Google account. Only Calendar is used. If `doctor` cannot find the calendar, put the path from the connector's API example in `data/calendar-path.txt`.
3. **Code**, inside the Sprite:
   ```sh
   fly sprites console -o ORG -s loose-ends
   git clone https://github.com/HUNT-001/loose-ends && cd loose-ends
   npm ci && npm test && npm run doctor
   ```
   `doctor` really calls each connector and prints what is wrong. Fix anything marked X before going on.

   Then give it something to read: in Box, put a few files in the `Loose Ends Library` folder (`try-files` creates it). It reads .txt, .md, .csv, .docx, .xlsx, .pptx and .pdf with real text, up to 8 MB each. The app never reads anywhere else, but Fly's Box connector has access to the whole account, so connect a Box account made for this, not your personal one.

   Then check that real files come out:
   ```sh
   npm run try-files
   ```
   It sends three promises (a 5-slide deck, a document, a spreadsheet) through the real model, builds each file, opens it again to check it, and files it in Box. It prints what the model did and saves the files in `data/samples/`. Download them with `fly sprites console` and `cat`, or from Box.
4. **Service**, inside the Sprite. It starts on every wake and restarts if it crashes:
   ```sh
   sprite-env service register http --port 8080 --protocol http --restart always -- bash -lc 'cd ~/loose-ends && exec node server.js'
   sprite-env service status http
   cat ~/loose-ends/data/owner.key     # sign in with this at the bottom of the page
   ```
   Logs: `sprite-env service logs http`. After a `git pull`: `sprite-env service restart http`.
5. **Make it public**, from your laptop:
   ```sh
   fly sprites config update -o ORG loose-ends --url-auth public
   ```
   The address is on the Sprite's page in the Fly dashboard.
6. **Hourly wake**, from your laptop, once. See the top of `scripts/schedule.js`: it needs Node 24 and a Sprites token from the dashboard, which stays on your laptop. Each hour the Sprite wakes, runs `scripts/tick.js`, does what is due, and sleeps again. To try a wake by hand, inside the Sprite: `node scripts/tick.js`.
7. **Connect an AI agent** (optional), from your laptop. In Claude Code:
   ```sh
   claude mcp add --transport http loose-ends https://YOUR-SPRITE-URL/mcp --header "Authorization: Bearer YOUR-OWNER-KEY"
   ```
   Then ask it "what do I owe this week?". The key gives full access to your sweater, so keep it out of shared configs.
8. **Email**, on the page: sign in, and under the care label save **your** email. The sweater then reads mail only from it and sends drafts only to it. Its own address is on the care label. Forward it a chat where you promised something, and the finished draft arrives in your inbox. Reply `done`, `drop`, `move to Friday 5pm` or `send it to name@example.com`.
9. **Score it**, inside the Sprite: `npm run score`. It uses about 30 model requests, so not on the same day as a demo if you are on the free model.

## Settings

| Variable | Default |
|---|---|
| `LOOSE_ENDS_MODEL` | three strong free models, tried in order. Up to 3, separated by commas |
| `LOOSE_ENDS_MORNING` | `8`. The hour, your time, from which the morning note can go out |
| `LOOSE_ENDS_EDIT` | `1`. Set `0` to skip the second, editing pass and use half the model requests |
| `DEEPGRAM_VOICE` | `aura-2-thalia-en` |
| `DEMO_DAILY_CALLS` | `400`, shared by all visitors |
| `PINECONE_INDEX` | `loose-ends` |
| `BOX_UPLOAD_PATH` | found by trying |
| `BOX_GATEWAY_URL` and friends | discovered |

The free models cost nothing but allow only 50 requests a day in total until the account has bought $10 of credit, and visitors share that. When it runs out the app falls back to pattern matching. Set a paid model for judging week if you can. Avoid `openrouter/free`: it picks at random and may choose a tiny model.

Pass them to `service register` with `--env KEY=VALUE`.

## Updating

Inside the Sprite:
```sh
cd loose-ends && git pull && npm ci && npm test
```
Then restart the `http` service so it loads the new code (`sprite-env service --help` lists the commands; deleting and re-registering it as in step 4 also works).
Visitors' files live only in their sandbox and are deleted on restart. The owner's files stay in `data/files/` and in Box.
