// Load .env (if present) before anything reads process.env.
// Variables already set in the real environment (platform secrets) take precedence.
// Must be the FIRST import of every entry point and of sarvam/client.ts.
import { existsSync } from "fs";

if (existsSync(".env")) process.loadEnvFile(".env");
