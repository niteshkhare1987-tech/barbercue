import { create } from 'qrcode';
import { El } from '../element';

/** qrcode.react for the app: the same props, drawn as a picture. */
interface QrProps { value: string; size?: number; level?: 'L' | 'M' | 'Q' | 'H'; bgColor?: string; fgColor?: string; includeMargin?: boolean; marginSize?: number; imageSettings?: { src: string; width: number; height: number; excavate?: boolean } }

export function QRCodeSVG({ value, size = 128, level = 'L', bgColor = '#ffffff', fgColor = '#000000', includeMargin, marginSize, imageSettings: _i, ...rest }: QrProps & Record<string, unknown>) {
  const { modules } = create(value || ' ', { errorCorrectionLevel: level });
  const margin = marginSize ?? (includeMargin ? 4 : 0);
  const all = modules.size + margin * 2;
  let d = '';
  for (let y = 0; y < modules.size; y++) for (let x = 0; x < modules.size; x++) {
    let run = 0;
    while (x + run < modules.size && modules.get(y, x + run)) run++;
    if (run) { d += `M${x + margin} ${y + margin}h${run}v1h${-run}z`; x += run; }
  }
  return (
    <El t="svg" p={{ ...rest, width: size, height: size, viewBox: `0 0 ${all} ${all}`, children: [
      <El key="b" t="rect" p={{ x: 0, y: 0, width: all, height: all, fill: bgColor }} />,
      <El key="q" t="path" p={{ d, fill: fgColor }} />,
    ] }} />
  );
}
QRCodeSVG.native = true;
export const QRCodeCanvas = QRCodeSVG;
