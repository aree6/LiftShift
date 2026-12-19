import { createPreloadableComponent } from '../../utils/react/preloadable';

// Single source of truth for lazily loaded modal components. Both the render
// paths and the idle prefetchers use these same loader promises, so a
// completed preload makes first open synchronous (no skeleton flash).
export const UserPreferencesModal = createPreloadableComponent(() =>
  import('./userPreferences/UserPreferencesModal').then((m) => ({ default: m.UserPreferencesModal })),
);

export const BuyMeACoffeeModal = createPreloadableComponent(() =>
  import('./buyMeACoffee/BuyMeACoffeeModal').then((m) => ({ default: m.BuyMeACoffeeModal })),
);

export const UnifiedPlatformModal = createPreloadableComponent(() =>
  import('./platform/UnifiedPlatformModal').then((m) => ({ default: m.UnifiedPlatformModal })),
);

export const OnboardingDemoStep = createPreloadableComponent(() =>
  import('../app/OnboardingDemoStep').then((m) => ({ default: m.OnboardingDemoStep })),
);

export const AddSourcePickerModal = createPreloadableComponent(() =>
  import('../app/AddSourcePickerModal').then((m) => ({ default: m.AddSourcePickerModal })),
);

export const preloadOnboardingModalComponents = (): Promise<unknown> =>
  Promise.allSettled([
    OnboardingDemoStep.preload(),
    AddSourcePickerModal.preload(),
    UnifiedPlatformModal.preload(),
  ]);

/** Warm the app-shell modal chunks (Update Data, Preferences, demo, BMC). */
export const preloadAppModalComponents = (): Promise<unknown> =>
  Promise.allSettled([
    UnifiedPlatformModal.preload(),
    UserPreferencesModal.preload(),
    OnboardingDemoStep.preload(),
    AddSourcePickerModal.preload(),
    BuyMeACoffeeModal.preload(),
  ]);
