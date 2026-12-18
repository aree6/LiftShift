/**
 * Standardized Cache Keys
 * 
 * This file defines consistent cache key patterns across the application.
 * All cache keys follow the format: {feature}:{version}:{filterKey}:{params}
 * 
 * This ensures:
 * 1. Automatic cache invalidation when filters change
 * 2. Consistent sharing between Dashboard and Muscle Analysis
 * 3. Predictable cache key structure
 */

import type { WeeklySetsWindow, WeeklySetsGrouping } from '../muscle/analytics';

const VERSION = 'v5';

/**
 * Core data aggregations (computed in useAppDerivedData)
 */
export const cacheKeys = {
  dailySummaries: (filterKey: string) => `dailySummaries:${VERSION}:${filterKey}`,
  
  exerciseStats: (filterKey: string) => `exerciseStats:${VERSION}:${filterKey}`,
};

/**
 * Dashboard-specific computations
 */
export const dashboardCacheKeys = {
  weeklySets: (filterKey: string, window: WeeklySetsWindow, grouping: WeeklySetsGrouping, secondaryMultiplier: number = 0.5, nowTs: number = 0) =>
    `weeklySets:${VERSION}:calc2:${filterKey}:${window}:${grouping}:sec:${secondaryMultiplier}:now:${nowTs}`,
  
  muscleSeries: (filterKey: string, mode: 'groups' | 'muscles', secondaryMultiplier: number = 0.5) =>
    `muscleSeries:${VERSION}:${filterKey}:${mode}:sec:${secondaryMultiplier}`,
  
  muscleTrendInsight: (filterKey: string, grouping: string, period: string, secondaryMultiplier: number = 0.5, nowTs: number = 0) =>
    `muscleTrendInsight:${VERSION}:${filterKey}:${grouping}:${period}:sec:${secondaryMultiplier}:now:${nowTs}`,
  
  plateauAnalysis: (filterKey: string, weightUnit: string = 'kg', trendMode: string = 'reactive') => `plateauAnalysis:${VERSION}:${filterKey}:${weightUnit}:${trendMode}`,
  
  prTrend: (filterKey: string, rangeMode: string, aggregationMode: string, nowTs: number = 0) => 
    `prTrend:${VERSION}:${filterKey}:${rangeMode}:${aggregationMode}:now:${nowTs}`,
  
  intensityEvolution: (filterKey: string, rangeMode: string, aggregationMode: string, nowTs: number = 0) => 
    `intensityEvolution:${VERSION}:${filterKey}:${rangeMode}:${aggregationMode}:now:${nowTs}`,
  
  intensityInsight: (filterKey: string, rangeMode: string, nowTs: number = 0) => 
    `intensityInsight:${VERSION}:${filterKey}:${rangeMode}:now:${nowTs}`,
  
  topExercisesBar: (filterKey: string, mode: string, nowTs: number = 0) => 
    `topExercisesBar:${VERSION}:${filterKey}:${mode}:now:${nowTs}`,
  
  topExercisesInsight: (filterKey: string, mode: string, barKey: string, nowTs: number = 0) => 
    `topExercisesInsight:${VERSION}:${filterKey}:${mode}:${barKey}:now:${nowTs}`,
  
  topExercisesOverTime: (filterKey: string, rangeMode: string, aggregationMode: string, namesKey: string, nowTs: number = 0) => 
    `topExercisesOverTime:${VERSION}:${filterKey}:${rangeMode}:${aggregationMode}:${namesKey}:now:${nowTs}`,
  
  volumeDensity: (filterKey: string, rangeMode: string, weightUnit: string, smartMode: string = 'all', nowTs: number = 0) => 
    `volumeDensity:${VERSION}:${filterKey}:${rangeMode}:${weightUnit}:${smartMode}:${nowTs}`,
  
  dashboardInsights: (filterKey: string, nowTs: number = 0) => `dashboardInsights:${VERSION}:${filterKey}:now:${nowTs}`,

  hypertrophyScores: (
    filterKey: string,
    period: '7d' | '30d',
    nowTs: number,
    trainingLevel: string,
    secondaryMultiplier: number = 0.5,
    trendMode: string = 'reactive'
  ) => `hypertrophyScores:${VERSION}:${filterKey}:${period}:${nowTs}:${trainingLevel}:sec:${secondaryMultiplier}:trend:${trendMode}`,
  
  windowedWorkoutSets: (filterKey: string, rangeMode: string) =>
    `windowedWorkoutSets:${VERSION}:${filterKey}:${rangeMode}`,
};

/**
 * Muscle Analysis computations (shares keys with Dashboard)
 */
export const muscleCacheKeys = {
  // Shares dashboardCacheKeys.weeklySets - intentional for cache sharing
  weeklySets: dashboardCacheKeys.weeklySets,

  muscleSeries: dashboardCacheKeys.muscleSeries,

  muscleTrendInsight: dashboardCacheKeys.muscleTrendInsight,

  trendData: (filterKey: string, window: WeeklySetsWindow, viewMode: string, selectedKeysHash: string) =>
    `muscleTrendData:${VERSION}:${filterKey}:${window}:${viewMode}:${selectedKeysHash}`,

  trendDataWithMultiplier: (
    filterKey: string,
    window: WeeklySetsWindow,
    viewMode: string,
    selectedKeysHash: string,
    secondaryMultiplier: number
  ) => `muscleTrendData:${VERSION}:${filterKey}:${window}:${viewMode}:${selectedKeysHash}:sec:${secondaryMultiplier}`,

  exerciseBreakdown: (filterKey: string, windowStart: number | null, viewMode: string, selectedKeysHash: string) =>
    `exerciseBreakdown:${VERSION}:${filterKey}:${windowStart ?? 'all'}:${viewMode}:${selectedKeysHash}`,

  exerciseBreakdownWithMultiplier: (
    filterKey: string,
    windowStart: number | null,
    viewMode: string,
    selectedKeysHash: string,
    secondaryMultiplier: number
  ) => `exerciseBreakdown:${VERSION}:${filterKey}:${windowStart ?? 'all'}:${viewMode}:${selectedKeysHash}:sec:${secondaryMultiplier}`,
};

/**
 * Flex View computations
 */
export const flexCacheKeys = {
  streakInfo: (filterKey: string, nowTs: number = 0) => `streakInfo:${VERSION}:${filterKey}:now:${nowTs}`,
  
  prInsights: (filterKey: string, nowTs: number = 0) => `prInsights:${VERSION}:${filterKey}:now:${nowTs}`,
  
  flexStats: (filterKey: string) => `flexStats:${VERSION}:${filterKey}`,
  
  muscleHeatmap: (filterKey: string) => `muscleHeatmap:${VERSION}:${filterKey}`,
};

/**
 * Helper to generate a base key with filter key included
 * Use this for any custom cache keys that need filter-based invalidation
 */
export const createCacheKey = (feature: string, filterKey: string, ...params: string[]) => {
  const parts = [feature, VERSION, filterKey, ...params];
  return parts.join(':');
};
