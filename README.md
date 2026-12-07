🧹 Node Modules Finder (Web Version)
A developer utility tool built with Next.js that helps you explore, visualize, and manage node_modules folders within your project. Perfect for developers working with monorepos, legacy codebases, or simply trying to clean up disk space.

⚠️ This version is a local-only web app designed for development environments. Do not deploy to production without implementing security measures.

🔍 Why Do We Need This?
Modern JavaScript applications often suffer from node_modules bloat—multiple layers of nested dependencies that:

Eat up huge amounts of disk space.

Cause longer build times and GitHub CI delays.

Introduce duplicated packages and dependency confusion.

Are not easy to track or clean manually.

This app helps you:
✅ Quickly scan the structure of node_modules folders
✅ Understand what dependencies are installed
✅ Identify suspicious or bloated packages
✅ Serve as a base for cleanup scripts or integrations

✨ Features
🚀 Built with Next.js

🧠 Server-side file system access using Node.js fs

📂 Visual representation of node_modules folder structure

♻️ Instant refresh on reload or revisit

🧱 Modular file utility logic for reuse and testing

📦 Tech Stack
Next.js (App Router or Pages Router)

React

Node.js (fs, path)

TypeScript (optional)

🚀 Getting Started
1. Clone the Repository
bash

git clone https://github.com/your-username/node-modules-finder-web.git
cd node-modules-finder-web

2. Install Dependencies
bash

npm install
# or
yarn install
3. Start the Local Dev Server
bash

npm run dev
# or
yarn dev
### Fast scanning

The scanner searches your Desktop by default. To scan only your projects, set
`SCAN_ROOT=C:/Users/Asus/Desktop/zafran-projects` in `.env.local` and restart the server.
Only configure roots on the server; the API does not accept arbitrary client paths.

`GET /api/scan` returns `202` with partial `results`, `status: "running"`, and
directory counters while scanning. Poll until it returns `200` and
`status: "complete"`. Root failures return `500`; unreadable subdirectories are
counted in `skippedDirectories`. The UI polls automatically and displays results
as they arrive, in batches of 100 rows.

Traversal uses up to 32 asynchronous directory reads with directory-entry types,
avoiding a separate stat call for each file. It does not descend into
`node_modules`, `.git`, `.next`, `.turbo`, `.cache`, `.parcel-cache`, `.yarn`, or
`.pnpm-store`, and ignores symlinks/junctions to prevent cycles. Projects reachable
only through links are therefore not included.

Concurrent callers share one scan. Completed snapshots are cached for 30 seconds;
`GET /api/scan?refresh=1` or the Rescan button starts a fresh scan (or joins an
existing scan). Deletion invalidates the cache. Run scanner checks with
`npm run test:scan` (Node.js 22.6+).

The background job and cache live in one persistent Node.js process, suitable for
this local utility. Multiple server instances or serverless hosting require an
external worker and shared job storage; the in-memory cache is not distributed.

### Batch deletion

The UI submits all selected folders once. `POST /api/delete` accepts `{ "paths": [...] }`
and returns `202` with a job ID. Poll `GET /api/delete?id=...` for completed-folder
counts and individual results. Three workers delete folders concurrently; another
batch receives `409` while a job is running. Progress includes failed attempts,
and failures remain selected for retry. Temporary Windows file locks are retried
twice. Deletion continues if the browser disconnects; retain the job ID to check
its status instead of submitting the batch again.

Only absolute `node_modules` directories inside the configured scan root are
accepted. Duplicate paths are merged, overlapping targets and linked targets are
rejected. The job is held in the persistent local Node process; restarting it loses
job status. Scan cache is invalidated after every finished batch. Run fixture-only
deletion checks with `npm run test:delete`.

Then visit:

arduino

http://localhost:3000
The app will scan the node_modules directory in the project root and display its structure in the browser.

⚠️ Important Notes
This is a developer tool, not a production app.

Avoid deploying this on public servers—it has access to your local file system.

Works best with Node.js projects that contain a node_modules directory in the root.

🧪 Potential Enhancements
Add delete/archive options for node_modules

Support for multiple path inputs or scanning monorepos

Disk size per dependency

Electron packaging for desktop use (already available in a separate version)

📄 License
This project is licensed under the MIT License.
Feel free to use, modify, and distribute.

🤝 Contributing
Pull requests are welcome. If you have suggestions for improvements or want to add features, feel free to fork the repo and create a PR.

