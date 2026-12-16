# ADR 0117: Untested preview builds for staging, never for production

- **Status:** current, from 16 December 2026, built so the owner can see a commit on staging within minutes. How to publish and deploy one is in
  [staging before a release](../../operations/deployment.md#staging-before-a-release) and
  [the kit's staging server](../../../deploy/digitalocean/README.md#a-staging-server); it builds on
  [ADR 0094](0094-deploy-the-build-the-release-verification-tested.md).

## Context

Since ADR 0094 a commit reaches a server either as the build its release verification tested, published to `claude/build-<commit>`, or by
building on the server. A release run takes about an hour and a half on the AI VM, and the build on the server needs about 3 GB of memory and
swap, which the 2 GB staging Droplet the kit suggests does not have. So the owner could not see a commit on staging within minutes: either
the whole release check, or a build that may be killed by the out-of-memory killer (S35 in [known limitations](../../roadmap/known-limitations.md)).

Options considered: publishing an untested build on `claude/build-<commit>` (refused: that branch means *tested*, and production deploys
whatever is there); a larger staging Droplet that builds for itself (cost, and still about ten minutes of building); a second lane of
branches that only staging may use.

## Decision

**A preview is a build of a pushed commit, untested, on its own branch.** `npm run preview` (`scripts/publish-preview.mjs`), at a clean
checkout whose commit is on one of origin's branches, runs `npm run build`, packs `.next` as a release run does but with `kind: "preview"`
in the manifest, and pushes it to `claude/preview-<commit>`: one commit, no history. It then deletes the older `claude/preview-…` branches
on origin, keeping the newest three (by when each was pushed, the one just published always kept), and names no other branch. It never
writes to `claude/build-…`: `publishBuild` refuses a package marked as a preview, and `publishPreview` refuses one that is not. It runs no
tests and is never recorded as a release check ([testing](../../development/testing.md#the-release-profile)).

**The tested build stays first.** `fetchBuild` looks at `claude/build-<commit>` exactly as before, and refuses a manifest there that has
any `kind` (a preview's included), unpacking nothing. Only when there is no tested build, and only when its caller allows previews, does it
look at `claude/preview-<commit>`; it requires `kind: "preview"` and makes every check a tested build gets (checksum, build digest, Node's
major version, nothing but plain files under `.next/`), and returns its own status, `preview`. With previews not allowed, a preview branch
is ignored: the status is `none` and the server builds, as before.

**The server decides, as root, from its own settings.** `mysenam-deploy` allows previews only when `/etc/mysenam/env` says
`MYSENAM_SYNTHETIC_DATA=on`, read exactly as `mysenam-reset-staging` reads it (the last such line, no quotes, any case), and passes the
answer to `scripts/fetch-build.mjs` explicitly (`MYSENAM_PREVIEW_BUILDS=allowed` or `refused`). `fetch-build` uses a preview only when
told `allowed` (exit 4); without the variable it ignores previews. The deploy says in capitals that it is deploying an UNTESTED preview,
staging only, and says so again when it is live. A production install never has the setting, since it would show the test-site banner,
so it never uses a preview.

## Consequences

- The owner sees a pushed commit on staging in the time of one build on the AI VM and a deploy, without the release check, and knows from
  the deploy's own words that what runs there is untested.
- Production is unchanged: it deploys a tested build or builds the commit itself. A preview of the same commit there is ignored, not used.
- A server still running a deploy script installed before this never passes the variable, so it ignores previews and builds on the server,
  which on a 2 GB staging Droplet needs extra swap. The new script reaches the server only when the owner installs it, once
  (`install -m 750 /srv/mysenam/current/deploy/digitalocean/deploy.sh /usr/local/sbin/mysenam-deploy`); the deploy prints that line
  when the script differs.
- Previews are of draft code, and may apply migrations that are later renumbered or dropped. The migration runner records each migration by
  its file name and neither refuses nor warns about one recorded that the code lacks, and runs a renamed one again (S65 in
  [known limitations](../../roadmap/known-limitations.md)), so staging is reset after such a deploy
  ([staging before a release](../../operations/deployment.md#staging-before-a-release)).
- Each preview is a branch of about 21 MB; at most three stay, when the session that publishes may delete branches. The AI's sessions have
  not been able to delete branches (ADR 0094), so there `npm run preview` says the pruning failed and the owner deletes old
  `claude/preview-…` branches on GitHub.
- The trust in a preview is the trust in the repository, as for a tested build: whoever can push a branch could publish one, but only a
  server that says it holds invented data will use it.
- Tested with real git and tar against local repositories (`tests/tested-build.test.ts`); not yet run by `mysenam-deploy` on the real
  staging Droplet.
