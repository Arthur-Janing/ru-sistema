// PWA — qual passo a passo de instalação mostrar para cada navegador.
//
// Só Chrome/Edge/Opera/Samsung disparam `beforeinstallprompt` (botão
// "Instalar" de um toque); nos demais a instalação é pelo menu do navegador,
// então o app mostra onde clicar. No iOS, desde o 16.4 qualquer navegador
// (Safari, Chrome, Edge, Firefox) adiciona à Tela de Início pelo Compartilhar.
// Navegadores embutidos em outros apps (Instagram, Facebook, TikTok...) não
// instalam nada: o caminho é abrir o endereço no navegador de verdade.

export type InstallGuide =
  | 'ios-safari'
  | 'ios-chrome'
  | 'ios-firefox'
  | 'ios-edge'
  | 'ios-other'
  | 'android-chrome'
  | 'android-samsung'
  | 'android-firefox'
  | 'android-edge'
  | 'android-opera'
  | 'android-other'
  | 'in-app';

const IN_APP =
  /FBAN|FBAV|FB_IAB|Instagram|Line\/|TikTok|musical_ly|Bytedance|LinkedInApp|Snapchat|; wv\)/;

/** null = computador (só o botão nativo, quando o navegador oferecer). */
export function detectInstallGuide(userAgent: string, maxTouchPoints = 0): InstallGuide | null {
  // iPadOS 13+ se apresenta como Mac; o que o denuncia é a tela de toque
  const ios =
    /iPad|iPhone|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1);
  const android = /Android/.test(userAgent);
  if (!ios && !android) return null;

  if (IN_APP.test(userAgent)) return 'in-app';

  if (ios) {
    if (/CriOS/.test(userAgent)) return 'ios-chrome';
    if (/FxiOS/.test(userAgent)) return 'ios-firefox';
    if (/EdgiOS/.test(userAgent)) return 'ios-edge';
    if (/Safari/.test(userAgent) && !/OPiOS|OPT\/|GSA\//.test(userAgent)) return 'ios-safari';
    return 'ios-other';
  }

  // a ordem importa: Samsung, Edge e Opera também dizem "Chrome" no UA
  if (/SamsungBrowser/.test(userAgent)) return 'android-samsung';
  if (/Firefox/.test(userAgent)) return 'android-firefox';
  if (/EdgA/.test(userAgent)) return 'android-edge';
  if (/OPR\//.test(userAgent)) return 'android-opera';
  if (/Chrome/.test(userAgent)) return 'android-chrome';
  return 'android-other';
}

/** Já aberto como app instalado (pelo ícone da tela inicial). */
export function isStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    (navigator as Navigator & { standalone?: boolean }).standalone === true ||
    window.matchMedia?.('(display-mode: standalone)').matches === true
  );
}
