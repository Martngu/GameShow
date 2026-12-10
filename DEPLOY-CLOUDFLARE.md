# Put Meowney Money on Cloudflare (free, no terminal)

Total cost: **0**. You never enter a card. If you ever hit a free limit, things stop working until the
next day; nothing is ever charged (you are on the Free plan and have no card on file).

You need three free accounts: **GitHub**, **Cloudflare**, and (for your own address) a domain that is
already added to Cloudflare. Plan about 30 minutes.

---

## Part 1. Put the project on GitHub

1. Go to https://github.com and sign up (or log in).
2. Top right: **+** > **New repository**. Name it `meowney-money`. Choose **Public**. Do **not** tick
   "Add a README". Click **Create repository**.
3. On the empty repository page click **uploading an existing file** (a blue link in the text).
4. Unzip the project on your computer first. GitHub's website takes **at most 100 files per upload**, and
   the project has about 147, so upload in **two rounds**:
   - **Round 1:** drag in the folders `client`, `public`, `seed` and `deploy`. Wait until the list
     finishes, scroll down, click **Commit changes**.
   - **Round 2:** on the repository page click **Add file** > **Upload files**. Drag in the folders
     `server`, `worker`, `test`, `scripts` and **all the loose files** from the top of the project
     (`package.json`, `package-lock.json`, `wrangler.jsonc`, `vite.config.js`, `README.md`, the `.md`
     files, `.gitignore`). Click **Commit changes**.
5. Check the repository page shows these folders: `client`, `deploy`, `public`, `scripts`, `seed`,
   `server`, `test`, `worker`, and the file `wrangler.jsonc`. If something is missing, upload it with
   **Add file** > **Upload files**.

Never upload `node_modules`, `dist` or `.dev.vars` (the zip does not contain them).

## Part 2. Connect it to Cloudflare

1. Go to https://dash.cloudflare.com and sign up or log in (no card needed).
2. Left menu: **Workers & Pages**. Click **Create application**.
3. Next to **Import a repository** click **Get started**.
4. Choose **GitHub**. The first time, Cloudflare sends you to GitHub: click **Install & Authorize** (you can
   choose "Only select repositories" and pick `meowney-money`).
5. Back in Cloudflare, pick your GitHub account and the repository `meowney-money`.
6. On the settings screen:
   - **Project / Worker name:** keep `meowney-money` exactly (it must match the name in `wrangler.jsonc`).
   - **Build command:** leave empty (the project builds itself).
   - **Deploy command:** `npx wrangler deploy` (usually already filled in).
   - Everything else: leave as it is.
7. Click **Save and Deploy**. Wait for the build log to say it succeeded (a few minutes).
   Do **not open the site yet**, do Part 3 first.

## Part 3. Choose your host password (do this BEFORE you open the site)

1. **Workers & Pages** > click **meowney-money** > **Settings**.
2. Find **Variables and Secrets** and click **Add**.
3. Type: **Secret**. Variable name: `MARTIN_PASSWORD` (capital letters, exactly). Value: the password you
   want for the host account, at least 6 characters. Never share it, and do not write it in GitHub.
4. Click **Deploy** (or **Save**). Cloudflare publishes a new version with the password.

Be careful: there is also a "Build variables and secrets" box under **Settings > Builds**. That is the
wrong one. Use the one called **Variables and Secrets** near the top of Settings.

**Forgot the password later?** Do Part 3 again with a *new* value. The host account `martin` is reset to the
new password the next time the game starts (right after the new version is deployed).

## Part 4. Open it and test

1. On the **meowney-money** page, under **Settings** > **Domains & Routes**, you will see a
   `meowney-money.<your-name>.workers.dev` address. Click it.
2. Go to `/host` on that address, log in as **martin** with your password.
3. Press to create a room, open the big screen, and join from your phone at `/play`.
   Two sample shows are already there.

## Part 5. Your own address (optional)

Needs a domain that is already added to Cloudflare (Cloudflare shows it under **Websites**).

1. **Workers & Pages** > **meowney-money** > **Settings** > **Domains & Routes**.
2. **Add** > **Custom Domain**.
3. Type the address you want, for example `meowney.example.com`, and click **Add Custom Domain**.
4. Cloudflare creates the DNS record and the https certificate for you. It can take a few minutes.
   If the address says "not found" at first, wait 5 minutes and try again.

## Updating later

Change a file on GitHub (open it, click the pencil, **Commit changes**). Cloudflare rebuilds and deploys
by itself. Your accounts, shows and pictures are kept.

## If something fails

- **Build failed:** open the Worker > **Deployments** or **Builds** and read the red lines. Copy the last 20
  lines and send them to me.
- **Site shows an error / blank page:** open the Worker and look for the **Logs** (or **Observability**) tab.
  Free logs are kept only a few days.
- **"Login does not work":** you opened the site before setting `MARTIN_PASSWORD`, or typed another value.
  Set the secret again (Part 3), wait a minute, try again.
- **Game stops working late in the day:** you hit a daily free limit (below). It comes back at 00:00 UTC.

## What a game night costs (in plain words)

Cloudflare Free plan limits, checked in its docs today (they can change):

- 100,000 "requests" per day for the game server. A message from a phone counts as only 1/20 of a request,
  so a night with 10 phones buzzing a few times a minute for 2 hours is well under 1,000 requests.
- The game server may run about 13,000 "GB-seconds" a day. My estimate: enough to keep it awake all day,
  but this is not proven yet; a real night will tell.
- Static files (the website itself) are free and unlimited.
- If a limit is passed, the game stops until 00:00 UTC. There is no bill.

Not verified by me: I could build and run the project locally and in a clean copy, but I could not log in to
Cloudflare. The first real deploy is the real test.
