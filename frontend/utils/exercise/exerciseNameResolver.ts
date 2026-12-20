import {
  getExerciseMuscleGroups,
  matchExerciseAnatomyTokens,
  type ExerciseAnatomyMatch,
} from '../muscle/mapping/exerciseAnatomy';
import { EXERCISE_ALIASES } from './exerciseNameAliases';
import { RELAXED_STOP_TOKENS, STOP_TOKENS } from './exerciseNameTokens';

export type ExerciseNameResolveMethod =
  | 'exact'
  | 'case_insensitive'
  | 'alias'
  | 'normalized_exact'
  | 'normalized_case_insensitive'
  | 'fuzzy'
  | 'representative'
  | 'none';

export interface ExerciseNameResolution {
  name: string;
  method: ExerciseNameResolveMethod;
}

export interface ExerciseNameResolver {
  resolve: (rawName: string) => ExerciseNameResolution;
}

export type ExerciseNameResolverMode = 'strict' | 'relaxed';

export interface ExerciseNameMuscleInfo {
  primary_muscle?: string;
  secondary_muscle?: string;
}

export interface ExerciseNameResolverOptions {
  mode?: ExerciseNameResolverMode;
  /**
   * Optional muscle metadata keyed by canonical candidate name. Supplying it
   * enables anatomy-aware resolution: names that state a muscle
   * ("Tibialis Raise", "Biceps Femoris Curl") only match candidates whose
   * primary or secondary muscles include that group.
   */
  candidateMuscles?: ReadonlyMap<string, ExerciseNameMuscleInfo>;
}

const collapseSpaces = (s: string): string => s.replace(/\s+/g, ' ').trim();

const stripParensContent = (s: string): string =>
  collapseSpaces(String(s ?? '').replace(/\([^)]*\)|\[[^\]]*\]|\{[^}]*\}/g, ' '));

const removeBracketChars = (s: string): string => collapseSpaces(s.replace(/[()\[\]{}]/g, ' '));

const normalizeDashes = (s: string): string => s.replace(/[\u2010-\u2015]/g, '-');



const COMPOUND_WORD_MAP: Record<string, string> = {
  tricep: 'triceps',
  bicep: 'biceps',
  dumbbells: 'dumbbell',
  barbells: 'barbell',
  kettlebells: 'kettlebell',
  plates: 'plate',
  chin: 'chinup',
};
const COMPOUND_RE = /pull\s*down|push\s*down|chin\s*up|pull\s*up|\b(tricep|bicep|dumbbells|barbells|kettlebells|plates|chin)\b/g;

const normalizeCompoundTokens = (lower: string): string => {
  return lower.replace(COMPOUND_RE, (match, word) => {
    if (word) return COMPOUND_WORD_MAP[word as string] ?? match;
    if (match === 'pull down' || match === 'pulldown') return 'pulldown';
    if (match === 'push down' || match === 'pushdown') return 'pushdown';
    if (match === 'chin up' || match === 'chinup') return 'chinup';
    if (match === 'pull up' || match === 'pullup') return 'pullup';
    return match;
  });
};

export const normalizeExerciseNameBasic = (name: string): string => {
  return collapseSpaces(normalizeDashes(String(name ?? '')).trim());
};

const normalizedAliasKeyCache = new Map<string, string>();
const normalizeAliasKey = (name: string): string => {
  const raw = String(name ?? '');
  const cached = normalizedAliasKeyCache.get(raw);
  if (cached !== undefined) return cached;
  const base = raw
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  const normalized = normalizeCompoundTokens(base);
  if (normalizedAliasKeyCache.size < 20000) normalizedAliasKeyCache.set(raw, normalized);
  return normalized;
};

const isNumericToken = (token: string): boolean => {
  if (!token) return false;
  const first = token.charCodeAt(0);
  if (first >= 48 && first <= 57) {
    for (let i = 1; i < token.length; i++) {
      const c = token.charCodeAt(i);
      if (c < 48 || c > 57) return false;
    }
    return true;
  }
  if (first === 118 && token.length > 1) {
    for (let i = 1; i < token.length; i++) {
      const c = token.charCodeAt(i);
      if (c < 48 || c > 57) return false;
    }
    return true;
  }
  return false;
};

const tokensFromNormalizedKey = (normalized: string, mode: ExerciseNameResolverMode): ReadonlySet<string> => {
  const stop = mode === 'relaxed' ? RELAXED_STOP_TOKENS : STOP_TOKENS;
  const tokens = new Set<string>();
  for (const token of normalized.split(' ')) {
    if (!token || isNumericToken(token) || stop.has(token)) continue;
    tokens.add(token);
  }
  return tokens;
};

const tokenArrayFromNormalizedKey = (normalized: string, mode: ExerciseNameResolverMode): string[] => {
  const stop = mode === 'relaxed' ? RELAXED_STOP_TOKENS : STOP_TOKENS;
  const tokens: string[] = [];
  for (const token of normalized.split(' ')) {
    if (!token || isNumericToken(token) || stop.has(token)) continue;
    if (!tokens.includes(token)) tokens.push(token);
  }
  return tokens;
};

const toTokenSet = (name: string, mode: ExerciseNameResolverMode): ReadonlySet<string> => {
  return tokensFromNormalizedKey(normalizeAliasKey(removeBracketChars(name)), mode);
};

const toNameTokens = (name: string): string[] =>
  normalizeAliasKey(removeBracketChars(name)).split(' ').filter((token) => token.length > 0);

const intersects = (a: ReadonlySet<string>, b: ReadonlySet<string>): boolean => {
  if (a.size === 0 || b.size === 0) return false;
  for (const value of a) if (b.has(value)) return true;
  return false;
};

interface ExerciseNameCandidate {
  name: string;
  index: number;
  tokens: readonly string[];
}

interface CandidateDetails {
  movementTokens: ReadonlySet<string>;
  anatomy: ExerciseAnatomyMatch;
  primaryGroups: ReadonlySet<string>;
  secondaryGroups: ReadonlySet<string>;
}

const jaccard = (a: ReadonlySet<string>, b: ReadonlySet<string>): number => {
  if (a.size === 0 && b.size === 0) return 1;
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  for (const t of a) if (b.has(t)) inter += 1;
  const union = a.size + b.size - inter;
  return union > 0 ? inter / union : 0;
};

const jaccardCandidate = (a: ReadonlySet<string>, b: readonly string[]): number => {
  if (a.size === 0 && b.length === 0) return 1;
  if (a.size === 0 || b.length === 0) return 0;
  let inter = 0;
  for (const t of a) if (b.includes(t)) inter += 1;
  const union = a.size + b.length - inter;
  return union > 0 ? inter / union : 0;
};

const overlapCoefficientCandidate = (a: ReadonlySet<string>, b: readonly string[]): number => {
  if (a.size === 0 && b.length === 0) return 1;
  if (a.size === 0 || b.length === 0) return 0;
  let inter = 0;
  for (const t of a) if (b.includes(t)) inter += 1;
  const denom = Math.min(a.size, b.length);
  return denom > 0 ? inter / denom : 0;
};

export const createExerciseNameResolver = (
  candidateNames: Iterable<string>,
  options?: ExerciseNameResolverOptions
): ExerciseNameResolver => {
  const mode: ExerciseNameResolverMode = options?.mode ?? 'strict';
  const candidates = Array.from(candidateNames);

  const exactSet = new Set(candidates);
  let lowerMap: Map<string, string> | null = null;
  const ensureLowerMap = (): Map<string, string> => {
    if (!lowerMap) {
      lowerMap = new Map<string, string>();
      for (const n of candidates) {
        const lower = n.toLowerCase();
        if (!lowerMap.has(lower)) lowerMap.set(lower, n);
      }
    }
    return lowerMap;
  };

  let normalizedKeys: string[] | null = null;
  let normalizedKeyMap: Map<string, string> | null = null;
  const ensureNormalizedKeys = (): string[] => {
    if (!normalizedKeys) {
      normalizedKeys = candidates.map((n) => normalizeAliasKey(n));
    }
    return normalizedKeys;
  };
  const ensureNormalizedKeyMap = (): Map<string, string> => {
    if (!normalizedKeyMap) {
      const map = new Map<string, string>();
      const keys = ensureNormalizedKeys();
      for (let i = 0; i < candidates.length; i++) {
        const key = keys[i];
        if (!map.has(key)) map.set(key, candidates[i]);
      }
      normalizedKeyMap = map;
    }
    return normalizedKeyMap;
  };

  const candidateMuscles = options?.candidateMuscles;
  const emptyTokens = new Set<string>();
  const emptyAnatomy: ExerciseAnatomyMatch = { groups: emptyTokens, tokens: emptyTokens };

  let tokenIndex: ExerciseNameCandidate[] | null = null;
  let tokenFrequency: Map<string, number> | null = null;
  let tokenPostings: Map<string, number[]> | null = null;
  let rareTokenLimit = 5;
  const detailsCache = new WeakMap<ExerciseNameCandidate, CandidateDetails>();

  const getCandidateDetails = (candidate: ExerciseNameCandidate): CandidateDetails => {
    const cached = detailsCache.get(candidate);
    if (cached) return cached;
    const anatomy = candidateMuscles ? matchExerciseAnatomyTokens(toNameTokens(candidate.name)) : emptyAnatomy;
    const muscles = candidateMuscles?.get(candidate.name);
    const groups = muscles ? getExerciseMuscleGroups(muscles.primary_muscle, muscles.secondary_muscle) : undefined;
    const details: CandidateDetails = {
      movementTokens: candidateMuscles
        ? new Set(candidate.tokens.filter((token) => !anatomy.tokens.has(token)))
        : new Set(candidate.tokens),
      anatomy,
      primaryGroups: groups?.primary ?? emptyTokens,
      secondaryGroups: groups?.secondary ?? emptyTokens,
    };
    detailsCache.set(candidate, details);
    return details;
  };

  const ensureTokenIndex = (): ExerciseNameCandidate[] => {
    if (tokenIndex) return tokenIndex;
    const keys = ensureNormalizedKeys();
    const index: ExerciseNameCandidate[] = new Array(candidates.length);
    for (let candidateIndex = 0; candidateIndex < candidates.length; candidateIndex++) {
      index[candidateIndex] = {
        name: candidates[candidateIndex],
        index: candidateIndex,
        tokens: tokenArrayFromNormalizedKey(keys[candidateIndex], mode),
      };
    }
    tokenIndex = index;
    tokenFrequency = candidateMuscles ? new Map<string, number>() : null;
    tokenPostings = new Map<string, number[]>();
    for (const candidate of index) {
      for (const token of candidate.tokens) {
        if (tokenFrequency) {
          tokenFrequency.set(token, (tokenFrequency.get(token) ?? 0) + 1);
        }
        const postings = tokenPostings.get(token);
        if (postings) postings.push(candidate.index);
        else tokenPostings.set(token, [candidate.index]);
      }
    }
    rareTokenLimit = Math.max(5, Math.ceil(candidates.length * 0.005));
    return index;
  };

  const getCandidateIndicesForTokens = (tokens: ReadonlySet<string>): number[] => {
    ensureTokenIndex();
    if (!tokenPostings || tokens.size === 0) return [];
    const marks = new Uint8Array(candidates.length);
    const indices: number[] = [];
    for (const token of tokens) {
      const postings = tokenPostings.get(token);
      if (!postings) continue;
      for (const index of postings) {
        if (marks[index]) continue;
        marks[index] = 1;
        indices.push(index);
      }
    }
    return indices;
  };

  const getSpecificTokens = (tokens: ReadonlySet<string>): ReadonlySet<string> => {
    if (!tokenFrequency) return emptyTokens;
    const specific = new Set<string>();
    for (const token of tokens) {
      if ((tokenFrequency.get(token) ?? 0) <= rareTokenLimit) specific.add(token);
    }
    return specific;
  };

  const coversSpecificTokens = (
    candidate: ExerciseNameCandidate,
    specificTokens: ReadonlySet<string>
  ): boolean => {
    for (const token of specificTokens) {
      if (!candidate.tokens.includes(token)) return false;
    }
    return true;
  };

  const findFuzzyBest = (
    tokens: ReadonlySet<string>,
    specificTokens: ReadonlySet<string>
  ): { candidate: ExerciseNameCandidate; score: number; secondBestScore: number } | null => {
    let best: { candidate: ExerciseNameCandidate; score: number; specificMatches: number } | null = null;
    let secondBestScore = 0;
    const index = ensureTokenIndex();

    for (const candidateIndex of getCandidateIndicesForTokens(tokens)) {
      const candidate = index[candidateIndex];
      const jaccardScore = jaccardCandidate(tokens, candidate.tokens);
      const overlapScore = overlapCoefficientCandidate(tokens, candidate.tokens);

      let specificMatches = 0;
      for (const token of specificTokens) {
        if (candidate.tokens.includes(token)) specificMatches += 1;
      }

      // The base metric favors subset matches. The small specific-token bonus
      // breaks ties toward the candidate that explains what makes the name
      // distinctive (e.g. "Nordic" over a generic "Curl").
      const score = Math.max(jaccardScore, overlapScore * 1.1) + specificMatches * 0.05;

      if (!best) {
        best = { candidate, score, specificMatches };
        continue;
      }

      if (score > best.score) {
        secondBestScore = Math.max(secondBestScore, best.score);
        best = { candidate, score, specificMatches };
      } else if (score === best.score) {
        // Prefer the candidate that accounts for more distinctive query words,
        // then the more general candidate, then catalog order. Never sort names
        // alphabetically: that silently picked antagonists for anatomy names.
        const better =
          specificMatches > best.specificMatches ||
          (specificMatches === best.specificMatches && candidate.tokens.length < best.candidate.tokens.length) ||
          (specificMatches === best.specificMatches &&
            candidate.tokens.length === best.candidate.tokens.length &&
            candidate.index < best.candidate.index);
        if (better) best = { candidate, score, specificMatches };
      } else if (score > secondBestScore) {
        secondBestScore = score;
      }
    }

    return best ? { candidate: best.candidate, score: best.score, secondBestScore } : null;
  };

  const findAnatomyBest = (
    movementTokens: ReadonlySet<string>,
    anatomyGroups: ReadonlySet<string>
  ): { candidate: ExerciseNameCandidate; score: number } | null => {
    interface AnatomyContender {
      candidate: ExerciseNameCandidate;
      score: number;
      primaryMatch: boolean;
      primaryGroups: ReadonlySet<string>;
      secondaryGroups: ReadonlySet<string>;
    }

    let best: AnatomyContender | null = null;
    let contenders: AnatomyContender[] = [];

    const compareQuality = (a: AnatomyContender, b: AnatomyContender): number => {
      if (a.score !== b.score) return a.score - b.score;
      if (a.primaryMatch !== b.primaryMatch) return a.primaryMatch ? 1 : -1;
      return b.candidate.tokens.length - a.candidate.tokens.length;
    };

    const index = ensureTokenIndex();
    for (const candidateIndex of getCandidateIndicesForTokens(movementTokens)) {
      const candidate = index[candidateIndex];
      const details = getCandidateDetails(candidate);
      const primaryMatch = intersects(details.primaryGroups, anatomyGroups);
      const secondaryMatch = intersects(details.secondaryGroups, anatomyGroups);
      if (!primaryMatch && !secondaryMatch) continue;

      // Movement Jaccard, not overlap, so a candidate cannot win merely by
      // sharing one generic word while carrying many unrelated qualifiers.
      const score = jaccard(movementTokens, details.movementTokens);
      if (score < 0.5) continue;

      const match: AnatomyContender = {
        candidate,
        score,
        primaryMatch,
        primaryGroups: details.primaryGroups,
        secondaryGroups: details.secondaryGroups,
      };
      if (!best) {
        best = match;
        contenders = [match];
        continue;
      }

      const diff = compareQuality(match, best);
      if (diff > 0) {
        best = match;
        contenders = [match];
      } else if (diff === 0) {
        contenders.push(match);
      }
    }

    if (!best) return null;

    if (contenders.length > 1) {
      // Equal-quality variants of the same muscle are interchangeable. If they
      // point at different groups, the anatomy term alone is not enough.
      const signatures = new Set<string>();
      for (const match of contenders) {
        const matched = match.primaryMatch ? match.primaryGroups : match.secondaryGroups;
        signatures.add(
          Array.from(matched)
            .filter((group) => anatomyGroups.has(group))
            .sort()
            .join('|')
        );
      }
      if (signatures.size > 1) return null;

      contenders.sort((a, b) => a.candidate.index - b.candidate.index);
      best = contenders[0];
    }

    return { candidate: best.candidate, score: best.score };
  };

  const cache = new Map<string, ExerciseNameResolution>();

  const resolve = (rawName: string): ExerciseNameResolution => {
    const raw = normalizeExerciseNameBasic(rawName);
    if (!raw) return { name: rawName, method: 'none' };

    const cached = cache.get(raw);
    if (cached) return cached;

    if (exactSet.has(raw)) {
      const res = { name: raw, method: 'exact' as const };
      cache.set(raw, res);
      return res;
    }

    const directLower = ensureLowerMap().get(raw.toLowerCase());
    if (directLower) {
      const res = { name: directLower, method: 'case_insensitive' as const };
      cache.set(raw, res);
      return res;
    }

    const aliasKey = normalizeAliasKey(raw);
    
    // Check comprehensive aliases - try all fallbacks
    const aliasOptions = EXERCISE_ALIASES[aliasKey];
    if (aliasOptions) {
      for (const alias of aliasOptions) {
        const aliasExact = exactSet.has(alias) ? alias : undefined;
        const aliasLower = ensureLowerMap().get(alias.toLowerCase());
        const chosen = aliasExact ?? aliasLower;
        if (chosen) {
          const res = { name: chosen, method: 'alias' as const };
          cache.set(raw, res);
          return res;
        }
      }
    }
    
    // Also check stripped paren version for alias
    const aliasKeyNoParens = normalizeAliasKey(stripParensContent(raw));
    if (aliasKeyNoParens !== aliasKey) {
      const aliasOptionsNoParens = EXERCISE_ALIASES[aliasKeyNoParens];
      if (aliasOptionsNoParens) {
        for (const alias of aliasOptionsNoParens) {
          const aliasExact = exactSet.has(alias) ? alias : undefined;
          const aliasLower = ensureLowerMap().get(alias.toLowerCase());
          const chosen = aliasExact ?? aliasLower;
          if (chosen) {
            const res = { name: chosen, method: 'alias' as const };
            cache.set(raw, res);
            return res;
          }
        }
      }
    }

    const normalizedExact = ensureNormalizedKeyMap().get(aliasKey);
    if (normalizedExact) {
      const res = { name: normalizedExact, method: 'normalized_exact' as const };
      cache.set(raw, res);
      return res;
    }

    const normalizedNoParensKey = normalizeAliasKey(stripParensContent(raw));
    const normalizedNoParensExact = ensureNormalizedKeyMap().get(normalizedNoParensKey);
    if (normalizedNoParensExact) {
      const res = { name: normalizedNoParensExact, method: 'normalized_case_insensitive' as const };
      cache.set(raw, res);
      return res;
    }

    const tokens = toTokenSet(raw, mode);
    if (tokens.size >= 1) {
      ensureTokenIndex();
      const specificTokens = getSpecificTokens(tokens);
      const fuzzy = findFuzzyBest(tokens, specificTokens);
      const normalAccepted = fuzzy
        ? mode === 'strict'
          ? fuzzy.score >= 0.5 &&
            fuzzy.score - fuzzy.secondBestScore >= 0.05 &&
            (!candidateMuscles || coversSpecificTokens(fuzzy.candidate, specificTokens))
          : fuzzy.score >= 0.4
        : false;

      if (mode === 'strict' && candidateMuscles) {
        const anatomy = matchExerciseAnatomyTokens(toNameTokens(raw));
        const movementTokens = new Set([...tokens].filter((token) => !anatomy.tokens.has(token)));

        if (anatomy.groups.size > 0 && movementTokens.size > 0) {
          // If the normal winner already names the same muscle, trust it. This
          // keeps setup names like "Chest Supported Row" working even though
          // "chest" is not the target muscle.
          const normalNamesTargetAnatomy =
            !!fuzzy && intersects(getCandidateDetails(fuzzy.candidate).anatomy.groups, anatomy.groups);

          if (!(normalAccepted && normalNamesTargetAnatomy)) {
            const anatomyBest = findAnatomyBest(movementTokens, anatomy.groups);
            if (anatomyBest) {
              const res = { name: anatomyBest.candidate.name, method: 'fuzzy' as const };
              cache.set(raw, res);
              return res;
            }

            // A stated muscle with no candidate carrying it is safer as "no
            // match" than as an antagonist match.
            const res = { name: rawName, method: 'none' as const };
            cache.set(raw, res);
            return res;
          }
        }
      }

      if (fuzzy && normalAccepted) {
        const res = {
          name: fuzzy.candidate.name,
          method: mode === 'strict' ? ('fuzzy' as const) : ('representative' as const),
        };
        cache.set(raw, res);
        return res;
      }
    }

    const res = { name: rawName, method: 'none' as const };
    cache.set(raw, res);
    return res;
  };

  return { resolve };
};
