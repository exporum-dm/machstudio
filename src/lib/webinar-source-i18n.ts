export const ENGLISH_SESSION_FIELDS = ["title", "description", "speaker", "speakerCompany", "speakerBio"] as const;

type EnglishSession = Partial<Record<(typeof ENGLISH_SESSION_FIELDS)[number], string>>;
export type WebinarSourceEnglish = {
  name?: string;
  description?: string;
  sessions: Record<string, EnglishSession>;
};

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function text(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.slice(0, 10_000) : undefined;
}

export function normalizeWebinarSourceEnglish(value: unknown, sessionIds: readonly string[]): WebinarSourceEnglish {
  const source = record(value);
  const rows = record(source.sessions);
  const sessions: WebinarSourceEnglish["sessions"] = {};
  for (const id of sessionIds) {
    const row = record(rows[id]);
    const localized = Object.fromEntries(ENGLISH_SESSION_FIELDS.flatMap((key) => {
      const value = text(row[key]);
      return value ? [[key, value]] : [];
    })) as EnglishSession;
    if (Object.keys(localized).length) sessions[id] = localized;
  }
  const name = text(source.name);
  const description = text(source.description);
  return { ...(name && { name }), ...(description && { description }), sessions };
}

type SourceWebinar = {
  name: string;
  description: string | null;
  config: Record<string, unknown>;
  sessions: ReadonlyArray<{ id: string }>;
};

export function hasWebinarSourceEnglish(webinar: Pick<SourceWebinar, "config" | "sessions">): boolean {
  const english = normalizeWebinarSourceEnglish(webinar.config.sourceEnglish, webinar.sessions.map((session) => session.id));
  return Boolean(english.name || english.description || Object.keys(english.sessions).length);
}

export function localizeWebinarSource<T extends SourceWebinar>(webinar: T, locale: string | undefined): T {
  if (locale !== "en") return webinar;
  const english = normalizeWebinarSourceEnglish(webinar.config.sourceEnglish, webinar.sessions.map((session) => session.id));
  return {
    ...webinar,
    name: english.name ?? webinar.name,
    description: english.description ?? webinar.description,
    sessions: webinar.sessions.map((session) => ({ ...session, ...english.sessions[session.id] })),
  };
}
