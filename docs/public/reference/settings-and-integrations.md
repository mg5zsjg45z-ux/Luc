---
title: Settings and integrations
type: reference
domain: super-productivity
---

# Settings and integrations

## New installations

The Schedule, schedule day panel, boards, habits, issues panel, Finish Day,
focus mode and break reminders start disabled. Existing installations retain
their own settings.[^install]

Sync starts disabled and no sync provider is selected by default.[^defaults]

## Sync provider options

The configuration form lists SuperSync (Beta), Dropbox, Nextcloud and
WebDAV (not recommended). OneDrive is experimental and platform-gated.
LocalFile is experimental and deprecated; its entry is limited to Electron
and the Android WebView.[^sync-form]

A provider entry does not guarantee availability of a hosted service.

## Issue providers

The built-in provider registry contains Jira, CalDAV, Calendar, OpenProject
and Plainspace. GitHub, GitLab, Gitea, Redmine, Trello, Linear, ClickUp,
Azure DevOps and Nextcloud Deck are plugin integrations.[^issues]

## Related

- [Turn off features you do not need](../how-to/turn-off-features-you-do-not-need.md)
- [Default keyboard shortcuts](keyboard-shortcuts.md)
- [Legacy settings reference](../../wiki/3.02-Settings-and-Preferences.md)

[^install]: `src/app/features/config/new-install-config.const.ts` — new-install feature flags.

[^defaults]: `src/app/features/config/default-global-config.const.ts:L244-L254` — sync defaults.

[^sync-form]: `src/app/features/config/form-cfgs/sync-form.const.ts` — available provider options and platform gates.

[^issues]: `src/app/features/issue/issue.const.ts` — built-in and migrated provider registry.
