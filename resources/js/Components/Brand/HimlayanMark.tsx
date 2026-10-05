import React from 'react';
import himlayanLogoImg from '@/assets/images/himlayan.png';

/**
 * The Himlayan wordmark, cropped to its visible artwork.
 *
 * The source PNG is a 500×500 canvas whose actual artwork occupies only the
 * box x 85–412, y 119–347 — i.e. 66% of the width and 46% of the height. The
 * rest is transparent padding.
 *
 * That matters because a plain `<img className="h-14">` spends the whole
 * `h-14` on the canvas and renders a mark only ~26px tall, which is why the
 * logo looked small in the 64px header bar no matter how large the height
 * utility got. Raising the height cannot fix it — there is simply not more
 * artwork to show.
 *
 * So instead the canvas is drawn at the scale needed for the artwork to be the
 * requested size, and the transparent padding is trimmed off with an
 * `overflow-hidden` window. Only the *padding* is discarded; the artwork and
 * the file on disk are untouched.
 *
 * Offsets come from the artwork's bounding box inside the canvas, so the
 * window lands exactly on the mark. Measured, not eyeballed.
 */

const CANVAS = 500;
const ART_X = 85;
const ART_Y = 119;
const ART_W = 328;
const ART_H = 229;

interface HimlayanMarkProps {
    /** Height of the *visible* wordmark in pixels. */
    height?: number;
    className?: string;
    alt?: string;
}

export const HimlayanMark: React.FC<HimlayanMarkProps> = ({
    height = 36,
    className = '',
    alt = 'Himlayan',
}) => {
    const scale = height / ART_H;

    return (
        <span
            className={`relative block shrink-0 overflow-hidden ${className}`}
            style={{ width: ART_W * scale, height }}
        >
            <img
                src={himlayanLogoImg}
                alt={alt}
                className="absolute max-w-none"
                style={{
                    width: CANVAS * scale,
                    height: CANVAS * scale,
                    left: -ART_X * scale,
                    top: -ART_Y * scale,
                }}
            />
        </span>
    );
};

export default HimlayanMark;