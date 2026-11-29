// Veranstaltungen › Vorlagen: was jede neue Veranstaltung mitbekommt.
//   Kanalbelegung  – Standard-Geräte (Mischpult, Stagebox …) mit Ein-/Ausgängen (views/patch.js)
//   Bühnenplan     – die Bausteine in der Seitenleiste des Bühnenplans (views/stage.js)
// Orte (Aula, Forum …) sind auch Vorlagen, haben aber einen eigenen Reiter, weil sie
// einen Grundriss-Editor brauchen.

import { areaHead, AREA_TABS } from '../ui.js';
import { patchDefaultsCard } from './patch.js';
import { stageTypesCard } from './stage.js';

export async function viewTemplates() {
  return `
    ${areaHead('Veranstaltungen', AREA_TABS.veranstaltungen, 'vorlagen')}
    <p class="muted">Was jede neue Veranstaltung mitbekommt. Änderungen hier gelten für neue Kanalbelegungen und Bühnenpläne – bestehende bleiben, wie sie sind.</p>
    ${await patchDefaultsCard()}
    ${await stageTypesCard()}`;
}
