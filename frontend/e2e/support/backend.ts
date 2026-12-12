/** Resets the isolated E2E backend to the initialized baseline, so every test starts from the same data. */
import { execFileSync } from "node:child_process";
import { BACKEND_DIR, PYTHON, SNAPSHOT, backendEnv } from "./env";

/**
 * Restores the snapshot written by `python -m app.cli init` when the E2E backend started. The running API keys its
 * in-memory cache on a version stored in the database, so it serves the restored data on the next request.
 * Restoring also clears sessions, notifications, audit rows, uploads and approvals created by earlier tests.
 */
export function resetBackend(): void {
  execFileSync(PYTHON, ["-m", "app.cli", "restore", SNAPSHOT], {
    cwd: BACKEND_DIR,
    env: backendEnv(),
    stdio: ["ignore", "ignore", "pipe"],
    timeout: 60_000,
  });
}
