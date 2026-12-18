import React from 'react';
import type { BodyMapGender } from '../bodyMap/BodyMap';
import type { WeightUnit } from '../../utils/storage/localStorage';
import type { OnboardingFlow } from '../../app/onboarding/types';
import { LandingPage } from '../landing/ui/LandingPage';
import {
  getPreferencesConfirmed,
  clearCSVData,
  savePreferencesConfirmed,
} from '../../utils/storage/localStorage';
import {
  getHevyAuthToken,
  getHevyRefreshToken,
} from '../../utils/storage/dataSourceStorage';
import {
  getHevyProApiKey,
  getLyftaApiKey,
} from '../../utils/storage/hevyCredentialsStorage';
import { clearHistoryTruncation } from '../../app/state/historyTruncation';

// Heavy modal flows are split out so the landing view doesn't download all
// three onboarding screens (and body-map artwork) before the user picks one.
const OnboardingDemoStep = React.lazy(() =>
  import('./OnboardingDemoStep').then((m) => ({ default: m.OnboardingDemoStep })),
);
const AddSourcePickerModal = React.lazy(() =>
  import('./AddSourcePickerModal').then((m) => ({ default: m.AddSourcePickerModal })),
);
const UnifiedPlatformModal = React.lazy(() =>
  import('../modals/platform/UnifiedPlatformModal').then((m) => ({ default: m.UnifiedPlatformModal })),
);

const OnboardingStepFallback: React.FC = () => (
  <div className="fixed inset-0 z-40 grid place-items-center bg-slate-950/80" aria-busy="true">
    <span className="h-8 w-8 rounded-full border-2 border-emerald-400 border-t-transparent animate-spin" />
  </div>
);

type Platform = 'hevy' | 'strong' | 'lyfta' | 'other' | 'motra';

interface AppOnboardingStepsProps {
  onboarding: OnboardingFlow;
  dataSource: Platform | null;
  hasDashboardData: boolean;
  bodyMapGender: BodyMapGender;
  weightUnit: WeightUnit;
  isAnalyzing: boolean;
  csvImportError: string | null;
  hevyLoginError: string | null;
  lyfatLoginError: string | null;
  onSetOnboarding: (next: OnboardingFlow | null) => void;
  onSetBodyMapGender: (g: BodyMapGender) => void;
  onSetWeightUnit: (u: WeightUnit) => void;
  onSetCsvImportError: (msg: string | null) => void;
  onSetHevyLoginError: (msg: string | null) => void;
  onSetLyfatLoginError: (msg: string | null) => void;
  onClearCacheAndRestart: () => void;
  onForceRefreshAndRelogin?: () => void;
  onProcessFile: (
    file: File,
    platform: Platform,
    unitOverride?: WeightUnit,
  ) => void;
  onHevyLogin: (emailOrUsername: string, password: string) => void;
  onHevyApiKeyLogin: (apiKey: string) => void;
  onHevySyncSaved: () => void;
  onLyfatLogin: (apiKey: string) => void;
  onLyfatSyncSaved: () => void;
}

export const AppOnboardingSteps: React.FC<AppOnboardingStepsProps> = ({
  onboarding,
  hasDashboardData,
  bodyMapGender,
  weightUnit,
  isAnalyzing,
  csvImportError,
  hevyLoginError,
  lyfatLoginError,
  onSetOnboarding,
  onSetBodyMapGender,
  onSetWeightUnit,
  onSetCsvImportError,
  onSetHevyLoginError,
  onSetLyfatLoginError,
  onClearCacheAndRestart,
  onForceRefreshAndRelogin,
  onProcessFile,
  onHevyLogin,
  onHevyApiKeyLogin,
  onHevySyncSaved,
  onLyfatLogin,
  onLyfatSyncSaved,
}) => {
  const closeForUpdate =
    onboarding.intent === 'update'
      ? () => {
          clearCSVData();
          clearHistoryTruncation();
          onSetOnboarding(null);
        }
      : undefined;

  const handleSelectPlatform = (source: Platform) => {
    onSetCsvImportError(null);
    onSetHevyLoginError(null);
    onSetLyfatLoginError(null);
    onSetOnboarding({
      intent: onboarding.intent,
      step: 'unified_modal',
      platform: source,
    });
  };

  const handleSelectPlatformForCombine = (source: Platform) => {
    onSetCsvImportError(null);
    onSetHevyLoginError(null);
    onSetLyfatLoginError(null);
    onSetOnboarding({
      intent: onboarding.intent,
      step: 'unified_modal',
      platform: source,
    });
  };

  const [preferencesConfirmed, setPreferencesConfirmed] = React.useState(
    () => getPreferencesConfirmed(),
  );

  // Warm the onboarding step chunks during idle once the landing view is
  // interactive, so the first platform/demo click opens without a network wait.
  React.useEffect(() => {
    if (onboarding.step !== 'platform') return;
    let cancelled = false;
    let idleId: number | ReturnType<typeof setTimeout> | null = null;
    const prefetch = () => {
      if (cancelled) return;
      void Promise.allSettled([
        import('./OnboardingDemoStep'),
        import('./AddSourcePickerModal'),
        import('../modals/platform/UnifiedPlatformModal'),
      ]);
    };
    const w = window as any;
    if (typeof w.requestIdleCallback === 'function') {
      idleId = w.requestIdleCallback(prefetch, { timeout: 2500 });
    } else {
      idleId = window.setTimeout(prefetch, 1500);
    }
    return () => {
      cancelled = true;
      if (idleId == null) return;
      if (typeof w.cancelIdleCallback === 'function') w.cancelIdleCallback(idleId);
      else clearTimeout(idleId as ReturnType<typeof setTimeout>);
    };
  }, [onboarding.step]);

  if (onboarding.step === 'platform') {
    return (
      <LandingPage
        onSelectPlatform={handleSelectPlatform}
        onTryDemo={() => {
          onSetCsvImportError(null);
          onSetHevyLoginError(null);
          onSetLyfatLoginError(null);
          onSetOnboarding({
            intent: 'initial',
            step: 'demo_prefs',
            platform: 'other',
          });
        }}
      />
    );
  }

  if (onboarding.step === 'add_source_platform') {
    return (
      <React.Suspense fallback={<OnboardingStepFallback />}>
        <AddSourcePickerModal
          onSelectSource={handleSelectPlatformForCombine}
          onClose={() => onSetOnboarding(null)}
        />
      </React.Suspense>
    );
  }

  if (onboarding.step === 'demo_prefs') {
    return (
      <React.Suspense fallback={<OnboardingStepFallback />}>
        <OnboardingDemoStep
          intent={onboarding.intent}
          bodyMapGender={bodyMapGender}
          weightUnit={weightUnit}
          isAnalyzing={isAnalyzing}
          onSetOnboarding={onSetOnboarding}
          onSetBodyMapGender={onSetBodyMapGender}
          onSetWeightUnit={onSetWeightUnit}
          onSetCsvImportError={onSetCsvImportError}
          onProcessFile={onProcessFile}
          onClose={closeForUpdate}
        />
      </React.Suspense>
    );
  }

  if (onboarding.step === 'unified_modal') {
    const platform = (onboarding.platform || 'other') as Platform;

    const hasSavedHevySession =
      Boolean(getHevyAuthToken() || getHevyProApiKey()) &&
      getPreferencesConfirmed();

    const hasSavedLyftaSession =
      Boolean(getLyftaApiKey()) && getPreferencesConfirmed();

    const hasSavedSession =
      platform === 'hevy'
        ? hasSavedHevySession
        : platform === 'lyfta'
          ? hasSavedLyftaSession
          : false;

    return (
      <React.Suspense fallback={<OnboardingStepFallback />}>
        <UnifiedPlatformModal
            intent={onboarding.intent}
          platform={platform}
          onHevyLogin={onHevyLogin}
          onHevyApiKeyLogin={onHevyApiKeyLogin}
          hevyLoginError={hevyLoginError}
          onSetHevyLoginError={onSetHevyLoginError}
          onLyftaLogin={onLyfatLogin}
          lyftaLoginError={lyfatLoginError}
          onSetLyftaLoginError={onSetLyfatLoginError}
          onProcessFile={onProcessFile}
          csvImportError={csvImportError}
          onSetCsvImportError={onSetCsvImportError}
          preferencesConfirmed={preferencesConfirmed}
          bodyMapGender={bodyMapGender}
          weightUnit={weightUnit}
          onSetBodyMapGender={onSetBodyMapGender}
          onSetWeightUnit={onSetWeightUnit}
          onSetPreferencesConfirmed={setPreferencesConfirmed}
          hasSavedSession={hasSavedSession}
          onSyncSaved={
            platform === 'hevy'
              ? onHevySyncSaved
              : platform === 'lyfta'
                ? onLyfatSyncSaved
                : undefined
          }
          isAnalyzing={isAnalyzing}
          onClearCache={hasDashboardData ? onClearCacheAndRestart : undefined}
          onAddDataSource={
            onboarding.backStep === 'add_source_platform'
              ? undefined
              : () =>
                  onSetOnboarding({
                    intent: 'update',
                    step: 'add_source_platform',
                  })
          }
          onBack={() =>
            onSetOnboarding({
              intent: onboarding.intent,
              step: 'platform',
            })
          }
            onClose={closeForUpdate}
        />
      </React.Suspense>
    );
  }

  return null;
};
