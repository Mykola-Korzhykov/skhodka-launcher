$ErrorActionPreference = "Stop"
$repo = Split-Path -Parent $PSScriptRoot
$libs = Join-Path $env:LOCALAPPDATA "SkhodkaDaunovBuild\fabric-auth\libs"
if (-not (Test-Path $libs)) {
    $libs = Join-Path $repo "server-integration\fabric-auth\build\libs"
}
$jar = Get-ChildItem $libs -Filter "*.jar" |
    Where-Object { $_.Name -notmatch "(sources|dev|shadow)" } |
    Select-Object -First 1
if (-not $jar) {
    throw "Run npm run fabric-auth:build first"
}
foreach ($target in @(
    (Join-Path $repo "release-input\client\mods\skhodka-auth-adapter.jar"),
    (Join-Path $repo "release-input\server\mods\skhodka-auth-adapter.jar")
)) {
    Copy-Item $jar.FullName $target -Force
}
$distribution = Split-Path -Parent $libs
$fabricApi = Get-ChildItem (Join-Path $distribution "distribution") -Filter "fabric-api-*.jar" |
    Select-Object -First 1
if ($fabricApi) {
    foreach ($target in @(
        (Join-Path $repo "release-input\client\mods\fabric-api.jar"),
        (Join-Path $repo "release-input\server\mods\fabric-api.jar")
    )) {
        Copy-Item $fabricApi.FullName $target -Force
    }
}
