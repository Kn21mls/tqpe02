# Put the newest school .blend on the site: export -> gltfpack -> Cycles floor bake -> atrium probe.
#   powershell -ExecutionPolicy Bypass -File tools\update_scene.ps1 [-Blend ..\NIS_3D_plan\NIS_v09.blend] [-OperatorsReview] [-FloorSamples 192] [-ProbeSamples 64]
# 32 floor samples left denoiser blotches and coloured firefly streaks on the floor light maps.
# Without -Blend the newest NIS_v*.blend in ..\NIS_3D_plan is used.
param([string]$Blend = "", [switch]$OperatorsReview, [int]$FloorSamples = 192, [int]$ProbeSamples = 64)
$ErrorActionPreference = "Stop"
Set-Location (Split-Path $PSScriptRoot -Parent)
$B = "C:\Program Files (x86)\Steam\steamapps\common\Blender\blender.exe"
if (-not $Blend) {
    $Blend = (Get-ChildItem ..\NIS_3D_plan -Filter "NIS_v*.blend" | Sort-Object LastWriteTime -Descending | Select-Object -First 1).FullName
}
Write-Host "Scene: $Blend"
New-Item -ItemType Directory -Force build | Out-Null
& $B -b $Blend --python-exit-code 2 -P tools/map_anchors.py -- export build/spawns.json
if ($LASTEXITCODE) { throw "Spawn anchor export failed" }
$ReviewArgs = @()
if ($OperatorsReview) {
    $ReviewPath = "build/operators-review.json"
    & $B -b $Blend --python-exit-code 2 -P tools/map_anchors.py -- export-review $ReviewPath
    if ($LASTEXITCODE) { throw "Operators review anchor export failed" }
    $ReviewArgs += $ReviewPath
}
& $B -b $Blend --python-exit-code 2 -P tools/export_scene.py -- build/school-raw.glb
if ($LASTEXITCODE) { throw "Web geometry export failed" }
# -km keeps material names (interior.js shades by name). Positions stay float (-vpf): since the campus ground
# (410 m) is in the scene, 16-bit steps are ~6 mm and gltfpack reported 33 % position error; integer steps that
# coarse sink thin decals into walls and floors (flicker). Float positions cost about 6 % in file size.
npx gltfpack -i build/school-raw.glb -o build/school.glb -km -vpf -cc -mi
if ($LASTEXITCODE) { throw "Mesh compression failed" }
$PackedMap = "build/school.glb"
if (Get-Command cwebp -ErrorAction SilentlyContinue) {
    python tools/compress_scene_textures.py build/school.glb build/school-webp.glb
    if ($LASTEXITCODE) { throw "WebP texture encoding failed" }
    $PackedMap = "build/school-webp.glb"
}
node tools/school_map.js check $PackedMap build/spawns.json @ReviewArgs
if ($LASTEXITCODE) { throw "Packed map validation failed" }
# Floor light and floor colours straight from Cycles (see interior.js shadeFloor / bakedAmbient).
& $B -b $Blend --python-exit-code 2 -P tools/bake_floor_cycles.py -- build/bake $FloorSamples
if ($LASTEXITCODE) { throw "Cycles floor bake failed" }
python tools/finish_floor_cycles.py build/bake dist
if ($LASTEXITCODE) { throw "Floor bake encoding failed" }
& $B -b $Blend --python-exit-code 2 -P tools/bake_atrium.py -- build $ProbeSamples
if ($LASTEXITCODE) { throw "Atrium probe bake failed" }
Copy-Item build/atrium-probe.hdr,build/atrium-lamps.json dist -Force
node tools/school_map.js publish $PackedMap build/spawns.json @ReviewArgs
if ($LASTEXITCODE) { throw "Map manifest update failed" }
# The online rooms (Cloudflare Worker) pin the map version: a new map without a new pin
# answers every room with "room-version", and CI fails on internet/assets/pin.json.
npm run build:arena
if ($LASTEXITCODE) { throw "Arena collision pin failed" }
Write-Host "School map, floor light maps, albedo tiles and arena pin updated"
Write-Host "Commit internet/assets/pin.json, then redeploy the Worker: npx --yes wrangler@4.170.0 deploy --config internet/wrangler.production.toml"
