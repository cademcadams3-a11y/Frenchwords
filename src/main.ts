import './styles.css';
import { initHome, renderHome, showStorageWarning } from './screens/home';
import { initList, renderList } from './screens/list';
import { initSort, renderSort } from './screens/sort';
import { initStudy } from './screens/study';
import { initSpeech } from './speech';
import { loadState, onStorageWarning } from './store';
import { go, initToast, onShow } from './ui';

async function boot(): Promise<void> {
  await loadState();
  initSpeech();
  initHome();
  initStudy();
  initList();
  initSort();
  initToast();
  onShow('home', renderHome);
  onShow('list', renderList);
  onShow('sort', renderSort);
  onStorageWarning(showStorageWarning);
  go('home');
}

void boot();
