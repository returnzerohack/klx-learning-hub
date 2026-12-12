/**
 * E2E environment: ports, paths and the environment the isolated backend runs with.
 * Every value can be overridden with an environment variable (see docs/E2E_TESTING.md).
 */
import fs from "node:fs";
import path from "node:path";

export const FRONTEND_DIR = path.resolve(__dirname, "..", "..");
export const PROJECT_DIR = path.resolve(FRONTEND_DIR, "..");
export const BACKEND_DIR = path.join(PROJECT_DIR, "backend");

export const BACKEND_PORT = Number(process.env.E2E_BACKEND_PORT || 8765);
export const FRONTEND_PORT = Number(process.env.E2E_FRONTEND_PORT || 3765);
export const BACKEND_URL = `http://127.0.0.1:${BACKEND_PORT}`;
export const BASE_URL = process.env.E2E_BASE_URL || `http://127.0.0.1:${FRONTEND_PORT}`;

/** Throwaway state for the run: SQLite database, generated outputs (IFCAM CSVs) and the reset snapshot. */
export const STATE_DIR = path.resolve(process.env.E2E_STATE_DIR || path.join(BACKEND_DIR, "var", "e2e"));
export const SNAPSHOT = "baseline";

function defaultPython(): string {
  const venv = path.join(BACKEND_DIR, ".venv", "bin", "python");
  return fs.existsSync(venv) ? venv : "python3";
}
export const PYTHON = process.env.E2E_PYTHON || defaultPython();

/**
 * Environment of the E2E backend. Explicit values here win over backend/.env (see app/settings.py), so the run
 * never touches the developer database, never calls an LLM provider and always allows the one-click demo sessions.
 */
export function backendEnv(): NodeJS.ProcessEnv {
  return {
    ...process.env,
    DATABASE_URL: `sqlite:///${path.join(STATE_DIR, "klx-e2e.db")}`,
    KLX_OUTPUTS_DIR: path.join(STATE_DIR, "outputs"),
    KLX_SNAPSHOTS_DIR: path.join(STATE_DIR, "snapshots"),
    KLX_ENV: "development",
    KLX_DEMO_LOGIN: "1",
    KLX_SECRET_KEY: process.env.E2E_SECRET_KEY || "e2e-only-secret-key-not-for-production-use",
    KLX_COOKIE_SECURE: "0",
    KLX_PUBLIC_URL: BASE_URL,
    KLX_CORS_ORIGINS: BASE_URL,
    // Rate limits are per process and survive database resets; a suite signs in far more often than a person.
    KLX_RATE_LOGIN_PER_MIN: "100000",
    KLX_RATE_AI_PER_MIN: "100000",
    // Deterministic assistant: no network calls to an LLM provider, answers built from the rules engine.
    LLM_PROVIDER: "none",
    PYTHONUNBUFFERED: "1",
  };
}
