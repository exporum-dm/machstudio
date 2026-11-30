import "server-only";

export function configuredSenderDomains(workspaceId: string): string[] {
  try {
    const domains: unknown = JSON.parse(process.env.COLLECT_EMAIL_SENDER_DOMAINS || "{}")[workspaceId];
    return Array.isArray(domains) ? domains.filter((domain): domain is string => typeof domain === "string").map((domain) => domain.trim().toLowerCase()) : [];
  } catch { return []; }
}

function lookupKey() {
  return process.env.RESEND_DOMAIN_LOOKUP_API_KEY || process.env.RESEND_API_KEY;
}

export function isCollectAccountWorkspace(workspaceId: string) {
  return Boolean(lookupKey() && process.env.RESEND_DOMAIN_LOOKUP_WORKSPACE_ID === workspaceId);
}

type Domain = { id?: string; name?: string; status?: string; capabilities?: { sending?: string } };
type DomainList = { domains: string[]; state: "not_connected" | "unavailable" | "ready" };

export async function collectSenderDomains(workspaceId: string): Promise<DomainList> {
  const key = lookupKey();
  const ownAccount = isCollectAccountWorkspace(workspaceId);
  const allowed = new Set(configuredSenderDomains(workspaceId));
  if (!key || (!ownAccount && !allowed.size)) return { state: "not_connected", domains: [] };

  const endpoint = new URL("https://api.resend.com/domains");
  endpoint.searchParams.set("limit", "100");
  const domains = new Set<string>();
  const cursors = new Set<string>();
  const signal = AbortSignal.timeout(5000);
  try {
    for (;;) {
      const response = await fetch(endpoint, {
        headers: { Authorization: "Bearer " + key }, cache: "no-store", signal,
      });
      if (!response.ok) break;
      const page = await response.json() as { data?: Domain[]; has_more?: boolean };
      if (!Array.isArray(page.data)) break;
      for (const entry of page.data) {
        const name = entry.name?.trim().toLowerCase();
        if (name && entry.status === "verified" && entry.capabilities?.sending !== "disabled" &&
            (ownAccount || allowed.has(name))) domains.add(name);
      }
      if (!page.has_more) return { state: "ready", domains: [...domains].sort() };
      const cursor = page.data.at(-1)?.id;
      if (!cursor || cursors.has(cursor)) break;
      cursors.add(cursor);
      endpoint.searchParams.set("after", cursor);
    }
  } catch { /* Keep the existing sender during a temporary provider outage. */ }
  return { state: "unavailable", domains: [] };
}
