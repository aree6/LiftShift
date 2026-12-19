import React from 'react';
import { AnimatePresence } from 'motion/react';
import { ModalSkeleton } from '../modals/ui/ModalSkeleton';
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
import {
  OnboardingDemoStep,
  AddSourcePickerModal,
  UnifiedPlatformModal,
  preloadOnboardingModalComponents,
} from '../modals/preloadableModals';


type Platform = 'hevy' | 'strong' | 'lyfta' | 'other' | 'motra';

interface AppOnboardingStepsProps {
  onboarding: OnboardingFlow | null;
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
    onboarding?.intent === 'update'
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
      intent: onboarding?.intent ?? 'initial',
      step: 'unified_modal',
      platform: source,
    });
  };

  const handleSelectPlatformForCombine = (source: Platform) => {
    onSetCsvImportError(null);
    onSetHevyLoginError(null);
    onSetLyfatLoginError(null);
    onSetOnboarding({
      intent: onboarding?.intent ?? 'initial',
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
    if (onboarding?.step !== 'platform') return;
    let cancelled = false;
    let idleId: number | ReturnType<typeof setTimeout> | null = null;
    const prefetch = () => {
      if (cancelled) return;
      void preloadOnboardingModalComponents();
    };
    const w = window as any;
    if (typeof w.requestIdleCallback === 'function') {
      idleId = w.requestIdleCallback(prefetch, { timeout: 300 });
    } else {
      idleId = window.setTimeout(prefetch, 200);
    }
    return () => {
      cancelled = true;
      if (idleId == null) return;
      if (typeof w.cancelIdleCallback === 'function') w.cancelIdleCallback(idleId);
      else clearTimeout(idleId as ReturnType<typeof setTimeout>);
    };
  }, [onboarding?.step]);

  let stepContent: React.ReactNode = null;

  if (onboarding?.step === 'platform') {
    stepContent = (
      <LandingPage
        key="platform"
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
  } else if (onboarding?.step === 'add_source_platform') {
    stepContent = (
      <React.Suspense key="add_source_platform" fallback={<ModalSkeleton />}>
        <AddSourcePickerModal
          onSelectSource={handleSelectPlatformForCombine}
          onClose={() => onSetOnboarding(null)}
        />
      </React.Suspense>
    );
  } else if (onboarding?.step === 'demo_prefs') {
    stepContent = (
      <React.Suspense key="demo_prefs" fallback={<ModalSkeleton />}>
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
  } else if (onboarding?.step === 'unified_modal') {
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

    stepContent = (
      <React.Suspense key="unified_modal" fallback={<ModalSkeleton />}>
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
          preferencesConfirmed={preferencesConfirmed || getPreferencesConfirmed()}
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

  return <AnimatePresence>{stepContent}</AnimatePresence>;
};
