# The report receiver

When someone presses **Send** on the app's Help > Report a Problem card, the
app sends one small report to `https://3dit.meme/api/report`. This folder is
the piece that receives it on your own Cloudflare account. **Nothing here is
deployed yet**: until you add it, every report fails politely in the app
("The report could not be sent…") and the person can press Copy instead.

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
  The app has already taken saved keys and the person's home folder out of
  them; file names of their media can still appear.

Each report is kept for **180 days**, then Cloudflare deletes it on its own.
Nothing else is kept: not the sender's internet address, not a cookie, not an
id. To stop one sender flooding you, the receiver counts reports per sender
per hour (at most 20) under a scrambled one-way code made from the address
and the day; the address itself is never written, and the count is gone after
two hours.

There is no page that shows reports on the web. They are read only from your
Cloudflare dashboard (below).

## How to add it to your site

These steps are for the site that serves `3dit.meme` (the Pages project
"3dit"). Do them in the Cloudflare dashboard.

1. **Make a place to keep reports.** Workers & Pages > KV > Create a
   namespace. Name it `3dit-reports`.
2. **Give the site that place.** Workers & Pages > your Pages project
   ("3dit") > Settings > Bindings (older dashboards: Functions > KV namespace
   bindings) > Add > KV namespace. Variable name: `REPORTS` (exactly this).
   Namespace: `3dit-reports`. Save. Do it for Production (and Preview if you
   test there).
3. **Put the file in the site.** In the folder you upload for the site, make
   `functions/api/` if it is not there, and copy `functions/api/report.js`
   from this folder into it. The site's other files do not change.
4. **Upload the site again** the way you usually do (the dashboard's upload,
   or your usual command). Pages turns `functions/` into the receiver.
5. **Check it once.** Open `https://3dit.meme/api/report` in a browser: it
   should show `{"ok":false}` (a browser asks with GET, and only POST is
   taken). Then in the app, Help > Report a Problem…, write "test", Send: it
   should say "Sent. Thank you." and one report appears in the namespace.

## How to read the reports

Workers & Pages > KV > `3dit-reports`. Each report is a key that starts with
`report:` and the time it arrived (keys starting `rate:` are the hourly
counters: ignore them). Open a key to see the report. Delete one with its
menu; otherwise each goes by itself after 180 days.

## What it answers

| when | answer |
|---|---|
| a report taken | 200 `{"ok":true}` |
| not a POST | 405 `{"ok":false}` |
| more than 64 KB | 413 `{"ok":false}` |
| more than 20 from one sender within the hour | 429 `{"ok":false}` |
| not a report (no message, not readable) | 400 `{"ok":false}` |
| anything going wrong inside | 500 `{"ok":false}` |

The tests are `tests/reportReceiver.test.ts` in the app's repo.
