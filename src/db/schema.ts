import { bigint, doublePrecision, integer, jsonb, pgTable, serial, text, timestamp } from "drizzle-orm/pg-core";

// Наборы исторических данных (сами свечи лежат в файлах data/datasets/<id>.bin)
export const datasets = pgTable("datasets", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  assetClass: text("asset_class").notNull(),
  symbolKey: text("symbol_key").notNull(),
  baseMin: integer("base_min").notNull().default(1),
  status: text("status").notNull().default("downloading"), // downloading | ready | error
  progress: doublePrecision("progress").notNull().default(0),
  message: text("message").notNull().default(""),
  sources: jsonb("sources").notNull().default([]),
  bars: integer("bars").notNull().default(0),
  fromTs: bigint("from_ts", { mode: "number" }),
  toTs: bigint("to_ts", { mode: "number" }),
  fundingPoints: integer("funding_points").notNull().default(0),
  gaps: integer("gaps").notNull().default(0),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

// Задачи оптимизации
export const jobs = pgTable("jobs", {
  id: serial("id").primaryKey(),
  datasetId: integer("dataset_id").notNull(),
  title: text("title").notNull().default(""),
  status: text("status").notNull().default("running"), // running | done | error | cancelled
  progress: doublePrecision("progress").notNull().default(0),
  message: text("message").notNull().default(""),
  config: jsonb("config").notNull().default({}),
  results: jsonb("results"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  finishedAt: timestamp("finished_at"),
});
