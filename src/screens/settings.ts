import { WORDS } from '../data';
import { countProgress } from '../srs';
import { BackupError, makeBackup, newToday, parseBackup, restoreBackup, save, state } from '../store';
import { setAutoSpeak } from '../speech';
import { applyTheme } from '../theme';
import type { AppState, NewLimit, Theme } from '../types';
import { $, go } from '../ui';
import { isInstalled } from '../install';
import { setSeg } from './home';
import { openInstall } from './install';
import { applySpeedPrefs } from './speed';
import { MODEL_MB, VOICE_ENGINE, loadVoice, onVoiceStatus, voiceLoadPct, voiceStatus, voiceSupported } from '../voice/engine';

function voiceHint(): string {
  if (!voiceSupported()) return "This browser can't use the microphone here.";
  if (!state.s.voice)
    return `On English → French cards, tap 🎤 and say the French word. Needs a one-time ${MODEL_MB} MB download, then works offline. Your voice stays on this phone.`;
  switch (voiceStatus()) {
    case 'loading':
      return `Getting the French speech pack ready (${MODEL_MB} MB the first time${voiceLoadPct() ? `, ${voiceLoadPct()}%` : ''}). Keep the app open…`;
    case 'ready':
      return `Ready (${VOICE_ENGINE}). Works offline. Tap 🎤 on English → French cards.`;
    case 'error':
      return "Couldn't download the French speech pack. Check your connection, then turn this off and on again.";
    default:
      return 'On English → French cards, tap 🎤 and say the French word.';
  }
}

/** Apply the saved settings to the app (speech, theme). Called at boot and after changes. */
export function applySettings(): void {
  setAutoSpeak(state.s.autoplay);
  applyTheme(state.s.theme);
}

function limitHint(): string {
  const started = newToday(Date.now());
  const lim = state.s.newLimit;
  const today = started ? ` You've started ${started} today.` : '';
  return lim === 'none'
    ? `Smart review adds new words with no daily limit.${today}`
    : `Smart review adds at most ${lim} new words a day. Reviews are never limited.${today}`;
}

function say(msg: string): void {
  $('backupMsg').textContent = msg;
}

function backupFileName(now = new Date()): string {
  const d = now.toISOString().slice(0, 10);
  return `french-1000-progress-${d}.json`;
}

function describe(s: AppState): string {
  const c = countProgress(WORDS, s.p, Date.now(), new Set(s.k));
  return `${c.learning} learning · ${c.mastered} mastered · ${c.known} known`;
}

async function exportProgress(): Promise<void> {
  const name = backupFileName();
  const text = JSON.stringify(makeBackup(state), null, 1);
  const file = new File([text], name, { type: 'application/json' });
  // On phones, the share sheet is the reliable way to save a file ("Save to Files").
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
  if (nav.canShare?.({ files: [file] }) && matchMedia('(pointer: coarse)').matches) {
    try {
      await nav.share({ files: [file], title: 'French 1000 backup' });
      say('Backup ready: ' + name);
    } catch (e) {
      if ((e as DOMException).name !== 'AbortError') say("Couldn't share the backup. Try again.");
    }
    return;
  }
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  say('Saved ' + name);
}

let pending: AppState | null = null;

async function readImport(file: File): Promise<void> {
  try {
    pending = parseBackup(await file.text());
  } catch (e) {
    pending = null;
    say(e instanceof BackupError ? e.message : "Couldn't read that file.");
    return;
  }
  $('importSummary').textContent = `This backup has ${describe(pending)}. Right now this device has ${describe(state)}.`;
  $<HTMLDialogElement>('importDlg').showModal();
}

export function renderSettings(): void {
  setSeg('segAuto', state.s.autoplay ? 'on' : 'off');
  setSeg('segLimit', state.s.newLimit);
  setSeg('segTheme', state.s.theme);
  $('limitHint').textContent = limitHint();
  setSeg('segVoice', state.s.voice ? 'on' : 'off');
  // Voice on (also after an import) but not loaded yet: get the speech pack ready.
  if (state.s.voice && voiceSupported() && voiceStatus() === 'off') loadVoice().catch(() => {});
  $('voiceHint').textContent = voiceHint();
  $('setInstallRow').style.display = isInstalled() ? 'none' : '';
}

function onSeg(id: string, apply: (v: string) => void): void {
  $(id).onclick = (e) => {
    const v = (e.target as HTMLElement).closest('button')?.dataset.v;
    if (!v) return;
    apply(v);
    applySettings();
    void save();
    renderSettings();
  };
}

export function initSettings(): void {
  onSeg('segAuto', (v) => (state.s.autoplay = v === 'on'));
  onSeg('segLimit', (v) => (state.s.newLimit = v as NewLimit));
  onSeg('segTheme', (v) => (state.s.theme = v as Theme));
  onSeg('segVoice', (v) => {
    state.s.voice = v === 'on';
    if (state.s.voice && voiceSupported()) loadVoice().catch(() => {});
  });
  onVoiceStatus(() => ($('voiceHint').textContent = voiceHint()));
  $('btnSetBack').onclick = () => go('home');
  $('btnSetInstall').onclick = () => openInstall('settings');
  $('btnExport').onclick = () => void exportProgress();
  const input = $<HTMLInputElement>('importFile');
  $('btnImport').onclick = () => {
    say('');
    input.value = '';
    input.click();
  };
  input.onchange = () => {
    const f = input.files?.[0];
    input.value = ''; // so choosing the same file again still counts as a change
    if (f) void readImport(f);
  };
  const dlg = $<HTMLDialogElement>('importDlg');
  $('btnImportCancel').onclick = () => {
    pending = null;
    dlg.close();
  };
  $('btnImportOk').onclick = async () => {
    dlg.close();
    if (!pending) return;
    const s = pending;
    pending = null;
    await restoreBackup(s);
    applySettings();
    applySpeedPrefs();
    renderSettings();
    say('Progress restored: ' + describe(state) + '.');
  };
}
