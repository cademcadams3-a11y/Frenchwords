import { canPrompt, isInstalled, isIos, onInstallChange, promptInstall } from '../install';
import { $, go } from '../ui';

let back: 'home' | 'settings' = 'home';

export function openInstall(from: 'home' | 'settings'): void {
  back = from;
  go('install');
}

export function renderInstall(): void {
  const done = isInstalled();
  const ios = !done && isIos();
  const prompt = !done && !ios && canPrompt();
  $('instDone').style.display = done ? 'block' : 'none';
  $('instIos').style.display = ios ? 'block' : 'none';
  $('instPrompt').style.display = prompt ? 'block' : 'none';
  $('instOther').style.display = !done && !ios && !prompt ? 'block' : 'none';
}

export function initInstallScreen(): void {
  $('btnInstBack').onclick = () => go(back);
  $('btnInstallNow').onclick = () => void promptInstall();
  onInstallChange(renderInstall);
}
