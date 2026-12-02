# Client Training Access Creator in VS Code

## On Sasha’s Mac
The working copy under `~/Developer/training-access-creator` includes Node.js and the installed dependencies. Open that folder in VS Code and choose **Terminal → Run Task → Start local portal**. The two software downloads below are for another Mac or a fresh extraction.

## Open the portable source ZIP

1. Install [Visual Studio Code for Mac](https://code.visualstudio.com/download) and [Node.js 24 for Mac](https://nodejs.org/en/download). Select version 24 on the Node download page. The macOS installer includes npm.
2. Open VS Code. Choose **File → Open Folder** and select the extracted **training-access-creator** folder. You should see `package.json`, `app`, and `server` in the Explorer.
3. Choose **Terminal → Run Task → Start local portal**. The first run downloads the locked dependencies and starts the preview. Keep the task running as you edit.

For a terminal setup, open **Terminal → New Terminal** in the project folder and run:

```sh
npm ci
npm run dev
```

## First sign-in on this Mac

Open [local administrator setup](http://127.0.0.1:4190/?setup=owner). Select **Verify administrator access** if prompted, then set your own local password. The preview uses the sample administrator email `seedy@sites.test`. Use [the local sign-in page](http://127.0.0.1:4190/) for later visits. If the terminal prints a different port, use that port for both links.

Search for **Juniper** to try the sample community workflow. Local records and accounts persist in this folder across restarts. The live pilot uses its own database and sign-in. The preview creates its own local settings, seeds sample data and needs no TalentLMS API key.

## Edit and check changes

- `app/` contains the portal pages, navigation, forms, and styles.
- `server/` contains group workflows, account access, and the TalentLMS adapter.
- `lib/` and `public/assets/` contain the guide and progress report generators, templates, and branding. Published tutorial recordings and captions are in `public/tutorials/`.
- `db/` and `drizzle/` contain database definitions and migrations. `lightsail/` contains the standalone AWS application entry points.
- Run **Terminal → Run Task → Run portal tests** or use `npm test`. Use `npm run build:lightsail` to build the AWS frontend locally.

Save a file to see changes in the running preview. Stop the preview with **Control+C** in its terminal. If a separate preview is already running, follow the address printed by the task. The README includes the production setup. This handoff contains source and build instructions. Secrets, pilot records, installed packages, and Git history are excluded.
