export const EASE = {
    house: [0.65, 0, 0.1, 1],
    through: [0.8, 0, 0.1, 1],
    settle: [0.05, 0.85, 0.3, 1],
    enter: [0.1, 0.8, 0.3, 0.95],
    trip: [0.78, 0, 0.17, 1],
    camera: [0.45, 0, 0.1, 1],
};
export const css = (e) => {
    const [a, b, c, d] = typeof e === 'string' ? EASE[e] : e;
    return `cubic-bezier(${a}, ${b}, ${c}, ${d})`;
};
export function bezier(e) {
    const [x1, y1, x2, y2] = typeof e === 'string' ? EASE[e] : e;
    const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx;
    const cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by;
    const x = (u) => ((ax * u + bx) * u + cx) * u;
    const dx = (u) => (3 * ax * u + 2 * bx) * u + cx;
    return (t) => {
        if (t <= 0)
            return 0;
        if (t >= 1)
            return 1;
        let u = t;
        for (let i = 0; i < 8; i++) {
            const d = dx(u);
            if (Math.abs(d) < 1e-6)
                break;
            const next = u - (x(u) - t) / d;
            if (next < 0 || next > 1)
                break;
            u = next;
        }
        if (Math.abs(x(u) - t) > 1e-6) {
            let lo = 0, hi = 1;
            for (let i = 0; i < 40; i++) {
                u = (lo + hi) / 2;
                if (x(u) < t)
                    lo = u;
                else
                    hi = u;
            }
        }
        return ((ay * u + by) * u + cy) * u;
    };
}
export const startSlope = (e) => {
    const [x1, y1] = typeof e === 'string' ? EASE[e] : e;
    return x1 > 0 ? y1 / x1 : 1e3;
};
