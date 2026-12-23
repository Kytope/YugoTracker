# Sincroniza las partidas si el cliente de League está abierto y, si hay datos nuevos
# y el proyecto es un repo de git con remoto, los sube para que se publique la página.
# Lo ejecuta la tarea programada creada con install-auto-sync.ps1. Deja un log en logs/sync.log.

$ErrorActionPreference = 'Continue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$root = Split-Path -Parent $PSScriptRoot
$public = Join-Path $root 'public'
$logDir = Join-Path $root 'logs'
$log = Join-Path $logDir 'sync.log'
New-Item -ItemType Directory -Force $logDir | Out-Null

function Write-Log($msg) {
    "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')  $msg" | Add-Content -Path $log -Encoding utf8
}

# Log acotado: se queda con las últimas 500 líneas.
if ((Test-Path $log) -and (Get-Item $log).Length -gt 200KB) {
    Get-Content $log -Tail 500 | Set-Content $log -Encoding utf8
}

# Sin cliente abierto no se hace nada (ni se escribe al log, para no llenarlo con el PC encendido).
# Con el cliente abierto se registra cada ejecución, haya o no partidas nuevas.
if (-not (Get-Process LeagueClientUx -ErrorAction SilentlyContinue)) { exit 0 }

$node = (Get-Command node -ErrorAction SilentlyContinue).Source
if (-not $node) { Write-Log 'ERROR: no encontré node en el PATH'; exit 1 }

# Huella de los datos publicados: partidas, catálogo de aumentos y cantidad de íconos.
function Get-DataSignature {
    $files = @('data\matches.json', 'data\augments.json') | ForEach-Object { Join-Path $public $_ } | Where-Object { Test-Path $_ }
    $hashes = ($files | ForEach-Object { (Get-FileHash $_).Hash }) -join ''
    $icons = (Get-ChildItem (Join-Path $public 'augments') -Filter *.png -ErrorAction SilentlyContinue | Measure-Object).Count
    "$hashes|$icons"
}

$before = Get-DataSignature
Push-Location $root
try {
    $out = & $node --import tsx scripts/sync.ts --auto 2>&1 | Out-String
    $after = Get-DataSignature
    if ($LASTEXITCODE -ne 0) { Write-Log "ERROR en sync:`n$out"; exit 1 }
    # Avisos (⚠): algo falló para una persona o partida, pero el resto se guardó.
    ($out -split "`r?`n" | Where-Object { $_ -match '^⚠' }) | ForEach-Object { Write-Log $_ }
    if ($before -eq $after) {
        Write-Log 'Sin partidas nuevas.'
    } else {
        # Líneas de resumen de sync.ts (empiezan con ✔): partidas guardadas y/o aumentos.
        $summary = ($out -split "`r?`n" | Where-Object { $_ -match '^✔' }) -join ' '
        Write-Log $(if ($summary) { $summary } else { ($out.Trim() -split "`r?`n" | Select-Object -Last 1) })
    }

    $isRepo = (git rev-parse --is-inside-work-tree 2>$null) -eq 'true'
    if (-not ($isRepo -and (git remote 2>$null))) { exit 0 }

    # Se mira lo que falta subir, no solo lo de esta pasada: así también salen los datos de una
    # sincronización a mano o de una subida que falló. El commit incluye solo los datos.
    $paths = 'public/data', 'public/augments'
    if (git status --porcelain -- $paths) {
        git add $paths 2>&1 | Out-Null
        git commit -m 'Actualizar partidas' -- $paths 2>&1 | Out-Null
    }
    if (git log '@{u}..HEAD' --oneline 2>$null) {
        $push = git push 2>&1 | Out-String
        if ($LASTEXITCODE -eq 0) { Write-Log 'Subido a GitHub' } else { Write-Log "ERROR en git push:`n$push" }
    }
}
finally {
    Pop-Location
}
