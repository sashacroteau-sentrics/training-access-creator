# Sentrics Training Access

For the VS Code setup and first sign-in, see [START-HERE.md](START-HERE.md).

## Local preview on this Mac

Double-click **Start Local Preview.command** in this folder. Keep its Terminal window open and visit the local address printed there. The preview normally runs at http://127.0.0.1:4190/. For the first local administrator password, open http://127.0.0.1:4190/?setup=owner and follow the owner verification prompt. Use the regular sign-in page on subsequent visits.

On the homepage, search for **Juniper**. Open **Juniper Grove (Demo)** and select **Correct course assignments**. If the group has no saved guide, select **Create guide** beside its name. In a fresh demo, try this upgrade. Under **Currently assigned courses**, request removal of **CompanionOne essentials**. Under **Training to add**, add **Ensure essentials**. The review lists one addition, one removal, and two retained courses. Two sample learners receive the new course when automatic assignment is checked. Enter a different community name to create a sample group.

**Request history** holds submitted requests. Resume interrupted work or download a one-page access guide. The administrator uses **Management** to edit or import product mappings. Each mapping row contains a product, course code, and course name. Treat course codes as text.

## Portal access

People sign in with their approved email and a portal password. In **Management → User access**, the administrator grants a role and issues a temporary password. Copy the sign-in message and share it privately with the recipient. The administrator can re-copy a new, unused temporary password until its original 24-hour expiration. Earlier invitations support copying the portal link and username. A replacement requires a separate confirmation. User access also shows the last recorded successful portal sign-in and workspace access. The recipient signs in and sets a personal password before opening the workspace. Later, **Profile** lets them change their password. If they forget it, the administrator issues a new temporary password. This ends earlier password sessions. The two assignable roles are **Team member** and **Manager**. Team members search, create, correct and download guides, and work with training requests. Managers have the same workflow and manage access for team members. The configured administrator controls manager appointments, role changes, product mappings and the LMS connection. Existing project-manager accounts keep the Manager role when the database upgrades. Removing access takes effect on the next portal operation.

## Local data and checks

The development server uses the portal sign-in and a verified loopback identity for initial administrator setup. Its local D1 database under `.wrangler/state/` stores sample groups, enrollments, mappings, user roles, password hashes, sessions, and request progress. The local preview applies the included migrations and seeds example data. The local launcher creates ignored owner and vault settings if missing.

Run `node --test tests/local-workflows.test.mjs` with the bundled Node.js runtime for the isolated workflow checks. The tests use an in-memory database. Use `node scripts/run-framework.mjs build` to build on this Mac.

## Private ChatGPT Sites test

For a shared pilot, allow the link to reach the sign-in page and keep portal access restricted to the approved roster. Set the configured owner email and the encrypted vault setting. The owner opens `/?setup=owner` to verify their existing owner identity and set their first portal password. Select `TALENTLMS_MODE=read_only` to enable the administrator’s **Management → Connection** form. Enter the TalentLMS REST key there and select **Test and save key**. The test checks the groups and courses endpoints. A failed check preserves any previously verified key. Read-only mode permits searches and course previews and rejects LMS writes on the server. First deployment contains no sample communities or credentials from the Mac. The staff guide pilot uses `guide_pilot`.

## Local development

The development route always uses the local sample catalog. A database seeded for preview also rejects live connections. The staff pilot uses verified product-to-course mappings and separate storage.


## Community guide library

The administrator selects **Management → Guide import → Import all LMS groups** to create a shared guide for each current group. Repeating the import picks up new groups and names. Existing guide links and revisions stay intact. Managers and team members have no import permission. Home and the repository search the saved group list without calling TalentLMS. Before the first import, Home searches the LMS directly. **Check TalentLMS for newer groups** runs a live lookup using the saved REST API key. Opening a guide reads current assignments. The PDF uses the current verified group key at download time. The local preview uses sample groups. Each result uses the LMS group ID to look up its guide. **Guide repository** browses saved guides. A saved guide has a stable address such as `/?guide=7`, based on its TalentLMS group ID. Existing completed portal requests appear automatically. Previously distributed PDF files are not imported.

Open a guide to read current group assignments through the server’s LMS connection. The detail shows when the check completed. If the connection is unavailable, portal users can inspect the dated, last-saved list. **Correct course assignments** opens the course picker for the same group. Verification makes the correction current and preserves the earlier selection in **Previous revisions**. Downloading the handout reads the current group key and creates no database revision.

For an existing LMS group, select **Open guide** to view its current courses or **Create guide** to save its first guide in the repository. Creation verifies the group key and reads its courses without changing TalentLMS. If two people create the same guide at once, both reach the same guide. Use **New LMS Guide** for a new group or course changes.

## Overnight group check

The ChatGPT Site exposes one administrator-only action, `check_overnight_lms_groups`, for the linked overnight schedule. The check reads the LMS group list and updates the shared repository. **Management → Guide import** shows the last successful comparison and links to newly observed groups without a matching portal creation request. A regular import does not reset this comparison. A failed check leaves the previous successful result intact. Retrying a successful check on the same Eastern date returns its saved report.

## GitHub and AWS Lightsail

The `lightsail/` entry point targets one Linux Lightsail **instance** with persistent disk. The Mac preview continues using local D1. Both runtimes share the portal UI, request logic, guide generator, and SQLite schema.

Use this site folder as the GitHub repository root. The included GitHub Actions workflow runs the tests and builds the Lightsail frontend on Linux. It has read-only repository permissions and no deployment step. Keep runtime secrets, databases, and generated outputs outside version control.

From a checkout with Node.js 24 and npm:

```sh
npm ci
npm test
npm run build:lightsail
```

The browser files are in `out/lightsail/`. `npm run start:lightsail` starts the Node API on loopback port 3000. Its first start applies the SQL migrations to **training-access.sqlite** in `PORTAL_DATA_DIR`. Keep this directory on persistent disk outside the web root, across checkouts, restarts and upgrades. Back up SQLite with its online backup command or stop the service before copying the database and its companion files.

For an authorized rollout, run Node under a service account. Set the following outside Git:

| Setting | Purpose |
| --- | --- |
| `PORTAL_PUBLIC_ORIGIN` | Exact HTTPS origin used by browsers, without a trailing slash |
| `PORTAL_OWNER_EMAIL` | Sign-in email for the administrator |
| `PORTAL_DATA_DIR` | Absolute path to a writable private data directory |
| `LMS_VAULT_KEY` | Persistent base64-encoded 32-byte encryption key for an approved live connection |

After setting the service environment, run `node lightsail/setup-owner.mjs` as the service account on the instance. Enter a personal password twice at the hidden prompts. The command sets the initial password for `PORTAL_OWNER_EMAIL` in the same persistent database used by the API. It refuses to replace an existing administrator password.

Set `PORTAL_HOSTNAME` for Caddy and adjust the web root in `lightsail/Caddyfile.example` to point to the built files. Caddy terminates HTTPS and forwards API requests to loopback. The portal manages sign-in, staff passwords, and roles. Direct public traffic to the HTTPS gateway. Keep the Node listener on loopback.

For a previous Caddy Basic Auth installation, reuse its existing `PORTAL_DATA_DIR` and owner email. Initialize the owner password, switch Caddy to the supplied configuration, then restart the service with the default password mode. Existing approved accounts keep their roles, guide records, and community report assignments. Issue each person a portal password before they sign in. An installation temporarily retaining its old gateway and API clients can explicitly select `PORTAL_AUTH_MODE=legacy_gateway` with the original `PORTAL_PROXY_TOKEN` of at least 32 characters. That mode requires the gateway to verify the user and overwrite the email and token headers on every forwarded request.

Live LMS access is disabled by default. The staff pilot uses separate storage, `TALENTLMS_MODE=guide_pilot`, and an administrator-configured REST key. Approved team members, managers, and administrators create groups and guides for any community after searching. Staff also save guides from existing group assignments. Administrators apply course changes to existing groups. Administrators oversee community reports. Managers and team members see learner progress only for communities assigned in Management, Report access. Revoking portal access removes these assignments. GitHub carries the application code. Transfer the portal database separately at cutover to preserve guides, revisions, roles, and mappings. Configure the connection and nightly schedule on AWS, and redirect old guide links if the site address changes. The GitHub workflow and local tests use fixtures. AWS provisioning, repository publication, and deployment are separate approval steps.
