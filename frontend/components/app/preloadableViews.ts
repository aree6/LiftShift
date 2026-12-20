import { createPreloadableComponent } from '../../utils/react/preloadable';

export const Dashboard = createPreloadableComponent(() =>
  import('../dashboard/ui/Dashboard').then((m) => ({ default: m.Dashboard })),
);
export const ExerciseView = createPreloadableComponent(() =>
  import('../exerciseView/ui/ExerciseView').then((m) => ({ default: m.ExerciseView })),
);
export const HistoryView = createPreloadableComponent(() =>
  import('../historyView/ui/HistoryView').then((m) => ({ default: m.HistoryView })),
);
export const MuscleAnalysis = createPreloadableComponent(() =>
  import('../muscleAnalysis/ui/MuscleAnalysis').then((m) => ({ default: m.MuscleAnalysis })),
);
export const FlexView = createPreloadableComponent(() =>
  import('../flexView/ui/FlexView').then((m) => ({ default: m.FlexView })),
);

export const preloadHeavyViews = (): Array<() => Promise<void>> => [
  () => ExerciseView.preload(),
  () => HistoryView.preload(),
  () => MuscleAnalysis.preload(),
  () => FlexView.preload(),
];
