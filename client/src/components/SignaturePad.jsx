import { useEffect, useRef, useState } from 'react';

const WIDTH = 600;
const HEIGHT = 240;
const PEN = 10;
const COLORS = [
  ['White', '#ffffff'],
  ['Gold', '#ffc629'],
  ['Cyan', '#4fe3ff'],
  ['Pink', '#ff6fb5'],
  ['Green', '#5cf29a'],
];

function drawStroke(ctx, { color, points }) {
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = PEN;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (points.length === 1) {
    ctx.beginPath();
    ctx.arc(points[0].x, points[0].y, PEN / 2, 0, Math.PI * 2);
    ctx.fill();
    return;
  }
  ctx.beginPath();
  ctx.moveTo(points[0].x, points[0].y);
  for (let i = 1; i < points.length; i++) ctx.lineTo(points[i].x, points[i].y);
  ctx.stroke();
}

/** Crops to the ink and returns a small transparent PNG data URL. */
function exportPng(canvas, strokes) {
  if (!strokes.length) return '';
  const all = strokes.flatMap((s) => s.points);
  const pad = PEN;
  const left = Math.max(0, Math.min(...all.map((p) => p.x)) - pad);
  const top = Math.max(0, Math.min(...all.map((p) => p.y)) - pad);
  const right = Math.min(WIDTH, Math.max(...all.map((p) => p.x)) + pad);
  const bottom = Math.min(HEIGHT, Math.max(...all.map((p) => p.y)) + pad);
  const w = Math.max(1, right - left);
  const h = Math.max(1, bottom - top);
  const scale = Math.min(1, 440 / w, 180 / h);
  const out = document.createElement('canvas');
  out.width = Math.ceil(w * scale);
  out.height = Math.ceil(h * scale);
  out.getContext('2d').drawImage(canvas, left, top, w, h, 0, 0, out.width, out.height);
  return out.toDataURL('image/png');
}

export default function SignaturePad({ onChange, liveMs = 0 }) {
  const canvasRef = useRef(null);
  const strokes = useRef([]);
  const current = useRef(null);
  const [color, setColor] = useState(COLORS[0][1]);
  const [empty, setEmpty] = useState(true);
  const lastLive = useRef(0);

  const redraw = () => {
    const ctx = canvasRef.current.getContext('2d');
    ctx.clearRect(0, 0, WIDTH, HEIGHT);
    strokes.current.forEach((s) => drawStroke(ctx, s));
  };
  const publish = () => {
    setEmpty(!strokes.current.length);
    onChange(exportPng(canvasRef.current, strokes.current));
  };
  useEffect(redraw, []);

  const point = (e) => {
    const box = canvasRef.current.getBoundingClientRect();
    return {
      x: ((e.clientX - box.left) / box.width) * WIDTH,
      y: ((e.clientY - box.top) / box.height) * HEIGHT,
    };
  };
  const finish = (e) => {
    if (current.current?.pointer !== e.pointerId) return;
    current.current = null;
    publish();
  };

  return (
    <div className="space-y-2">
      <canvas
        ref={canvasRef}
        width={WIDTH}
        height={HEIGHT}
        aria-label="Draw your name here"
        className="tap block w-full cursor-crosshair rounded-xl border-2 border-dashed border-edge bg-black/45"
        style={{ aspectRatio: `${WIDTH} / ${HEIGHT}`, touchAction: 'none' }}
        onPointerDown={(e) => {
          if (current.current) return;
          e.preventDefault();
          e.currentTarget.setPointerCapture(e.pointerId);
          const stroke = { color, points: [point(e)], pointer: e.pointerId };
          current.current = stroke;
          strokes.current.push(stroke);
          drawStroke(canvasRef.current.getContext('2d'), stroke);
        }}
        onPointerMove={(e) => {
          const stroke = current.current;
          if (stroke?.pointer !== e.pointerId) return;
          stroke.points.push(point(e));
          drawStroke(canvasRef.current.getContext('2d'), {
            color: stroke.color,
            points: stroke.points.slice(-2),
          });
          // Live feed: send a snapshot every liveMs while drawing.
          if (liveMs && performance.now() - lastLive.current > liveMs) {
            lastLive.current = performance.now();
            publish();
          }
        }}
        onPointerUp={finish}
        onPointerCancel={finish}
      />
      <div className="flex flex-wrap items-center gap-2">
        {COLORS.map(([name, value]) => (
          <button
            key={value}
            type="button"
            aria-label={`${name} pen`}
            aria-pressed={color === value}
            onClick={() => setColor(value)}
            className={`size-9 rounded-full border-4 ${color === value ? 'border-spot' : 'border-transparent'}`}
            style={{ background: value }}
          />
        ))}
        <span className="grow" />
        <button type="button" className="btn btn-sm" disabled={empty} onClick={() => { strokes.current.pop(); redraw(); publish(); }}>
          Undo
        </button>
        <button type="button" className="btn btn-sm" disabled={empty} onClick={() => { strokes.current = []; redraw(); publish(); }}>
          Clear
        </button>
      </div>
    </div>
  );
}
