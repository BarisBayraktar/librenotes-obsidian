# Privacy Guarantee

LibreNotes for Obsidian is designed from the ground up as a **100% local-first** application:

1. **Zero Telemetry & Zero Analytics:** LibreNotes contains no analytics, crash reporters, tracking pixels, update pings, or third-party SDKs.
2. **Zero Mandatory Accounts or Cloud Services:** Your notebooks live strictly inside your local Obsidian vault. Synchronization is left completely to whatever sync mechanism you trust (Syncthing, Obsidian Sync, Git, VaultSync, Nextcloud, WebDAV, SFTP, or none at all).
3. **Zero Silent Network Requests:** Under default settings, LibreNotes makes **zero** network requests. This is enforced automatically on every build via `npm run audit:privacy`.
4. **Offline Handwriting, Math & Search:** Handwriting recognition, personal handwriting training, 2D math-to-LaTeX parsing, PDF import/export, SVG/Markdown export, cover/sticker rendering, and full-text search all execute 100% locally on your device.
5. **Strictly Opt-In Local AI & Offline Speech-to-Text:**
   - Both `localAi.enabled` and `speechToText.enabled` default to `false`.
   - `SpeechTranscriber` refuses non-localhost URLs unconditionally so microphone audio never leaves your device.
   - `LocalAiBridge` requires explicit consent, defaults to `http://127.0.0.1:11434`, enforces `localhostOnly: true` by default, and executes **only** when manually invoked by the user.
