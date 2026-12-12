/** Typed access to the JSON samples in e2e/fixtures. Tests read data from here, never inline literals. */
import path from "node:path";
import users from "../fixtures/users.json";
import passwords from "../fixtures/passwords.json";
import requests from "../fixtures/training-requests.json";
import catalogue from "../fixtures/catalogue.json";
import settings from "../fixtures/settings.json";
import uploads from "../fixtures/uploads.json";

export type Role = "Employee" | "Manager" | "Training" | "Finance";
export const ROLES: Role[] = ["Employee", "Manager", "Training", "Finance"];

export const data = { users, passwords, requests, catalogue, settings, uploads };

/** Absolute path of a file under e2e/fixtures (for upload inputs). */
export const fixtureFile = (relative: string) => path.join(__dirname, "..", "fixtures", relative);
