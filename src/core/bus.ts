// Tiny typed event emitter shared by every module.

export interface BusEvents {
  /** Continuous scroll coordinate: hero 0, about 1, stack 2, projects 3..4, experience 5, contact 6. */
  'world:depth': { depth: number; immediate?: boolean };
  /** Where text is on screen: three boxes of x0, y0, x1, y1 in 0..1, origin bottom left, then the hero name. Empty when x1 <= x0. */
  'world:text': { boxes: Float32Array };
  /** The section now in view. */
  'section:active': { id: string };
  /** Intro begins: the world lights up and the name arrives. */
  'hero:ignite': void;
  /** A stack row is hovered or focused; null clears it. */
  'strand:focus': { index: number | null };
  /** The active project index (0-based), or null outside the section. */
  'project:active': { index: number | null };
  /** A project slab in the 3D world was clicked. */
  'project:select': { index: number };
  /** An experience row is hovered or focused; null clears it. */
  'experience:focus': { index: number | null };
  /** The email was copied: the world answers with a pulse. */
  'contact:pulse': void;
  /** The preloader started opening; the page is now visible underneath. */
  'loader:open': void;
  /** The preloader overlay has been removed from the DOM. */
  'loader:done': void;
}

export type BusEventName = keyof BusEvents;
export type BusHandler<K extends BusEventName> = (payload: BusEvents[K]) => void;
type EmitArgs<P> = [P] extends [void] ? [payload?: P] : [payload: P];

type AnyHandler = (payload: unknown) => void;

function createBus() {
  const map = new Map<BusEventName, Set<AnyHandler>>();
  const latest = new Map<BusEventName, unknown>();

  function on<K extends BusEventName>(name: K, fn: BusHandler<K>): () => void {
    let set = map.get(name);
    if (!set) {
      set = new Set();
      map.set(name, set);
    }
    set.add(fn as AnyHandler);
    return () => off(name, fn);
  }

  function off<K extends BusEventName>(name: K, fn: BusHandler<K>): void {
    map.get(name)?.delete(fn as AnyHandler);
  }

  function once<K extends BusEventName>(name: K, fn: BusHandler<K>): () => void {
    const stop = on(name, (payload) => {
      stop();
      fn(payload);
    });
    return stop;
  }

  function emit<K extends BusEventName>(name: K, ...args: EmitArgs<BusEvents[K]>): void {
    const payload = args[0];
    latest.set(name, payload);
    const set = map.get(name);
    if (!set || set.size === 0) return;
    // Copy so handlers may unsubscribe while being called.
    [...set].forEach((fn) => {
      try {
        fn(payload);
      } catch (err) {
        console.error(`[bus] handler for "${name}" threw`, err);
      }
    });
  }

  /** The most recent payload, for modules that load after the event was sent. */
  function last<K extends BusEventName>(name: K): BusEvents[K] | undefined {
    return latest.get(name) as BusEvents[K] | undefined;
  }

  const fired = (name: BusEventName): boolean => latest.has(name);

  return { on, off, once, emit, last, fired };
}

export const bus = createBus();
export type Bus = typeof bus;
