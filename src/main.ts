import './styles.css';
import { loadWords } from './data';
import { initInstall, onInstallChange } from './install';
import { initHome, renderHome, showStorageWarning } from './screens/home';
import { initInstallScreen, renderInstall } from './screens/install';
import { initList, renderList } from './screens/list';
import { applySettings, initSettings, renderSettings } from './screens/settings';
import { initSort, renderSort } from './screens/sort';
import { initStudy } from './screens/study';
import { initSpeech } from './speech';
import { loadState, onStorageWarning, requestPersistence } from './store';
import { currentScreen, go, initToast, onShow } from './ui';

async function boot(): Promise<void> {
  initInstall(); // early, so the beforeinstallprompt event isn't missed
  await loadWords();
  await loadState();
  void requestPersistence();
  initSpeech();
  applySettings();
  initHome();
  initStudy();
  initList();
  initSort();
  initSettings();
  initInstallScreen();
  initToast();
  onShow('home', renderHome);
  onShow('list', renderList);
  onShow('sort', renderSort);
  onShow('settings', renderSettings);
  onShow('install', renderInstall);
  onInstallChange(() => {
    if (currentScreen() === 'home') renderHome();
  });
  onStorageWarning(showStorageWarning);
  go('home');
}

void boot();
