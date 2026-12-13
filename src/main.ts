import './styles.css';
import { loadWords } from './data';
import { initInstall, onInstallChange } from './install';
import { initHome, renderHome, showStorageWarning } from './screens/home';
import { initInstallScreen, renderInstall } from './screens/install';
import { initList, renderList } from './screens/list';
import { applySettings, initSettings, renderSettings } from './screens/settings';
import { initSort, renderSort } from './screens/sort';
import { initSpeed, renderSpeed } from './screens/speed';
import { initStudy } from './screens/study';
import { initSpeech } from './speech';
import { loadState, onStorageWarning, requestPersistence, state } from './store';
import { currentScreen, go, initToast, onShow } from './ui';
import { warmVoice } from './voice/whisper';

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
  initSpeed();
  initInstallScreen();
  initToast();
  onShow('home', renderHome);
  onShow('list', renderList);
  onShow('sort', renderSort);
  onShow('settings', renderSettings);
  onShow('install', renderInstall);
  onShow('speed', renderSpeed);
  onInstallChange(() => {
    if (currentScreen() === 'home') renderHome();
  });
  onStorageWarning(showStorageWarning);
  go('home');
  // Voice answers are on by default: fetch the speech model (once) in the background.
  if (state.s.voice) setTimeout(warmVoice, 1500);
}

void boot();
