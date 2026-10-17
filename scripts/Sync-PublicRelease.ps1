#Requires -Version 7.0
<#
.SYNOPSIS
Build an allowlisted public source mirror, preserving only its independent .git.
.DESCRIPTION
Run from any directory with PowerShell 7. New source/test files must be Git-tracked
and explicitly added to scripts/public-release/files.json after public review.
The destination is dedicated to generated release content; stale files are deleted.
.EXAMPLE
pwsh -File scripts/Sync-PublicRelease.ps1 -WhatIf
.EXAMPLE
pwsh -File scripts/Sync-PublicRelease.ps1
#>
[CmdletBinding(SupportsShouldProcess, ConfirmImpact = 'Medium')]
param(
    [string] $Destination = 'S:\www.temp\gerber-studio-release'
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$sourceRoot = [IO.Path]::GetFullPath((Split-Path $PSScriptRoot -Parent))
$destinationRoot = [IO.Path]::GetFullPath($Destination).TrimEnd('\', '/')
$defaultDestination = [IO.Path]::GetFullPath('S:\www.temp\gerber-studio-release')

function Assert-NoReparsePoint([string] $Path) {
    # Inspect ancestors as well as the leaf: a regular file below a junction is unsafe too.
    $cursor = $Path
    while ($cursor) {
        if (Test-Path -LiteralPath $cursor) {
            $item = Get-Item -LiteralPath $cursor -Force
            if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) {
                throw "Reparse points are not allowed: $cursor"
            }
        }
        $parent = Split-Path $cursor -Parent
        if ($parent -eq $cursor) { break }
        $cursor = $parent
    }
}

function Test-Within([string] $Child, [string] $Parent) {
    return $Child.Equals($Parent, [StringComparison]::OrdinalIgnoreCase) -or
        $Child.StartsWith($Parent.TrimEnd('\', '/') + [IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase)
}

function Write-PublicText([string] $Relative, [string] $Content) {
    # Generated files use the repository's LF convention regardless of the host shell.
    [IO.File]::WriteAllText((Join-Path $stagingRoot $Relative), ($Content.Replace("`r`n", "`n").TrimEnd("`n") + "`n"), [Text.UTF8Encoding]::new($false))
}

function Get-SafeFiles([string] $Root, [switch] $PreserveGit) {
    # Do not traverse .git at all; its contents and even gitfile form belong to the public repo.
    foreach ($item in Get-ChildItem -LiteralPath $Root -Force) {
        if ($PreserveGit -and $item.Name -eq '.git') { continue }
        if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) {
            throw "Reparse points are not allowed: $($item.FullName)"
        }
        if ($item.PSIsContainer) { Get-SafeFiles $item.FullName }
        else { $item }
    }
}

if (-not $IsWindows) { throw 'This release sync requires Windows and Robocopy.' }
if ($destinationRoot -eq [IO.Path]::GetPathRoot($destinationRoot).TrimEnd('\', '/') -or
    (Test-Within $destinationRoot $sourceRoot) -or (Test-Within $sourceRoot $destinationRoot)) {
    throw 'Source and destination must be separate, non-root directories.'
}
Assert-NoReparsePoint $sourceRoot
Assert-NoReparsePoint $destinationRoot
# Non-default locations must be deliberately named release directories, never arbitrary folders.
if ($destinationRoot -ne $defaultDestination -and (Split-Path $destinationRoot -Leaf) -ne 'gerber-studio-release') {
    throw 'A custom destination must be named gerber-studio-release.'
}
if (Test-Path -LiteralPath $destinationRoot -PathType Leaf) { throw 'Destination must be a directory.' }
if (Test-Path -LiteralPath $destinationRoot) { $null = @(Get-SafeFiles $destinationRoot -PreserveGit) }
$null = Get-Command robocopy.exe -ErrorAction Stop
$manifestPath = Join-Path $PSScriptRoot 'public-release/files.json'
Assert-NoReparsePoint $manifestPath
foreach ($inputPath in @('package.json', 'tsconfig.json', 'biome.json', 'scripts/public-release/README.public.txt')) {
    Assert-NoReparsePoint (Join-Path $sourceRoot $inputPath)
    if (-not (Test-Path -LiteralPath (Join-Path $sourceRoot $inputPath) -PathType Leaf)) {
        throw "Missing public configuration input: $inputPath"
    }
}
$manifest = Get-Content -LiteralPath $manifestPath -Raw | ConvertFrom-Json
$tracked = @(& git -C $sourceRoot -c core.quotepath=false ls-files)
if ($LASTEXITCODE -ne 0) { throw 'Cannot enumerate Git-tracked source files.' }
$seen = [Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
foreach ($relative in $manifest.files) {
    # The manifest contains literal relative file names, not patterns or directory grants.
    if ($relative -notmatch '^[a-zA-Z0-9_.@/-]+$' -or $relative -match '(^|/)\.\.(/|$)' -or
        [IO.Path]::IsPathRooted($relative) -or -not $seen.Add($relative)) {
        throw "Unsafe or duplicate manifest entry: $relative"
    }
    if ($relative -notin $tracked) { throw "Release entry is not Git-tracked: $relative" }
    $path = Join-Path $sourceRoot $relative
    Assert-NoReparsePoint $path
    if (-not (Test-Path -LiteralPath $path -PathType Leaf)) { throw "Missing release source: $relative" }
}
# WhatIf must not create staging or destination files; validate the complete input first.
if (-not $PSCmdlet.ShouldProcess($destinationRoot, 'Replace public release contents from the explicit allowlist; preserve .git')) { return }

$stagingRoot = Join-Path ([IO.Path]::GetTempPath()) ('gerber-public-' + [guid]::NewGuid().ToString('N'))
Assert-NoReparsePoint $stagingRoot
if ((Test-Within $stagingRoot $sourceRoot) -or (Test-Within $stagingRoot $destinationRoot) -or
    (Test-Within $destinationRoot $stagingRoot)) { throw 'Unsafe staging directory.' }
try {
    $null = New-Item -ItemType Directory -Path $stagingRoot
    foreach ($relative in $manifest.files) {
        $target = Join-Path $stagingRoot $relative
        $null = New-Item -ItemType Directory -Force -Path (Split-Path $target -Parent)
        Copy-Item -LiteralPath (Join-Path $sourceRoot $relative) -Destination $target
    }
    # Generate public entry points without copying private commands or the working README.
    $package = Get-Content (Join-Path $sourceRoot 'package.json') -Raw | ConvertFrom-Json
    $publicScripts = [ordered]@{
        dev = 'pnpm --filter @gerber-studio/web dev'
        build = 'pnpm -r build'
        start = 'pnpm --filter @gerber-studio/web start'
        'build:packages' = 'pnpm -r --filter "./packages/**" build'
        typecheck = 'pnpm build:packages && pnpm -r typecheck && tsc -p tsconfig.json --noEmit'
        lint = 'biome check . --error-on-warnings && pnpm check:styles && pnpm check:browser-apis'
        format = 'biome format . --write'
        'format:check' = 'biome format .'
        'check:styles' = 'tsx scripts/check-styles.ts'
        'check:browser-apis' = 'tsx scripts/check-browser-apis.ts'
        test = 'pnpm test:unit'
        'test:unit' = 'pnpm build:packages && vitest run'
        'test:reference' = 'tsx scripts/reference/verify.ts'
    }
    # Whitelist metadata too, so future private package fields cannot leak by default.
    $publicPackage = [ordered]@{
        name = $package.name
        private = $true
        version = $package.version
        type = $package.type
        packageManager = $package.packageManager
        engines = $package.engines
        scripts = $publicScripts
        devDependencies = $package.devDependencies
    }
    Write-PublicText 'package.json' ($publicPackage | ConvertTo-Json -Depth 30)
    # Preserve the source formatter's object layout and compact arrays while removing private entries.
    $config = Get-Content (Join-Path $sourceRoot 'tsconfig.json') -Raw
    $config = [regex]::Replace($config, '"include"\s*:\s*\[[^\]]*\]', '"include": ["scripts/**/*.ts", "tests/**/*.ts", "vitest.config.ts"]')
    Write-PublicText 'tsconfig.json' $config
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'public-release/README.public.txt') -Destination (Join-Path $stagingRoot 'README.md')
    # Biome normally expects Git metadata; the generated source archive must work without Git too.
    $biome = Get-Content (Join-Path $sourceRoot 'biome.json') -Raw
    $biome = [regex]::Replace($biome, '("vcs"\s*:\s*\{\s*"enabled"\s*:\s*)true', '${1}false')
    if (($biome | ConvertFrom-Json).vcs.enabled) { throw 'Could not disable Git-dependent public lint configuration.' }
    # Without Git integration Biome cannot inherit build-output exclusions from .gitignore.
    $includes = @'
"includes": [
      "**",
      "!**/next-env.d.ts",
      "!!tests/fixtures",
      "!!pnpm-lock.yaml",
      "!!**/dist",
      "!!**/.next"
    ]
'@
    $biome = [regex]::Replace($biome, '"includes"\s*:\s*\[[^\]]*\]', $includes)
    Write-PublicText 'biome.json' $biome
    $expected = @($manifest.files) + @('package.json', 'tsconfig.json', 'README.md', 'biome.json')
    $actual = @(Get-SafeFiles $stagingRoot | ForEach-Object { [IO.Path]::GetRelativePath($stagingRoot, $_.FullName).Replace('\', '/') })
    if (Compare-Object ($expected | Sort-Object) ($actual | Sort-Object)) { throw 'Staged release inventory differs from the allowlist.' }
    # Recheck just before destructive mirroring. No destination links may redirect copy/deletion.
    Assert-NoReparsePoint $destinationRoot
    if (Test-Path -LiteralPath $destinationRoot) { $null = @(Get-SafeFiles $destinationRoot -PreserveGit) }
    # /MIR removes obsolete files. Exclude both directory and gitfile representations of .git.
    # /IS makes content replacement reliable even when timestamps and file lengths match.
    & robocopy.exe $stagingRoot $destinationRoot /MIR /IS /XJ /R:0 /W:0 /NP /FP /XD (Join-Path $destinationRoot '.git') /XF (Join-Path $destinationRoot '.git')
    $copyExitCode = $LASTEXITCODE
    if ($copyExitCode -ge 8) { throw "Robocopy failed (exit $copyExitCode); inspect the failed paths above. Destination may be partially updated." }
    Write-Host "Public release synchronised: $destinationRoot ($($actual.Count) files; Robocopy exit $copyExitCode)."
} finally {
    # Delete only the exact randomly named staging directory allocated by this invocation.
    if (Test-Path -LiteralPath $stagingRoot) {
        Assert-NoReparsePoint $stagingRoot
        $null = @(Get-SafeFiles $stagingRoot)
        Remove-Item -LiteralPath $stagingRoot -Recurse -Force
    }
}
