# AnyHook anchors

Daily tamper-evidence anchors for the [AnyHook](https://anyhook.net) event log.

Each file in `anchors/` commits one UTC day of the log to a single SHA-256 value,
and every day's value folds in the one before it. A scheduled workflow on GitHub
reads AnyHook's public API once a day and commits what it finds.

AnyHook can rewrite its own database. Its servers hold no credentials for this
repository. The repository sits on the founder's GitHub account, so its owner can
write to it. Since 25 December 2026 a rule on GitHub blocks force pushes and
deletion of the main branch; the owner could remove that rule. GitHub's own list
of every push is at https://github.com/gba3124/anyhook-anchors/activity.

## What a seal proves, and what it does not

A seal fixes what a day's log was when it was sealed. If an event is changed
later, the root its app's owner computes from the events no longer matches the
sealed one. A seal does not prove that an event was delivered, and it does not
prove that the list is complete: an event AnyHook never wrote down is in no seal.

## Check it yourself

With Node 20 or later, and nothing to install:

```
git clone https://github.com/gba3124/anyhook-anchors
cd anyhook-anchors
node verify.mjs 2026-12-24
node verify.mjs --all
```

The first command checks one day, the second every day, one request at a time (a
few minutes). For each day the script asks AnyHook's public API for the roots of
that day, computes the seal again by the rule below, and compares it with the
file here and with the seal of the previous day. It prints one line per day, and
exits with 0 only when everything matches. The rule is short enough to write
your own script instead of trusting this one.

The script does not see any events. It shows that the app roots AnyHook publishes
today are still the ones that were sealed. Whether the events still give those
roots, only an app's owner can check, with steps 1 and 2 below.

The workflow signs each file it adds with a GitHub artifact attestation. To check
one, you need the GitHub CLI (`gh`) and a GitHub login:

```
gh attestation verify anchors/2026-12-25.json --repo gba3124/anyhook-anchors \
  --signer-workflow gba3124/anyhook-anchors/.github/workflows/pull-anchors.yml \
  --source-ref refs/heads/main
```

This shows that a run of that workflow file, on the main branch, signed exactly
these bytes. Add `--format json` to see the commit it ran from, and read the
workflow there. Files up to 2026-12-24 were added before the signing began: they
have no attestation, and the command answers HTTP 404 for them.

## The rule

`sha256("...")` is the lowercase hex SHA-256 of the UTF-8 text between the quotes.
Step 3 needs only the public API: no key and no account. Steps 1 and 2 need the
events of an app, so only the app's owner can do them.

**1. Leaf.** For each event, with `created_at` as an ISO-8601 UTC string
(`2026-07-28T12:34:56.789Z`):

```
body_hash = sha256(raw_request_body)
leaf      = sha256("{id}|{created_at}|{body_hash}")
```

An event that had no body hash when its day was sealed, such as a replay not yet
sent, counts with an empty one: `sha256("{id}|{created_at}|")`.

**2. App root.** Take that app's events for the day ordered by `(created_at, id)`,
and fold. `prev` is the app's most recent earlier root, or `""` if it has none:

```
h = prev
for leaf in leaves:  h = sha256("{h}|{leaf}")
root = h
```

**3. Day anchor.** `GET /api/v1/anchors?day=YYYY-MM-DD` returns that day's
`(app_id, root)` pairs. Sort by `app_id` and fold, seeded with the previous day's
anchor (`""` at genesis):

```
h = sha256("{prev_anchor}|{day}")
for (app_id, root):  h = sha256("{h}|{app_id}|{root}")
anchor = h
```

The result must equal `anchor` in `anchors/{day}.json`, and `prev_anchor` there must
equal `anchor` in the file of the last sealed day before it. If either does not, a
published root or seal was altered.

## Known limits

- **29, 30 and 31 July 2026 were never sealed.** The scheduled job that seals the
  day before was refused by AnyHook's own server, because the secret it signs in
  with was not set until 1 August. That is how the history of AnyHook's code reads;
  no log of those three runs was kept. The seal of 1 August follows the one of
  28 July, so the gap is part of the chain and cannot be filled in later.
- **One-day window.** Days are sealed once, the following day. Tampering inside
  the current, unsealed day is not detectable.
- **Retention bounds individual proof.** Once an event is purged under its plan's
  retention, its leaf can no longer be recomputed. The day's anchor still commits
  the event count and ordering, but proving a specific payload requires that the
  event still exist.
- **The first sealed events are those of 1 August 2026.** The seals of 27 and
  28 July hold no events.

## Endpoints

| | |
|---|---|
| `GET /api/v1/anchors` | the anchor chain, most recent 400 days |
| `GET /api/v1/anchors?day=YYYY-MM-DD` | one day, plus the `(app_id, root)` pairs it folds over |

Both are public and unauthenticated.

## License

Apache-2.0, like anyhook-mcp.
