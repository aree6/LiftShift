import { trackEvent, resetUser } from '../../utils/integrations/analytics';
import { computationCache } from '../../utils/storage/computationCache';
import { browserCache } from '../../utils/storage/browserCache';
import { clearCSVData } from '../../utils/storage/localStorage';
import {
  clearHevyAuthToken,
  clearDataSourceChoice,
  clearLastCsvPlatform,
  clearLastLoginMethod,
  clearCombinedDataSources,
  clearSetupComplete,
} from '../../utils/storage/dataSourceStorage';
import {
  clearHevyCredentials,
  clearHevyProApiKey,
  clearLyftaApiKey,
} from '../../utils/storage/hevyCredentialsStorage';
import { clearAllEncryptedCredentials } from '../../utils/storage/secureCredentialStorage';
import { clearStrengthBalanceDismissals } from '../../utils/storage/strengthBalanceDismissals';
import { clearHevyLoginAttemptState } from '../../utils/api/hevyBackend';

// Shared by both actions: clear every credential/secret and account-scoped
// marker (not unrelated preferences like theme or weight unit) so the next
// login can never resurrect the previous account's data, dismissals, or a
// stale login cooldown/in-flight marker. Then one reload.
const clearAccountStateAndReload = (): void => {
  clearCSVData();
  clearHevyAuthToken();
  clearHevyCredentials();
  clearHevyProApiKey();
  clearLyftaApiKey();
  clearAllEncryptedCredentials();
  clearHevyLoginAttemptState();
  clearStrengthBalanceDismissals();
  clearDataSourceChoice();
  clearLastCsvPlatform();
  clearLastLoginMethod();
  clearCombinedDataSources();
  clearSetupComplete();
  computationCache.clear();
  browserCache.clearAllCache();
  window.location.reload();
};

export const clearCacheAndRestart = (): void => {
  trackEvent('unload_data', {});
  resetUser();
  clearAccountStateAndReload();
};

export const forceRefreshAndRelogin = (): void => {
  trackEvent('force_refresh', {});
  resetUser();
  clearAccountStateAndReload();
};
