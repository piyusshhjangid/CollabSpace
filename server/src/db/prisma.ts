import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/client.js";

function connectionString() {
  const configured = process.env.DATABASE_URL;
  if (!configured) throw new Error("DATABASE_URL is not configured");
  const url = new URL(configured);
  // On Windows, Node may resolve localhost to IPv6 first while a local PostgreSQL
  // service listens only on IPv4. Keeping this narrow avoids a false connection
  // refusal without changing any deployed database URL.
  if (url.hostname.toLowerCase() === "localhost") url.hostname = "127.0.0.1";
  return url.toString();
}

const adapter = new PrismaPg({
  connectionString: connectionString(),
});

export const prisma = new PrismaClient({
  adapter,
});
