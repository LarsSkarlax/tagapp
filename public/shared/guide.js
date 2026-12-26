// Die vorinstallierte Anleitung „So funktioniert die App“ im Bereich Wissen.
//
// Sie wird bei jedem neuen Datenbestand angelegt und beim Umstieg auf
// Datenformat 5 einmalig ergänzt. Wer den Text ändern will, erhöht
// GUIDE_REVISION: Dann bekommen alle Geräte den neuen Text – außer dort, wo
// jemand die Anleitung schon selbst bearbeitet hat (version > 1).

export const GUIDE_ID = '00000000-7ec4-4a00-8000-0000000a1e17';
export const GUIDE_REVISION = 25;

const BODY = `Diese Anleitung erklärt alle Bereiche der App der Technik AG. Sie ist schon dabei, wenn die App neu eingerichtet wird, und kann wie jede andere Anleitung ergänzt oder bearbeitet werden.

> Kurz gesagt: **Ansehen dürfen alle mit Konto, ändern nur Mitglieder.** Auf dem Server im Internet sieht man ohne Anmeldung nichts. Anmeldung, Konto, Studio-Uhr und Hell/Dunkel stehen links unten im Menü.

# Aufbau der App

Links ist das **Menü**. Von dort kommt man mit einem Klick überall hin, auch zu den Seiten der aktuellen Veranstaltung:

- **Start:** Was steht an, was ist noch offen, was kommt als Nächstes?
- **Veranstaltungen** (mit *Termine, Orte, Vorlagen*): alles rund um Auftritte, vom Planen bis zur Rückkontrolle.
- **Inventar** (mit *Geräte und Material, Lagerorte, Nachkaufen*): was die AG besitzt und wo es hingehört.
- **Wissen:** Anleitungen, Handbücher und Tipps.
- **Die aktuelle Veranstaltung** mit allen Seiten: **Übersicht, Team, Geräte, Bühne, Kanäle, Mikrofone** (nur wenn eingeschaltet)**, Ablauf, Rückkontrolle**. Die Zahl dahinter zeigt den Stand, z. B. 4/12 besetzte Plätze. Gelb heißt: Hier fehlt noch etwas.
- Unten: **Einstellungen**, dein Konto, die Studio-Uhr und Hell/Dunkel. Unter deinem Namen steht, ob die App mit dem Server verbunden ist.

Auf jeder Seite einer Veranstaltung stehen oben die Knöpfe **Mappe drucken**, **Bearbeiten**, **Regie** und **Live-Ansicht**.

# Bedienung

- **Am Computer und auf dem iPad quer** ist das Menü immer links zu sehen. Die Pfeile klappen einen Bereich auf und zu.
- **Auf dem Handy** liegen Start, Veranstaltungen, Inventar und Wissen unten als Leiste. Der Knopf **Menü** daneben öffnet das ganze Menü. Dialoge kommen dort von unten.
- **Schnellsuche (Suchfeld auf der Startseite, die Lupe oben, am Computer Strg+K, ⌘K oder „/“):** von jeder Seite aus in Sekunden ans Ziel. Ohne Eingabe stehen dort das, was gerade **live** läuft, die **nächste Veranstaltung** mit allen Seiten, **zuletzt Geöffnetes** und Befehle wie „Neue Veranstaltung“ oder „Dunkel schalten“. Mit Eingabe findet sie Veranstaltungen, Geräte mit Lagerort, Boxen, Anleitungen und Befehle. Eine Seite lässt sich direkt mit angeben, z. B. „weihnacht kanäle“ oder „abiball regie“. Mit ↑/↓ wählen, Enter öffnet.
- **Live-Knopf:** Läuft gerade ein Live-Script, steht im Menü bei der Veranstaltung ein roter Knopf **Live**. Ein Tipp öffnet die Live-Ansicht.
- **Nichts geht verloren:** Hast du in einem Dialog etwas geändert, fragt die App vor dem Schließen nach. Bausteine, Anleitungen und Notizen hebt sie laufend als **Entwurf** auf diesem Gerät auf. Wurde nicht gespeichert (Akku leer, Seite geschlossen, jemand anderes war schneller), bietet der Dialog den Entwurf beim nächsten Öffnen an.
- **Als App installieren:** iPad/iPhone in Safari „Teilen“, dann „Zum Home-Bildschirm“. Android in Chrome „App installieren“. Windows/Mac in Chrome/Edge über das Installieren-Symbol in der Adressleiste. Danach startet die App auch ohne Internet.
- **Studio-Uhr (Bildschirmschoner):** Wird die App eine Weile nicht bedient, erscheint eine große Uhr mit Sekundenkranz. Rechts daneben (im Hochformat darunter) stehen **Beginn** und **Ende** der nächsten bzw. laufenden Veranstaltung mit **Countdown**, bei mehrtägigen der heutige Termin, sonst die nächste Show. Kurz vor Beginn wird der Countdown gelb, in der letzten Minute rot, danach zählt er grün weiter. Für den Countdown bis zum Ende bei der Veranstaltung ein **Ende** eintragen. Wann sie startet (oder „Aus“), steht unter [Einstellungen › Dieses Gerät](#/einstellungen/geraet). Sofort zeigen geht mit der **Uhr** links unten im Menü (dann im Vollbild) oder über die Schnellsuche („Uhr“). Beenden: tippen oder eine Taste drücken. In der Live-Ansicht und bei offenen Fenstern startet sie nicht von selbst.
- **Dunkel-Modus:** Mond bzw. Sonne links unten im Menü oder unter [Einstellungen › Dieses Gerät](#/einstellungen/geraet). „Dunkel“ ist extra gedimmt für die Arbeit hinter der Bühne. In den Einstellungen lässt sich auch **hoher Kontrast** einschalten (reines Schwarz/Weiß, kräftige Linien), hell und dunkel, z. B. bei Sonne oder am Pult. Schneller geht es mit dem Knopf „Kontrast“ auf der Seite Kanäle.

# Start

Die [Startseite](#/start) zeigt, was gerade wichtig ist:

- **Ganz oben die Veranstaltung**, die gerade läuft oder als Nächstes kommt, mit den Terminen und Knöpfen direkt zu Live-Ansicht, Regie, Team, Geräten, Ablauf, Kanälen, Mikrofonen und Bühne.
- **Noch offen:** was vor der Veranstaltung noch fehlt, z. B. freie Plätze im Team, Mikrofone ohne Person oder ein leerer Bühnenplan. Der Knopf daneben führt direkt hin. Rollen, die zu deinen Team-Labels passen, sind hervorgehoben.
- **Nächste Veranstaltungen** mit Datum, Ort und Stand der Geräteliste.
- **Zuletzt geändert:** wer hat was geändert?
- Oben das **Suchfeld** für alles und der Knopf **Neu** für Veranstaltung, Gerät oder Material, Lagerort und Anleitung (wenn angemeldet).

Defekte Geräte stehen im Inventar, was nachgekauft werden muss unter [Nachkaufen](#/nachkaufen), offene Rückkontrollen direkt bei der Veranstaltung.

# Inventar

Im [Inventar](#/inventar) steht alles, was die AG besitzt. Jeder Eintrag hat eine **Art**:

- **Gerät** – z. B. Mikrofon, Scheinwerfer, Kabel. Mit Kategorie, Anzahl, Hersteller, Modell, Inventar- und Seriennummer und Zustand (in Ordnung, defekt, in Reparatur, ausgemustert).
- **Verbrauchsmaterial** – z. B. Gaffa, Batterien, Kabelbinder. Mit **Bestand**, Einheit („Rollen“) und **Mindestbestand**. Auf der Seite des Materials bucht man mit −1 / +1 oder „Buchen …“ (entnommen, aufgefüllt, gezählt, mit Notiz). Ist der Bestand beim Mindestbestand oder darunter, erscheint es unter „Nachkaufen“.
- **Set / Case** – ein fest bestücktes Flight Case. Auf seiner Seite sieht man den **Inhalt**, legt neue Teile an oder legt vorhandene Geräte hinein. Teile eines Sets gehören dorthin, wo das Set steht.

Für alle Einträge gibt es:

- **Lagerort** (Wagen/Box oder Set) und Platz, z. B. „rechts hinten“.
- **Notizen** für Besonderheiten, Zubehör und Macken.
- **Fotos** mit der Kamera oder aus der Galerie (bis zu 12, werden automatisch verkleinert).
- **Anleitungen**, die mit dem Gerät verknüpft sind, und „+ Anleitung“ direkt vom Gerät aus.
- **Verlauf** (wer hat wann was geändert) und die Veranstaltungen, bei denen es dabei war.

Das Inventar hat drei Seiten: **Geräte und Material** (die Liste), **Lagerorte** (Wagen, Schränke, Boxen) und **Nachkaufen** (Verbrauchsmaterial, das beim Mindestbestand oder darunter ist).

Oben in der Liste kann man nach Art, Kategorie und Lagerort filtern und mit „Nicht in Ordnung“ nur das zeigen, was defekt, beschädigt oder in Reparatur ist. Am Computer öffnet ein Klick auf ein Gerät eine Kurzfassung rechts daneben, „Ganze Seite“ zeigt alles.

**Excel-Export:** Der Knopf im Inventar erstellt eine .xlsx-Datei mit den Blättern „Inventar“, „Nach Lagerort“ (Packliste je Wagen/Box), „Nach Kategorie“, „Sets“ (Packliste je Case) und „Nachkaufen“ (Einkaufsliste).

# Lagerorte

Unter [Inventar › Lagerorte](#/lager) stehen die Lagerorte als Baum, z. B. *Kabelwagen 1* mit *Box 1 – XLR* und *Box 2 – Strom*.

1. Mit „+ Lagerort“ einen Wagen, Schrank oder Raum anlegen.
2. Darin Boxen oder Fächer als Unter-Lagerorte anlegen.
3. Auf der Seite eines Wagens sieht man jede Box mit allem, was hineingehört, und kann direkt Geräte hinzufügen.

# Veranstaltungen

Der Bereich [Veranstaltungen](#/veranstaltungen) hat drei Seiten:

- **Termine:** heute, anstehend und vergangen.
- **Orte:** Aula, Forum, Schulhof … mit Grundriss – die Grundlage für Bühnenpläne (siehe „Bühnenplan“).
- **Vorlagen:** was jede neue Veranstaltung mitbekommt – die Geräte zur Auswahl für die Kanalbelegung und die Bausteine des Bühnenplans.

Jede Veranstaltung hat eigene Seiten, sortiert wie die Arbeit abläuft:

- Am Computer stehen sie links im Menü unter dem Namen der Veranstaltung. Auf dem Handy und iPad hochkant wechselt man über die Leiste oben auf der Seite.
- **Übersicht:** die Termine, der Stand auf einen Blick (z. B. „4 von 12 Plätzen besetzt“, „3/9 geprüft“), das Team, Angaben, Notizen und die letzten Änderungen mit Link zum ganzen **Verlauf**. Ändern und **Löschen** geht über **Bearbeiten** oben rechts.
- *Vorbereiten:*
- **Team:** wer ist dabei? Siehe „Team und Benachrichtigungen“.
- **Geräte:** was mitkommt und in welcher Anzahl. Ein Set nimmt man mit einem Haken samt Inhalt mit.
- **Bühne:** Bühnenpläne – wo steht was? Siehe „Bühnenplan“.
- **Kanäle:** die Kanalbelegung von Mischpult und Stagebox – siehe unten.
- **Mikrofone:** wer trägt welches Mikrofon? Nur bei Veranstaltungen, bei denen die Mikrofon-Belegung eingeschaltet ist – siehe „Mikrofon-Belegung“.
- **Ablauf:** das Live-Script – was passiert wann? Siehe nächster Abschnitt.
- **Dateien:** Playbacks, Präsentationen, Rider, Raumplan … direkt an die Veranstaltung hängen, bis zu 40 Dateien mit je 100 MB. Am Computer kann man sie einfach auf die Seite ziehen. PDFs, Bilder, Text, Ton und Video öffnen sich direkt in der App, alles andere (z. B. PowerPoint) lädt man herunter.
- **PDF-Mappe** (Knopf **Mappe drucken** oben): alles Wichtige zum Ausdrucken oder als PDF – z. B. für Hausmeister, Lehrkraft oder die Crew. Per Haken wählt man aus: **Termine** (bei mehrtägigen Veranstaltungen alle Proben, Aufbau, Shows und Abbau), **Team**, **Geräteliste** mit Lagerort und Kästchen zum Abhaken beim Packen, **Kanalbelegung** (nur belegte oder auch freie Kanäle) und die **Bühnenskizze** mit Legende. Den **ganzen Ablauf** (auf Wunsch mit Textbuch) gibt es nur per Haken, er ist standardmäßig aus. Als PDF: im Druckfenster „Als PDF speichern“ wählen.
- *Nach der Veranstaltung:*
- **Rückkontrolle:** nach der Veranstaltung jedes Gerät abhaken: **Da**, **Fehlt** oder **Beschädigt**, dazu Anzahl zurück und eine Notiz. Bei jedem Gerät steht, wer es wann markiert hat. Mehrere Leute können gleichzeitig abhaken.
- **Sets** erscheinen als Block mit „Komplett da“, um den ganzen Inhalt auf einmal abzuhaken.
- **Verbrauchsmaterial:** Man trägt ein, wie viel zurückkommt. Der Rest gilt als verbraucht und wird beim **Abschließen** der Rückkontrolle vom Bestand abgebucht.

> Taucht ein fehlendes Kabel doch noch auf, lässt sich eine abgeschlossene Rückkontrolle wieder öffnen.

## Mehrtägig: Proben, Aufbau und mehrere Shows

Für kleine Veranstaltungen reichen Datum und Beginn. Größere Projekte – z. B. ein Musical mit **4 Tagen Proben** und danach **3 Shows an 2 Tagen** – bleiben **eine** Veranstaltung mit einer Geräteliste, einem Live-Script und einer Rückkontrolle, bekommen aber mehrere **Termine**:

- Im Dialog „Veranstaltung“ unter **Termine** auf „+ Probe“, „+ Aufbau“, „+ Show“ oder „+ Abbau“ tippen. Jeder weitere Termin landet automatisch auf dem **nächsten Tag** (viermal „+ Probe“ = vier Probentage hintereinander) und übernimmt die Uhrzeit des letzten Termins derselben Art.
- Das **Kopieren-Zeichen** legt noch einen Termin am **selben Tag** an – z. B. die zweite Show am Sonntag. Eine Bezeichnung wie „Generalprobe“ ist optional.
- Sobald es Termine gibt, ergeben sich Datum und Zeitraum daraus. Alle Termine entfernen macht wieder eine einfache Veranstaltung daraus.
- Die **Übersicht** zeigt den Terminplan nach Tagen mit „Jetzt“ und „Als Nächstes“. In der Liste und auf der Startseite steht der nächste Termin („Heute: Probe 3, 16:00 Uhr“, „Tag 3 von 7“). Die Veranstaltung bleibt bis zum letzten Tag unter „Anstehend“ und oben auf der Startseite.
- **Rollen je Termin:** Bei „Wer wird gebraucht?“ lässt sich jede Rolle einem Termin zuordnen, z. B. „4× Auf-/Abbau – Aufbau“ und „1× Licht – Show 2“. Auf der Seite Team stehen die Rollen dann nach Termin gruppiert. „Alle Termine“ heißt: für das ganze Projekt.
- **Live-Script je Show:** Es gibt ein gemeinsames Live-Script für alle Shows. Vor dem Start wählt die Regie, **für welche Show** es läuft (vorgeschlagen ist die nächste). Nach dem Ende bereitet „Show 2 vorbereiten“ das Live-Script für die nächste Show vor. Gespielte Shows sind im Terminplan mit „gespielt“ markiert.

# Team und Benachrichtigungen

Beim Anlegen einer Veranstaltung legt man unter **„Wer wird gebraucht?“** fest, wie viele Leute man je Rolle braucht, z. B. 1× Licht, 1× Ton, 3× Auf-/Abbau. Vorschläge lassen sich antippen, eigene Rollen tippt man ein.

- Mit dem Haken **„Alle per Push-Benachrichtigung informieren“** bekommen alle Mitglieder, die Benachrichtigungen eingeschaltet haben, sofort eine Nachricht. Antippen öffnet die Veranstaltung.
- Auf der Seite **Team** trägt man sich mit **„Ich bin dabei“** für eine Rolle ein (auch für mehrere) und mit „Austragen“ wieder aus. Man sieht sofort, welche Plätze besetzt und welche noch frei sind.
- Fehlen noch Leute, schickt **„Alle erinnern“** allen eine neue Nachricht mit den freien Rollen.
- Admins können andere eintragen („Eintragen …“) und austragen.
- **Benachrichtigungen einschalten:** pro Gerät unter [Einstellungen › Dieses Gerät](#/einstellungen/geraet) → Benachrichtigungen. Das geht nur mit dem gemeinsamen Server über https://. Auf **iPhone/iPad** erst die App zum Home-Bildschirm hinzufügen (Safari → „Teilen“ → „Zum Home-Bildschirm“) und von dort öffnen.
- Wer keine Benachrichtigungen bekommt, sieht freie Plätze trotzdem auf der Startseite unter „Noch offen“.

# Ablauf (Live-Script)

Auf der Seite **Ablauf** einer Veranstaltung plant ihr vorab, was wann passiert – wie ein Baukasten.

1. Unten bei „Baustein hinzufügen“ eine Art wählen: Akt / Abschnitt, Szene, Programmpunkt, Moderation, Musik / Auftritt, Rede, Video, Umbau, Pause, Einlass oder Ende.
2. Titel, geplante **Uhrzeit** und **Dauer** eintragen. Fehlt die Uhrzeit, rechnet die App sie aus dem Baustein davor aus („ca. 19:10“). Die Dauer geht in Minuten („5“) oder sekundengenau als Minuten:Sekunden („3:42“) – ideal für **Songs, Tänze und Videos**: Dann sehen live alle, wie lange das Stück noch läuft. Unter **Farbe** kannst du dem Baustein eine Farbe geben – so erscheint er als farbiger Block in der Leiste der Live-Ansicht. Gibst du einem Akt eine Farbe, gilt sie für alle Bausteine darin ohne eigene Farbe.
3. Einen **Hinweis für alle** schreiben, z. B. „Schulleitung kommt von links“. Tritt eine Gruppe auf, die keinen Text im Textbuch hat (Tanzgruppe, Chor, Band), sie unter **Wer tritt auf?** eintragen – mehrere mit Komma. Das ist freiwillig und nur für den Gruppen-Bildschirm in der Live-Ansicht (siehe unten).
4. Unter **Anweisungen je Team** mit „+ Licht“, „+ Ton“, „+ Stage“ … festlegen, was jedes Team tun muss. „Cue-Nr.“ ist z. B. die Nummer am Lichtpult oder der Track.
5. Zum Sortieren einen Baustein am **Griff** (sechs Punkte, am Handy rechts) an die neue Stelle ziehen, mit dem Finger oder der Maus. Ein Strich zeigt, wohin er kommt, und am Rand scrollt die Seite mit. Ein **Akt** nimmt dabei alle seine Bausteine mit. Schritt für Schritt geht es mit ↑ ↓. Einen Baustein dahinter einfügen, kopieren und löschen geht über das Menü mit den drei Punkten. Am Computer öffnet ein Klick auf einen Baustein die ganze Anweisung rechts daneben. Mehrere Leute können gleichzeitig an verschiedenen Bausteinen arbeiten.

Wiederkehrende Abläufe (z. B. jedes Jahr der Abiball) übernimmt man mit „Ablauf aus einer anderen Veranstaltung übernehmen …“. Einen fertigen Ablauf – etwa von einer KI aus dem Skript erstellt – liest man mit **Import und Export** ein (siehe unten).

**Theater und große Abläufe:**

- **Akt / Abschnitt** gliedert den Ablauf (z. B. „1. Akt“, „2. Akt“). Abschnitte lassen sich zuklappen, oben springt man mit einem Klick hin. „Kompakt“ zeigt jeden Baustein in einer Zeile, die **Suche** findet Titel, Rollen und Text.
- Im Feld **Textbuch** eines Bausteins (z. B. einer Szene) steht der Text der Rollen – einfach aus Word oder PDF hineinkopieren. Unter dem Feld zeigt die App, was sie erkannt hat (Rollen, Zeilen, Technik-Einsätze).

So schreibt man das Textbuch – eine Zeile pro Einsatz:

- \`JULIA: Ach, Romeo!\` – Text einer Rolle (weitere Zeilen ohne „Name:“ gehören dazu)
- \`(Sie tritt ans Fenster.)\` – Regieanweisung in Klammern
- \`@Licht (LX 14): Mondlicht\` – Technik genau an dieser Stelle im Text, die Cue-Nr. in Klammern ist freiwillig

**Während der Veranstaltung:**

- **Regie** (Admins und Mitglieder mit **Regie-Recht**): großer **GO**-Knopf schaltet zum nächsten Baustein, **Zurück** einen zurück, das Dreieck neben einem Baustein springt dorthin. Am Laptop geht das auch mit Leertaste, Pfeiltasten oder einer **Presenter-Fernbedienung** (Bild↓/Bild↑). Klicken zwei Leute gleichzeitig, wird trotzdem nur einmal weitergeschaltet.
- Wurde die Musik oder das Video erst nach dem GO gestartet, zählt **Zeit neu starten** die Restzeit ab jetzt.
- Hat ein Baustein ein Textbuch, geht die Regie darin **Zeile für Zeile** weiter: mit den Zeilen-Knöpfen, den Pfeiltasten ↓ / ↑ oder durch Antippen einer Zeile. Dabei zählen nur **Text und Regieanweisungen** – die Technik-Zeilen dazwischen überspringt die Regie (die sind für die Teams). Alle Geräte scrollen ruhig mit.
- **Bereit melden:** Vor dem Start stehen in der Live-Ansicht alle Teams aus dem Ablauf. Jedes Team tippt auf **Bereit melden**, wenn es startklar ist. Die Regie sieht oben und am Start-Knopf, wer noch fehlt, und kann trotzdem jederzeit starten.
- **Live-Ansicht** für die Crew (auch für Gäste), aufgebaut wie ein Show-Monitor:
  - **Leiste oben** mit Uhrzeit und wie lange die Show schon läuft. Hat der laufende Baustein eine Dauer, steht dort auch groß die **Restzeit**. Darunter ist jeder Baustein ein **Block** in seiner Farbe: groß mit Rahmen heißt jetzt, blass heißt erledigt, ein Strich darunter heißt, dass dein Team dort etwas zu tun hat.
  - **Nach unten** (Knopf oben rechts): schiebt die ganze Leiste mit Uhrzeit, Blöcken und Teams an den unteren Rand. So steht das **Textbuch so weit oben wie möglich**. „Nach oben“ holt sie zurück. Jedes Gerät merkt sich die Einstellung.
  - **Anweisungen für:** Teams antippen (Licht, Ton …). Angemeldete sehen automatisch die Anweisungen ihrer **Team-Labels** (siehe Einstellungen › Benutzer). „Alle Teams“ zeigt alles.
  - **JETZT**: der laufende Baustein mit Nummer und **Restzeit** („Noch 2:19“, darunter „1:23 von 3:42“; wird zum Schluss gelb und blinkt, bei Überzeit rot) – ohne Dauer steht dort, wie lange er schon läuft, Hinweis für alle, **deine Anweisungen**, **„Gleich für dich“** (z. B. der nächste Lichtwechsel im Text) und das Textbuch mit der Zeile, an der die Regie steht.
  - Rechts daneben (auf dem Handy darunter): **Als Nächstes** – hat dein Team dort etwas zu tun, heißt es **„Achtung, Standby“** und ist orange. Mit Dauer steht dort, in wie vielen Minuten und Sekunden es losgeht. Dazu **„Dein nächster Einsatz“** (auch mit „ca. …“, wenn alle Dauern davor bekannt sind) und die Bausteine **danach**.
  - **Gerät für eine Gruppe** (z. B. ein iPad hinter der Bühne für die Tanzgruppe): Stehen bei Bausteinen Gruppen unter „Wer tritt auf?“, gibt es rechts neben „Anweisungen für“ ein kleines Auswahlfeld **Für Gruppe …**. Gruppe wählen – das Gerät merkt sie sich. Die Live-Ansicht bleibt wie gewohnt (ohne Technik-Anweisungen), oben steht aber dauerhaft, wann die Gruppe dran ist: „Euer Auftritt: 6. Last Christmas, 3 Bausteine davor“, dann **„Als Nächstes seid ihr dran – bereit machen!“** und **„Ihr seid dran!“**. Sind die Dauern davor eingetragen, steht dort auch ein „ca. 3:20“. Die Bausteine der Gruppe sind im Fortschrittsbalken und in der Liste orange markiert. Zurück: im Auswahlfeld „Keine Gruppe“.
  - Unten der ganze **Ablauf** als Liste mit Uhrzeit, Dauer, den beteiligten Teams und deinen Anweisungen. Erledigte Bausteine werden zugeklappt.
  - **Vollbild** (Knopf oben rechts neben der Uhr): blendet den Rest der App aus und schaltet das Vollbild des Browsers ein. Auf Laptop und iPad quer passt dann alles Wichtige auf einen Bildschirm – Uhr, Laufzeit, Fortschritt, JETZT mit Anweisungen und Textbuch, Als Nächstes und Danach –, lange Texte scrollen in ihrer Karte. Geht auch in der Regie. Beenden: Knopf „Beenden“ oder Esc. Auf dem iPhone gibt es kein Browser-Vollbild; als App auf dem Home-Bildschirm läuft sie aber ohnehin ohne Browserleiste.
- Läuft ein Live-Script, steht es auch ganz oben auf der Startseite und als roter Knopf **Live** im Menü. Der Bildschirm bleibt in der Live-Ansicht an.
- **Echte Zeiten:** Die App schreibt mit, wann die Regie weiterschaltet, bei der Probe und bei der Show. Nach dem Beenden zeigt der Knopf **Echte Zeiten** im Ablauf für jeden Baustein geplante und echte Dauer. Häkchen setzen und **Als Dauer übernehmen**, dann stimmt bei der Show die Restzeit. Gab es einen Baustein mehrmals, zählt der letzte vollständige Durchgang.

> Damit alle Geräte live mitlesen, muss die App über den **gemeinsamen Server** geöffnet sein. Ohne Server läuft das Live-Script nur auf diesem einen Gerät.

# Ablauf importieren und exportieren

Auf der Seite **Ablauf** öffnet **Import und Export** den Austausch mit anderen Programmen. Das Format heißt **„Technik AG Ablauf“** (Version 1) und ist eine JSON-Datei mit genau den Feldern, mit denen die App intern arbeitet. Die genaue Beschreibung (JSON-Schema) liefert die App unter der Adresse \`/ablauf-schema.json\` (hinter der Adresse, unter der ihr die App öffnet), mit Server zusätzlich \`GET /api/events/<id>/script/export\`.

- **Exportieren:** „JSON-Datei“ enthält alles und lässt sich wieder einlesen. „Als Text“ ist zum Lesen, Ausdrucken oder Weitergeben. „Kopieren“ legt das JSON in die Zwischenablage, z. B. um es einer KI zu geben („Füge bei allen Szenen Ton-Cues hinzu …“).
- **Importieren:** Datei wählen oder JSON bzw. Ablauf-Text ins Feld einfügen. Die App zeigt sofort, was sie erkannt hat (Bausteine, Akte, Textzeilen, Teams) und warnt bei Unklarem (z. B. unbekannte Uhrzeit). Dann **hinten anhängen** oder den **bisherigen Ablauf ersetzen**. Ist etwas fehlerhaft, wird gar nichts geändert.
- Ein exportierter Ablauf behält beim **Ersetzen** seine Bausteine: Wer ihn exportiert, bearbeitet (auch von einer KI) und wieder einliest, behält die Stelle der Regie. Während das Live-Script läuft, kann man nur anhängen.

**Ablaufplan von einer KI aus dem Skript erstellen lassen:**

1. Im Dialog **Vorlage für die KI kopieren** tippen.
2. In einem KI-Chat (z. B. Claude oder ChatGPT) einfügen und das Skript dahinter setzen – als Text oder als angehängte PDF.
3. Die Antwort (das JSON) kopieren, im Dialog einfügen, prüfen, importieren. Danach die Bausteine wie gewohnt nachbearbeiten.

Das Format im Überblick:

\`\`\`json
{
  "format": "technik-ag-ablauf",
  "version": 1,
  "title": "Der Sturm",
  "cues": [
    { "type": "abschnitt", "title": "1. Akt" },
    { "type": "szene", "title": "Szene 1 – Auf dem Schiff", "time": "19:05", "duration": 9,
      "notes": "Nebel 2 Min. vorher an",
      "blocks": [ { "team": "Licht", "ref": "LX 10", "text": "Blackout, dann Gewitter" } ],
      "lines": [
        { "kind": "direction", "text": "Ein Schiff auf See. Sturm." },
        { "kind": "dialog", "speaker": "KAPITÄN", "text": "Bootsmann!" },
        { "kind": "tech", "team": "Ton", "ref": "Q6", "text": "Donnerschlag" }
      ] }
  ]
}
\`\`\`

- **type:** abschnitt (Akt / Abschnitt), szene, programm, moderation, musik, rede, video, umbau, pause, einlass, ende.
- **time** (HH:MM) und **duration** (Minuten) sind freiwillig; sekundengenau (z. B. ein Song mit 3:42) zusätzlich **durationSec** in Sekunden (222). **notes** = Hinweis für alle.
- **groups** = wer in diesem Baustein auftritt (freiwillig), z. B. ["Tanz 5b", "Chor"].
- **blocks** = Anweisungen an die Teams zu Beginn, mit **ref** = Cue-Nummer am Pult.
- **lines** = Textbuch: **dialog** (mit **speaker**), **direction** (Regieanweisung), **tech** (Technik-Einsatz an dieser Stelle, mit **team**).

Der **Ablauf-Text** ist dasselbe zum Lesen und Abtippen: \`# 1. Akt\` für einen Abschnitt, \`## Szene 1 – Auf dem Schiff\` für einen Baustein, darunter \`Art: Szene\`, \`Zeit: 19:05\`, \`Dauer: 9\` (oder \`Dauer: 3:42\` = Minuten:Sekunden), \`Farbe: #3b82f6\`, \`Gruppen: Tanz 5b, Chor\`, \`Hinweis: …\`, Anweisungen als \`@Licht (LX 10): Blackout\` und nach \`Textbuch:\` der Text wie im Baustein.

# Kanalbelegung

Auf der Seite **Kanäle** einer Veranstaltung steht, welcher Ein- und Ausgang am **Mischpult** und an der **Stagebox** wofür benutzt wird.

1. **Geräte auswählen** und „Kanalbelegung anlegen“: Man klickt an, welche Geräte dazugehören – z. B. **Mischpult**, **Stagebox** (je 20 Eingänge und 20 Ausgänge) oder das **Allen&Heath SQ5** – und bei Bedarf die Anzahl (zwei Stageboxen …). Mit „Eigenes Gerät …“ legt man ein Gerät mit eigener Anzahl an. Oder man übernimmt die Belegung einer anderen Veranstaltung mit allen Einträgen.
2. Pro Kanal eintragen: **Verwendung** (z. B. „Gesang Lead“), **Gerät / Quelle** bzw. bei Ausgängen **Ziel** (z. B. „Monitor links“), bei Eingängen **48V** (Phantomspeisung) und eine **Notiz** (z. B. „Stagebox 3 → Pult 1“).
3. Beim Tippen ins Feld „Gerät“ schlägt die App Geräte aus dem Inventar vor – eingeplante Geräte zuerst. Wählt man eins aus, ist es verknüpft (der Pfeil öffnet es). Stehen verknüpfte Geräte noch nicht auf der Geräteliste, kann man sie mit einem Klick hinzufügen.
4. Gespeichert wird beim Verlassen eines Feldes. **Enter** springt eine Zeile tiefer. Mehrere Leute können gleichzeitig eintragen.
5. Übersicht: Oben springt man über die **Geräte-Leiste** direkt zu einem Gerät, **Alle / Eingänge / Ausgänge** zeigt nur eine Richtung, „Nur belegte“ blendet freie Kanäle aus, und mit dem Pfeil links am Gerät klappt man es ein. Belegte Kanäle haben einen farbigen Strich, alle 8 Kanäle kommt eine kräftigere Linie. „Kontrast“ schaltet den hohen Kontrast ein (hell und dunkel). „Drucken“ macht ein Blatt für Pult und Bühne.

**Allen&Heath SQ5:** Die Vorlage hat die echten Anschlüsse des Pults. **Eingänge:** 1–16 (XLR, mit 48V), USB, ST3 (Klinke 3,5 mm), ST1 L/R und ST2 L/R (Klinke 6,3 mm). **Ausgänge:** 1–12 (XLR), A Out und B Out (Klinke 6,3 mm), AES Out. In der Tabelle stehen die Anschlüsse nach Art gruppiert; 48V gibt es nur bei den XLR-Eingängen.

- Mit **„Bearbeiten“** beim Gerät ändert man Name, Typ und Anzahl der Ein- und Ausgänge (beim SQ5 nur den Namen), mit **„+ Gerät“** kommt z. B. eine zweite Stagebox dazu – auch hier mit Auswahl einer Vorlage.
- Welche Standard-Geräte zur Auswahl stehen, legen Admins unter [Veranstaltungen › Vorlagen](#/vorlagen) fest. Feste Vorlagen wie das SQ5 stehen immer zur Auswahl.

# Mikrofon-Belegung

Bei größeren Theaterstücken mit vielen Funkmikrofonen gibt es eine eigene Seite **Mikrofone**: eine Tabelle, wer welches Mikrofon trägt. Kleinere Veranstaltungen brauchen das nicht, deshalb ist sie nur da, wenn man sie einschaltet.

1. **Einschalten:** beim Anlegen der Veranstaltung oder später über **Bearbeiten** oben rechts den Haken **Mikrofon-Belegung** setzen. Dann erscheint die Seite **Mikrofone** im Menü unter „Kanäle“. Ausschalten blendet die Seite nur aus – die Einträge bleiben erhalten.
2. **Mikrofone anlegen:** Anzahl und Name eingeben (z. B. 8 × „Headset“ → Headset 1 bis Headset 8). Steht schon ein Textbuch im Ablauf, kann man stattdessen für jede Rolle eine Zeile anlegen lassen. Oder man übernimmt die Mikrofone einer anderen Veranstaltung – wahlweise mit Personen und Rollen.
3. Pro Zeile eintragen: **Mikrofon** (Vorschläge aus dem Inventar, der Pfeil öffnet das Gerät), **Kanal** am Pult, **Person** (wer trägt es?), **Rolle** (Vorschläge aus dem Textbuch), **Szenen** (z. B. „1–4“) und eine **Notiz** (z. B. „Batterie in der Pause wechseln“).
4. **Teilen sich zwei ein Mikrofon** (Wechsel zwischen Szenen), kopiert man die Zeile: gleiches Mikrofon, andere Person. Die App markiert es als „geteilt“. Mit ↑ schiebt man eine Zeile nach oben, das Kreuz entfernt sie.
5. Oben steht, wie viele Mikrofone es gibt, wie viele vergeben und wie viele noch frei sind. Rollen aus dem Textbuch ohne Mikrofon stehen darunter – ein Tipp trägt die Rolle in die nächste freie Zeile ein.
6. Gespeichert wird beim Verlassen eines Feldes, **Enter** springt eine Zeile tiefer. Mehrere Leute können gleichzeitig eintragen. „Drucken“ macht ein Blatt für Ton und Maske.

In der **Live-Ansicht** gibt es dafür das Team **Mikros**. Nur wer es oben unter „Anweisungen für“ auswählt (oder „Mikros“ als Team-Label hat), sieht bei jeder Szene, welche Mikrofone darin gebraucht werden, und im Textbuch neben dem Namen den Kanal (z. B. „K3“). Alle anderen – auch bei „Alle Teams“ – sehen die Mikrofone dort nicht.

# Bühnenplan

Auf der Seite **Bühne** einer Veranstaltung zeichnet man auf, wo was steht: Mikrofone, Monitore, Boxen, Scheinwerfer, Instrumente, Podeste, Positionen von Schauspieler:innen oder Tänzer:innen, Requisiten, Kabelwege.

1. **Orte** einmal anlegen: [Veranstaltungen › Orte](#/orte), z. B. Aula, Forum, Schulhof. Größe in Metern, dazu eine Vorlage (Bühne mit Publikum, Spielfläche in der Mitte …). Auf dem Ort platziert man, was dort **immer** so ist: Bühnenfläche, Wände, Steckdosen, Stagebox-Anschluss, Traversen, Notausgänge.
2. In der Veranstaltung „Plan anlegen“ und den Ort wählen (oder eine freie Fläche). Der Ort liegt als feste Ebene darunter – ändert man den Ort, sehen das alle Pläne.
3. **Bausteine** links neben dem Plan (auf dem Handy darunter) antippen: Sie landen in der Mitte der Ansicht. Dann **ziehen** zum Verschieben, runder Griff zum **Drehen**, eckiger Griff für die **Größe**. Umschalt + Klick wählt mehrere aus, z. B. eine ganze Formation.
4. Beim gewählten Element: **Beschriftung** (z. B. „Gesang Lead“, „Anna“), genaue Position und Größe, **Gerät aus dem Inventar**, **Kanal** aus der Kanalbelegung (z. B. Stagebox 3) und eine Notiz. Unter „Aussehen“ lassen sich Form, Farbe, Kürzel und Ebene ändern – und mit „Als Baustein speichern“ wird daraus ein eigener Baustein.
5. Ansicht: leere Fläche ziehen verschiebt, Mausrad bzw. zwei Finger zoomen, „Ganz“ zeigt alles. **Ebenen** blenden Bereiche aus (z. B. nur Licht).
6. **Drucken** gibt den Plan mit Legende aus – nur mit den eingeblendeten Ebenen.

- **Mehrere Pläne** pro Veranstaltung: „+ Plan“, z. B. „Band“ und „Theater Akt 2“ oder je Lied eine Tanz-Formation. Ein neuer Plan kann eine Kopie eines anderen sein – auch aus einer früheren Veranstaltung.
- **Tastatur:** Pfeiltasten verschieben (mit Umschalt 50 cm), R dreht um 15°, Entf löscht, Strg/⌘ + D dupliziert, Esc hebt die Auswahl auf.
- Eigene Bausteine (Nebelmaschine, In-Ear-Sender, Beamer …) legt jeder Angemeldete unter [Veranstaltungen › Vorlagen](#/vorlagen) an.
- Gespeichert wird beim Loslassen. Mehrere Leute können gleichzeitig am selben Plan arbeiten.

# Wissen

Im [Wissen](#/wissen) stehen Anleitungen und Tipps der AG, z. B. „Mischpult einschalten“ oder „Funkstrecken koppeln“ – sortiert nach Bereich (Licht, Ton, Stage …).

- **Schreiben:** „+ Anleitung“, dann Titel, Bereich und Text. Formatieren geht mit \`# Überschrift\`, \`- Liste\`, \`1. Schritt\`, \`> Hinweis\` und \`**fett**\`. Links wie https://… werden automatisch erkannt.
- **Dateien anhängen:** Auf der Seite einer Anleitung mit „+ Datei“ (oder schon beim Schreiben im Dialog) **PDFs** wie Handbücher, Bilder, Text, Audio, Video oder andere Dateien hochladen – bis zu 20 Dateien mit je 25 MB. Am Computer kann man Dateien auch einfach auf die Seite ziehen. PDFs und Bilder öffnen sich mit „Ansehen“ direkt in der App, alles andere lässt sich herunterladen.
- **Mit Geräten verknüpfen:** Im Dialog unter „Verknüpfte Geräte“ ankreuzen. Die Anleitung erscheint dann auch auf der Seite des Geräts oder Sets.
- **Suchen:** Das Suchfeld durchsucht Titel, Bereich, Text und die Namen der angehängten Dateien.

# Einstellungen

Unter [Einstellungen](#/einstellungen):

- **Dieses Gerät:** Benachrichtigungen, Darstellung (hell/dunkel, hoher Kontrast), Studio-Uhr (Bildschirmschoner) und „Als App installieren“ – gilt nur für das Gerät, das man gerade in der Hand hat.
- **Daten und Sicherung:** wo die Daten liegen, automatische Sicherung des Servers, Datei verbinden, Sicherung speichern und einlesen – gilt für alle.
- **Papierkorb:** Gelöschtes 30 Tage lang wiederherstellen (siehe unten).
- **Benutzer:** Admins legen Benutzer an, vergeben Rollen (Admin/Mitglied/Gast) und das Regie-Recht, setzen Passwörter zurück und deaktivieren Benutzer. Alle können Namen und Passwort selbst ändern.
- **Team-Labels** wie Licht, Ton, Stage zeigen, wer was macht. Im Live-Script bestimmen sie, welche Anweisungen jemand sieht. Rechte ändern sie nicht.
- **Verlauf:** alle Änderungen mit Name und Zeit.
- **Systemstatus:** Läuft die App auf diesem Gerät rund? Oben eine Ampel, darunter Version, Verbindung zum Server, Echtzeit, Uhrzeit, Benachrichtigungen, Speicherplatz, letzte Sicherung und Fehler seit dem Start. Praktisch **vor jeder Show** einmal ansehen. „Auf Updates prüfen“ holt die neueste Version, „Fehlerbericht kopieren“ fasst alles als Text zusammen – einfach in eine Nachricht an die Leitung einfügen.
- **Server aktualisieren** (Admins, nur Windows-Server, unter Systemstatus): Gibt es eine neue Version, genügt **Jetzt aktualisieren**. Der Server sichert vorher die Daten, lädt die neue Version, prüft sie und startet neu. Klappt das nicht, läuft die alte weiter. Während einer Show geht es nicht. Dort lässt sich auch **Server mit Windows starten** einschalten.
- **Was ist neu:** Nach einem Update erscheint einmal ein kurzer Hinweis mit den Neuigkeiten (nicht während Live oder Regie). Alle Neuigkeiten stehen unten im Systemstatus und in der Schnellsuche unter „Was ist neu“.

# Anmeldung und Rechte

- Beim allerersten Start legt man sich als **Admin** an. Auf dem Server braucht man dafür den **Einrichtungs-Code** aus dem Protokoll des Servers – so kann sich niemand Fremdes zuerst anmelden.
- **Gäste** (z. B. Lehrkräfte) dürfen alles ansehen, aber nichts ändern.
- **Mitglieder** dürfen Inventar, Lagerorte, Veranstaltungen, Bühnenpläne (auch Orte und Bausteine) und Wissen ändern und sich ins Team eintragen.
- **Regie-Recht:** Im Live-Script weiterschalten dürfen nur Admins und Mitglieder, denen ein Admin das Häkchen „Darf Regie führen“ gegeben hat. Den Ablauf vorbereiten dürfen alle Mitglieder.
- **Admins** dürfen zusätzlich Benutzer verwalten, Rechte vergeben, Sicherungen speichern/einlesen/wiederherstellen, die automatische Sicherung einstellen, den Papierkorb endgültig leeren und die Vorlage der Kanalbelegung ändern.
- Neue Passwörter brauchen **mindestens 8 Zeichen**. Nach 5 falschen Passwörtern wartet die Anmeldung 15 Minuten. Setzt ein Admin ein Passwort neu, werden alle Geräte dieser Person abgemeldet. Ändert man sein eigenes Passwort, werden alle **anderen** Geräte abgemeldet – praktisch, wenn ein Handy verloren gegangen ist.
- **Benachrichtigungen** gehören immer zu einem Konto und gehen nur an Mitglieder und Admins, nicht an Gäste.
- Jede Änderung landet im **Verlauf**: wer hat was angelegt, geändert, abgehakt oder Material entnommen.

# Wo liegen die Daten?

- **Nur auf diesem Gerät:** Ohne Server speichert die App im Browser. Am Computer kann sie in Chrome/Edge zusätzlich direkt in eine **JSON-Datei** speichern. Auf iPad/Android geht das über „Sicherung speichern“ und „Sicherung einlesen“.
- **Gemeinsamer Server:** Wird die App über den Server im WLAN geöffnet, sehen alle Geräte denselben Stand. Änderungen der anderen und das Weiterschalten der Regie erscheinen sofort.
- **Server kurz weg?** Schon geladene Seiten bleiben lesbar. Beim Neuladen wartet die App auf den Server und verbindet sich von selbst. Angemeldet bleibt, wer die App mindestens einmal in 30 Tagen benutzt.
- **Server unter Windows:** Die fertige **TechnikAG-Server.exe** (auf GitHub unter „Releases“) einfach doppelklicken. Das Fenster zeigt die Adresse für alle Geräte im WLAN samt QR-Code und beim ersten Start den Einrichtungs-Code. Die Daten liegen im Ordner „Technik-AG-Daten“ neben der EXE, das Fenster muss offen bleiben.
- **Fotos und Datei-Anhänge** liegen nur in der App (im Browser bzw. auf dem Server in den Ordnern \`data/bilder\` und \`data/anhaenge\`). Sie sind nicht in der JSON-Datei von „Sicherung speichern“ und nicht im Excel-Export, aber in den automatischen Sicherungen des Servers.

> Ohne Server ist die Anmeldung nur eine Sperre in der App. Wirklich geschützt sind die Daten erst mit dem gemeinsamen Server hinter HTTPS.

# Papierkorb

Was man löscht, ist nicht sofort weg: Geräte und Material, Veranstaltungen, Wissen, Lagerorte, Orte, Ablauf-Bausteine, Bühnenpläne und Geräte aus der Kanalbelegung landen **30 Tage im Papierkorb**.

- Direkt nach dem Löschen erscheint unten die Meldung „… liegt jetzt im Papierkorb“ mit dem Knopf **Rückgängig**.
- Später: [Einstellungen › Papierkorb](#/einstellungen/papierkorb) (oder Schnellsuche „Papierkorb“) und **Wiederherstellen** tippen. Alles kommt mit Fotos, Datei-Anhängen, Ablauf, Kanälen usw. zurück, Geräte auch wieder in ihr Set oder ihren Lagerort.
- Ein Baustein einer gelöschten Veranstaltung lässt sich erst zurückholen, wenn die Veranstaltung selbst wieder da ist.
- Nach 30 Tagen wird automatisch endgültig gelöscht. **Admins** können einzelne Einträge oder den ganzen Papierkorb schon vorher endgültig löschen.
- Den Papierkorb sehen alle, die ändern dürfen, Gäste nicht.

# Automatische Sicherung

Mit dem gemeinsamen Server sichert sich die App selbst – einstellbar von Admins unter [Einstellungen › Daten und Sicherung](#/einstellungen/daten).

- **Was:** wirklich alles – Daten, Benutzer, Verlauf, Papierkorb, **Fotos und Datei-Anhänge**.
- **Wann:** täglich (Standard 18:00 Uhr), wöchentlich an einem Wochentag, alle 12 oder alle 6 Stunden. War der Rechner zur geplanten Zeit aus, holt der Server die Sicherung beim nächsten Start nach. Hat sich nichts geändert, legt er keine neue an.
- **Wie viele:** Standard sind die letzten 30, ältere werden automatisch gelöscht.
- **Wo:** im Ordner \`sicherungen\` neben den Daten auf dem Server (steht in den Einstellungen). Diesen Ordner ab und zu zusätzlich auf einen USB-Stick oder in die Schul-Cloud kopieren.
- **Jetzt sichern** legt sofort eine Sicherung an, z. B. vor einer großen Show.
- **Wiederherstellen** setzt alles auf den Stand dieser Sicherung zurück. Vorher sichert der Server automatisch den jetzigen Stand – man kann also zurück. Auch vor dem Einlesen einer Sicherungs-Datei legt der Server vorher eine Sicherung an.
- **Herunterladen** gibt die Daten einer Sicherung als JSON-Datei (ohne Fotos).

# Tipps

- Gleich beim Einräumen den **Lagerort** eintragen – dann findet die Suche später jedes Kabel.
- Für jedes Flight Case ein **Set** anlegen: Bei Veranstaltungen spart das viele Haken.
- Beim **Verbrauchsmaterial** einen Mindestbestand setzen, dann sagt die Startseite rechtzeitig „Nachkaufen“.
- Handbücher der Geräte als **PDF an eine Anleitung hängen** und die Anleitung mit dem Gerät verknüpfen.
- Bei jedem Benutzer die **Team-Labels** eintragen – dann sieht jede Person im Live-Script sofort ihre eigenen Anweisungen.`;

/** Die Anleitung als Datensatz (ohne Benutzer, Version 1). */
export function guideArticle(ts) {
  return {
    id: GUIDE_ID,
    title: 'So funktioniert die App',
    topic: 'App',
    body: BODY,
    itemIds: [],
    attachments: [],
    builtin: true,
    builtinRevision: GUIDE_REVISION,
    version: 1,
    createdAt: ts,
    updatedAt: ts,
    updatedBy: null,
  };
}
