$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
$nodeCommand = Get-Command node -ErrorAction SilentlyContinue
if (-not $nodeCommand) {
    $runtimeNode = Join-Path $env:USERPROFILE '.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin\node.exe'
    if (-not (Test-Path -LiteralPath $runtimeNode)) { throw 'Установите Node.js 24 или новее.' }
    $nodeExecutable = $runtimeNode
} else { $nodeExecutable = $nodeCommand.Source }
if (-not (Test-Path -LiteralPath 'node_modules\express')) {
    & $nodeExecutable '.tools\npm\bin\npm-cli.js' ci
    if ($LASTEXITCODE -ne 0) { throw 'Не удалось установить зависимости.' }
}
& $nodeExecutable 'scripts\setup.js'
if ($LASTEXITCODE -ne 0) { throw 'Не удалось подготовить SQLite.' }
& $nodeExecutable 'server\index.js'
