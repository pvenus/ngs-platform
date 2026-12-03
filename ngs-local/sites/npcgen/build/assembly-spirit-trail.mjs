// The map, media playback and interaction range are owned by the caller.
// Only the next point is discoverable, and completion never starts combat directly.
export function createAssemblySpiritTrail({points, startLocked = true, onComplete} = {}) {
  if (!Array.isArray(points)) throw new TypeError('Spirit trail points must be an array');
  const ids = new Set();
  const validCoordinate = n => Number.isFinite(n) && n >= 0 && n <= 100;
  const trail = Array.from(points, point => {
    if (!point || typeof point.id !== 'string' || !point.id.trim() || ids.has(point.id) ||
        typeof point.regionId !== 'string' || !point.regionId.trim() ||
        !validCoordinate(point.x) || !validCoordinate(point.y)) {
      throw new TypeError('Spirit trail points need unique IDs, regions and valid coordinates');
    }
    ids.add(point.id);
    const binding = point.binding == null ? point.binding : structuredClone(point.binding);
    return {...point, binding};
  });
  const copy = point => point ? structuredClone(point) : null;
  let locked = Boolean(startLocked);
  let index = 0;
  const snapshot = () => ({locked, index, complete: index >= trail.length});

  return {
    unlock() {
      locked = false;
      return snapshot();
    },
    active(regionId, spiritSight) {
      const point = trail[index];
      return !locked && spiritSight === true && point?.regionId === regionId ? copy(point) : null;
    },
    inspect(id, {regionId, spiritSight} = {}) {
      if (locked) return {ok: false, reason: 'locked'};
      if (spiritSight !== true) return {ok: false, reason: 'sight-off'};
      const point = trail[index];
      if (!point) return {ok: false, reason: 'complete'};
      if (point.id !== id) return {ok: false, reason: 'wrong-point'};
      if (point.regionId !== regionId) return {ok: false, reason: 'wrong-region'};

      // Advance before notifying so repeated or reentrant input cannot trigger the hook twice.
      index += 1;
      const complete = index === trail.length;
      if (complete) onComplete?.(copy(point));
      return {ok: true, point: copy(point), next: complete ? null : copy(trail[index]), complete};
    },
    reset() {
      locked = Boolean(startLocked);
      index = 0;
      return snapshot();
    },
    snapshot,
  };
}
