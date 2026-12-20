import React, { useState, useRef, useCallback, useLayoutEffect, useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { Tab, getPathForTab, getTabFromPathname, parseLocalDateFromYyyyMmDd, formatLocalDateAsYyyyMmDd } from '../../app/navigation';
import { trackEvent } from '../../utils/integrations/analytics';

export interface UseAppNavigationReturn {
  activeTab: Tab;
  isTabPending: boolean;
  pendingTab: Tab | null;
  highlightedExercise: string | null;
  initialMuscleForAnalysis: { muscleId: string } | null;
  initialWeeklySetsWindow: 'all' | '7d' | '30d' | '365d' | null;
  targetHistoryDate: Date | null;
  mainRef: React.RefObject<HTMLElement | null>;
  navigateToTab: (tab: Tab, kind?: 'top' | 'deep') => void;
  handleExerciseClick: (exerciseName: string) => void;
  handleMuscleClick: (muscleId: string, weeklySetsWindow?: 'all' | '7d' | '30d' | '365d') => void;
  handleDayClick: (date: Date) => void;
  handleTargetDateConsumed: () => void;
  handleSelectTab: (tab: Tab) => void;
  clearHighlightedExercise: () => void;
  clearInitialMuscleForAnalysis: () => void;
}

export function useAppNavigation(): UseAppNavigationReturn {
  const location = useLocation();
  const navigate = useNavigate();
  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;
  
  const [activeTab, setActiveTab] = useState<Tab>(() => getTabFromPathname(location.pathname));
  const [highlightedExercise, setHighlightedExercise] = useState<string | null>(null);
  const [initialMuscleForAnalysis, setInitialMuscleForAnalysis] = useState<{ muscleId: string } | null>(null);
  const [initialWeeklySetsWindow, setInitialWeeklySetsWindow] = useState<'all' | '7d' | '30d' | '365d' | null>(null);
  const [targetHistoryDate, setTargetHistoryDate] = useState<Date | null>(null);
  
  const mainRef = useRef<HTMLElement | null>(null);
  const activeTabRef = useRef<Tab>(activeTab);
  const tabScrollPositionsRef = useRef<Record<string, number>>({});
  const currentScrollTopRef = useRef(0);
  const pendingNavRef = useRef<{ tab: Tab; kind: 'top' | 'deep' } | null>(null);
  const pendingUrlNavKindRef = useRef<'top' | 'deep' | null>(null);
  const localExerciseNavRef = useRef<{ search: string } | null>(null);

  useLayoutEffect(() => {
    activeTabRef.current = activeTab;
  }, [activeTab]);

  // Scroll position tracking
  useEffect(() => {
    const el = mainRef.current;
    if (!el) return;

    const onScroll = () => {
      const top = el.scrollTop;
      currentScrollTopRef.current = top;
      tabScrollPositionsRef.current[activeTabRef.current] = top;
    };

    el.addEventListener('scroll', onScroll, { passive: true } as any);
    return () => el.removeEventListener('scroll', onScroll as any);
  }, []);

  // Handle tab navigation with scroll position restoration
  useEffect(() => {
    const el = mainRef.current;
    if (!el) return;

    const pending = pendingNavRef.current;
    if (!pending || pending.tab !== activeTab) return;

    const targetTop = pending.kind === 'top' ? tabScrollPositionsRef.current[activeTab] ?? 0 : 0;
    if (pending.kind !== 'top') {
      tabScrollPositionsRef.current[activeTab] = 0;
    }
    if (currentScrollTopRef.current !== targetTop) {
      requestAnimationFrame(() => {
        if (!mainRef.current) return;
        currentScrollTopRef.current = targetTop;
        mainRef.current.scrollTop = targetTop;
      });
    }

    pendingNavRef.current = null;
  }, [activeTab]);

  const navigateToTab = useCallback((tab: Tab, kind: 'top' | 'deep' = 'top') => {
    const el = mainRef.current;
    if (el) {
      const top = el.scrollTop;
      currentScrollTopRef.current = top;
      tabScrollPositionsRef.current[activeTabRef.current] = top;
    }
    pendingNavRef.current = { tab, kind };
    // Tab panes are kept mounted and cold mounts are optimized, so switch
    // synchronously: avoids the deferred-transition scheduling delay between
    // tap and content commit.
    setActiveTab(tab);
  }, []);

  // URL param synchronization
  useLayoutEffect(() => {
    const tabFromUrl = getTabFromPathname(location.pathname);
    const params = new URLSearchParams(location.search);

    let isLocalExerciseSelection = false;
    if (tabFromUrl === Tab.EXERCISES) {
      const exercise = params.get('exercise');
      const localNav = localExerciseNavRef.current;
      if (localNav && location.search.includes(localNav.search)) {
        // Selection came from the in-tab exercise list: ExerciseView already
        // updated local state. Avoid setting highlightedExercise (and the
        // follow-up clear render/scroll round-trip).
        localExerciseNavRef.current = null;
        isLocalExerciseSelection = true;
      } else {
        localExerciseNavRef.current = null;
        setHighlightedExercise(exercise ? exercise : null);
      }
    } else {
      localExerciseNavRef.current = null;
      setHighlightedExercise(null);
    }

    if (tabFromUrl === Tab.HISTORY) {
      const date = params.get('date');
      const parsed = date ? parseLocalDateFromYyyyMmDd(date) : null;
      setTargetHistoryDate(parsed);
    } else {
      setTargetHistoryDate(null);
    }

    if (tabFromUrl === Tab.MUSCLE_ANALYSIS) {
      const muscleId = params.get('muscle');
      const weeklySetsWindow = params.get('window');

      const isValidWindow = weeklySetsWindow === 'all' || weeklySetsWindow === '7d' || weeklySetsWindow === '30d' || weeklySetsWindow === '365d';

      if (muscleId) {
        setInitialMuscleForAnalysis({ muscleId });
        setInitialWeeklySetsWindow(isValidWindow ? weeklySetsWindow : 'all');
      } else {
        setInitialMuscleForAnalysis(null);
        setInitialWeeklySetsWindow(null);
      }
    } else {
      setInitialMuscleForAnalysis(null);
      setInitialWeeklySetsWindow(null);
    }

    const isDeep =
      (tabFromUrl === Tab.EXERCISES && params.has('exercise')) ||
      (tabFromUrl === Tab.HISTORY && params.has('date')) ||
      (tabFromUrl === Tab.MUSCLE_ANALYSIS && params.has('muscle'));

    const pendingKind = pendingUrlNavKindRef.current;
    pendingUrlNavKindRef.current = null;

    if (tabFromUrl !== activeTabRef.current) {
      navigateToTab(tabFromUrl, pendingKind ?? (isDeep ? 'deep' : 'top'));
      return;
    }

    if (isLocalExerciseSelection) {
      // Local list selection handles its own scroll; don't yank the main
      // container back to the top / fight the summary scrollIntoView.
      return;
    }

    const desiredKind = pendingKind ?? (isDeep ? 'deep' : 'top');
    const el = mainRef.current;
    if (!el) return;

    if (desiredKind === 'deep') {
      tabScrollPositionsRef.current[activeTabRef.current] = 0;
      requestAnimationFrame(() => {
        if (!mainRef.current) return;
        mainRef.current.scrollTop = 0;
      });
      return;
    }

    const targetTop = tabScrollPositionsRef.current[activeTabRef.current] ?? 0;
    requestAnimationFrame(() => {
      if (!mainRef.current) return;
      mainRef.current.scrollTop = targetTop;
    });
  }, [location.pathname, location.search, navigateToTab]);

  // Track tab views only when the active tab actually changes; query-only
  // navigation (deep link cleanup, exercise param) used to re-fire this.
  useEffect(() => {
    trackEvent('tab_view', {
      tab: activeTab,
      path: `${window.location.pathname || '/'}${window.location.search || ''}`,
    });
  }, [activeTab]);

  const handleExerciseClick = useCallback((exerciseName: string) => {
    trackEvent('exercise_open', { source: 'muscle_analysis' });
    const params = new URLSearchParams();
    params.set('exercise', exerciseName);

    if (activeTabRef.current === Tab.EXERCISES) {
      // In-tab exercise row selection: the list already updates local state
      // synchronously. Replace the query for share/refresh without a full
      // highlight-state/scroll round-trip through App.
      const search = `?${params.toString()}`;
      localExerciseNavRef.current = { search };
      navigateRef.current({ pathname: getPathForTab(Tab.EXERCISES), search }, { replace: true });
      return;
    }

    setHighlightedExercise(exerciseName);
    pendingUrlNavKindRef.current = 'deep';
    navigateRef.current({ pathname: getPathForTab(Tab.EXERCISES), search: `?${params.toString()}` });
  }, []);

  const handleMuscleClick = useCallback((muscleId: string, weeklySetsWindow: 'all' | '7d' | '30d' | '365d' = 'all') => {
    trackEvent('muscle_open', { window: weeklySetsWindow });
    setInitialMuscleForAnalysis({ muscleId });
    setInitialWeeklySetsWindow(weeklySetsWindow);
    const params = new URLSearchParams();
    params.set('muscle', muscleId);
    params.set('window', weeklySetsWindow);
    pendingUrlNavKindRef.current = 'deep';
    navigateRef.current({ pathname: getPathForTab(Tab.MUSCLE_ANALYSIS), search: `?${params.toString()}` });
  }, []);

  const handleDayClick = useCallback((date: Date) => {
    setTargetHistoryDate(date);
    const params = new URLSearchParams();
    params.set('date', formatLocalDateAsYyyyMmDd(date)); // Use local date, not UTC
    pendingUrlNavKindRef.current = 'deep';
    navigateRef.current({ pathname: getPathForTab(Tab.HISTORY), search: `?${params.toString()}` });
  }, []);

  const handleTargetDateConsumed = useCallback(() => {
    setTargetHistoryDate(null);
  }, []);

  const clearHighlightedExercise = useCallback(() => {
    setHighlightedExercise(null);
  }, []);

  const clearInitialMuscleForAnalysis = useCallback(() => {
    setInitialMuscleForAnalysis(null);
    setInitialWeeklySetsWindow(null);
  }, []);

  const handleSelectTab = useCallback((tab: Tab) => {
    setHighlightedExercise(null);
    setInitialMuscleForAnalysis(null);
    navigateRef.current(getPathForTab(tab));
  }, []);

  return {
    activeTab,
    isTabPending: false,
    pendingTab: null,
    highlightedExercise,
    initialMuscleForAnalysis,
    initialWeeklySetsWindow,
    targetHistoryDate,
    mainRef,
    navigateToTab,
    handleExerciseClick,
    handleMuscleClick,
    handleDayClick,
    handleTargetDateConsumed,
    handleSelectTab,
    clearHighlightedExercise,
    clearInitialMuscleForAnalysis,
  };
}
