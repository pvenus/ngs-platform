"""Resolve scene-owned Actor frames before writing the existing Unity player ABI."""
from dataclasses import dataclass
import re

from production_io import OID, need

FRAME_ID = re.compile(r'actor-frame-[0-9a-f]{32}')


def actor_id(value, source):
    need(isinstance(value, str) and re.fullmatch(OID, value),
         f'{source} has no published playable Actor selected.')
    return value


@dataclass(frozen=True)
class PlayerActors:
    default: str
    # Effective authored overrides (substate first, followed by main state).
    states: dict
    direct_states: dict
    frame_mode: bool

    def memory(self, action, state_ids=None):
        params = action['params']
        if not self.frame_mode:
            # Preserve already-published legacy revisions byte-for-byte.
            return actor_id(params.get('actorId'), 'Legacy memory action')
        entry = params['entryStateId']
        selected = self.states.get(entry, self.default)
        # The existing Unity ABI has a single Actor pin for the entire episode.
        # Don't silently ignore an explicit incompatible override inside it.
        if state_ids is None:
            state_ids=[state['id'] for state in [*params['scenes'], *params.get('reactions', [])]]
        for sid in state_ids:
            direct = self.direct_states.get(sid)
            need(direct is None or direct == selected,
                 f'Memory {params["id"]} uses one playable Actor; state {sid} conflicts with its entry Actor.')
        return selected


def resolve_player_actors(graph):
    mains = graph['mainStates']
    frame_mode = 'playerActorFrames' in graph
    all_states = [state for main in mains for state in [main, *main['subStates']]]
    if not frame_mode:
        need('defaultPlayerActorFrameId' not in graph and all('playerActorFrameId' not in s for s in all_states),
             'Playable Actor frame references require the playerActorFrames catalog.')
        default = actor_id(graph.get('playerActorId'), 'Assembly default')
        states = {
            sub['id']: actor_id(selected, f'State {sub["id"]}')
            for main in mains for sub in main['subStates']
            if (selected := sub.get('playerActorId') or main.get('playerActorId'))
        }
        return PlayerActors(default, states, {}, False)

    need('playerActorId' not in graph and all('playerActorId' not in s for s in all_states),
         'Independent playable Actor frames cannot be mixed with direct Actor references.')
    definitions = graph['playerActorFrames']
    need(isinstance(definitions, list) and len(definitions) <= 160,
         'Invalid playable Actor frame catalog.')
    frames = {}
    for row in definitions:
        need(isinstance(row, dict) and set(row) == {'id', 'title', 'actorId'},
             'Invalid playable Actor frame.')
        frame, title, selected = row['id'], row['title'], row['actorId']
        need(isinstance(frame, str) and FRAME_ID.fullmatch(frame) and frame not in frames
             and isinstance(title, str) and title.strip() == title and 1 <= len(title.encode('utf-16-le','surrogatepass'))//2 <= 100
             and not re.search(r'[\x00-\x1f\x7f\ud800-\udfff]', title),
             'Invalid or duplicate playable Actor frame.')
        frames[frame] = (title, None if selected is None else actor_id(selected, f'Actor frame {title}'))

    def resolve(ref, source):
        need(isinstance(ref, str) and ref in frames, f'{source} references a missing playable Actor frame.')
        title, selected = frames[ref]
        return actor_id(selected, f'{source}: Actor frame {title}')

    default = resolve(graph.get('defaultPlayerActorFrameId'), 'Assembly default')
    direct = {s['id']: resolve(s['playerActorFrameId'], f'State {s["id"]}')
              for s in all_states if 'playerActorFrameId' in s}
    states = {}
    for main in mains:
        inherited = direct.get(main['id'])
        for sub in main['subStates']:
            chosen = direct.get(sub['id'], inherited)
            if chosen is not None:
                states[sub['id']] = chosen
    return PlayerActors(default, states, direct, True)
