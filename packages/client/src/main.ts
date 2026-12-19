// Start screen. Each responsibility lives in its own module under `start/`:
// who you play (character), where you go and with whom (mapScreen), creating dungeons
// (workshop), settings (settings) and the step into the game (launch). Here they are wired together.
//
// Someone arriving for the first time sees the welcome (character only) and goes
// straight into playing; afterwards, the menu is the map.
import { CLASSES } from '@dungeon/shared';
import { ApiClient, loadSession } from './net/api';
import { defaultServerUrl } from './net/config';
import { mountAccountWidget } from './ui/account';
import { Catalog } from './start/catalog';
import { CharacterForm, CLASS_ICONS } from './start/character';
import { $, setStatus, wireDialog } from './start/dom';
import { Launcher } from './start/launch';
import { MapScreen } from './start/mapScreen';
import { editorTestMap, hasCharacter, linkedParty, loadCharacter, loadQuality, mode, params, saveCharacter } from './start/prefs';
import { mountSettings } from './start/settings';
import { Workshop } from './start/workshop';

const online = mode === 'online';
const serverUrl = defaultServerUrl(params);
let character = loadCharacter();

const catalog = new Catalog(new ApiClient(serverUrl), online, () => {
  mapScreen.render();
  workshop.render();
  renderWelcomeTarget();
});
const launcher = new Launcher(serverUrl, loadQuality(), (message) => {
  // Also after the welcome: from the map you can try another dungeon.
  showMap();
  mapScreen.reopen();
  setStatus(message, 'error');
});
const mapScreen = new MapScreen(catalog, (to) => void launcher.start(character, to));
const workshop = new Workshop(catalog, {
  onValidate: (id) => {
    mapScreen.select(id);
    void launcher.start(character, { dungeonId: id });
  },
  onShow: (id) => mapScreen.select(id),
  onPickPlot: (id) => mapScreen.pickPlotFor(id),
});
mountSettings((q) => launcher.setQuality(q));

function showMap(): void {
  $('welcome').hidden = true;
  $('map-screen').hidden = false;
  // Without a server there are no accounts or dungeons to publish.
  $('workshop-btn').hidden = !online;
}

// --- Character: on the welcome screen and, afterwards, in the corner of the map ---------------
const welcomeForm = new CharacterForm($('welcome-character'));
const characterForm = new CharacterForm($('character-fields'));
const characterDialog = $<HTMLDialogElement>('character-dialog');
wireDialog(characterDialog);

function useCharacter(form: CharacterForm): void {
  character = form.value;
  saveCharacter(character);
  renderChip();
}
function renderChip(): void {
  $('character-icon').textContent = CLASS_ICONS[character.characterClass];
  $('character-name').textContent = character.name;
  $('character-class').textContent = CLASSES[character.characterClass].label;
}

$('welcome-form').addEventListener('submit', (ev) => {
  ev.preventDefault();
  useCharacter(welcomeForm);
  void launcher.start(character, mapScreen.destination);
});
$('character-btn').addEventListener('click', () => {
  characterForm.value = character;
  characterDialog.showModal();
});
$('character-form').addEventListener('submit', (ev) => {
  ev.preventDefault();
  useCharacter(characterForm);
  characterDialog.close();
});

/** Someone arriving with a link is told where they are about to enter. */
function renderWelcomeTarget(): void {
  const name = mapScreen.destinationName;
  if (linkedParty) $('welcome-target').textContent = `You've been invited to a party${name ? ` in “${name}”` : ''}.`;
  else $('welcome-target').textContent = name ? `You will enter “${name}”.` : '';
}

// --- Account -------------------------------------------------------------------------
const accountDialog = $<HTMLDialogElement>('account-dialog');
wireDialog(accountDialog);
mountAccountWidget($('welcome-account-box'), () => catalog.api);
$('welcome-login').addEventListener('click', () => accountDialog.showModal());

function renderSession(): void {
  const session = loadSession();
  $('welcome-login').textContent = session ? `Logged in: ${session.username}` : 'I already have an account';
  if (session && accountDialog.open) accountDialog.close();
}
window.addEventListener('dungeon:session', () => {
  renderSession();
  void catalog.refresh();
});

// --- Startup ---------------------------------------------------------------------
const autostart = params.has('autostart');
welcomeForm.value = character;
renderChip();
renderSession();
$('welcome-login').hidden = !online;
if (hasCharacter || autostart) showMap();
else $('welcome').hidden = false;
void catalog.refresh();
if (params.has('testmap') && !editorTestMap) {
  setStatus('The editor test map is not valid; the test crypt will be used.', 'error');
}
if (autostart) void launcher.start(character, mapScreen.destination);
