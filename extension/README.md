# ReturnZero for Chrome

The KLX Learning Hub companion in a Chrome side panel. It talks to the same hub API as the web app, with the same role permissions.

What it does:

- **Ask questions** about compliance, deadlines, training and KPIs.
- **Assign, approve, reject, remind and enrol.** "Assign C00043 to Ana Silva by 2027-03-31", "approve pending requests", "remind my team". You see a card for each action and nothing runs until you press **Confirm**. You can change the type, due date or comment first.
- **Analyse a CSV or Excel file.** Use 📎, or drop the file on the panel. The file is read in memory on the server and is not stored.
- **Open hub screens.** Click the mascot for the list, or type "open compliance".
- **Ask about text on any page.** Select text, right-click and choose **Ask ReturnZero about “…”**.
- **Optional floating mascot** in the bottom-left corner of every page. Turn it on in the options.

## Install (unpacked)

1. Open `chrome://extensions` and turn on **Developer mode**.
2. Click **Load unpacked** and choose this `extension/` folder.
3. Pin ReturnZero, then click it (or press Alt+Shift+K) to open the side panel.
4. Enter the hub address (the web app, e.g. `http://localhost:3000` or your server's URL), pick a role and sign in. Chrome asks for access to that address only.

Needs Chrome 116 or later.

## Package for the Chrome Web Store

```bash
cd extension && zip -r ../returnzero-extension.zip . -x "README.md"
```

Upload the zip in the Chrome Web Store developer dashboard.

## Notes

- The extension signs in on its own. A hub tab opened from the panel asks you to sign in there too.
- Site access: the hub address only, requested at sign-in. The floating mascot needs access to all sites; Chrome asks only if you turn it on. It adds a button and reads nothing from the page.
- Files: `manifest.json`, `background.js` (side panel, context menu, floating script), `sidepanel.*` (the companion), `options.*`, `floating.js`, `shared.js` (API and settings), `mascot.svg`, `icons/`.
