#Requires -Version 7.0
# Disposable Git repositories exercise the real sync without touching the working release.
[CmdletBinding()]
param()
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$testRoot = Join-Path ([IO.Path]::GetTempPath()) ('gerber-release-test-' + [guid]::NewGuid().ToString('N'))
$source = Join-Path $testRoot 'source'
$release = Join-Path $testRoot 'gerber-studio-release'
$syncScript = Join-Path $source 'scripts/Sync-PublicRelease.ps1'

function Assert([bool] $Condition, [string] $Message) {
    if (-not $Condition) { throw $Message }
}
function Write-TestFile([string] $Relative, [string] $Content) {
    $path = Join-Path $source $Relative
    $null = New-Item -ItemType Directory -Force -Path (Split-Path $path -Parent)
    Set-Content -LiteralPath $path -Value $Content -Encoding utf8NoBOM
}
function Expect-Rejection([scriptblock] $Action, [string] $Pattern) {
    $message = ''
    try { & $Action } catch { $message = $_.Exception.Message }
    Assert ($message -match $Pattern) "Expected rejection '$Pattern', got '$message'"
}
try {
    $null = New-Item -ItemType Directory -Force -Path (Join-Path $source 'scripts/public-release')
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'Sync-PublicRelease.ps1') -Destination $syncScript
    Write-TestFile 'scripts/public-release/README.public.txt' '# Public fixture'
    Write-TestFile 'scripts/public-release/files.json' '{"files":["apps/web/source.ts","LICENSE"]}'
    Write-TestFile 'apps/web/source.ts' 'export const value = 1;'
    Write-TestFile 'LICENSE' 'Synthetic test licence'
    Write-TestFile 'package.json' '{"name":"test","version":"0.0.0","type":"module","packageManager":"pnpm@12.3.4","engines":{"node":">=22.14"},"scripts":{"private":"secret"},"privateNotes":"PRIVATE SENTINEL","devDependencies":{}}'
    Write-TestFile 'tsconfig.json' '{"include":[]}'
    Write-TestFile 'biome.json' '{"vcs":{"enabled":true}}'
    Write-TestFile 'docs/PROGRESS.md' 'PRIVATE SENTINEL'
    Write-TestFile '.env' 'PRIVATE SECRET'
    & git -C $source init --quiet
    Assert ($LASTEXITCODE -eq 0) 'Git init failed'
    & git -C $source add .
    Assert ($LASTEXITCODE -eq 0) 'Git add failed'
    Write-TestFile 'untracked.txt' 'PRIVATE UNTRACKED'

    & $syncScript -Destination $release -WhatIf
    Assert (-not (Test-Path -LiteralPath $release)) 'WhatIf created the release directory'
    $null = New-Item -ItemType Directory -Path (Join-Path $release '.git') -Force
    Set-Content (Join-Path $release '.git/keep') 'independent history'
    Set-Content (Join-Path $release 'stale.txt') 'remove me'
    $null = New-Item -ItemType Directory -Path (Join-Path $release 'stale/.git') -Force
    Set-Content (Join-Path $release 'stale/.git/private') 'remove nested metadata'
    & $syncScript -Destination $release
    Assert (Test-Path (Join-Path $release 'apps/web/source.ts')) 'Allowlisted source missing'
    Assert (-not (Test-Path (Join-Path $release 'docs'))) 'Private documentation copied'
    Assert (-not (Test-Path (Join-Path $release '.env'))) 'Secret copied'
    Assert (-not (Test-Path (Join-Path $release 'untracked.txt'))) 'Untracked file copied'
    Assert (-not ((Get-Content (Join-Path $release 'package.json') -Raw) -match 'PRIVATE SENTINEL|secret')) 'Private package metadata copied'
    Assert (-not (Test-Path (Join-Path $release 'stale.txt'))) 'Stale file retained'
    Assert (-not (Test-Path (Join-Path $release 'stale'))) 'Nested stale Git metadata retained'
    Assert ((Get-Content (Join-Path $release '.git/keep') -Raw).Trim() -eq 'independent history') '.git changed'
    $before = Get-FileHash (Join-Path $release 'apps/web/source.ts')
    & $syncScript -Destination $release
    Assert ((Get-FileHash (Join-Path $release 'apps/web/source.ts')).Hash -eq $before.Hash) 'Repeat sync changed content'
    Set-Content (Join-Path $release 'dry-run.txt') 'preserve'
    & $syncScript -Destination $release -WhatIf
    Assert (Test-Path (Join-Path $release 'dry-run.txt')) 'WhatIf deleted a file'

    Expect-Rejection { & $syncScript -Destination $source } 'separate'
    Expect-Rejection { & $syncScript -Destination (Join-Path $source 'gerber-studio-release') } 'separate'
    Expect-Rejection { & $syncScript -Destination ([IO.Path]::GetPathRoot($source)) } 'non-root'
    Expect-Rejection { & $syncScript -Destination (Join-Path $testRoot 'unrelated') } 'must be named'
    Write-TestFile 'scripts/public-release/files.json' '{"files":["untracked.txt"]}'
    Expect-Rejection { & $syncScript -Destination $release } 'not Git-tracked'
    Write-TestFile 'scripts/public-release/files.json' '{"files":["../secret"]}'
    Expect-Rejection { & $syncScript -Destination $release } 'Unsafe'
    Write-TestFile 'scripts/public-release/files.json' '{"files":["apps/web/source.ts","LICENSE"]}'

    # Junction creation does not require developer mode or symlink privileges on Windows.
    $outside = Join-Path $testRoot 'outside'
    $null = New-Item -ItemType Directory -Path $outside
    Set-Content (Join-Path $outside 'keep.txt') 'outside'
    $junction = Join-Path $release 'linked'
    $null = New-Item -ItemType Junction -Path $junction -Target $outside
    Expect-Rejection { & $syncScript -Destination $release } 'Reparse points'
    Remove-Item -LiteralPath $junction -Force
    Assert (Test-Path (Join-Path $outside 'keep.txt')) 'Junction target changed'
    Remove-Item -LiteralPath (Join-Path $source 'apps/web') -Recurse -Force
    $null = New-Item -ItemType Junction -Path (Join-Path $source 'apps/web') -Target $outside
    Expect-Rejection { & $syncScript -Destination $release } 'Reparse points'
    Remove-Item -LiteralPath (Join-Path $source 'apps/web') -Force
    # Preserve a gitfile as well as a .git directory (no Git operation is performed there).
    Remove-Item -LiteralPath (Join-Path $release '.git') -Recurse -Force
    Set-Content (Join-Path $release '.git') 'gitdir: independent'
    Write-TestFile 'apps/web/source.ts' 'export const value = 2;'
    & $syncScript -Destination $release
    Assert ((Get-Content (Join-Path $release '.git') -Raw).Trim() -eq 'gitdir: independent') 'Gitfile changed'
    # Simulate the external copy failure without depending on filesystem ACL privileges.
    function global:robocopy.exe { $global:LASTEXITCODE = 8 }
    try {
        Expect-Rejection { & $syncScript -Destination $release } 'Robocopy failed.*exit 8'
    } finally {
        Remove-Item Function:\robocopy.exe
    }
    Write-Host 'PASS: allowlist, privacy, stale cleanup, .git directory/gitfile, repeat sync, WhatIf and path/junction guards.'
} finally {
    # The absolute target is the unique directory created above, never a supplied destination.
    if (Test-Path -LiteralPath $testRoot) {
        foreach ($path in @((Join-Path $source 'apps/web'), (Join-Path $release 'linked'))) {
            if ((Test-Path -LiteralPath $path) -and ((Get-Item -LiteralPath $path -Force).Attributes -band [IO.FileAttributes]::ReparsePoint)) {
                Remove-Item -LiteralPath $path -Force
            }
        }
        if ((Split-Path $testRoot -Leaf) -notmatch '^gerber-release-test-[a-f0-9]{32}$') { throw 'Unsafe test cleanup target' }
        Remove-Item -LiteralPath $testRoot -Recurse -Force
    }
}
