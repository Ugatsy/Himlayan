import React, { useRef, type ReactNode } from 'react';
import { parseDxf, shapeToPlot, type CadBox, type ParsedCadLayout } from '@/lib/parseCadLayout';

export interface CadImportResult {
    fileName: string;
    layout: ParsedCadLayout;
    boxes: CadBox[];
}

interface CadLayoutImportButtonProps {
    accept?: string;
    onImport: (result: CadImportResult) => void;
    onError?: (message: string) => void;
    className?: string;
    label?: ReactNode;
    title?: string;
}

/**
 * Hidden file input + trigger that reads a DXF/CAD text file in the browser,
 * parses it into closed boxes and hands the result to [onImport].
 */
const CadLayoutImportButton: React.FC<CadLayoutImportButtonProps> = ({
    accept = '.dxf,.cad,.txt',
    onImport,
    onError,
    className,
    label = 'Import CAD Layout',
    title = 'Import cemetery layout from a CAD/DXF drawing',
}) => {
    const inputRef = useRef<HTMLInputElement | null>(null);

    const handleFile = async (file: File) => {
        try {
            const text = await file.text();
            const layout = parseDxf(text);
            const boxes = layout.shapes
                .map((shape) => shapeToPlot(shape))
                .filter((box): box is CadBox => box !== null);

            if (boxes.length === 0) {
                onError?.(`No closed plot outlines found in "${file.name}". The file may be empty, an unsupported DXF flavour, or contain only lines/arcs.`);
                return;
            }

            onImport({ fileName: file.name, layout, boxes });
        } catch (err) {
            console.error('CAD import failed:', err);
            onError?.(`Could not read "${file.name}". Make sure it is a plain-text CAD/DXF file.`);
        }
    };

    return (
        <>
            <input
                ref={inputRef}
                type="file"
                accept={accept}
                className="hidden"
                onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) {
                        void handleFile(file);
                    }
                    e.target.value = '';
                }}
            />
            <button
                type="button"
                onClick={() => inputRef.current?.click()}
                className={`pointer-events-auto cursor-pointer ${className ?? ''}`}
                title={title}
            >
                {label}
            </button>
        </>
    );
};

export default CadLayoutImportButton;