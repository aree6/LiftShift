import React, { memo, useLayoutEffect, useRef, useCallback, useMemo } from 'react';
import { getVolumeColor, getExerciseMuscleColor, getHypertrophyColor, SVG_MUSCLE_GROUPS, CSV_TO_SVG_MUSCLE_MAP, getMuscleIdForDetailedSvgId } from '../../utils/muscle/mapping';
import { INTERACTIVE_MUSCLE_IDS } from '../../utils/muscle/mapping';
import { getMuscleWithFallback } from '../../utils/muscle/mapping/bodyMapAvailability';
import type { MuscleVolumeThresholds } from '../../utils/muscle/hypertrophy/muscleParams';
import MaleFrontBodyMap from './male/MaleFrontBodyMap';
import MaleBackBodyMap from './male/MaleBackBodyMap';
import FemaleFrontBodyMapGroup from './groups/FemaleFrontBodyMapGroup';
import FemaleBackBodyMapGroup from './groups/FemaleBackBodyMapGroup';
import type { BodyWarpParams } from '../../hooks/useBodyMapWarp';
import type { BodyMapStrokeConfig } from '../../config/bodyMapWarp';

export type BodyMapGender = 'male' | 'female';

interface BodyMapProps {
  onPartClick: (muscleGroup: string) => void;
  selectedPart: string | null;
  selectedMuscleIdsOverride?: string[];
  hoveredMuscleIdsOverride?: string[];
  muscleVolumes: Map<string, number>;
  maxVolume?: number;
  volumeThresholds?: MuscleVolumeThresholds;
  useExerciseColors?: boolean;
  useHypertrophyColors?: boolean;
  onPartHover?: (muscleGroup: string | null, e?: MouseEvent) => void;
  compact?: boolean;
  compactFill?: boolean;
  interactive?: boolean;
  gender?: BodyMapGender;
  warpParams?: BodyWarpParams;
  stroke?: Partial<BodyMapStrokeConfig>;
}

// Hover and selection highlight colors (theme-driven)
const HOVER_HIGHLIGHT = 'rgb(var(--bodymap-hover-rgb) / 1)';
const SELECTION_HIGHLIGHT = 'rgb(var(--bodymap-selection-rgb) / 1)';

const INTERACTIVE_MUSCLES: readonly string[] = INTERACTIVE_MUSCLE_IDS;

const relatedMuscleIdsCache = new Map<string, string[]>();

export const getRelatedMuscleIds = (muscleGroup: string | null): string[] => {
  if (!muscleGroup) return [];
  const cached = relatedMuscleIdsCache.get(muscleGroup);
  if (cached) return cached;
  const groupName = SVG_MUSCLE_GROUPS[muscleGroup];
  if (!groupName) {
    const capitalized = muscleGroup.charAt(0).toUpperCase() + muscleGroup.slice(1);
    const direct = CSV_TO_SVG_MUSCLE_MAP[muscleGroup] ?? CSV_TO_SVG_MUSCLE_MAP[capitalized];
    const result = direct ?? [muscleGroup];
    relatedMuscleIdsCache.set(muscleGroup, result);
    return result;
  }
  const relatedIds = new Set<string>();
  relatedIds.add(muscleGroup);
  const csvEntry = CSV_TO_SVG_MUSCLE_MAP[groupName];
  if (csvEntry) {
    csvEntry.forEach(id => relatedIds.add(id));
  }
  for (const [svgId, grp] of Object.entries(SVG_MUSCLE_GROUPS)) {
    if (grp === groupName) relatedIds.add(svgId);
  }
  const result = Array.from(relatedIds);
  relatedMuscleIdsCache.set(muscleGroup, result);
  return result;
};

export const BodyMap: React.FC<BodyMapProps> = memo(({
  onPartClick,
  selectedPart,
  selectedMuscleIdsOverride,
  hoveredMuscleIdsOverride,
  muscleVolumes,
  maxVolume = 1,
  volumeThresholds,
  useExerciseColors = false,
  useHypertrophyColors = false,
  onPartHover,
  compact = false,
  compactFill = false,
  interactive = false,
  gender = 'male',
  warpParams = undefined,
  stroke = undefined,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const hoveredMuscleRef = useRef<string | null>(null);
  // Last visual state written per SVG muscle group. Selection/hover/volume
  // changes usually affect only a couple of muscles; skipping the full
  // per-path style sweep for unchanged groups keeps mobile taps responsive.
  const appliedStateRef = useRef<WeakMap<Element, string>>(new WeakMap());
  const selectedMuscleIds = useMemo(
    () => selectedMuscleIdsOverride
      ? selectedMuscleIdsOverride.flatMap(id => getRelatedMuscleIds(id))
      : getRelatedMuscleIds(selectedPart),
    [selectedMuscleIdsOverride, selectedPart]
  );

  const applyColors = useCallback((hoveredId: string | null = null) => {
    if (!containerRef.current) return;
    const container = containerRef.current;
    const appliedState = appliedStateRef.current;
    // Precompute hover membership once per sweep instead of allocating
    // related-id arrays inside the per-muscle / per-element loops.
    const hoveredRelated = hoveredMuscleIdsOverride
      ? new Set(hoveredMuscleIdsOverride.flatMap(id => getRelatedMuscleIds(id)))
      : hoveredId
        ? new Set(getRelatedMuscleIds(hoveredId))
        : null;
    const cursor = compact && !interactive ? 'default' : 'pointer';
    const groupsById = new Map<string, Element[]>();
    container.querySelectorAll('g[id]').forEach(el => {
      const id = el.id;
      const existing = groupsById.get(id);
      if (existing) existing.push(el);
      else groupsById.set(id, [el]);
    });

    INTERACTIVE_MUSCLES.forEach(muscleId => {
      const targetId = getMuscleWithFallback(muscleId);
      const elements = groupsById.get(targetId);
      if (!elements || elements.length === 0) return;
      const isFallbackSelection = muscleId !== targetId;
      const muscleIdForVolume = getMuscleIdForDetailedSvgId(muscleId) ?? muscleId;
      const volume = muscleVolumes.get(muscleId) ?? muscleVolumes.get(muscleIdForVolume) ?? 0;
      const color = useExerciseColors
        ? getExerciseMuscleColor(volume)
        : useHypertrophyColors
          ? getHypertrophyColor(volume)
          : getVolumeColor(volume, volumeThresholds, maxVolume);
      const isSelected = selectedMuscleIds.includes(muscleId) || (isFallbackSelection && selectedMuscleIds.includes(targetId));
      const isHovered = hoveredRelated
        ? hoveredRelated.has(muscleId)
        : (hoveredId === muscleId);
      const fill = isSelected ? SELECTION_HIGHLIGHT : isHovered ? HOVER_HIGHLIGHT : color;
      const filter = isSelected ? 'brightness(1.12)' : isHovered ? 'brightness(1.08)' : '';
      const stateKey = `${fill}|${filter}|${cursor}`;

      elements.forEach(el => {
        if (appliedState.get(el) === stateKey) return;
        appliedState.set(el, stateKey);
        el.querySelectorAll('path').forEach(path => {
          // Transition is declared once via CSS (.body-map-root) instead of
          // mutating every path's style object on every selection change.
          path.style.fill = fill;
          path.style.filter = filter;
        });
        (el as HTMLElement).style.cursor = cursor;
      });
    });
  }, [muscleVolumes, maxVolume, selectedMuscleIds, hoveredMuscleIdsOverride, interactive, useExerciseColors, useHypertrophyColors, volumeThresholds, compact, gender]);

  const handleClick = useCallback((e: MouseEvent) => {
    const target = e.target as Element;
    const muscleGroup = target.closest('g[id]');
    if (muscleGroup && INTERACTIVE_MUSCLES.includes(muscleGroup.id)) {
      const targetId = getMuscleWithFallback(muscleGroup.id);
      onPartClick(targetId);
    }
  }, [onPartClick]);

  const handleMouseOver = useCallback((e: MouseEvent) => {
    const target = e.target as Element;
    const muscleGroup = target.closest('g[id]');
    if (muscleGroup && INTERACTIVE_MUSCLES.includes(muscleGroup.id)) {
      const hoveredId = muscleGroup.id;
      const changed = hoveredMuscleRef.current !== hoveredId;
      hoveredMuscleRef.current = hoveredId;
      // If hover ids are controlled externally (e.g. group view), let parent drive highlighting.
      if (changed && !hoveredMuscleIdsOverride) {
        applyColors(hoveredId);
      }
      onPartHover?.(hoveredId, e);
    }
  }, [onPartHover, applyColors, hoveredMuscleIdsOverride]);

  const handleMouseOut = useCallback((e: MouseEvent) => {
    const target = e.target as Element;
    const group = target.closest?.('g[id]');
    const related = e.relatedTarget as Element | null;
    // Moving between paths within the same muscle group bubbles a mouseout
    // immediately followed by mouseover; clearing/recoloring there caused a
    // full SVG style sweep per path boundary.
    if (group && related && related.closest?.('g[id]') === group) return;

    const hadHover = hoveredMuscleRef.current !== null;
    hoveredMuscleRef.current = null;
    // Only the first mouseout (leaving the hovered group into a non-muscle
    // area) needs the full recolor; bubbled mouseout events previously ran
    // the sweep after it was already cleared.
    if (hadHover && !hoveredMuscleIdsOverride) {
      applyColors(null);
    }
    onPartHover?.(null, e);
  }, [onPartHover, applyColors, hoveredMuscleIdsOverride]);

  useLayoutEffect(() => {
    applyColors(hoveredMuscleRef.current);
    const container = containerRef.current;
    if (!container) return;
    // Skip event listeners for compact (mini) body maps - no interaction
    if (compact && !interactive) return;
    container.addEventListener('click', handleClick);
    container.addEventListener('mouseover', handleMouseOver);
    container.addEventListener('mouseout', handleMouseOut);
    return () => {
      container.removeEventListener('click', handleClick);
      container.removeEventListener('mouseover', handleMouseOver);
      container.removeEventListener('mouseout', handleMouseOut);
    };
  }, [applyColors, handleClick, handleMouseOver, handleMouseOut, compact, interactive]);

  const svgClass = compact 
    ? (compactFill ? 'h-full w-auto' : 'h-28 w-auto') 
    : 'h-[45vh] sm:h-[50vh] md:h-[55vh] lg:h-[60vh] xl:h-[65vh] 2xl:max-h-[55vh] w-auto max-h-[500px]';

  const FrontSvg = gender === 'female'
    ? FemaleFrontBodyMapGroup
    : MaleFrontBodyMap;

  const BackSvg = gender === 'female'
    ? FemaleBackBodyMapGroup
    : MaleBackBodyMap;

  return (
    <div 
      ref={containerRef}
      className={`body-map-root flex justify-center items-center ${compact ? 'gap-0' : 'gap-4'} w-full ${compactFill ? 'h-full' : ''}`}
    >
      <FrontSvg className={svgClass} warpOverrides={warpParams} stroke={stroke} />
      <BackSvg className={svgClass} warpOverrides={warpParams} stroke={stroke} />
    </div>
  );
});

BodyMap.displayName = 'BodyMap';
