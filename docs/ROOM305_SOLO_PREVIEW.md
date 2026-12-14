# Room 305: standalone Solo preview

Open [/room-305/index.html](/room-305/index.html). The ordinary game and public multiplayer keep their map and server contract. The preview does not accept invitations, create rooms, discover the public room service, or use its WebSocket.

Browser snapshot based on RC07 map candidate d713d4bd5b76487ff7e7458c756ce8aff79def84 and the released audio from #189, integrated locally at 7c4a4117edf3b4282d05ed21b5865797beba3d9a. The public snapshot contains processed game assets only, not Blender source files, real photos, reference plans, or scans.

The build assembles two transport parts and verifies geometry and the manifest before publishing the GLB. The authored preview files and live-world assets are separately scoped. Remove the preview directory, parts, and their build hook together to roll it back.
