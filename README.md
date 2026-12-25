# AnyHook anchors

Daily tamper-evidence anchors for the [AnyHook](https://anyhook.net) event log.

Each file in `anchors/` commits one UTC day of the log to a single SHA-256 value.
Because every day's anchor folds in the previous day's, altering any past event
invalidates every anchor after it — and the commits here are timestamped by
GitHub, not by AnyHook. AnyHook holds no credentials for this repository; a
scheduled workflow pulls the public API and commits what it finds.

AnyHook can rewrite its own database. AnyHook's servers hold no credentials for
this repository, and a rule on GitHub blocks force pushes and deletion. The
repository's owner could remove that rule.

## What a seal proves, and what it does not

A seal proves that a day's log was not changed after it was sealed. It does not
prove that an event was delivered, and it does not prove that the list is
complete: an event AnyHook never wrote down is in no seal.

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

The workflow signs each file it adds with a GitHub artifact attestation. This
shows that the file came out of the workflow in this repository and was not added
by hand:

```
gh attestation verify anchors/2026-12-24.json --repo gba3124/anyhook-anchors \
  --signer-workflow gba3124/anyhook-anchors/.github/workflows/pull-anchors.yml
```

Files from before the signing began have no attestation, and for those the
command fails. Their dates in the commit history are all there is.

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
equal `anchor` in the file of the last sealed day before it. If either does not,
the log was altered after publication.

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
- **Payload commitments start 2026-07-29.** Events written before then have no
  `body_hash`; they are committed by id and timestamp only.

## Endpoints

| | |
|---|---|
| `GET /api/v1/anchors` | the anchor chain, most recent 400 days |
| `GET /api/v1/anchors?day=YYYY-MM-DD` | one day, plus the `(app_id, root)` pairs it folds over |

Both are public and unauthenticated.

## License

Apache-2.0, like anyhook-mcp.
