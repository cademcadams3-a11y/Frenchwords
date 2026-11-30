import './styles.css';
import { initHome, renderHome, showStorageWarning } from './screens/home';
import { initList, renderList } from './screens/list';
import { initStudy } from './screens/study';
import { initSpeech } from './speech';
import { loadState, onStorageWarning } from './store';
import { go, onShow } from './ui';

async function boot(): Promise<void> {
  await loadState();
  initSpeech();
  initHome();
  initStudy();
  initList();
  onShow('home', renderHome);
  onShow('list', renderList);
  onStorageWarning(showStorageWarning);
  go('home');
}

void boot();
