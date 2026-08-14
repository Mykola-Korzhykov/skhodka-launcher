import "dotenv/config";
import { defineConfig } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations" },
  datasource: {
    // `generate` does not need a database connection; migrate commands still
    // require DATABASE_URL to be present in the process environment.
    url: process.env.DATABASE_URL
  }
});
