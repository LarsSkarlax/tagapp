// Push-Benachrichtigungen auf diesem Gerät (Web Push über den Service Worker).
//
// Geht nur mit dem gemeinsamen Server und über https:// (oder localhost).
// Auf iPhone/iPad erst, wenn die App über „Zum Home-Bildschirm“ installiert
// ist (ab iOS/iPadOS 16.4) – im normalen Safari-Tab gibt es dort kein Push.
//
// Zustände (state):
//   no-server    ohne Server gibt es niemanden, der Nachrichten verschickt
//   insecure     Seite ist nicht über https:// geladen
//   ios-install  iPhone/iPad im Browser-Tab: erst zum Home-Bildschirm hinzufügen
//   unsupported  Browser kann kein Web Push
//   login        nicht angemeldet
//   guest        mit Gast-Konto angemeldet (Benachrichtigungen nur für Mitglieder)
//   denied       Benachrichtigungen für diese Seite blockiert
//   off          möglich, aber auf diesem Gerät nicht eingeschaltet
//   on           eingeschaltet

const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent)
  || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1); // iPadOS gibt sich als Mac aus
const isStandalone = () => window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true;
const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

function keyBytes(base64url) {
  const b64 = base64url.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(base64url.length / 4) * 4, '=');
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
}

/** Service Worker abwarten – aber nicht ewig (z. B. wenn er nicht registriert werden konnte). */
async function registration() {
  const reg = await Promise.race([navigator.serviceWorker.ready, new Promise((r) => setTimeout(() => r(null), 4000))]);
  if (!reg) throw new Error('Die App konnte sich auf diesem Gerät nicht vollständig installieren. Bitte die Seite neu laden.');
  return reg;
}

export function createPushApi(backend) {
  const svc = () => backend.service;

  async function current() {
    if (!supported()) return null;
    const reg = await registration().catch(() => null);
    return reg ? reg.pushManager.getSubscription() : null;
  }

  const api = {
    isIOS, isStandalone,

    /** Wie steht es um Benachrichtigungen auf diesem Gerät? */
    async state() {
      if (backend.kind !== 'server') return 'no-server';
      if (!window.isSecureContext) return 'insecure';
      if (!supported()) return isIOS() && !isStandalone() ? 'ios-install' : 'unsupported';
      if (!backend.session.user) return 'login';
      if (backend.session.user.role === 'gast') return 'guest';
      if (Notification.permission === 'denied') return 'denied';
      const sub = await current();
      if (!sub || Notification.permission !== 'granted') return 'off';
      const { subscribed } = await svc().pushStatus(sub.endpoint).catch(() => ({ subscribed: true }));
      return subscribed ? 'on' : 'off';
    },

    /** Einschalten: fragt nach der Erlaubnis und meldet das Gerät beim Server an. */
    async enable() {
      if (!supported()) throw new Error('Dieser Browser kann keine Push-Benachrichtigungen.');
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') throw new Error('Benachrichtigungen wurden nicht erlaubt. Das lässt sich in den Einstellungen des Browsers bzw. Geräts ändern.');
      const reg = await registration();
      const { publicKey } = await svc().pushKey();
      const key = keyBytes(publicKey);
      let sub = await reg.pushManager.getSubscription();
      // Abo mit einem anderen Server-Schlüssel (z. B. Server neu aufgesetzt)? Dann neu.
      const old = sub?.options?.applicationServerKey;
      if (sub && old && new Uint8Array(old).join() !== key.join()) { await sub.unsubscribe(); sub = null; }
      sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
      await svc().pushSubscribe(sub.toJSON());
    },

    /** Ausschalten: beim Server abmelden und das Abo im Browser löschen. */
    async disable() {
      const sub = await current();
      if (!sub) return;
      await svc().pushUnsubscribe?.(sub.endpoint).catch(() => {});
      await sub.unsubscribe().catch(() => {});
    },

    test: () => svc().pushTest(),

    /**
     * Beim Start: Ist das Gerät angemeldet und erlaubt, aber dem Server
     * unbekannt (z. B. weil der Push-Dienst das Abo erneuert hat), still
     * neu anmelden.
     */
    async refresh() {
      if (backend.kind !== 'server' || !backend.session.user || !supported() || Notification.permission !== 'granted') return;
      const sub = await current();
      if (!sub) return;
      const { subscribed } = await svc().pushStatus(sub.endpoint).catch(() => ({ subscribed: true }));
      if (!subscribed) await svc().pushSubscribe(sub.toJSON()).catch(() => {});
    },
  };
  return api;
}
