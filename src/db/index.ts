import { drizzle } from "drizzle-orm/libsql";
import { createClient } from "@libsql/client";

export function createDB(url: string, authToken: string) {
  const client = createClient({ url, authToken });
  return drizzle(client);
}
