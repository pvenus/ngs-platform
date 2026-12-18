# NGS map contracts
These pure readers are vendored unchanged from the authored NGS platform Local release
`2046be35b415cb10202373fc2227787576fee3de`, at
`ngs-local/sites/npcgen/build/`. The common functions derive render rectangles,
spatial perspective/collision settings, and prop alpha collision directly from pinned
placement inputs. Refresh the six files together from a verified NGS platform release
when its map contracts change; do not copy per-map results or prototype files here.

Node.js 20+ is used only on the export machine. The resulting Unity playback
package contains JSON and PNG files, not Node, the exporter, or any source assets
outside the explicitly pinned map.
