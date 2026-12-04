# ADR 0094: Deploy the build the release verification tested

- **Status:** current, decided 4 December 2026 by the owner. How to deploy is in [the DigitalOcean kit](../../../deploy/digitalocean/README.md#day-to-day);
  how a release is verified and its build published is in [testing](../../development/testing.md#the-release-profile).

## Context

`mysenam-deploy` built each version on the server (`npm ci`, then `next build`). On 3 December 2026 the build of `f7ebe5f` was killed by the
kernel's out-of-memory killer on the 2 GB Droplet the kit recommends, with the live app and Postgres beside it (S35 in
[known limitations](../../roadmap/known-limitations.md)). Measured on the AI VM, the build peaks at 5.1 GB across its processes; one build worker,
a 1.5 GB heap and no type-check or lint in the build bring it to 3.1 GB, and a 1.25 GB heap runs out. The Droplet has about 3 GB of memory and
swap free in all: no setting makes the build fit with room to spare.

Building on the server also meant the version that ran was a second build, not the one the release verification's browser tests and acceptance
scenarios had run against.

Options considered: a larger swap file and a leaner build on the server (free, but slow, the site sluggish during a deploy, and no margin);
a 4 GB Droplet (twice the monthly cost); building once on the AI VM and shipping that build. For where the build is kept: GitHub Releases (the
owner's first choice) cannot be created from the AI's sessions (*not permitted for this session type*); a ref outside `refs/heads` was refused
to the session; a Backblaze B2 bucket would need an upload key in the AI's environment and a read key on the server; a branch per build needs
no new credential at all, as the server already fetches this repository with its deploy key.

## Decision

**The release verification's build is the one deployed.** A release run (`node scripts/verify.mjs release`) packs `.next`, without its cache,
right after building it and before the browser tests and acceptance scenarios run against it, and its report names the package and its
SHA-256. `node scripts/publish-build.mjs`, at the release record's commit and only when `verify.mjs check` says VERIFIED, pushes that package
and its manifest to the branch `claude/build-<commit>`: one commit with no history, so fetching it brings nothing else.

**The server checks before it uses it.** `mysenam-deploy` installs the packages and runs `scripts/fetch-build.mjs` in the new release folder,
which fetches the branch for the commit being deployed and unpacks the build only when the package matches its checksum, its *build digest*
(the commit's tree file by file, without the release record) is the release folder's, it was made with the same major version of Node, and it
holds nothing but plain files and folders under `.next/`. A published build that fails any check stops the deploy with nothing changed.

**With none published, the server builds, as before.** Deploying a commit no release verification covered (or one from before this) builds on
the server; that needs about 3 GB of memory and swap, which the 2 GB Droplet has only with extra swap.

A build moved to another folder works: built in one checkout, unpacked in another with that first checkout hidden, it passed the browser
tests (13 of 13) and the *Booking*, *First day* and *Staff language* acceptance scenarios on 4 December 2026. Its files name the folder it was
built in only as module names.

## Consequences

- A deploy no longer needs memory to build: the server installs packages (`npm ci`) and unpacks about 21 MB.
- What runs is byte for byte what the release verification tested, and the server refuses a build of any other code.
- The trust in a published build is the trust in the repository: whoever can push a branch could publish one, as they could push code. The
  checksum guards against damage, the build digest against a build of other code.
- Each build adds about 21 MB to the repository, fetched by a full clone. The AI's sessions cannot delete branches, so the owner deletes old
  `claude/build-…` branches on GitHub from time to time; the server keeps the last three versions it deployed, which is what a rollback uses.
- A change to the deploy script reaches the server only when the owner installs it (`mysenam-deploy` says when the version it deploys has a
  different one).
- Later steps, when there is a second developer or several deploys a week, are in the [roadmap](../../roadmap/roadmap.md): a manually started
  GitHub Actions workflow publishing the tested build as a GitHub Release and removing old build branches, then a container image.
