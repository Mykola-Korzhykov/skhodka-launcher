$ErrorActionPreference = "Stop"

$repo = Split-Path -Parent $PSScriptRoot
$javaHome = Get-ChildItem "C:\Program Files\Eclipse Adoptium" -Directory |
    Where-Object Name -Like "jdk-21*" |
    Sort-Object Name -Descending |
    Select-Object -First 1
if (-not $javaHome) {
    throw "Temurin JDK 21 is required"
}
$env:JAVA_HOME = $javaHome.FullName
$env:Path = "$($javaHome.FullName)\bin;$env:Path"
$buildOutput = Join-Path $env:LOCALAPPDATA "SkhodkaDaunovBuild\fabric-auth"

$gradleVersion = "8.14.3"
$distributionRoot = Join-Path $repo ".gradle-dist"
$archive = Join-Path $distributionRoot "gradle-$gradleVersion-bin.zip"
$gradleHome = Join-Path $distributionRoot "gradle-$gradleVersion"
New-Item -ItemType Directory -Force -Path $distributionRoot | Out-Null

if (-not (Test-Path $archive)) {
    Invoke-WebRequest "https://services.gradle.org/distributions/gradle-$gradleVersion-bin.zip" -OutFile $archive
}
$expected = (Invoke-RestMethod "https://services.gradle.org/distributions/gradle-$gradleVersion-bin.zip.sha256").Trim()
$actual = (Get-FileHash -Algorithm SHA256 $archive).Hash.ToLowerInvariant()
if ($actual -ne $expected.ToLowerInvariant()) {
    Remove-Item $archive -Force
    throw "Gradle distribution SHA-256 mismatch"
}
if (-not (Test-Path $gradleHome)) {
    Expand-Archive $archive -DestinationPath $distributionRoot
}

& (Join-Path $gradleHome "bin\gradle.bat") `
    -p (Join-Path $repo "server-integration\fabric-auth") `
    "-Pbuild_output_dir=$buildOutput" `
    --no-daemon clean build
if ($LASTEXITCODE -ne 0) {
    exit $LASTEXITCODE
}

$jar = Get-ChildItem (Join-Path $buildOutput "libs") -Filter "*.jar" |
    Where-Object { $_.Name -notmatch "(sources|dev|shadow)" } |
    Select-Object -First 1
if (-not $jar) {
    throw "Remapped Fabric auth adapter JAR was not produced"
}
$fabricApi = Get-ChildItem (Join-Path $buildOutput "distribution") -Filter "fabric-api-*.jar" |
    Select-Object -First 1
if (-not $fabricApi) {
    throw "Pinned Fabric API distribution JAR was not resolved"
}
foreach ($target in @(
    (Join-Path $repo "release-input\client\mods\skhodka-auth-adapter.jar"),
    (Join-Path $repo "release-input\server\mods\skhodka-auth-adapter.jar")
)) {
    Copy-Item $jar.FullName $target -Force
}
foreach ($target in @(
    (Join-Path $repo "release-input\client\mods\fabric-api.jar"),
    (Join-Path $repo "release-input\server\mods\fabric-api.jar")
)) {
    Copy-Item $fabricApi.FullName $target -Force
}
