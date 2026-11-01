const MAX_DIMENSION_PX = 1280;
const JPEG_QUALITY = 0.82;
const MAX_DATA_URL_BYTES = 1_500_000;

/**
 * Downscale and JPEG-compress an uploaded image into a data URL small enough
 * to survive as a JSON field. An uncompressed phone photo read straight via
 * `FileReader.readAsDataURL` produced multi-MB request bodies that exceeded
 * MySQL's 65KB TEXT column limit on `cemetery_maps.image` and 500'd with no
 * useful error — this keeps the payload bounded instead.
 */
export async function compressImageToDataUrl(file: File): Promise<string> {
    if (!file.type.startsWith('image/')) {
        throw new Error('Please select an image file.');
    }

    const objectUrl = URL.createObjectURL(file);
    try {
        const img = await new Promise<HTMLImageElement>((resolve, reject) => {
            const el = new Image();
            el.onload = () => resolve(el);
            el.onerror = () => reject(new Error('Could not read the image. Please try again.'));
            el.src = objectUrl;
        });

        const scale = Math.min(1, MAX_DIMENSION_PX / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));

        const ctx = canvas.getContext('2d');
        if (!ctx) {
            throw new Error('Could not process the image. Please try again.');
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

        const dataUrl = canvas.toDataURL('image/jpeg', JPEG_QUALITY);
        if (dataUrl.length > MAX_DATA_URL_BYTES) {
            throw new Error('That image is too large even after compression. Please choose a smaller photo.');
        }
        return dataUrl;
    } finally {
        URL.revokeObjectURL(objectUrl);
    }
}
