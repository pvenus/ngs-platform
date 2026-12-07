import sceneGraphCss from "../ngs-local/sites/npcgen/build/assembly-scene-graph.css?raw";
import sceneGraph from "../ngs-local/sites/npcgen/build/assembly-scene-graph.mjs?raw";
import sceneState from "../ngs-local/sites/npcgen/build/assembly-scene-state.mjs?raw";
import spiritTrail from "../ngs-local/sites/npcgen/build/assembly-spirit-trail.mjs?raw";
import spiritLens from "../ngs-local/sites/npcgen/build/assembly-spirit-lens.mjs?raw";
import offeringBowl from "../ngs-local/sites/npcgen/build/assembly-offering-bowl.mjs?raw";
import animationFramePlayer from "../ngs-local/sites/npcgen/build/animation-frame-player.mjs?raw";
import browserSha256 from "../ngs-local/sites/npcgen/build/browser-sha256.mjs?raw";
import browserRequestId from "../ngs-local/sites/npcgen/build/browser-request-id.mjs?raw";
import {withPuzzleCore,servePuzzleCore,puzzleCoreCsp} from "../ngs-local/sites/npcgen/build/puzzle-core-release.mjs";
import assemblyActorFrames from "../ngs-local/sites/npcgen/build/assembly-actor-frames.mjs?raw";
import assemblyPlayPreload from "../ngs-local/sites/npcgen/build/assembly-play-preload.mjs?raw";
import assemblyOutro from "../ngs-local/sites/npcgen/build/assembly-outro.mjs?raw";
import assemblyStoryPlay from "../ngs-local/sites/npcgen/build/assembly-story-play.mjs?raw";
import assembly0 from "../ngs-local/sites/npcgen/build/assembly-catalog-ui.mjs?raw";
import assembly1 from "../ngs-local/sites/npcgen/build/assembly-contract.mjs?raw";
import assembly2 from "../ngs-local/sites/npcgen/build/well-assembly-ui.mjs?raw";
import assembly3 from "../ngs-local/sites/npcgen/build/well-puzzle-demo.mjs?raw";
import assembly4 from "../ngs-local/sites/npcgen/build/puzzle-state-runtime.mjs?raw";
import assembly5 from "../ngs-local/sites/npcgen/build/assembly-sprite-layout.mjs?raw";
import assembly6 from "../ngs-local/sites/npcgen/build/assembly-actor.mjs?raw";
import mapWarp from "../ngs-local/sites/npcgen/build/map-warp.mjs?raw";
import mapContract from "../ngs-local/sites/npcgen/build/map-contract.mjs?raw";
import fileUpdate from "../ngs-local/sites/npcgen/build/file-update-envelope.mjs?raw";
import mapWorkspace from "../ngs-local/sites/npcgen/build/map-workspace-ui.mjs?raw";
import backgroundPlayback from "../ngs-local/sites/npcgen/build/background-playback.mjs?raw";
import propFolderDelete from "../ngs-local/sites/npcgen/build/prop-folder-delete-contract.mjs?raw";
import html from "../ngs-local/sites/npcgen/build/local-project-page.html?raw";
import css from "../ngs-local/sites/npcgen/build/local-project-page.css?raw";
import titleContract from "../ngs-local/sites/npcgen/build/title-contract.mjs?raw";
import titlePackage from "../ngs-local/sites/npcgen/build/title-package.mjs?raw";
import titleWorkspaceUi from "../ngs-local/sites/npcgen/build/title-workspace-ui.mjs?raw";
import uiAssetContract from "../ngs-local/sites/npcgen/build/ui-asset-contract.mjs?raw";
import uiWorkspaceUi from "../ngs-local/sites/npcgen/build/ui-workspace-ui.mjs?raw";
import page from "../ngs-local/sites/npcgen/build/local-project-page.js?raw";
import propPackageContract from "../ngs-local/sites/npcgen/build/prop-package-contract.mjs?raw";
import cine0 from "../ngs-local/sites/npcgen/build/cinematic-sequence-contract.mjs?raw";
import cine1 from "../ngs-local/sites/npcgen/build/cinematic-timeline.mjs?raw";
import cine2 from "../ngs-local/sites/npcgen/build/cinematic-player.mjs?raw";
import catalogRosterEdit from "../ngs-local/sites/npcgen/build/catalog-roster-edit.mjs?raw";
import cinematicWorkspace from "../ngs-local/sites/npcgen/build/cinematic-workspace-ui.mjs?raw";
import cinematicContract from "../ngs-local/sites/npcgen/build/cinematic-contract.mjs?raw";
import propApngFrames from "../ngs-local/sites/npcgen/build/prop-apng-frames.mjs?raw";
import propWorkspace from "../ngs-local/sites/npcgen/build/prop-workspace-ui.mjs?raw";
import propContract from "../ngs-local/sites/npcgen/build/prop-workspace-contract.mjs?raw";
import workspace from "../ngs-local/sites/npcgen/build/local-npc-workspace-ui.mjs?raw";
import storyContract from "../ngs-local/sites/npcgen/build/story-contract.mjs?raw";
import storyWorkspace from "../ngs-local/sites/npcgen/build/story-workspace-ui.mjs?raw";
import actorContract from "../ngs-local/sites/npcgen/build/actor-contract.mjs?raw";
import actorWorkspace from "../ngs-local/sites/npcgen/build/actor-workspace-ui.mjs?raw";
import npcSpritesheetUI from "../ngs-local/sites/npcgen/build/npc-spritesheet-ui.mjs?raw";
import npcSpritesheetContract from "../ngs-local/sites/npcgen/build/npc-spritesheet-contract.mjs?raw";
import npcI2vUI from "../ngs-local/sites/npcgen/build/npc-i2v-ui.mjs?raw";
import npcI2vContract from "../ngs-local/sites/npcgen/build/npc-i2v-contract.mjs?raw";
import namedPortraitUi from "../ngs-local/sites/npcgen/build/named-portrait-ui.mjs?raw";
import productionPortraitContract from "../ngs-local/sites/npcgen/build/portrait-production-contract.mjs?raw";
import eightPortraitContract from "../ngs-local/sites/npcgen/build/portrait-eight-contract.mjs?raw";
import namedPortraitContract from "../ngs-local/sites/npcgen/build/named-portrait-contract.mjs?raw";
import designRecommendation from "../ngs-local/sites/npcgen/build/design-recommendation-ui.mjs?raw";
import oneStop from "../ngs-local/sites/npcgen/build/local-npc-one-stop-ui.mjs?raw";
import motionSelection from "../ngs-local/sites/npcgen/build/npc-motion-selection.mjs?raw";
import concept from "../ngs-local/sites/npcgen/build/local-concept-category-ui.mjs?raw";
import contract from "../ngs-local/sites/npcgen/build/local-concept-category-contract.mjs?raw";
import planning from "../ngs-local/sites/npcgen/build/local-npc-planning-ui.mjs?raw";
import audio from "../ngs-local/sites/npcgen/build/local-audio-workspace.mjs?raw";
import queue from "../ngs-local/sites/npcgen/build/local-request-queue-browser.mjs?raw";
import motionConversion from "../ngs-local/sites/npcgen/build/motion-preset-convert-2d.mjs?raw";
import logo from "../public/assets/vinus-mark.png?inline";
import {createSharedNgsResponse, withProductionAudio, withSharedPuzzlePlaytests} from "./shared-ngs-response.mjs";

const pngPrefix = "data:image/png;base64,";
if (!logo.startsWith(pngPrefix)) throw Error("SHARED_NGS_LOGO_BUILD_UNCONFIRMED");
const png = Uint8Array.from(atob(logo.slice(pngPrefix.length)), c => c.charCodeAt(0));
const javascript = "text/javascript; charset=utf-8";
const staticAssets = new Map<string, {type: string; body: string | Uint8Array}>([
 ["/assembly-scene-graph.css",{type:"text/css; charset=utf-8",body:sceneGraphCss}],
 ["/assembly-scene-graph.mjs",{type:javascript,body:sceneGraph}],
 ["/assembly-scene-state.mjs",{type:javascript,body:sceneState}],
 ["/assembly-spirit-trail.mjs",{type:javascript,body:spiritTrail}],
 ["/assembly-spirit-lens.mjs",{type:javascript,body:spiritLens}],
 ["/assembly-offering-bowl.mjs",{type:javascript,body:offeringBowl}],
 ["/browser-sha256.mjs",{type:javascript,body:browserSha256}],
 ["/browser-request-id.mjs",{type:javascript,body:browserRequestId}],
 ["/", {type: "text/html; charset=utf-8", body: withSharedPuzzlePlaytests(withPuzzleCore(withProductionAudio(html)))}],
 ["/local-project-page.css", {type: "text/css; charset=utf-8", body: css}],
 ["/title-contract.mjs", {type: javascript, body: titleContract}],
 ["/title-package.mjs", {type: javascript, body: titlePackage}],
 ["/title-workspace-ui.mjs", {type: javascript, body: titleWorkspaceUi}],
 ["/ui-asset-contract.mjs", {type: javascript, body: uiAssetContract}],
 ["/ui-workspace-ui.mjs", {type: javascript, body: uiWorkspaceUi}],
 ["/local-project-page.js", {type: javascript, body: page}],
 ["/prop-package-contract.mjs", {type: javascript, body: propPackageContract}],
 ["/cinematic-sequence-contract.mjs",{type:javascript,body:cine0}],
 ["/cinematic-timeline.mjs",{type:javascript,body:cine1}],
 ["/map-warp.mjs",{type:javascript,body:mapWarp}],
 ["/assembly-actor-frames.mjs",{type:javascript,body:assemblyActorFrames}],
 ["/assembly-outro.mjs",{type:javascript,body:assemblyOutro}],
 ["/assembly-play-preload.mjs",{type:javascript,body:assemblyPlayPreload}],
 ["/assembly-story-play.mjs",{type:javascript,body:assemblyStoryPlay}],
 ["/assembly-catalog-ui.mjs",{type:javascript,body:assembly0}],
 ["/assembly-contract.mjs",{type:javascript,body:assembly1}],
 ["/well-assembly-ui.mjs",{type:javascript,body:assembly2}],
 ["/well-puzzle-demo.mjs",{type:javascript,body:assembly3}],
 ["/puzzle-state-runtime.mjs",{type:javascript,body:assembly4}],
 ["/assembly-sprite-layout.mjs",{type:javascript,body:assembly5}],
 ["/assembly-actor.mjs",{type:javascript,body:assembly6}],
 ["/map-contract.mjs",{type:javascript,body:mapContract}],
 ["/file-update-envelope.mjs",{type:javascript,body:fileUpdate}],
 ["/map-workspace-ui.mjs",{type:javascript,body:mapWorkspace}],
 ["/background-playback.mjs",{type:javascript,body:backgroundPlayback}],
 ["/animation-frame-player.mjs",{type:javascript,body:animationFramePlayer}],
 ["/cinematic-player.mjs",{type:javascript,body:cine2}],
 ["/prop-folder-delete-contract.mjs",{type:javascript,body:propFolderDelete}],
 ["/catalog-roster-edit.mjs",{type:javascript,body:catalogRosterEdit}],
 ["/cinematic-workspace-ui.mjs",{type:javascript,body:cinematicWorkspace}],
 ["/cinematic-contract.mjs",{type:javascript,body:cinematicContract}],
 ["/prop-apng-frames.mjs", {type: javascript, body: propApngFrames}],
 ["/prop-workspace-ui.mjs",{type:javascript,body:propWorkspace}],
 ["/prop-workspace-contract.mjs",{type:javascript,body:propContract}],
 ["/local-npc-workspace-ui.mjs", {type: javascript, body: workspace}],
 ["/story-contract.mjs", {type: javascript, body: storyContract}],
 ["/story-workspace-ui.mjs", {type: javascript, body: storyWorkspace}],
 ["/actor-contract.mjs", {type: javascript, body: actorContract}],
 ["/actor-workspace-ui.mjs", {type: javascript, body: actorWorkspace}],
 ["/npc-spritesheet-ui.mjs", {type: javascript, body: npcSpritesheetUI}],
 ["/npc-spritesheet-contract.mjs", {type: javascript, body: npcSpritesheetContract}],
 ["/npc-i2v-ui.mjs", {type: javascript, body: npcI2vUI}],
 ["/npc-i2v-contract.mjs", {type: javascript, body: npcI2vContract}],
 ["/named-portrait-ui.mjs", {type: javascript, body: namedPortraitUi}],
 ["/portrait-production-contract.mjs", {type: javascript, body: productionPortraitContract}],
 ["/portrait-eight-contract.mjs", {type: javascript, body: eightPortraitContract}],
 ["/named-portrait-contract.mjs", {type: javascript, body: namedPortraitContract}],
 ["/design-recommendation-ui.mjs", {type: javascript, body: designRecommendation}],
 ["/local-npc-one-stop-ui.mjs", {type: javascript, body: oneStop}],
 ["/npc-motion-selection.mjs", {type: javascript, body: motionSelection}],
 ["/local-concept-category-ui.mjs", {type: javascript, body: concept}],
 ["/local-concept-category-contract.mjs", {type: javascript, body: contract}],
 ["/local-npc-planning-ui.mjs", {type: javascript, body: planning}],
 ["/local-audio-workspace.mjs", {type: javascript, body: audio}],
 ["/local-request-queue-browser.mjs", {type: javascript, body: queue}],
 ["/motion-preset-convert-2d.mjs", {type: javascript, body: motionConversion}],
 ["/assets/vinus-mark.png", {type: "image/png", body: png}],
]);

export const sharedNgsResponse = createSharedNgsResponse(staticAssets,{servePuzzleCore,puzzleCoreCsp});
