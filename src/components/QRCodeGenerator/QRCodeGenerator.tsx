import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { Download } from "lucide-react";
import { saveBlob } from "../../utils";

interface Props {
  value: string;
  fileBase: string;
  /** Show PNG/SVG download buttons. */
  downloads?: boolean;
  className?: string;
  label?: string;
}

const COLORS = { dark: "#1F5E33", light: "#FFFFFF" };

export function QRCodeGenerator({ value, fileBase, downloads = false, className = "w-40", label }: Props) {
  const [svg, setSvg] = useState("");

  useEffect(() => {
    let live = true;
    QRCode.toString(value, { type: "svg", errorCorrectionLevel: "M", margin: 2, color: COLORS }).then((s) => live && setSvg(s));
    return () => { live = false; };
  }, [value]);

  async function downloadPng() {
    // 2048 px: sharp enough for posters and banners.
    const url = await QRCode.toDataURL(value, { errorCorrectionLevel: "H", margin: 4, width: 2048, color: COLORS });
    const blob = await (await fetch(url)).blob();
    saveBlob(blob, `${fileBase}.png`);
  }

  async function downloadSvg() {
    const s = await QRCode.toString(value, { type: "svg", errorCorrectionLevel: "H", margin: 4, color: COLORS });
    saveBlob(new Blob([s], { type: "image/svg+xml" }), `${fileBase}.svg`);
  }

  return (
    <div className="flex flex-col items-center gap-3">
      <div
        role="img"
        aria-label={label ?? `رمز QR: ${value}`}
        className={`${className} aspect-square [&>svg]:h-full [&>svg]:w-full`}
        dangerouslySetInnerHTML={{ __html: svg }}
      />
      {downloads && (
        <div className="flex gap-2">
          <button type="button" className="btn-quiet btn-sm" onClick={downloadPng}><Download className="h-4 w-4" /> PNG</button>
          <button type="button" className="btn-quiet btn-sm" onClick={downloadSvg}><Download className="h-4 w-4" /> SVG</button>
        </div>
      )}
    </div>
  );
}
