import { addSeconds } from 'date-fns';
import type { WorkoutSet } from '../../types';
import type { FieldLookup, FieldMatch, Row, SemanticField, TransformContext } from './csvParserTypes';
import {
  normalize,
  normalizeSetOrderType,
  normalizeSetType,
  parseDuration,
  parseFlexibleDate,
  parseFlexibleNumber,
  rirToRpe,
} from './csvParserUtils';
import { formatCsvDateTime } from '../date/dateParsing';

// ============================================================================
// UNIT CONVERSION
// ============================================================================

const LBS_TO_KG = 0.45359237;
const MILES_TO_KM = 1.609344;
const METERS_TO_KM = 0.001;
const FEET_TO_KM = 0.0003048;

export const toKg = (weight: number, rowUnit: string | undefined, headerUnit: string | undefined, userUnit: 'kg' | 'lbs'): number => {
  if (!Number.isFinite(weight) || weight < 0) return 0;

  // A weight column that names its unit (weight_kg, Weight_LBS) outranks a separate unit column:
  // Anneal writes Weight_LBS beside Unit_Entered (the unit the lifter typed), and reading the
  // pounds as that unit scaled every kg user's loads by 2.2.
  const unit = normalize(headerUnit ?? '') || normalize(rowUnit ?? '') || userUnit;

  if (unit.startsWith('kg') || unit === 'kilogram' || unit === 'kilograms') return weight;
  if (unit.startsWith('lb') || unit === 'pound' || unit === 'pounds') return weight * LBS_TO_KG;

  return userUnit === 'lbs' ? weight * LBS_TO_KG : weight;
};

const toKm = (
  distance: number,
  rowUnit: string | undefined,
  headerUnit: string | undefined,
  userUnit: 'km' | 'miles' | 'meters' = 'km'
): number => {
  if (!Number.isFinite(distance) || distance < 0) return 0;

  const unit = normalize(rowUnit ?? '') || normalize(headerUnit ?? '') || userUnit;

  if (unit.startsWith('km') || unit === 'kilometer' || unit === 'kilometre') return distance;
  if (unit.startsWith('mi') || unit === 'mile') return distance * MILES_TO_KM;
  if (unit === 'm' || unit.startsWith('meter') || unit.startsWith('metre')) return distance * METERS_TO_KM;
  if (unit.startsWith('ft') || unit === 'feet' || unit === 'foot') return distance * FEET_TO_KM;

  return distance;
};

// ============================================================================
// ROW TRANSFORMATION
// ============================================================================

export const createFieldLookup = (fieldMappings: Map<string, FieldMatch>): FieldLookup => {
  const lookup: FieldLookup = {};
  for (const [header, match] of fieldMappings) {
    // First mapping wins, matching the old first-in-map scan order.
    if (!lookup[match.field]) lookup[match.field] = { header, match };
  }
  return lookup;
};

export const transformRow = (row: Row, context: TransformContext): WorkoutSet | null => {
  const { fieldLookup, options, stats } = context;

  // Required: exercise
  const exerciseEntry = fieldLookup.exercise;
  const exerciseValue = exerciseEntry ? row[exerciseEntry.header] : undefined;
  if (!exerciseValue) return null;

  // Required: date
  const dateEntry = fieldLookup.startTime;
  const parsedDate = dateEntry ? parseFlexibleDate(row[dateEntry.header]) : undefined;
  if (!parsedDate) return null;

  // Set type can live in an explicit "Set Type"/"type" column (Hevy) or in a
  // set-order column that mixes numbers with markers (Strong: W/D/F, plus
  // non-set "Rest Timer"/"Note" rows that should not become sets).
  const setTypeEntry = fieldLookup.setType;
  const setTypeValue = setTypeEntry ? row[setTypeEntry.header] : undefined;
  const setOrderEntry = fieldLookup.setIndex;
  const setOrderType = normalizeSetOrderType(setOrderEntry ? row[setOrderEntry.header] : undefined);
  if (setOrderType === null) return null;
  const hasExplicitSetType =
    setTypeEntry !== undefined &&
    setTypeValue !== null &&
    setTypeValue !== undefined &&
    String(setTypeValue).trim() !== '';

  // Optional fields
  const workoutTitleEntry = fieldLookup.workoutTitle;
  const workoutTitleValue = workoutTitleEntry ? row[workoutTitleEntry.header] : undefined;
  const endTimeEntry = fieldLookup.endTime;
  const endTimeValue = endTimeEntry ? row[endTimeEntry.header] : undefined;
  const durationEntry = fieldLookup.duration;
  const durationValue = durationEntry ? row[durationEntry.header] : undefined;
  const weightEntry = fieldLookup.weight;
  const weightValue = weightEntry ? row[weightEntry.header] : undefined;
  const weightUnitEntry = fieldLookup.weightUnit;
  const weightUnitValue = weightUnitEntry ? row[weightUnitEntry.header] : undefined;
  const repsEntry = fieldLookup.reps;
  const repsValue = repsEntry ? row[repsEntry.header] : undefined;
  const distanceEntry = fieldLookup.distance;
  const distanceValue = distanceEntry ? row[distanceEntry.header] : undefined;
  const distanceUnitEntry = fieldLookup.distanceUnit;
  const distanceUnitValue = distanceUnitEntry ? row[distanceUnitEntry.header] : undefined;
  const rpeEntry = fieldLookup.rpe;
  const rpeValue = rpeEntry ? row[rpeEntry.header] : undefined;
  const rirEntry = fieldLookup.rir;
  const rirValue = rirEntry ? row[rirEntry.header] : undefined;
  const notesEntry = fieldLookup.notes;
  const notesValue = notesEntry ? row[notesEntry.header] : undefined;
  const workoutNotesEntry = fieldLookup.workoutNotes;
  const workoutNotesValue = workoutNotesEntry ? row[workoutNotesEntry.header] : undefined;
  const supersetEntry = fieldLookup.supersetId;
  const supersetValue = supersetEntry ? row[supersetEntry.header] : undefined;

  // Calculate end time
  const duration = durationEntry ? parseDuration(durationValue) : 0;
  let endDate = endTimeEntry ? parseFlexibleDate(endTimeValue) : undefined;
  if (!endDate && parsedDate && duration > 0) {
    endDate = addSeconds(parsedDate, duration);
  }

  // Calculate RPE (from RPE or RIR)
  let rpe: number | null = null;
  if (rpeValue !== undefined && rpeValue !== '' && rpeValue !== null) {
    const rpeVal = parseFlexibleNumber(rpeValue);
    if (Number.isFinite(rpeVal) && rpeVal >= 1 && rpeVal <= 10) rpe = rpeVal;
  } else if (rirValue !== undefined && rirValue !== '' && rirValue !== null) {
    const rirVal = parseFlexibleNumber(rirValue);
    if (Number.isFinite(rirVal) && rirVal >= 0 && rirVal <= 10) rpe = rirToRpe(rirVal);
  }

  // Resolve exercise name
  let exerciseTitle = String(exerciseValue ?? '').trim();
  if (options.resolver && exerciseTitle) {
    const resolution = options.resolver.resolve(exerciseTitle);
    if (resolution?.name) {
      exerciseTitle = resolution.name;
      if (resolution.method === 'fuzzy') stats.fuzzyMatches++;
      else if (resolution.method === 'representative') stats.representativeMatches++;
    } else {
      stats.unmatched.add(exerciseTitle);
    }
  }

  // Unit conversions
  const rawWeight = weightEntry ? parseFlexibleNumber(weightValue, 0) : 0;
  const weightUnit = weightUnitEntry ? String(weightUnitValue ?? '') : undefined;
  const weight_kg = toKg(rawWeight, weightUnit, weightEntry?.match.unitHint, options.userWeightUnit);

  const rawDistance = distanceEntry ? parseFlexibleNumber(distanceValue, 0) : 0;
  const distanceUnit = distanceUnitEntry ? String(distanceUnitValue ?? '') : undefined;
  const distance_km = toKm(rawDistance, distanceUnit, distanceEntry?.match.unitHint, options.userDistanceUnit);

  return {
    title: String(workoutTitleValue ?? 'Workout').trim(),
    start_time: formatCsvDateTime(parsedDate),
    end_time: endDate ? formatCsvDateTime(endDate) : '',
    description: String(workoutNotesValue ?? '').trim(),
    exercise_title: exerciseTitle,
    superset_id: String(supersetValue ?? '').trim(),
    exercise_notes: String(notesValue ?? '').trim(),
    set_index: 0, // Calculated in post-processing
    set_type: hasExplicitSetType ? normalizeSetType(setTypeValue) : setOrderType,
    weight_kg,
    reps: repsEntry ? Math.max(0, parseFlexibleNumber(repsValue, 0)) : 0,
    distance_km,
    duration_seconds: duration,
    rpe,
    parsedDate,
  };
};

// ============================================================================
// POST-PROCESSING
// ============================================================================

export const calculateSetIndices = (sets: WorkoutSet[]): void => {
  const sessionKey = (s: WorkoutSet) => `${s.title}|${s.start_time}`;
  const sessions = new Map<string, WorkoutSet[]>();

  for (const set of sets) {
    const key = sessionKey(set);
    if (!sessions.has(key)) sessions.set(key, []);
    sessions.get(key)!.push(set);
  }

  for (const [, sessionSets] of sessions) {
    const exerciseCounters = new Map<string, number>();
    const exerciseIndexMap = new Map<string, number>();
    let nextExerciseIndex = 0;
    
    for (const set of sessionSets) {
      const exerciseName = set.exercise_title;
      
      if (!exerciseIndexMap.has(exerciseName)) {
        exerciseIndexMap.set(exerciseName, nextExerciseIndex);
        nextExerciseIndex++;
      }
      set.exercise_index = exerciseIndexMap.get(exerciseName);
      
      const count = (exerciseCounters.get(exerciseName) || 0) + 1;
      exerciseCounters.set(exerciseName, count);
      set.set_index = count;
    }
  }
};

export const inferWorkoutTitles = (sets: WorkoutSet[]): void => {
  const needsTitle = sets.filter((s) => !s.title || s.title === 'Workout');
  if (needsTitle.length === 0) return;

  const dateKey = (s: WorkoutSet) => s.parsedDate?.toDateString() ?? s.start_time;
  const byDate = new Map<string, WorkoutSet[]>();

  for (const set of needsTitle) {
    const key = dateKey(set);
    if (!byDate.has(key)) byDate.set(key, []);
    byDate.get(key)!.push(set);
  }

  for (const [, dateSets] of byDate) {
    const exercises = new Set(dateSets.map((s) => s.exercise_title));
    const title =
      exercises.size <= 3
        ? Array.from(exercises).slice(0, 3).join(' + ')
        : `Workout (${exercises.size} exercises)`;

    for (const set of dateSets) {
      set.title = title;
    }
  }
};
