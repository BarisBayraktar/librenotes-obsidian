# LibreNotes test app

Runs the plugin's current source in a plain Electron window, without Obsidian.

```sh
npm install     # first time only
npm start       # rebuilds from ../src, then opens the window
```

It needs `electron` on your PATH and the main project's `npm install`.

- Notebooks are saved in `test-app/vault`, separate from your real vault. Delete that folder to start over.
- Ctrl+P opens the command palette, F5 reloads, F12 opens the developer tools.
- **Test note** opens a box for pasting copied text, page links and snips.

`obsidian-shim.js` imitates only the parts of Obsidian that the plugin uses. Pop-out audience windows,
embeds in Markdown notes, custom hotkeys and Obsidian's own mobile app are not covered, so do a final check in Obsidian.
