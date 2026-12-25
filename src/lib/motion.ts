/**
 * Décide si l'effet 3D « vue éclatée » peut tourner sur cet appareil.
 * Image fixe si la personne a demandé moins d'animations, si le téléphone a peu de mémoire
 * (2 Go ou moins) ou si la connexion est lente ou en mode économie de données.
 */
export type MotionEnvironment = {
  reducedMotion: boolean;
  /** navigator.deviceMemory, en Go (absent sur Firefox et Safari). */
  deviceMemory?: number;
  /** navigator.connection.effectiveType : "slow-2g", "2g", "3g" ou "4g". */
  effectiveType?: string;
  saveData?: boolean;
};

const SLOW_CONNECTIONS = new Set(["slow-2g", "2g", "3g"]);

export function canAnimate3d(env: MotionEnvironment): boolean {
  if (env.reducedMotion) return false;
  if (typeof env.deviceMemory === "number" && env.deviceMemory <= 2) return false;
  if (env.saveData) return false;
  if (env.effectiveType && SLOW_CONNECTIONS.has(env.effectiveType)) return false;
  return true;
}

type NavigatorWithHints = Navigator & {
  deviceMemory?: number;
  connection?: { effectiveType?: string; saveData?: boolean };
};

/** Lit l'environnement réel du navigateur (à appeler côté client seulement). */
export function readMotionEnvironment(win: Window): MotionEnvironment {
  const nav = win.navigator as NavigatorWithHints;
  return {
    reducedMotion: win.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true,
    deviceMemory: nav.deviceMemory,
    effectiveType: nav.connection?.effectiveType,
    saveData: nav.connection?.saveData,
  };
}

/**
 * Avancement de l'effet (0 = posé, 1 = complètement éclaté) selon la place de la section
 * dans l'écran : l'effet s'ouvre pendant le premier tiers du défilement de la section,
 * reste ouvert, puis se referme sur le dernier tiers.
 */
export function explodeProgress(top: number, height: number, viewport: number): number {
  const travel = height - viewport;
  if (travel <= 0) return 0;
  const t = Math.min(1, Math.max(0, -top / travel));
  const ease = (x: number) => x * x * (3 - 2 * x);
  if (t < 1 / 3) return ease(t * 3);
  if (t > 2 / 3) return ease((1 - t) * 3);
  return 1;
}
