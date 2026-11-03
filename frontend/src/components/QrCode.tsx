import { useMemo } from 'react';
import qrcode from 'qrcode-generator';

// Margem branca em volta do código, em módulos — a especificação pede 4
// para os leitores acharem as bordas.
const QUIET_ZONE = 4;

interface QrCodeProps {
  value: string;
  // texto para leitor de tela (o QR em si não é legível por ele)
  label: string;
  className?: string;
}

// QR code em SVG (nítido em qualquer tamanho de impressão). Correção de erro
// M: aguenta ~15% do código sujo ou amassado, comum num cartaz de mesa.
// Preto no branco, sempre: leitor de câmera falha com pouco contraste.
export function QrCode({ value, label, className }: QrCodeProps) {
  const { size, path } = useMemo(() => {
    const qr = qrcode(0, 'M');
    qr.addData(value);
    qr.make();
    const count = qr.getModuleCount();
    // um retângulo por sequência de módulos escuros na linha: SVG pequeno
    let d = '';
    for (let row = 0; row < count; row += 1) {
      let start = -1;
      for (let col = 0; col <= count; col += 1) {
        const dark = col < count && qr.isDark(row, col);
        if (dark && start < 0) start = col;
        if (!dark && start >= 0) {
          d += `M${start + QUIET_ZONE} ${row + QUIET_ZONE}h${col - start}v1h-${col - start}z`;
          start = -1;
        }
      }
    }
    return { size: count + QUIET_ZONE * 2, path: d };
  }, [value]);

  return (
    <svg
      className={className}
      viewBox={`0 0 ${size} ${size}`}
      role="img"
      aria-label={label}
      shapeRendering="crispEdges"
    >
      <rect width={size} height={size} fill="#fff" />
      <path d={path} fill="#000" />
    </svg>
  );
}
