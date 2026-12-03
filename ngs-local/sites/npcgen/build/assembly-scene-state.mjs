// Runtime state for one assembly revision. Catalog validation and rendering are separate.
const eventNames = new Set(['prop.state', 'puzzle.completed', 'story.completed']);
const maxStoredLength = 64 * 1024;
const maxCheckpointLength = 32 * 1024;
const maxCheckpointNodes = 2048;
const maxCheckpointDepth = 12;
const maxIdentifierLength = 240;
const isId = value => typeof value === 'string' && value.length > 0 &&
  value.length <= maxIdentifierLength && value.trim() === value;
const isRecord = value => value != null && typeof value === 'object' &&
  [Object.prototype, null].includes(Object.getPrototypeOf(value));

function cleanCheckpoint(input) {
  if (input === null || input === undefined) return null;
  if (!isRecord(input)) throw new TypeError('Scene checkpoint must be a plain object or null');
  let nodes = 0;
  let textLength = 0;
  const measureText = value => {
    textLength += value.length;
    if (textLength > maxCheckpointLength) throw new TypeError('Scene checkpoint is too large');
    return value;
  };
  const copy = (value, depth) => {
    if (++nodes > maxCheckpointNodes || depth > maxCheckpointDepth) {
      throw new TypeError('Scene checkpoint is too large');
    }
    if (value === null || typeof value === 'boolean' || Number.isFinite(value)) return value;
    if (typeof value === 'string') return measureText(value);
    if (Array.isArray(value)) {
      if (value.length > maxCheckpointNodes) throw new TypeError('Scene checkpoint is too large');
      return Array.from({length: value.length}, (_, i) => {
        const property = Object.getOwnPropertyDescriptor(value, String(i));
        if (!property || !Object.hasOwn(property, 'value')) throw new TypeError('Scene checkpoint must be JSON data');
        return copy(property.value, depth + 1);
      });
    }
    if (!isRecord(value)) throw new TypeError('Scene checkpoint must be JSON data');
    return Object.fromEntries(Object.keys(value).map(key => {
      const property = Object.getOwnPropertyDescriptor(value, key);
      if (!Object.hasOwn(property, 'value')) throw new TypeError('Scene checkpoint must be JSON data');
      return [measureText(key), copy(property.value, depth + 1)];
    }));
  };
  const result = copy(input, 0);
  if (JSON.stringify(result).length > maxCheckpointLength) throw new TypeError('Scene checkpoint is too large');
  return result;
}

export function createAssemblySceneState({config, storage, key, initial} = {}) {
  const rules = new Map();
  const waypoints = new Map();
  const knownFlags = new Set();
  const eventKey = (event, targetId, state) => JSON.stringify([event, targetId, state ?? null]);
  const addFlags = (map, mapKey, input) => {
    if (!map.has(mapKey)) map.set(mapKey, new Set());
    for (const flag of input) {
      if (!isId(flag)) continue;
      knownFlags.add(flag);
      map.get(mapKey).add(flag);
    }
  };
  for (const rule of Array.isArray(config?.rules) ? config.rules : []) {
    if (!eventNames.has(rule?.event) || !isId(rule.targetId) || !Array.isArray(rule.set)) continue;
    if (rule.event === 'prop.state' ? !isId(rule.state) : rule.state !== undefined) continue;
    addFlags(rules, eventKey(rule.event, rule.targetId, rule.state), rule.set);
  }
  for (const row of Array.isArray(config?.waypoints) ? config.waypoints : []) {
    if (!isId(row?.portalId) || !Array.isArray(row.requires)) continue;
    addFlags(waypoints, row.portalId, row.requires);
  }

  const readSnapshot = value => {
    if (!isRecord(value) || !Array.isArray(value.flags)) return null;
    try {
      return {
        flags: [...new Set(value.flags.filter(id => knownFlags.has(id)))],
        checkpoint: cleanCheckpoint(value.checkpoint),
      };
    } catch {
      return null;
    }
  };
  const cleanInitial = readSnapshot(initial) ?? {flags: [], checkpoint: null};
  let saved = null;
  const hasKey = typeof key === 'string' && key.length > 0;
  if (hasKey) {
    try {
      const raw = storage?.getItem(key);
      if (typeof raw === 'string' && raw.length <= maxStoredLength) {
        saved = readSnapshot(JSON.parse(raw));
      }
    } catch { /* Continue in memory if storage is inaccessible or malformed. */ }
  }
  const flags = new Set((saved ?? cleanInitial).flags);
  let checkpoint = (saved ?? cleanInitial).checkpoint;

  const snapshot = () => ({flags: [...flags], checkpoint: cleanCheckpoint(checkpoint)});
  const persist = () => {
    if (!hasKey) return;
    try {
      const raw = JSON.stringify({flags: [...flags], checkpoint});
      if (raw.length <= maxStoredLength) storage?.setItem(key, raw);
    } catch { /* Gameplay must continue if storage is unavailable or full. */ }
  };
  return {
    emit(event, targetId, state) {
      let changed = false;
      const valid = eventNames.has(event) && isId(targetId) &&
        (event === 'prop.state' ? isId(state) : state === undefined);
      if (valid) {
        for (const flag of rules.get(eventKey(event, targetId, state)) ?? []) {
          if (flags.has(flag)) continue;
          flags.add(flag);
          changed = true;
        }
      }
      if (changed) persist();
      return {changed, ...snapshot()};
    },
    permits(portalId) {
      for (const flag of waypoints.get(portalId) ?? []) {
        if (!flags.has(flag)) return false;
      }
      return true;
    },
    snapshot,
    saveCheckpoint(value) {
      // Validation happens first so an invalid update never replaces a good checkpoint.
      checkpoint = cleanCheckpoint(value);
      persist();
      return snapshot();
    },
    reset() {
      flags.clear();
      for (const flag of cleanInitial.flags) flags.add(flag);
      checkpoint = cleanInitial.checkpoint;
      persist();
      return snapshot();
    },
  };
}
