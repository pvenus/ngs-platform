import {withPuzzleCore,servePuzzleCore,puzzleCoreCsp} from "../ngs-local/sites/npcgen/build/puzzle-core-release.mjs";
import {createSharedNgsResponse,withProductionAudio,withSharedPuzzlePlaytests} from "./shared-ngs-response.mjs";
import {staticBrowserAssets} from "./shared-frontend.generated.mjs";
import mark from "../public/assets/vinus-mark.png?inline";

const staticAssets = new Map<string, {type: string; body: string | Uint8Array}>(staticBrowserAssets);
const index=staticAssets.get("/");
if(!index||typeof index.body!=="string")throw new Error("SHARED_NGS_HTML_SOURCE_UNCONFIRMED");
staticAssets.set("/",{type:index.type,body:withSharedPuzzlePlaytests(withPuzzleCore(withProductionAudio(index.body)))});
const pngPrefix = "data:image/png;base64,";
if (!mark.startsWith(pngPrefix)) throw Error("SHARED_NGS_LOGO_BUILD_UNCONFIRMED");
const png = Uint8Array.from(atob(mark.slice(pngPrefix.length)), c => c.charCodeAt(0));
staticAssets.set("/assets/vinus-mark.png",{type:"image/png",body:png});

export const sharedNgsResponse = createSharedNgsResponse(staticAssets,{servePuzzleCore,puzzleCoreCsp});
