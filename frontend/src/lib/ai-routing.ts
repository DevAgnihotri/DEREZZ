import { modelDisplayName } from "./review/present";

export const AI_ROLE_IDS = [
  "analyst",
  "strategist",
  "skeptic",
  "synthesize",
  "verifier",
  "sorter",
  "estimator",
  "challenge_assessor",
  "reconsider",
] as const;

export type AiRoleId = (typeof AI_ROLE_IDS)[number];
export type AiProviderName = "Groq" | "Gemini" | "OpenAI" | "OpenRouter" | "Cloudflare";
declare const optionIdBrand: unique symbol;
/** Opaque server-issued identifier. The browser never infers a provider or model from it. */
export type AiOptionId = string & { readonly [optionIdBrand]: "AiOptionId" };
export type AiRouteMap = Partial<Record<AiRoleId, AiOptionId>>;
export type AiCatalogOption = { id: AiOptionId; provider: AiProviderName; model: string };
export type AiCatalogRole = { id: AiRoleId; label: string; group: string; description: string };
export type AiCatalog = {
  default_option: AiOptionId | null;
  options: AiCatalogOption[];
  roles: AiCatalogRole[];
};

const ROLE_SET = new Set<string>(AI_ROLE_IDS);
const PROVIDERS = new Set<string>(["Groq", "Gemini", "OpenAI", "OpenRouter", "Cloudflare"]);
const ID_MAX = 160;
const TEXT_MAX = 500;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const isBoundedString = (value: unknown, max: number): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= max;
export const isAiRoleId = (value: unknown): value is AiRoleId => typeof value === "string" && ROLE_SET.has(value);
export const isAiOptionId = (value: unknown): value is AiOptionId => isBoundedString(value, ID_MAX);

export function isAiCatalog(value: unknown): value is AiCatalog {
  if (!isRecord(value) || !Array.isArray(value.options) || !Array.isArray(value.roles)) return false;
  const optionIds = new Set<string>();
  for (const option of value.options) {
    if (
      !isRecord(option) ||
      !isAiOptionId(option.id) ||
      !PROVIDERS.has(option.provider as string) ||
      !isBoundedString(option.model, TEXT_MAX) ||
      optionIds.has(option.id)
    ) return false;
    optionIds.add(option.id);
  }
  if (value.default_option !== null && (!isAiOptionId(value.default_option) || !optionIds.has(value.default_option))) return false;
  const roleIds = new Set<string>();
  for (const role of value.roles) {
    if (
      !isRecord(role) ||
      !isAiRoleId(role.id) ||
      !isBoundedString(role.label, 120) ||
      !isBoundedString(role.group, 120) ||
      !isBoundedString(role.description, TEXT_MAX) ||
      roleIds.has(role.id)
    ) return false;
    roleIds.add(role.id);
  }
  return true;
}

/** Trust-boundary guard. Unknown keys and unbounded values are rejected. */
export function isAiRouteMap(value: unknown): value is AiRouteMap {
  if (!isRecord(value)) return false;
  return Object.entries(value).every(([role, option]) => isAiRoleId(role) && isAiOptionId(option));
}

/** Keep known choices, discard stale ids, and fill every catalog role from the default. */
export function sanitizeAiRoutes(value: unknown, catalog: AiCatalog): AiRouteMap {
  const available = new Set(catalog.options.map((option) => option.id));
  const source = isRecord(value) ? value : {};
  const fallback = catalog.default_option ?? catalog.options[0]?.id ?? null;
  const routes: AiRouteMap = {};
  for (const role of catalog.roles) {
    const stored = source[role.id];
    if (isAiOptionId(stored) && available.has(stored)) routes[role.id] = stored;
    else if (fallback) routes[role.id] = fallback;
  }
  return routes;
}

export function optionFor(catalog: AiCatalog, routes: AiRouteMap, role: AiRoleId): AiCatalogOption | null {
  const id = routes[role];
  return id ? catalog.options.find((option) => option.id === id) ?? null : null;
}

export function routeSummary(catalog: AiCatalog | null, routes: AiRouteMap): string {
  if (!catalog || catalog.options.length === 0) return "AI unavailable";
  const selected = catalog.roles.map((role) => optionFor(catalog, routes, role.id)).filter((v): v is AiCatalogOption => v !== null);
  if (selected.length === 0) return "AI unavailable";
  const unique = [...new Map(selected.map((option) => [option.id, option])).values()];
  if (unique.length === 1) return `${unique[0].provider} · ${modelDisplayName(unique[0].model)}`;
  const providers = [...new Set(unique.map((option) => option.provider))];
  return `${unique.length} models across ${providers.join(", ")}`;
}

export function roleRouteSummary(catalog: AiCatalog, routes: AiRouteMap, roles: readonly AiRoleId[]): string {
  const selected = roles.map((role) => optionFor(catalog, routes, role)).filter((v): v is AiCatalogOption => v !== null);
  const unique = [...new Map(selected.map((option) => [option.id, option])).values()];
  if (unique.length === 0) return "the AI team";
  const label = (option: AiCatalogOption) => {
    const model = modelDisplayName(option.model);
    return model.toLowerCase().startsWith(option.provider.toLowerCase()) ? model : `${model} on ${option.provider}`;
  };
  if (unique.length === 1) return label(unique[0]);
  return unique.map(label).join(", ");
}
