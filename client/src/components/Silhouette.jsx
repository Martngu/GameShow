/**
 * "silhouette" fades from pure black to full colour (use a transparent PNG);
 * "opacity" fades in from invisible (works with any picture).
 */
export default function Silhouette({ image, mode, progress, done }) {
  // Squared so the telling details arrive late.
  const eased = progress >= 1 ? 1 : progress * progress;
  const style = mode === 'opacity' ? { opacity: eased } : { filter: `brightness(${eased})` };
  return (
    <div
      className={`flex h-full w-full min-h-0 items-center justify-center overflow-hidden rounded-3xl border-4 border-edge p-[3%] ${
        mode === 'opacity'
          ? 'bg-black/60'
          : 'bg-[radial-gradient(circle_at_50%_45%,#e9edff,#8f9cf0_55%,#3b3f9e)]'
      }`}
    >
      <img
        key={image}
        src={image}
        alt="Mystery picture"
        draggable="false"
        className="h-full w-full object-contain"
        style={{ ...style, transition: done ? 'filter .35s, opacity .35s' : 'none' }}
      />
    </div>
  );
}
