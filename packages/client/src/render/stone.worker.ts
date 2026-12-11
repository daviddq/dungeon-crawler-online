// Worker: genera texturas de piedra fuera del hilo principal.
import { generateStone, type StoneOptions } from './stone';

self.onmessage = (e: MessageEvent<{ id: number; opts: StoneOptions }>) => {
  const maps = generateStone(e.data.opts);
  (self as unknown as Worker).postMessage({ id: e.data.id, maps }, [
    maps.color.buffer,
    maps.normal.buffer,
    maps.roughness.buffer,
    maps.displacement.buffer,
  ]);
};
