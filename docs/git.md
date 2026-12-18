<!-- SPDX-License-Identifier: GPL-3.0-only -->

# Git

The **Git** tab is next to Files. It connects your GitHub account, then shows the branch, the changes since the last sync, and a diff. **Commit and push** sends those changes. The phone menu has a Git item, with a count when something is modified. If the project has no Move package, the bar shows Git in place of Build and Deploy.

## Account

**Connect GitHub** uses the same OAuth as import, when the server is configured. Otherwise paste a personal access token. The token needs Contents read and write (fine-grained) or the `repo` scope (classic). **Remember on this browser** keeps it locally. Disconnect clears the token and the OAuth session.

## A linked repository

Imported projects can be linked to the repo they came from. **Link** measures changes against that branch. The header shows owner, repo, an optional subfolder, whether you imported the contract only or the whole repo, and the base commit.

- **Branch.** The menu lists branches. Switching downloads that branch and replaces the files.
- **Create branch.** The next push goes to the new branch.
- **Pull latest.** Updates files from GitHub. If you and GitHub both changed a file, the copy keeps conflict markers (`<<<<<<<` and `>>>>>>>`). Keep the lines you want, then push.
- **Changes.** Each row is added, modified, or deleted, with additions and deletions. Open a row for the diff since the last sync. You can discard one file, or discard all changes. Discard puts files back to the last sync and removes files you added. That cannot be undone.
- **Commit and push.** Needs a commit message and at least one change. The note links to the commit.

## Publish

A project with no Git link can be published. That creates a repository on your account and commits every file in the project. The name allows letters, numbers, dashes, dots, and underscores. Private is the default. You can switch it to public and add a description. Connect GitHub before publishing.

> On a phone: Git lives in the same overlay as Files, so the editor is covered while you review a branch or a diff. The diff itself is another dialog on top. You can commit and push, but a PC is the better place when you want the diff and the code on screen together. See [Mobile](mobile.md).
