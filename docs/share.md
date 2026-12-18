<!-- SPDX-License-Identifier: GPL-3.0-only -->

# Share

**Share** copies a link to the project. The link looks like `https://yp.cybwithflourish.tech/share#...`. The package is compressed into the fragment. It is not stored on a server.

The next person opens a read-only preview: file list, line counts, and the source. **Copy link** copies it again. **Copy file** copies the open file. **Open in Playground** saves a copy in that browser and opens the editor.

## Limits

The link only opens when the project has a `Move.toml` at the root. Full-stack starters keep the contract in `move/`, so a share link of those projects will not open. Use [Git](git.md) or the zip from Files for those.

If the project JSON is over 1.5 MB before compression, Share refuses and tells you to save a zip instead.

A damaged link, or one from a different version, shows an error on `/share` and a way back home.

> On a phone: Share is in the menu. The share page stacks the file list above the code and can collapse it. Opening the copy in the playground works. See [Mobile](mobile.md).
