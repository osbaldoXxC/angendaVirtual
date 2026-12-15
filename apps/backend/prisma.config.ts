import { defineConfig } from "prisma/config";

const databaseUrl = process.env.DATABASE_URL;

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations" },
  // Generating the client does not require a database connection.
  ...(databaseUrl ? { datasource: { url: databaseUrl } } : {}),
});
