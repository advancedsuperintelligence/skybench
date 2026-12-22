/**
 * Canonical major-lab model release date registry used by SkyBench's 2D Grid
 * and Frontier Bias ranking so worlds built with newly released models surface first.
 *
 * Public Identity: @advancedsuperintelligence
 * License: 0BSD
 */

export interface ModelReleaseInfo {
  released_at: string; // YYYY-MM-DD
  label: string;
}

interface ReleaseRule {
  match: RegExp;
  released_at: string;
  label: string;
}

const RELEASE_RULES: ReleaseRule[] = [
  // December 2026 frontier & stealth checkpoint releases
  { match: /gpt[\s-]*6\.3\s*astra|astra\s*6\.3/i, released_at: "2026-12-11", label: "Dec 11, 2026" },
  { match: /opus\s*5\.6/i, released_at: "2026-12-10", label: "Dec 10, 2026" },
  { match: /glm[\s-]*5\.4/i, released_at: "2026-12-10", label: "Dec 10, 2026" },
  { match: /gemini\s*(?:4\s*)?neon/i, released_at: "2026-12-09", label: "Dec 9, 2026" },
  { match: /gemini\s*4/i, released_at: "2026-12-09", label: "Dec 9, 2026" },
  { match: /sonnet\s*5\.6/i, released_at: "2026-12-08", label: "Dec 8, 2026" },
  { match: /opus\s*5\.5/i, released_at: "2026-12-07", label: "Dec 7, 2026" },
  { match: /haiku\s*5\.5/i, released_at: "2026-12-07", label: "Dec 7, 2026" },
  { match: /sol\s*6\.1/i, released_at: "2026-12-06", label: "Dec 6, 2026" },
  { match: /tinsel\s*alpha/i, released_at: "2026-12-05", label: "Dec 5, 2026" },
  { match: /spark\s*1\.3/i, released_at: "2026-12-05", label: "Dec 5, 2026" },
  { match: /minimax\s*m4/i, released_at: "2026-12-04", label: "Dec 4, 2026" },
  { match: /ember\s*1\.1/i, released_at: "2026-12-04", label: "Dec 4, 2026" },
  { match: /gpt[\s-]*6\.2\s*astra/i, released_at: "2026-12-03", label: "Dec 3, 2026" },

  // November 2026 releases
  { match: /step[\s-]*5/i, released_at: "2026-11-30", label: "Nov 30, 2026" },
  { match: /gpt[\s-]*6\.2/i, released_at: "2026-11-25", label: "Nov 25, 2026" },
  { match: /gpt[\s-]*6\b/i, released_at: "2026-11-10", label: "Nov 10, 2026" },
  { match: /fable\s*5\.2/i, released_at: "2026-11-05", label: "Nov 5, 2026" },

  // October 2026 and earlier
  { match: /opus\s*5|fable\s*5/i, released_at: "2026-10-20", label: "Oct 20, 2026" },
  { match: /gemini\s*3\.1/i, released_at: "2026-08-15", label: "Aug 15, 2026" },
  { match: /gemini\s*3/i, released_at: "2026-06-15", label: "Jun 15, 2026" },
  { match: /chatgpt/i, released_at: "2026-06-01", label: "Jun 1, 2026" },
  { match: /^claude$/i, released_at: "2026-10-15", label: "Oct 15, 2026" },
];

export function resolveModelRelease(
  aiCompany: string,
  modelName: string,
  fallbackCreatedAt?: string
): ModelReleaseInfo {
  const combined = `${aiCompany || ""} ${modelName || ""}`.trim();
  const cleanModel = (modelName || "").trim();
  for (const rule of RELEASE_RULES) {
    if (rule.match.test(cleanModel) || rule.match.test(combined)) {
      return { released_at: rule.released_at, label: rule.label };
    }
  }
  const iso = (fallbackCreatedAt || "").slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) {
    return { released_at: iso, label: iso };
  }
  return { released_at: "2026-01-01", label: "2026" };
}
