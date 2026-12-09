# The report receiver

When someone presses **Send** on the app's Help > Report a Problem card, the
app sends one small report to `https://3dit.meme/api/report`. This folder is
the piece that receives it on your own Cloudflare account. **It is
deployed** on your Cloudflare since 2026-12-08 (`docs/SECURITY.md` §16 (b)
has what was deployed and read; Send from the app has not been pressed
yet). A report the receiver does not take fails politely in the app ("The
report could not be sent…") and the person can press Copy instead.

## What it is

One Cloudflare Pages Function: `functions/api/report.js`. Plain JavaScript,
no packages, no build step. Put in a Pages site's `functions/api/` folder, it
answers `https://<your site>/api/report`.

## What a report holds, and for how long

Exactly what the person saw on the card before they pressed Send:

- what they wrote (at most 4,000 characters);
- their email, only if they typed one (at most 200 characters);
- the app's version and the system ("macOS 15.5, Apple silicon");
- the app's last log lines, if they left that switch on (at most 200 lines).
  The app has already taken saved keys, the person's home folder and their
  file names and folders out of them (since 2026-12-08 a path reads
  `[file].mov`). What can still appear: a project's, a clip's or a linked
  video's title; a bare file name with spaces in a sentence the app does not
  know; a bare name whose extension the app does not list; a relative path
  that holds a space; a quoted path whose name holds the same quote. Lines
  written before 2026-12-08 are cleaned the same way as the report is made.

Each report is kept for **180 days**, then Cloudflare deletes it on its own.
Nothing else is kept: not the sender's internet address, not a cookie, not an
id. To stop one sender flooding you, the receiver counts reports per sender
per hour (at most 20) under a one-way code made from the address and the day.
The address itself is never written, and the count is gone after two hours.

Be honest with yourself about that code: an internet address has only about
four billion possible values, so someone who can read your KV store could try
them all and find the address behind a count, until the count expires. Set
the secret in step 4 below and that stops working: the code is then made
with a value only your site knows.

The receiver takes only what the app sends (`application/json`). Another web
site cannot make its visitors' browsers file reports here, and an email that
is not one plain address is kept as nothing.

There is no page that shows reports on the web. You read them from your own
machine with a command, or in the Cloudflare dashboard (below).

**Your site's privacy page** (`privacy.html` in the site's folder) may need a
line saying that reports and the email someone chose to give are kept for 180
days. That is your call.

## How to add it to your site

These steps are for the site that serves `3dit.meme`: your site's folder
(the one with `wrangler.toml` in it) and its Pages project, named "3dit" in
the commands below. That folder has a
`wrangler.toml` and is deployed with a command, so its KV bindings come from
that file. **A binding added in the dashboard is not used for this site**:
the receiver would find no store and answer every report with an error. Do it
in the file.

Run each command in that folder.

1. **Make a place to keep reports.**

       npx wrangler kv namespace create REPORTS

   It prints an `id`. Keep it for step 2.
2. **Give the site that place.** Add a second block to `wrangler.toml`,
   under the one for `NOTIFY` (leave that one as it is):

       [[kv_namespaces]]
       binding = "REPORTS"
       id = "<the id from step 1>"

3. **Put the file in the site.** Copy `functions/api/report.js` from this
   folder into the site's `functions/api/`, beside `notify.js`. The site's
   other files do not change.
4. **Give the counter its secret** (optional, recommended: see above). Any
   long random text; you never need to read it again:

       npx wrangler pages secret put RATE_SALT --project-name 3dit

5. **Deploy the site** the way its own README says:

       npx wrangler pages deploy . --project-name 3dit

6. **Check it once.** Open `https://3dit.meme/api/report` in a browser: it
   should show `{"ok":false}` (a browser asks with GET, and only POST is
   taken). Then in the app, Help > Report a Problem…, write "test", Send: it
   should say "Sent. Thank you." and one report appears (next section).

*A site with no `wrangler.toml`* sets the binding in the dashboard instead:
Workers & Pages > the project > Settings > Bindings > Add > KV namespace,
variable name `REPORTS`, for Production. Check that your way of uploading
carries the `functions/` folder; a deploy by command does.

## What it costs

Each report Send writes to KV twice: the sender's hourly count, and the
report. Cloudflare's free plan limits KV writes per day (read your plan's
figure on the dashboard; it was about 1,000 a day the last time this was
written down, not checked here). One sender at the full 20 an hour could use
close to a thousand writes in a day. Past the day's limit the receiver
answers with an error and reports of that day are lost (the app then says
"could not be sent" and the person can press Copy). For a beta's handful of
testers this is far from the limit; if it ever comes close, lower
`MAX_PER_HOUR` in `report.js`, or move to a paid plan.

## How to read the reports

From the site's folder:

    npx wrangler kv key list --binding REPORTS --remote
    npx wrangler kv key get --binding REPORTS --remote "<a key from the list>"

Or in the dashboard: Workers & Pages > KV > the namespace. Each report is a
key that starts with `report:` and the time it arrived (keys starting
`rate:` are the hourly counters: ignore them). Delete one when you are done
with it; otherwise each goes by itself after 180 days.

## What it answers

| when | answer |
|---|---|
| a report taken | 200 `{"ok":true}` |
| not a POST | 405 `{"ok":false}` |
| not sent as `application/json` | 415 `{"ok":false}` |
| more than 64 KB | 413 `{"ok":false}` |
| more than 20 from one sender within the hour | 429 `{"ok":false}` |
| not a report (no message, not readable) | 400 `{"ok":false}` |
| anything going wrong inside | 500 `{"ok":false}` |

The tests are `tests/reportReceiver.test.ts` in the app's repo.
