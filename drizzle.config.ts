import "dotenv/config";
import { defineConfig } from "drizzle-kit";
const url = process.env.DATABASE_URL;
if (!url) throw new Error("Set DATABASE_URL before running Drizzle Kit");
export default defineConfig({
  dialect: "postgresql",
  schema: "./src/db/schema.ts",
  dbCredentials: { url },
});
