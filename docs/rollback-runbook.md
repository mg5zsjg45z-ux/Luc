# Luc rollback runbook

Status: operational guidance based on the workflow and updater definitions
verified 2026-12-12. No production rollback was performed or tested by
this documentation change.

## 1. Contain and identify

1. Stop further release merges and manual publishing dispatches; identify
   the affected channel, commit SHA, workflow run, release tag or Pages
   deployment, and last known-good revision.
2. If a deployment is in progress, inspect and cancel the affected run
   through GitHub Actions when cancellation is safe. Confirm the actual
   deployment status separately; cancellation does not undo an upload.
3. Preserve the original artifacts, checksums and redacted diagnostic
   evidence. Never include note/task content, credentials or user backups
   in public issues or CI logs.
4. Assess whether the faulty build wrote incompatible data. Back up local
   data using supported export or recovery procedures before changing
   the installed application. Do not clear storage, overwrite user data
   or assume that a previous version can open a newer schema.
5. Obtain approval from the release owner before publishing a corrective
   build or changing an external production deployment.

## 2. Windows (active GitHub release channel)

The [Windows workflow](../.github/workflows/luc-windows-installer.yml)
publishes `luc-v<version>-build<run-number>` with `Luc-Setup.exe`
and `luc-latest.json`. The latter identifies the exact tag and installer
SHA-256; the [updater](../electron/luc-update-check.ts) only accepts a
strictly greater build number.

1. Inspect the bad release and its run. Confirm the last known-good source,
   compatibility of persisted data, and the availability of its artifacts.
2. Create a corrective branch from current main; revert the offending
   changes or apply a minimal forward fix. Avoid force pushes, rewriting
   tags or replacing released assets.
3. Validate with relevant unit, type, integration and recovery checks.
   If persisted models are affected, also run the frozen-state gate and
   validate real backup/restore and cross-version data compatibility.
4. Open a PR. Review the diff and evidence; a merge to main triggers the
   Windows workflow, which must pass Electron tests and clean Windows
   installation/smoke checks before publishing.
5. Verify the new release has a greater build number, the expected source
   SHA, both assets, and the matching SHA-256. Test an update from the
   affected build and confirm user data survives.
6. If a vulnerable or unusable release must be withdrawn before the fix,
   use GitHub release controls only with owner approval; preserve evidence.
   Selecting an older release as latest does not downgrade clients already
   running a higher build. A newly numbered corrective build is required.

## 3. Web (active Cloudflare Pages channel)

1. Identify the faulty production deployment and a verified prior
   deployment in the Cloudflare dashboard; check data/schema compatibility.
2. If a compatible prior production deployment is available and the owner
   authorizes it, use the Pages production rollback control. Verify the
   deployment status and the production URL from a separate browser.
3. Otherwise prepare and review a forward fix or revert on main, then
   allow [luc-web.yml](../.github/workflows/luc-web.yml) to deploy it.
   Do not dispatch the workflow from an unreviewed branch: its deploy
   command targets production main.
4. Verify that the frontend build and Cloudflare deploy both succeeded;
   a skipped deploy does not publish. Test both fresh and existing browser
   profiles with non-sensitive fixtures. Check service-worker/cache behavior
   if clients still receive an old app; never instruct users to clear all
   site data as a routine rollback.
5. Confirm the recovered source and deployment are aligned so the next
   main push cannot reintroduce the faulty change.

## 4. Suspended / unverified distribution channels

The following are contingency procedures only. No active Luc workflow
publishes to these channels. First verify that a listing exists, identify
the owner and signing access, and obtain approval. Do not enable archived
upstream workflows as a recovery shortcut.

| Channel | Containment | Recovery |
| --- | --- | --- |
| Google Play | Halt staged rollout where available; inspect affected tracks | Submit a compatible corrective AAB with a higher version code; validate via internal testing, then resume rollout |
| Snap Store | Stop promotion or close the affected channel if necessary | Review availability and compatibility of a known-good revision; release it to the appropriate channel or publish a corrected revision |
| Mac App Store | Pause phased release if supported; inspect review state | Submit a corrected signed build with acceptable version/build numbers and wait for approval |
| iOS App Store / TestFlight | Pause eligible rollout; expire affected TestFlight build if appropriate | Submit compatible corrected build with new build number, validate before external distribution |
| Microsoft Store | Stop applicable flight/gradual rollout where available | Submit a compatible corrected signed package with a higher acceptable version; verify certification and rollout |
| Direct macOS download | Stop promoting the faulty installer | Publish a new notarized corrective build through an approved channel |

Store controls depend on the listing and release state. Confirm available
actions in the relevant console; do not assume previously installed clients
can be automatically downgraded.

## 5. Close the incident

- Record affected builds, source SHAs, timestamps, deployment evidence,
  corrective release, checks performed, and remaining risks.
- Verify representative existing user data, clean install, and upgrade;
  verify sync convergence when applicable.
- Confirm the published channel and artifact checksums, and that monitoring
  or manual verification shows the expected version.
- Resume releases only after the owner accepts the recovery and follow-up
  regression tests. Never silently modify an immutable published release.
