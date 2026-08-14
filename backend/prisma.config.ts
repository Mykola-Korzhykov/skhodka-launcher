import "dotenv/config";
import { defineConfig } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations" },
  datasource: {
    // Generation does not connect; migrate commands must receive the real DATABASE_URL.
    url: process.env.DATABASE_URL ?? "postgresql://unused:unused@localhost:5432/unused"
  }
});
