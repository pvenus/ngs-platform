export const authoringPacketBytes=2*1024*1024;
export const sceneSaveCommand=v=>v?.requestType==='file.update'&&v.payload?.target?.root==='canonical-files/binari/assemblies'&&v.payload.target.kind==='scene-graph';
