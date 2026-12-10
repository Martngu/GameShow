// Set once by HostGate before any host page shows. `null` means the normal app; an object means this
// server is a play-only game pack (no editor, no show list, a fixed show, maybe an access code).
let info = null;
export const setPackInfo = (value) => {
  info = value ?? null;
};
export const packInfo = () => info;
export const isPacked = () => info !== null;
