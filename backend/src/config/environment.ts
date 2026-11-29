import { existsSync } from "node:fs";
import { loadEnvFile } from "node:process";
import { z } from "zod";
import { application } from "../../../shared/constants/application.js";

const port = (fallback: number) =>
  z.coerce.number().int().min(1).max(65535).default(fallback);

const environmentSchema = z
  .object({
    APP_NAME: z.string().trim().min(1).default(application.name),
    APP_VERSION: z
      .string()
      .regex(/^\d+\.\d+\.\d+$/)
      .default(application.version),
    BACKEND_HOST: z.literal("127.0.0.1").default("127.0.0.1"),
    BACKEND_PORT: port(4317),
    FRONTEND_PORT: port(5173),
    NODE_ENV: z
      .enum(["development", "test", "production"])
      .default("development"),
  })
  .refine((config) => config.FRONTEND_PORT !== config.BACKEND_PORT, {
    path: ["FRONTEND_PORT"],
    message: "Frontend and backend ports must differ.",
  });

export type Environment = z.infer<typeof environmentSchema>;

export function parseEnvironment(
  values: Readonly<Record<string, string | undefined>>,
  mode: "native" | "container" = "native",
) {
  const result = environmentSchema.safeParse(values);
  if (!result.success) {
    const keys = [
      ...new Set(result.error.issues.map((issue) => issue.path.join("."))),
    ];
    throw new Error(`Invalid environment configuration: ${keys.join(", ")}.`);
  }
  return {
    ...result.data,
    LISTEN_HOST: mode === "container" ? "0.0.0.0" : result.data.BACKEND_HOST,
  } as const;
}

export function loadEnvironment() {
  if (process.env.OTTA_CONTAINER === "1" && existsSync("/.dockerenv")) {
    return parseEnvironment(process.env, "container");
  }
  try {
    loadEnvFile(".env");
  } catch (error) {
    if (!(
      error instanceof Error &&
      "code" in error &&
      error.code === "ENOENT"
    )) {
      throw new Error("Unable to load the root environment file.", {
        cause: error,
      });
    }
  }
  return parseEnvironment(process.env);
}
