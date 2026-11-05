import { describe, expect, it } from 'vitest';
import { easeAngle, headingFromEvent } from './deviceHeading';

describe('device heading', () => {
    it('reads iOS compass heading and Android absolute alpha', () => {
        expect(headingFromEvent({ alpha: 10, absolute: false, webkitCompassHeading: 90 }, 0)).toBe(90);
        expect(headingFromEvent({ alpha: 90, absolute: true }, 0)).toBe(270); // alpha is counter-clockwise
        expect(headingFromEvent({ alpha: 0, absolute: true }, 0)).toBe(0);
    });

    it('ignores relative orientation and adds the screen rotation', () => {
        expect(headingFromEvent({ alpha: 90, absolute: false }, 0)).toBeNull();
        expect(headingFromEvent({ alpha: null, absolute: true }, 0)).toBeNull();
        expect(headingFromEvent({ alpha: 0, absolute: false, webkitCompassHeading: 350 }, 90)).toBe(80);
    });

    it('eases the short way round across north', () => {
        expect(easeAngle(null, 200)).toBe(200);
        expect(easeAngle(350, 10, 1)).toBe(370); // +20°, not -340°
        expect(easeAngle(10, 350, 0.5)).toBe(0);
    });
});
