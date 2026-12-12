import { config } from "dotenv";

// Load .env before ./index creates the pg Pool (which reads DATABASE_URL).
config();
