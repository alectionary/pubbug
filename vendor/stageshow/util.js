export function isDev() {
    try {
        return process.env.NODE_ENV !== 'production';
    }
    catch {
        return true;
    }
}
export function warn(msg) {
    if (isDev())
        console.warn(`[stageshow] ${msg}`);
}
export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
export const easeInOutCubic = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
export const hash = (i) => {
    const x = Math.sin(i * 12.9898) * 43758.5453;
    return x - Math.floor(x);
};
