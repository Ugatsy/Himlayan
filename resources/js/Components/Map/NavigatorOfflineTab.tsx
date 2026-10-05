import { Download } from 'lucide-react';

interface NavigatorOfflineTabProps {
    /** Fully-formed QR image URL, or null when it must not be loaded. */
    qrSrc: string | null;
    onDownload: () => void;
    /**
     * Whether the QR may be rendered.
     *
     * The QR is a remote image from a third-party service, so on a phone it is
     * not merely hidden, it is never mounted: no request is made at all. That
     * is why this is a boolean that gates rendering rather than a CSS class
     * that hides an already-loaded image.
     */
    showQr: boolean;
}

/**
 * The Offline page of the pathfinding navigator.
 *
 * Two things live here, and they are not equally useful on equally sized
 * screens. The QR exists to hand a phone a downloadable map, which means a
 * desktop screen is the wrong place to scan it from, so it is desktop only. The
 * download button is just as useful on either, and a visitor who is standing at
 * the grave on a phone is exactly the person most likely to want it, so it is
 * always rendered.
 */
const NavigatorOfflineTab: React.FC<NavigatorOfflineTabProps> = ({
    qrSrc,
    onDownload,
    showQr,
}) => (
    <div className="space-y-3">
        {showQr && qrSrc && (
            <div className="bg-slate-50 border border-slate-200/90 rounded-2xl p-3 lg:p-4 flex flex-col items-center text-center space-y-2 lg:space-y-3">
                <div className="bg-white p-2 lg:p-3 rounded-xl border border-slate-200 shadow-sm">
                    <img
                        src={qrSrc}
                        alt="Download Offline Map QR Code"
                        className="w-36 h-36 lg:w-40 lg:h-40 rounded-lg"
                        loading="lazy"
                    />
                </div>
                <div>
                    <span className="text-[11px] lg:text-xs font-bold text-slate-900 block">
                        Offline Map QR
                    </span>
                    <p className="text-[10px] lg:text-[11px] text-slate-500 mt-0.5">
                        Scan with your camera to download an offline map of this grave location.
                    </p>
                </div>
            </div>
        )}

        <button
            type="button"
            onClick={onDownload}
            className="w-full min-h-[44px] bg-blue-700 hover:bg-blue-800 text-white font-bold px-4 rounded-xl text-xs flex items-center justify-center gap-2 cursor-pointer shadow-md hover:scale-[1.02] transition-all"
        >
            <Download className="w-4 h-4" aria-hidden="true" />
            <span>Download Offline Map</span>
        </button>

        <p className="text-[11px] text-slate-500 text-center">
            Saves a single self-contained page showing this grave, the cemetery border, and the
            walking route. Open it without a data connection.
        </p>
    </div>
);

export default NavigatorOfflineTab;