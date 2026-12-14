export const readPuzzleProduction=(request,projectId,signal)=>request('/api/map-start?'+new URLSearchParams({projectId,puzzles:'1'}),{signal}).then(r=>r.puzzleRecipes??null);
